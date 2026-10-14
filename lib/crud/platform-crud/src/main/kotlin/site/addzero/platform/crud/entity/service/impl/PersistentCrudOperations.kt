package site.addzero.platform.crud.entity.service.impl

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.DraftObjects
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.KNonNullExpression
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.ast.table.KNonNullTable
import org.babyfish.jimmer.runtime.Internal
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.entity.assist.KeyUniqueValidator
import site.addzero.platform.crud.entity.assist.buildCondition
import site.addzero.platform.crud.entity.assist.buildParameterCondition
import site.addzero.platform.crud.metadata.assist.buildResponseFetcher
import site.addzero.platform.crud.metadata.assist.idValue
import site.addzero.platform.crud.metadata.assist.resolveProjectScopeProp
import site.addzero.platform.crud.metadata.assist.supportsTenantScope
import site.addzero.platform.crud.metadata.assist.writeContextProperty
import site.addzero.platform.crud.entity.enums.CrudOrderDirection
import site.addzero.platform.crud.entity.model.CrudOrder
import site.addzero.platform.crud.entity.model.CrudQueryField
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.crud.entity.service.CrudOperations
import site.addzero.platform.crud.tree.model.CrudTreeBreadcrumb
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.crud.tree.model.CrudTreeSpec
import site.addzero.platform.crud.tree.service.impl.PersistentCrudTreeOperations
import site.addzero.platform.persistence.Transaction
import kotlin.reflect.KClass

