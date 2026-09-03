package site.addzero.platform.crud

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import com.fasterxml.jackson.annotation.JsonValue
import org.babyfish.jimmer.Draft
import org.babyfish.jimmer.DraftObjects
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import org.babyfish.jimmer.sql.ast.LikeMode
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImplementor
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.KNonNullExpression
import org.babyfish.jimmer.sql.kt.ast.expression.KPropExpression
import org.babyfish.jimmer.sql.kt.ast.expression.and
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ge
import org.babyfish.jimmer.sql.kt.ast.expression.gt
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.isNotNull
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.babyfish.jimmer.sql.kt.ast.expression.le
import org.babyfish.jimmer.sql.kt.ast.expression.lt
import org.babyfish.jimmer.sql.kt.ast.expression.like
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.babyfish.jimmer.sql.kt.ast.expression.or
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.ast.expression.valueNotIn
import org.babyfish.jimmer.sql.kt.ast.table.KNonNullTable
import org.babyfish.jimmer.runtime.Internal
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import java.math.BigDecimal
import java.math.BigInteger
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.util.UUID
import kotlin.reflect.KClass

class JimmerCrudOperations<E : Any>(
    private val entityClass: KClass<E>,
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
    private val queryFields: List<CrudQueryField> = emptyList(),
    private val defaultOrders: List<CrudOrder> = emptyList(),
    fetchPaths: List<String> = emptyList(),
    excludePaths: List<String> = emptyList(),
    private val treeSpec: CrudTreeSpec? = null,
    private val mutationHook: CrudMutationHook<E>? = null,
    private val dispatcher: CoroutineDispatcher = Dispatchers.IO,
) : CrudOperations<E> {
    private val immutableType = ImmutableType.get(entityClass.java)
    private val idProp = immutableType.idProp
    private val tenantIdProp = immutableType.props["tenantId"]?.takeIf(ImmutableProp::supportsTenantScope)
    private val responseFetcher: Fetcher<E> = buildResponseFetcher(entityClass, fetchPaths, excludePaths)
    private val keyUniqueValidator = JimmerKeyUniqueValidator(entityClass, sqlClient)
    private val resolvedDefaultOrders = defaultOrders.map { order ->
        val property = requireNotNull(immutableType.props[order.propertyName]) {
            "默认排序字段不存在: ${entityClass.qualifiedName}.${order.propertyName}"
        }
        require(!property.isAssociation(TargetLevel.PERSISTENT)) {
            "默认排序字段必须是持久化标量字段: ${entityClass.qualifiedName}.${order.propertyName}"
        }
        property to order.direction
    }

    override suspend fun create(entity: E): E = transaction {
        val contextualEntity = entity.withWriteContext(includeCreator = true)
        val preparedEntity = mutationHook?.prepareCreate(contextualEntity) ?: contextualEntity
        keyUniqueValidator.validate(preparedEntity)
        mutationHook?.beforeCreate(preparedEntity)
        val saved = sqlClient.save(preparedEntity) {
            setMode(SaveMode.INSERT_ONLY)
        }.modifiedEntity
        mutationHook?.afterCreate(saved)
        saved
    }

    override suspend fun upsert(entity: E): E = transaction {
        requireWriteAccess(entity)
        val contextualEntity = entity.withWriteContext(includeCreator = false)
        val preparedEntity = mutationHook?.prepareUpsert(contextualEntity) ?: contextualEntity
        keyUniqueValidator.validate(preparedEntity)
        mutationHook?.beforeUpsert(preparedEntity)
        val saved = sqlClient.save(preparedEntity) {
            setMode(SaveMode.NON_IDEMPOTENT_UPSERT)
        }.modifiedEntity
        mutationHook?.afterUpsert(saved)
        saved
    }

    override suspend fun update(entity: E): Int = transaction {
        requireWriteAccess(entity)
        val contextualEntity = entity.withWriteContext(includeCreator = false)
        val preparedEntity = mutationHook?.prepareUpdate(contextualEntity) ?: contextualEntity
        keyUniqueValidator.validate(preparedEntity)
        mutationHook?.beforeUpdate(preparedEntity)
        val result = sqlClient.save(preparedEntity) {
            setMode(SaveMode.UPDATE_ONLY)
        }
        mutationHook?.afterUpdate(result.modifiedEntity)
        result.totalAffectedRowCount
    }

    override suspend fun delete(id: Long): Boolean = transaction {
        val visibleIds = findVisibleIds(listOf(id))
        if (visibleIds.isEmpty()) {
            return@transaction false
        }
        mutationHook?.beforeDelete(visibleIds)
        val deleted = sqlClient.deleteByIds(entityClass, visibleIds).totalAffectedRowCount > 0
        mutationHook?.afterDelete(visibleIds)
        deleted
    }

    override suspend fun deleteList(ids: List<Long>): Boolean = transaction {
        if (ids.isEmpty()) {
            return@transaction true
        }
        val visibleIds = findVisibleIds(ids.distinct())
        if (visibleIds.isEmpty()) {
            return@transaction false
        }
        mutationHook?.beforeDelete(visibleIds)
        val deleted = sqlClient.deleteByIds(entityClass, visibleIds).totalAffectedRowCount > 0
        mutationHook?.afterDelete(visibleIds)
        deleted
    }

    override suspend fun findById(id: Long): E? = withContext(dispatcher) {
        sqlClient.createQuery(entityClass) {
            where(table.get<Any>(idProp) eq id)
            where(table.tenantCondition())
            select(table.fetch(responseFetcher))
        }.execute().firstOrNull()
    }

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E> = withContext(dispatcher) {
        val query = sqlClient.createQuery(entityClass) {
            where(table.buildParameterCondition(immutableType, conditions, queryFields))
            where(table.tenantCondition())
            if (resolvedDefaultOrders.isEmpty()) {
                orderBy(table.get<Any>(idProp).desc())
            } else {
                resolvedDefaultOrders.forEach { (property, direction) ->
                    val expression = table.get<Any>(property)
                    orderBy(
                        when (direction) {
                            CrudOrderDirection.ASC -> expression.asc()
                            CrudOrderDirection.DESC -> expression.desc()
                        },
                    )
                }
            }
            select(table.fetch(responseFetcher))
        }
        if (pageSize == -1) {
            val rows = query.execute()
            return@withContext PageResult(list = rows, total = rows.size.toLong())
        }
        val page = query.fetchPage(pageNo - 1, pageSize)
        PageResult(list = page.rows, total = page.totalRowCount)
    }

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<E> = withContext(dispatcher) {
        sqlClient.createQuery(entityClass) {
            where(table.buildParameterCondition(immutableType, conditions, queryFields))
            where(table.tenantCondition())
            select(table.fetch(responseFetcher))
        }.execute()
    }

    override suspend fun listByCondition(condition: E?): List<E> = withContext(dispatcher) {
        sqlClient.createQuery(entityClass) {
            where(condition?.let { entity -> table.buildCondition(immutableType, entity) })
            where(table.tenantCondition())
            orderBy(table.get<Any>(idProp).desc())
            select(table.fetch(responseFetcher))
        }.execute()
    }

    override suspend fun tree(keyword: String?): List<E> = withContext(dispatcher) {
        val spec = requireNotNull(treeSpec) { "当前实体未配置树形元数据: ${entityClass.qualifiedName}" }
        val rows = findTreeRows()
        buildCrudTree(rows, entityClass, spec, keyword)
    }

    override suspend fun breadcrumb(nodeId: Long): CrudTreeBreadcrumb<E> = withContext(dispatcher) {
        val spec = requireTreeSpec()
        val rows = findTreeRows()
        val nodes = rows.findAncestorPath(nodeId, spec)
        val nameProp = immutableType.props[spec.keywordProperty]
        CrudTreeBreadcrumb(
            nodeId = nodeId,
            nodes = nodes,
            breadcrumbText = nodes.joinToString(" / ") { node ->
                node.loadedValue(nameProp)?.toString().orEmpty()
            },
        )
    }

    override suspend fun move(command: CrudTreeMoveCommand): Boolean = transaction {
        val spec = requireTreeSpec()
        val rows = findTreeRows()
        val source = rows.findNode(command.sourceId)
            ?: throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：${command.sourceId}")
        val target = rows.findNode(command.targetId)
            ?: throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：${command.targetId}")
        if (command.sourceId == command.targetId) {
            throw BusinessException(TREE_SELF_PARENT, "不能设置自己为父节点")
        }
        if (command.dropType == TREE_DROP_INNER) {
            changeParent(command.sourceId, command.targetId, rows, spec)
            return@transaction true
        }
        val sourceParentId = source.treeParentId(spec)
        val targetParentId = target.treeParentId(spec)
        if (sourceParentId != targetParentId) {
            throw BusinessException(TREE_NOT_SAME_LEVEL, "拖拽排序仅支持同级节点")
        }
        reorderSiblings(
            rows = rows,
            source = source,
            sourceId = command.sourceId,
            targetId = command.targetId,
            parentId = targetParentId,
            after = command.dropType == TREE_DROP_AFTER,
            spec = spec,
        )
        true
    }

    override suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean = transaction {
        val spec = requireTreeSpec()
        changeParent(command.nodeId, command.parentId, findTreeRows(), spec)
        true
    }

    internal suspend fun importRows(
        rows: List<E>,
        updateSupport: Boolean,
    ): Int = transaction {
        var affectedRowCount = 0
        for (row in rows) {
            val contextualEntity = row.withWriteContext(includeCreator = !updateSupport)
            val preparedEntity = if (updateSupport) {
                mutationHook?.prepareUpsert(contextualEntity) ?: contextualEntity
            } else {
                mutationHook?.prepareCreate(contextualEntity) ?: contextualEntity
            }
            if (!updateSupport) {
                keyUniqueValidator.validate(preparedEntity)
                mutationHook?.beforeCreate(preparedEntity)
            } else {
                mutationHook?.beforeUpsert(preparedEntity)
            }
            val saveResult = sqlClient.save(preparedEntity) {
                setMode(if (updateSupport) SaveMode.UPSERT else SaveMode.INSERT_ONLY)
            }
            if (!updateSupport) {
                mutationHook?.afterCreate(saveResult.modifiedEntity)
            } else {
                mutationHook?.afterUpsert(saveResult.modifiedEntity)
            }
            affectedRowCount += saveResult.totalAffectedRowCount
        }
        affectedRowCount
    }

    private fun requireTreeSpec(): CrudTreeSpec =
        requireNotNull(treeSpec) { "当前实体未配置树形元数据: ${entityClass.qualifiedName}" }

    private fun findTreeRows(): List<E> =
        sqlClient.createQuery(entityClass) {
            where(table.tenantCondition())
            select(table.fetch(responseFetcher))
        }.execute()

    private fun List<E>.findNode(id: Long): E? = firstOrNull { row -> row.loadedNumber(idProp) == id }

    private fun List<E>.findAncestorPath(nodeId: Long, spec: CrudTreeSpec): List<E> {
        val byId = associateBy { row -> row.loadedNumber(idProp) }
        val path = mutableListOf<E>()
        val visited = hashSetOf<Long>()
        var current = byId[nodeId]
        while (current != null) {
            val currentId = current.loadedNumber(idProp) ?: break
            if (!visited.add(currentId)) {
                break
            }
            path += current
            val parentId = current.treeParentId(spec)?.takeUnless { id -> id == ROOT_TREE_NODE_ID }
            current = parentId?.let(byId::get)
        }
        return path.asReversed()
    }

    private fun changeParent(
        nodeId: Long,
        parentId: Long?,
        rows: List<E>,
        spec: CrudTreeSpec,
    ) {
        rows.findNode(nodeId)
            ?: throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：$nodeId")
        val normalizedParentId = parentId?.takeUnless { id -> id == ROOT_TREE_NODE_ID }
        if (normalizedParentId == nodeId) {
            throw BusinessException(TREE_SELF_PARENT, "不能设置自己为父节点")
        }
        if (normalizedParentId != null && rows.findNode(normalizedParentId) == null) {
            throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：$normalizedParentId")
        }
        if (normalizedParentId != null && rows.isDescendant(nodeId, normalizedParentId, spec)) {
            throw BusinessException(TREE_DESCENDANT_PARENT, "不能设置自己的子节点为父节点")
        }
        sqlClient.save(buildParentChangeDraft(nodeId, normalizedParentId, spec)) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }

    private fun List<E>.isDescendant(nodeId: Long, targetId: Long, spec: CrudTreeSpec): Boolean {
        val byId = associateBy { row -> row.loadedNumber(idProp) }
        val visited = hashSetOf<Long>()
        var currentId: Long? = targetId
        while (currentId != null && currentId != ROOT_TREE_NODE_ID && visited.add(currentId)) {
            if (currentId == nodeId) {
                return true
            }
            currentId = byId[currentId]?.treeParentId(spec)
        }
        return false
    }

    private fun reorderSiblings(
        rows: List<E>,
        source: E,
        sourceId: Long,
        targetId: Long,
        parentId: Long?,
        after: Boolean,
        spec: CrudTreeSpec,
    ) {
        val sortProp = spec.sortProperty?.let(immutableType.props::get) ?: return
        val siblings = rows
            .filter { row -> row.treeParentId(spec) == parentId && row.loadedNumber(idProp) != sourceId }
            .sortedWith(treeRowComparator(sortProp))
            .toMutableList()
        var targetIndex = siblings.indexOfFirst { row -> row.loadedNumber(idProp) == targetId }
        if (targetIndex < 0) {
            throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：$targetId")
        }
        if (after) {
            targetIndex += 1
        }
        siblings.add(targetIndex.coerceIn(0, siblings.size), source)
        val updates = siblings.mapIndexed { index, row ->
            val id = checkNotNull(row.loadedNumber(idProp))
            buildSortDraft(id, index + 1, sortProp)
        }
        sqlClient.saveEntities(updates) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }

    private fun treeRowComparator(sortProp: ImmutableProp): Comparator<E> = Comparator { left, right ->
        val sortComparison = compareNullableNumbers(left.loadedNumber(sortProp), right.loadedNumber(sortProp))
        if (sortComparison != 0) {
            sortComparison
        } else {
            compareNullableNumbers(left.loadedNumber(idProp), right.loadedNumber(idProp))
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun buildParentChangeDraft(
        nodeId: Long,
        parentId: Long?,
        spec: CrudTreeSpec,
    ): E = Internal.produce(immutableType, null) { draft ->
        DraftObjects.set(draft, idProp, nodeId)
        setUpdater(draft as Draft)
        val configuredProp = immutableType.resolvePropertyOrIdAlias(spec.parentIdProperty)
        val parentProp = configuredProp.takeIf { property -> property.isAssociation(TargetLevel.ENTITY) }
            ?: immutableType.props.values.firstOrNull { property -> property.idViewProp == configuredProp }
        if (parentProp != null) {
            val parentDraft = parentId?.let { id ->
                Internal.produce(parentProp.targetType, null) { targetDraft ->
                    DraftObjects.set(targetDraft, parentProp.targetType.idProp, id)
                }
            }
            DraftObjects.set(draft, parentProp, parentDraft)
        } else {
            DraftObjects.set(draft, configuredProp, parentId)
        }
    } as E

    @Suppress("UNCHECKED_CAST")
    private fun buildSortDraft(
        id: Long,
        sort: Int,
        sortProp: ImmutableProp,
    ): E = Internal.produce(immutableType, null) { draft ->
        DraftObjects.set(draft, idProp, id)
        DraftObjects.set(draft, sortProp, sort.toPropertyNumber(sortProp))
        setUpdater(draft as Draft)
    } as E

    private fun setUpdater(draft: Draft) {
        val updater = callContextProvider.current.userId ?: return
        val updaterProperty = immutableType.props["updaterId"] ?: immutableType.props["updater"] ?: return
        DraftObjects.set(draft, updaterProperty, updaterProperty.idValue(updater))
    }

    private fun E.treeParentId(spec: CrudTreeSpec): Long? =
        loadedAssociationId(immutableType.resolvePropertyOrIdAlias(spec.parentIdProperty))

    private fun requireWriteAccess(entity: E) {
        val context = callContextProvider.current
        if (tenantIdProp == null || context.visitTenantId == null || !ImmutableObjects.isLoaded(entity, idProp)) {
            return
        }
        val id = (ImmutableObjects.get(entity, idProp) as? Number)?.toLong() ?: return
        val exists = findIds(listOf(id), tenantScoped = false).isNotEmpty()
        val visible = findVisibleIds(listOf(id)).isNotEmpty()
        if (exists && !visible) {
            throw AuthorizationException("您无权操作其他租户的数据")
        }
    }

    private fun findVisibleIds(ids: List<Long>): List<Long> = findIds(ids, tenantScoped = true)

    private fun findIds(ids: List<Long>, tenantScoped: Boolean): List<Long> {
        if (ids.isEmpty()) {
            return emptyList()
        }
        val entities = sqlClient.createQuery(entityClass) {
            where(table.get<Long>(idProp) valueIn ids)
            if (tenantScoped) {
                where(table.tenantCondition())
            }
            select(table)
        }.execute()
        return entities.mapNotNull { entity ->
            (ImmutableObjects.get(entity, idProp) as? Number)?.toLong()
        }
    }

    private fun E.withWriteContext(includeCreator: Boolean): E {
        val context = callContextProvider.current
        val values = buildMap<ImmutableProp, Long> {
            context.visitTenantId?.let { tenantId -> tenantIdProp?.let { property -> put(property, tenantId) } }
            context.userId?.let { userId ->
                immutableType.writeContextProperty("updater")?.let { property -> put(property, userId) }
                if (includeCreator) {
                    immutableType.writeContextProperty("creator")?.let { property -> put(property, userId) }
                }
            }
        }
        if (values.isEmpty()) {
            return this
        }
        @Suppress("UNCHECKED_CAST")
        return Internal.produce(immutableType, this) { draft ->
            values.forEach { (property, value) ->
                DraftObjects.set(draft, property, property.idValue(value))
            }
        } as E
    }

    private fun KNonNullTable<E>.tenantCondition(): KNonNullExpression<Boolean>? {
        val tenantId = callContextProvider.current.visitTenantId ?: return null
        val property = tenantIdProp ?: return null
        return get<Long>(property) eq tenantId
    }
}

private fun Int.toPropertyNumber(property: ImmutableProp): Any = when (property.returnClass) {
    java.lang.Long.TYPE, Long::class.javaObjectType -> toLong()
    java.lang.Short.TYPE, Short::class.javaObjectType -> toShort()
    java.lang.Byte.TYPE, Byte::class.javaObjectType -> toByte()
    else -> this
}

private const val ROOT_TREE_NODE_ID = 0L
private const val TREE_DROP_AFTER = "after"
private const val TREE_DROP_INNER = "inner"
private const val TREE_NODE_NOT_FOUND = 1_052_004_000
private const val TREE_SELF_PARENT = 1_052_004_003
private const val TREE_DESCENDANT_PARENT = 1_052_004_005
private const val TREE_NOT_SAME_LEVEL = 1_052_004_006

private fun ImmutableProp.supportsTenantScope(): Boolean =
    !isTransient && !isFormula && !isView && !isAssociation(TargetLevel.ENTITY)

private fun ImmutableType.resolvePropertyOrIdAlias(name: String): ImmutableProp =
    props[name] ?: associationForIdAlias(name)
    ?: throw IllegalArgumentException("实体字段不存在: ${javaClass.name}.$name")

private fun ImmutableType.associationForIdAlias(alias: String): ImmutableProp? = props.values.firstOrNull { property ->
    property.isAssociation(TargetLevel.ENTITY) && property.idAlias() == alias
}

private fun ImmutableProp.idAlias(): String = if (isReference(TargetLevel.ENTITY)) {
    "${name}Id"
} else {
    when {
        name.endsWith("ies") -> name.dropLast(3) + "yIds"
        name.endsWith("s") -> name.dropLast(1) + "Ids"
        else -> name + "Ids"
    }
}

private fun ImmutableProp.idValue(id: Long): Any = if (isReference(TargetLevel.ENTITY)) {
    checkNotNull(ImmutableObjects.makeIdOnly<Any>(targetType, id))
} else {
    id
}

private data class ResolvedQueryProperty(
    val valueProp: ImmutableProp,
    val associationProp: ImmutableProp? = null,
) {
    val isCollectionAssociation: Boolean
        get() = associationProp?.isReference(TargetLevel.ENTITY) == false

    fun <T : Any> expression(table: KNonNullTable<*>): KPropExpression<T> =
        associationProp?.takeIf { property -> property.isReference(TargetLevel.ENTITY) }
            ?.let { property -> table.getAssociatedId<T>(property) }
            ?: table.get(valueProp)
}

private fun ImmutableType.resolveQueryProperty(name: String): ResolvedQueryProperty {
    associationForIdAlias(name)?.let { association ->
        return ResolvedQueryProperty(association.targetType.idProp, association)
    }
    props[name]?.let { property -> return ResolvedQueryProperty(property) }
    throw IllegalStateException("低代码查询字段不存在: ${javaClass.name}.$name")
}

internal fun ImmutableType.writeContextProperty(name: String): ImmutableProp? =
    props["${name}Id"] ?: props[name]

fun <E : Any> buildCrudTree(
    rows: List<E>,
    entityClass: KClass<E>,
    spec: CrudTreeSpec,
    keyword: String? = null,
): List<E> {
    val immutableType = ImmutableType.get(entityClass.java)
    val idProp = immutableType.idProp
    val parentProp = immutableType.resolvePropertyOrIdAlias(spec.parentIdProperty)
    val childrenProp = immutableType.props.getValue(spec.childrenProperty)
    val keywordProp = immutableType.props.getValue(spec.keywordProperty)
    val sortProp = spec.sortProperty?.let(immutableType.props::get)
    val leafFlagProp = immutableType.props["leafFlag"]
    val breadcrumbsProp = immutableType.props["breadcrumbs"]
    val breadcrumbIdsProp = immutableType.props["breadcrumbIds"]
    val normalizedKeyword = keyword?.trim()?.takeIf(String::isNotEmpty)
    val sortedRows = rows.sortedWith { left, right ->
        val sortCompare = compareNullableNumbers(left.loadedNumber(sortProp), right.loadedNumber(sortProp))
        if (sortCompare != 0) {
            sortCompare
        } else {
            compareNullableNumbers(left.loadedNumber(idProp), right.loadedNumber(idProp))
        }
    }
    val ids = sortedRows.mapNotNullTo(hashSetOf()) { row -> row.loadedNumber(idProp) }
    val childrenByParentId = sortedRows.groupBy { row -> row.loadedAssociationId(parentProp) }

    fun buildNode(row: E, ancestorIds: List<Long>, ancestorNames: List<String>): E? {
        val id = row.loadedNumber(idProp) ?: return null
        if (id in ancestorIds) {
            return null
        }
        val ownText = row.loadedValue(keywordProp)?.toString().orEmpty()
        val currentIds = ancestorIds + id
        val currentNames = ancestorNames + ownText.takeIf(String::isNotBlank).orEmpty()
        val children = childrenByParentId[id].orEmpty().mapNotNull { child ->
            buildNode(child, currentIds, currentNames)
        }
        val matches = normalizedKeyword == null || ownText.contains(normalizedKeyword, ignoreCase = true)
        if (!matches && children.isEmpty()) {
            return null
        }
        @Suppress("UNCHECKED_CAST")
        return Internal.produce(immutableType, row) { draft ->
            DraftObjects.set(draft, childrenProp, children)
            DraftObjects.show(draft, childrenProp)
            leafFlagProp?.let { property -> DraftObjects.show(draft, property) }
            breadcrumbsProp?.let { property ->
                DraftObjects.set(draft, property, currentNames.filter(String::isNotBlank).joinToString(">"))
                DraftObjects.show(draft, property)
            }
            breadcrumbIdsProp?.let { property ->
                DraftObjects.set(draft, property, currentIds)
                DraftObjects.show(draft, property)
            }
        } as E
    }

    return sortedRows
        .filter { row ->
            val parentId = row.loadedAssociationId(parentProp)
            parentId == null || parentId == 0L || parentId !in ids
        }
        .mapNotNull { row -> buildNode(row, emptyList(), emptyList()) }
}

private fun Any.loadedNumber(prop: ImmutableProp?): Long? =
    loadedValue(prop)?.let { value -> (value as? Number)?.toLong() }

private fun Any.loadedAssociationId(prop: ImmutableProp): Long? {
    val value = loadedValue(prop) ?: return null
    if (!prop.isAssociation(TargetLevel.ENTITY)) {
        return (value as? Number)?.toLong()
    }
    return (value.loadedValue(prop.targetType.idProp) as? Number)?.toLong()
}

private fun Any.loadedValue(prop: ImmutableProp?): Any? {
    if (prop == null || !ImmutableObjects.isLoaded(this, prop)) {
        return null
    }
    return ImmutableObjects.get(this, prop)
}

private fun compareNullableNumbers(left: Long?, right: Long?): Int = when {
    left == null && right == null -> 0
    left == null -> 1
    right == null -> -1
    else -> left.compareTo(right)
}

@Suppress("UNCHECKED_CAST")
fun <E : Any> buildResponseFetcher(
    entityClass: KClass<E>,
    fetchPaths: List<String>,
    excludePaths: List<String> = emptyList(),
): Fetcher<E> {
    val immutableType = ImmutableType.get(entityClass.java)
    val paths = fetchPaths.map(String::trim).filter(String::isNotEmpty)
        .map(immutableType::normalizeIdAliasPath).distinct()
    val excludes = excludePaths.map(String::trim).filter(String::isNotEmpty)
        .map(immutableType::normalizeIdAliasPath).distinct()
    return buildFetcher(immutableType, paths, excludes) as Fetcher<E>
}

private fun ImmutableType.normalizeIdAliasPath(path: String): String {
    val propertyName = path.substringBefore('.')
    val remainder = path.substringAfter('.', missingDelimiterValue = "")
    val property = props[propertyName]
    if (property != null) {
        val targetType = property.targetType
        return if (targetType != null && remainder.isNotEmpty()) {
            "$propertyName.${targetType.normalizeIdAliasPath(remainder)}"
        } else {
            path
        }
    }
    val association = associationForIdAlias(propertyName) ?: return path
    return "${association.name}.${association.targetType.idProp.name}"
}

@Suppress("UNCHECKED_CAST")
private fun buildFetcher(type: ImmutableType, paths: List<String>, excludePaths: List<String>): Fetcher<Any> {
    val branchTypes = type.inheritanceInfo?.getConcreteTypes(type)
        ?.filterNot { branchType -> branchType == type }
        .orEmpty()
    val supportedTypes = listOf(type) + branchTypes
    paths.validateFetcherPaths(supportedTypes, "响应 Fetcher 字段不存在")
    excludePaths.validateFetcherPaths(supportedTypes, "响应 Fetcher 排除字段不存在")

    var fetcher = buildFetcherForType(
        type = type,
        paths = paths.supportedBy(type),
        excludePaths = excludePaths.supportedBy(type),
    )
    branchTypes.forEach { branchType ->
        fetcher = fetcher.__forType(
            buildFetcherForType(
                type = branchType,
                paths = paths.supportedBy(branchType),
                excludePaths = excludePaths.supportedBy(branchType),
            ),
        )
    }
    return fetcher
}

@Suppress("UNCHECKED_CAST")
private fun buildFetcherForType(
    type: ImmutableType,
    paths: List<String>,
    excludePaths: List<String>,
): FetcherImplementor<Any> {
    var fetcher = FetcherImpl(type.javaClass as Class<Any>).allScalarFields()
    excludePaths.filterNot { path -> '.' in path }.forEach { propertyName ->
        fetcher = fetcher.remove(propertyName)
    }
    paths.groupBy { path -> path.substringBefore('.') }
        .toSortedMap()
        .forEach { (propertyName, propertyPaths) ->
            if (propertyName == "*") {
                return@forEach
            }
            val property = type.props[propertyName]
                ?: throw IllegalArgumentException("响应 Fetcher 字段不存在: ${type.javaClass.name}.$propertyName")
            val nestedPaths = propertyPaths.mapNotNull { path ->
                path.substringAfter('.', missingDelimiterValue = "").takeIf(String::isNotEmpty)
            }
            val nestedExcludes = excludePaths.mapNotNull { path ->
                path.takeIf { candidate -> candidate.substringBefore('.') == propertyName }
                    ?.substringAfter('.', missingDelimiterValue = "")
                    ?.takeIf(String::isNotEmpty)
            }
            fetcher = if (nestedPaths.isEmpty()) {
                fetcher.add(propertyName)
            } else {
                val targetType = property.targetType
                    ?: throw IllegalArgumentException("响应 Fetcher 路径不是关联字段: ${type.javaClass.name}.$propertyName")
                fetcher.add(propertyName, buildFetcher(targetType, nestedPaths, nestedExcludes))
            }
        }
    return fetcher
}

private fun List<String>.supportedBy(type: ImmutableType): List<String> =
    filter { path -> path == "*" || type.props.containsKey(path.substringBefore('.')) }

private fun List<String>.validateFetcherPaths(types: List<ImmutableType>, message: String) {
    forEach { path ->
        val propertyName = path.substringBefore('.')
        require(propertyName == "*" || types.any { type -> type.props.containsKey(propertyName) }) {
            "$message: ${types.first().javaClass.name}.$propertyName"
        }
    }
}

private fun <E : Any> KNonNullTable<E>.buildCondition(
    immutableType: ImmutableType,
    entity: E,
): KNonNullExpression<Boolean>? {
    val predicates = immutableType.props.values.mapNotNull { prop ->
        if (!prop.supportsEntityCondition() || !ImmutableObjects.isLoaded(entity, prop)) {
            return@mapNotNull null
        }
        val value = ImmutableObjects.get(entity, prop)
        when {
            value == null -> null
            value is String && value.isBlank() -> null
            value is String -> get<String>(prop) ilike value
            else -> get<Any>(prop) eq value
        }
    }
    return and(*predicates.toTypedArray())
}

private fun ImmutableProp.supportsEntityCondition(): Boolean =
    !isTransient &&
        !isFormula &&
        !isView &&
        !category.isList &&
        !isAssociation(TargetLevel.ENTITY)

private fun <E : Any> KNonNullTable<E>.buildParameterCondition(
    immutableType: ImmutableType,
    conditions: Map<String, List<String>>,
    queryFields: List<CrudQueryField>,
): KNonNullExpression<Boolean>? {
    val predicates = queryFields.filterNot { field -> field.operator == CrudQueryOperator.KEYWORD }.mapNotNull { field ->
        if (field.required && !conditions.hasValue(field)) {
            throw ValidationException("请求参数 ${field.parameterName} 不能为空")
        }
        val resolved = immutableType.resolveQueryProperty(field.propertyName)
        val prop = resolved.valueProp
        if (resolved.isCollectionAssociation) {
            return@mapNotNull resolved.collectionAssociationPredicate(
                table = this,
                operator = field.operator,
                values = conditions.values(field.parameterName),
            )
        }
        when (field.operator) {
            CrudQueryOperator.EQ -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Any>(this) eq value.convertTo(prop) }
            CrudQueryOperator.NE -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Any>(this) ne value.convertTo(prop) }
            CrudQueryOperator.GT -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Comparable<Any>>(this) gt value.convertComparable(prop) }
            CrudQueryOperator.GE -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Comparable<Any>>(this) ge value.convertComparable(prop) }
            CrudQueryOperator.LT -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Comparable<Any>>(this) lt value.convertComparable(prop) }
            CrudQueryOperator.LE -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Comparable<Any>>(this) le value.convertComparable(prop) }
            CrudQueryOperator.IS_NULL -> conditions.values(field.parameterName).firstOrNull()
                ?.let { resolved.expression<Any>(this).isNull() }
            CrudQueryOperator.IS_NOT_NULL -> conditions.values(field.parameterName).firstOrNull()
                ?.let { resolved.expression<Any>(this).isNotNull() }
            CrudQueryOperator.LIKE -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<String>(this).ilike(value, LikeMode.ANYWHERE) }
            CrudQueryOperator.STARTS_WITH -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<String>(this).like(value, LikeMode.START) }
            CrudQueryOperator.ENDS_WITH -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<String>(this).like(value, LikeMode.END) }
            CrudQueryOperator.KEYWORD -> null
            CrudQueryOperator.IN -> conditions.values(field.parameterName)
                .takeIf(List<String>::isNotEmpty)
                ?.let { values -> resolved.expression<Any>(this) valueIn values.map { value -> value.convertTo(prop) } }
            CrudQueryOperator.NOT_IN -> conditions.values(field.parameterName)
                .takeIf(List<String>::isNotEmpty)
                ?.let { values -> resolved.expression<Any>(this) valueNotIn values.map { value -> value.convertTo(prop) } }
            CrudQueryOperator.BETWEEN -> buildRangePredicate(
                resolved,
                listOf(
                    conditions.values(field.parameterName).firstOrNull(),
                    field.endParameterName?.let(conditions::values)?.firstOrNull(),
                ),
            )
            CrudQueryOperator.TIME_RANGE -> buildRangePredicate(resolved, conditions.rangeValues(field.parameterName))
            CrudQueryOperator.STATE_SWITCH -> conditions.values(field.parameterName).firstOrNull()?.let { parameterValue ->
                val stateCase = field.stateCases.firstOrNull { candidate -> candidate.parameterValue == parameterValue }
                    ?: throw ValidationException("请求参数 ${field.parameterName} 取值无效")
                buildFixedComparison(resolved, stateCase.operator, stateCase.expression)
            }
        }
    }
    val keywordPredicates = queryFields
        .filter { field -> field.operator == CrudQueryOperator.KEYWORD }
        .groupBy(CrudQueryField::parameterName)
        .mapNotNull { (parameterName, fields) ->
            val value = conditions.values(parameterName).firstOrNull()
            if (value == null) {
                if (fields.any(CrudQueryField::required)) {
                    throw ValidationException("请求参数 $parameterName 不能为空")
                }
                return@mapNotNull null
            }
            val expressions = fields.map { field ->
                val property = immutableType.resolveQueryProperty(field.propertyName)
                if (property.isCollectionAssociation) {
                    property.unsupportedCollectionOperator(CrudQueryOperator.KEYWORD)
                }
                property.expression<String>(this).ilike(value, LikeMode.ANYWHERE)
            }
            or(*expressions.toTypedArray())
        }
    return and(*(predicates + keywordPredicates).toTypedArray())
}

private fun <E : Any> ResolvedQueryProperty.collectionAssociationPredicate(
    table: KNonNullTable<E>,
    operator: CrudQueryOperator,
    values: List<String>,
): KNonNullExpression<Boolean>? {
    val association = checkNotNull(associationProp)
    val convertedValues = values.map { value -> value.convertTo(valueProp) }
    return when (operator) {
        CrudQueryOperator.EQ -> convertedValues.firstOrNull()?.let { value ->
            table.exists<Any>(association) { getId<Any>() eq value }
        }
        CrudQueryOperator.IN -> convertedValues.takeIf(List<Any>::isNotEmpty)?.let { ids ->
            table.exists<Any>(association) { getId<Any>() valueIn ids }
        }
        else -> unsupportedCollectionOperator(operator)
    }
}

private fun ResolvedQueryProperty.unsupportedCollectionOperator(operator: CrudQueryOperator): Nothing {
    val association = checkNotNull(associationProp)
    throw IllegalArgumentException("集合关联编号查询仅支持 EQ 和 IN: ${association.name}, 实际操作符: $operator")
}

private fun Map<String, List<String>>.hasValue(field: CrudQueryField): Boolean = when (field.operator) {
    CrudQueryOperator.EQ,
    CrudQueryOperator.NE,
    CrudQueryOperator.GT,
    CrudQueryOperator.GE,
    CrudQueryOperator.LT,
    CrudQueryOperator.LE,
    CrudQueryOperator.IS_NULL,
    CrudQueryOperator.IS_NOT_NULL,
    CrudQueryOperator.LIKE,
    CrudQueryOperator.STARTS_WITH,
    CrudQueryOperator.ENDS_WITH,
    CrudQueryOperator.KEYWORD,
    CrudQueryOperator.IN,
    CrudQueryOperator.NOT_IN -> values(field.parameterName).isNotEmpty()
    CrudQueryOperator.BETWEEN ->
        values(field.parameterName).isNotEmpty() && field.endParameterName?.let(::values).orEmpty().isNotEmpty()
    CrudQueryOperator.TIME_RANGE -> rangeValues(field.parameterName).any { value -> !value.isNullOrBlank() }
    CrudQueryOperator.STATE_SWITCH -> values(field.parameterName).isNotEmpty()
}