class PersistentCrudOperations<E : Any>(
    private val entityClass: KClass<E>,
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
    private val queryFields: List<CrudQueryField> = emptyList(),
    defaultOrders: List<CrudOrder> = emptyList(),
    fetchPaths: List<String> = emptyList(),
    excludePaths: List<String> = emptyList(),
    treeSpec: CrudTreeSpec? = null,
    private val mutationSpi: CrudMutationSpi<E>? = null,
    private val dispatcher: CoroutineDispatcher = Dispatchers.IO,
) : CrudOperations<E> {
    private val immutableType = ImmutableType.get(entityClass.java)
    private val idProp = immutableType.idProp
    private val tenantIdProp = immutableType.props["tenantId"]?.takeIf(ImmutableProp::supportsTenantScope)
    // 项目隔离与租户隔离同级：实体声明项目维度（标量 projectId 或 project 关联）时才参与收窄。
    private val projectProp = immutableType.resolveProjectScopeProp()
    private val responseFetcher: Fetcher<E> = buildResponseFetcher(entityClass, fetchPaths, excludePaths)
    private val keyUniqueValidator = KeyUniqueValidator(entityClass, sqlClient)
    private val resolvedDefaultOrders = defaultOrders.map { order ->
        val property = requireNotNull(immutableType.props[order.propertyName]) {
            "默认排序字段不存在: ${entityClass.qualifiedName}.${order.propertyName}"
        }
        require(!property.isAssociation(TargetLevel.PERSISTENT)) {
            "默认排序字段必须是持久化标量字段: ${entityClass.qualifiedName}.${order.propertyName}"
        }
        property to order.direction
    }
    private val treeOperations = treeSpec?.let { spec ->
        PersistentCrudTreeOperations(
            entityClass = entityClass,
            sqlClient = sqlClient,
            transaction = transaction,
            callContextProvider = callContextProvider,
            spec = spec,
            responseFetcher = responseFetcher,
            tenantIdProp = tenantIdProp,
            dispatcher = dispatcher,
        )
    }

    override suspend fun create(entity: E): E = transaction {
        val contextualEntity = entity.withWriteContext(includeCreator = true)
        val preparedEntity = mutationSpi?.prepareCreate(contextualEntity) ?: contextualEntity
        keyUniqueValidator.validate(preparedEntity)
        mutationSpi?.beforeCreate(preparedEntity)
        val saved = sqlClient.save(preparedEntity) {
            setMode(SaveMode.INSERT_ONLY)
        }.modifiedEntity
        mutationSpi?.afterCreate(saved)
        saved
    }

    override suspend fun upsert(entity: E): E = transaction {
        requireWriteAccess(entity)
        val contextualEntity = entity.withWriteContext(includeCreator = false)
        val preparedEntity = mutationSpi?.prepareUpsert(contextualEntity) ?: contextualEntity
        keyUniqueValidator.validate(preparedEntity)
        mutationSpi?.beforeUpsert(preparedEntity)
        val saved = sqlClient.save(preparedEntity) {
            setMode(SaveMode.NON_IDEMPOTENT_UPSERT)
        }.modifiedEntity
        mutationSpi?.afterUpsert(saved)
        saved
    }

    override suspend fun update(entity: E): Int = transaction {
        requireWriteAccess(entity)
        val contextualEntity = entity.withWriteContext(includeCreator = false)
        val preparedEntity = mutationSpi?.prepareUpdate(contextualEntity) ?: contextualEntity
        keyUniqueValidator.validate(preparedEntity)
        mutationSpi?.beforeUpdate(preparedEntity)
        val result = sqlClient.save(preparedEntity) {
            setMode(SaveMode.UPDATE_ONLY)
        }
        mutationSpi?.afterUpdate(result.modifiedEntity)
        result.totalAffectedRowCount
    }

    override suspend fun delete(id: Long): Boolean = transaction {
        val visibleIds = findVisibleIds(listOf(id))
        if (visibleIds.isEmpty()) {
            return@transaction false
        }
        mutationSpi?.beforeDelete(visibleIds)
        val deleted = sqlClient.deleteByIds(entityClass, visibleIds).totalAffectedRowCount > 0
        mutationSpi?.afterDelete(visibleIds)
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
        mutationSpi?.beforeDelete(visibleIds)
        val deleted = sqlClient.deleteByIds(entityClass, visibleIds).totalAffectedRowCount > 0
        mutationSpi?.afterDelete(visibleIds)
        deleted
    }

    override suspend fun findById(id: Long): E? = withContext(dispatcher) {
        sqlClient.createQuery(entityClass) {
            where(table.get<Any>(idProp) eq id)
            where(table.tenantCondition())
            where(table.projectCondition())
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
            where(table.projectCondition())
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
            where(table.projectCondition())
            select(table.fetch(responseFetcher))
        }.execute()
    }

    override suspend fun listByCondition(condition: E?): List<E> = withContext(dispatcher) {
        sqlClient.createQuery(entityClass) {
            where(condition?.let { entity -> table.buildCondition(immutableType, entity) })
            where(table.tenantCondition())
            where(table.projectCondition())
            orderBy(table.get<Any>(idProp).desc())
            select(table.fetch(responseFetcher))
        }.execute()
    }

    override suspend fun tree(keyword: String?): List<E> = requireTreeOperations().tree(keyword)

    override suspend fun breadcrumb(nodeId: Long): CrudTreeBreadcrumb<E> = requireTreeOperations().breadcrumb(nodeId)

    override suspend fun move(command: CrudTreeMoveCommand): Boolean = requireTreeOperations().move(command)

    override suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean =
        requireTreeOperations().changeParent(command)

    internal suspend fun importRows(rows: List<E>, updateSupport: Boolean): Int = transaction {
        var affectedRowCount = 0
        for (row in rows) {
            val contextualEntity = row.withWriteContext(includeCreator = !updateSupport)
            val preparedEntity = if (updateSupport) {
                mutationSpi?.prepareUpsert(contextualEntity) ?: contextualEntity
            } else {
                mutationSpi?.prepareCreate(contextualEntity) ?: contextualEntity
            }
            if (updateSupport) {
                mutationSpi?.beforeUpsert(preparedEntity)
            } else {
                keyUniqueValidator.validate(preparedEntity)
                mutationSpi?.beforeCreate(preparedEntity)
            }
            val saveResult = sqlClient.save(preparedEntity) {
                setMode(if (updateSupport) SaveMode.UPSERT else SaveMode.INSERT_ONLY)
            }
            if (updateSupport) {
                mutationSpi?.afterUpsert(saveResult.modifiedEntity)
            } else {
                mutationSpi?.afterCreate(saveResult.modifiedEntity)
            }
            affectedRowCount += saveResult.totalAffectedRowCount
        }
        affectedRowCount
    }

    private fun requireTreeOperations(): PersistentCrudTreeOperations<E> =
        requireNotNull(treeOperations) { "当前实体未配置树形元数据: ${entityClass.qualifiedName}" }

    private fun requireWriteAccess(entity: E) {
        val context = callContextProvider.current
        val guarded = (tenantIdProp != null && context.visitTenantId != null) ||
            (projectProp != null && context.visitProjectId != null)
        if (!guarded || !ImmutableObjects.isLoaded(entity, idProp)) {
            return
        }
        val id = (ImmutableObjects.get(entity, idProp) as? Number)?.toLong() ?: return
        val exists = findIds(listOf(id), scoped = false).isNotEmpty()
        val visible = findVisibleIds(listOf(id)).isNotEmpty()
        if (exists && !visible) {
            throw AuthorizationException("您无权操作其他租户或项目的数据")
        }
    }

    private fun findVisibleIds(ids: List<Long>): List<Long> = findIds(ids, scoped = true)

    private fun findIds(ids: List<Long>, scoped: Boolean): List<Long> {
        if (ids.isEmpty()) {
            return emptyList()
        }
        val entities = sqlClient.createQuery(entityClass) {
            where(table.get<Long>(idProp) valueIn ids)
            if (scoped) {
                where(table.tenantCondition())
                where(table.projectCondition())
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
            context.visitProjectId?.let { projectId -> projectProp?.let { property -> put(property, projectId) } }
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

    /** 当前业务项目统一收窄读取范围；未指定项目或实体无项目维度时不做处理。 */
    private fun KNonNullTable<E>.projectCondition(): KNonNullExpression<Boolean>? {
        val projectId = callContextProvider.current.visitProjectId ?: return null
        val property = projectProp ?: return null
        return if (property.isReference(TargetLevel.ENTITY)) {
            getAssociatedId<Long>(property) eq projectId
        } else {
            get<Long>(property) eq projectId
        }
    }
}