private fun <E : Any> KNonNullTable<E>.buildFixedComparison(
    resolved: ResolvedQueryProperty,
    operator: CrudQueryOperator,
    expression: String,
): KNonNullExpression<Boolean> = when (operator) {
    CrudQueryOperator.EQ -> resolved.expression<Any>(this) eq expression.convertTo(resolved.valueProp)
    CrudQueryOperator.NE -> resolved.expression<Any>(this) ne expression.convertTo(resolved.valueProp)
    CrudQueryOperator.GT -> resolved.expression<Comparable<Any>>(this) gt expression.convertComparable(resolved.valueProp)
    CrudQueryOperator.GE -> resolved.expression<Comparable<Any>>(this) ge expression.convertComparable(resolved.valueProp)
    CrudQueryOperator.LT -> resolved.expression<Comparable<Any>>(this) lt expression.convertComparable(resolved.valueProp)
    CrudQueryOperator.LE -> resolved.expression<Comparable<Any>>(this) le expression.convertComparable(resolved.valueProp)
    CrudQueryOperator.IS_NULL -> resolved.expression<Any>(this).isNull()
    CrudQueryOperator.IS_NOT_NULL -> resolved.expression<Any>(this).isNotNull()
    else -> throw IllegalArgumentException("状态开关不支持比较操作符: $operator")
}

private fun Map<String, List<String>>.values(name: String): List<String> =
    (get(name) ?: get("$name[]"))
        .orEmpty()
        .flatMap { value -> value.split(',') }
        .map(String::trim)
        .filter(String::isNotEmpty)

private fun Map<String, List<String>>.rangeValues(name: String): List<String?> {
    val values = values(name)
    if (values.isNotEmpty()) {
        return values
    }
    return listOf(get("$name[0]")?.firstOrNull(), get("$name[1]")?.firstOrNull())
}

@Suppress("UNCHECKED_CAST")
private fun <E : Any> KNonNullTable<E>.buildRangePredicate(
    resolved: ResolvedQueryProperty,
    rawValues: List<String?>,
): KNonNullExpression<Boolean>? {
    val prop = resolved.valueProp
    val start = rawValues.getOrNull(0)?.trim()?.takeIf(String::isNotEmpty)?.convertTo(prop) as? Comparable<Any>
    val end = rawValues.getOrNull(1)?.trim()?.takeIf(String::isNotEmpty)?.convertTo(prop) as? Comparable<Any>
    val expression = resolved.expression<Comparable<Any>>(this)
    return and(start?.let(expression::ge), end?.let(expression::le))
}

private fun String.convertTo(prop: ImmutableProp): Any {
    val targetType = prop.returnClass.toWrapperType()
    return runCatching {
        when (targetType) {
            String::class.java -> this
            Long::class.javaObjectType -> toLong()
            Int::class.javaObjectType -> toInt()
            Short::class.javaObjectType -> toShort()
            Byte::class.javaObjectType -> toByte()
            Double::class.javaObjectType -> toDouble()
            Float::class.javaObjectType -> toFloat()
            Boolean::class.javaObjectType -> toBooleanStrict()
            BigDecimal::class.java -> toBigDecimal()
            BigInteger::class.java -> toBigInteger()
            LocalDate::class.java -> LocalDate.parse(this)
            LocalDateTime::class.java -> parseLocalDateTime()
            OffsetDateTime::class.java -> OffsetDateTime.parse(this)
            Instant::class.java -> Instant.parse(this)
            UUID::class.java -> UUID.fromString(this)
            else -> if (targetType.isEnum) {
                targetType.parseEnumValue(this)
            } else {
                throw IllegalArgumentException("不支持的类型 ${targetType.name}")
            }
        }
    }.getOrElse { throw ValidationException("请求参数 ${prop.name} 格式错误") }
}

private fun Class<*>.parseEnumValue(rawValue: String): Any {
    enumConstants.firstOrNull { constant -> (constant as Enum<*>).name == rawValue }
        ?.let { return it }
    val jsonValueMethod = methods.singleOrNull { method ->
        method.parameterCount == 0 && method.isAnnotationPresent(JsonValue::class.java)
    }
    if (jsonValueMethod != null) {
        enumConstants.firstOrNull { constant -> jsonValueMethod.invoke(constant)?.toString() == rawValue }
            ?.let { return it }
    }
    throw IllegalArgumentException("枚举值无效: $rawValue")
}

@Suppress("UNCHECKED_CAST")
private fun String.convertComparable(prop: ImmutableProp): Comparable<Any> =
    convertTo(prop) as? Comparable<Any>
        ?: throw ValidationException("请求参数 ${prop.name} 不支持大小比较")

private fun String.parseLocalDateTime(): LocalDateTime = runCatching { LocalDateTime.parse(this) }
    .recoverCatching { LocalDateTime.parse(this, LEGACY_DATE_TIME_FORMATTER) }
    .getOrThrow()

private fun Class<*>.toWrapperType(): Class<*> = when (this) {
    Long::class.javaPrimitiveType -> Long::class.javaObjectType
    Int::class.javaPrimitiveType -> Int::class.javaObjectType
    Short::class.javaPrimitiveType -> Short::class.javaObjectType
    Byte::class.javaPrimitiveType -> Byte::class.javaObjectType
    Double::class.javaPrimitiveType -> Double::class.javaObjectType
    Float::class.javaPrimitiveType -> Float::class.javaObjectType
    Boolean::class.javaPrimitiveType -> Boolean::class.javaObjectType
    else -> this
}

private val LEGACY_DATE_TIME_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
