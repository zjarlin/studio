package site.addzero.platform.crud.tree.service.impl

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.Draft
import org.babyfish.jimmer.DraftObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import org.babyfish.jimmer.runtime.Internal
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.KNonNullExpression
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.table.KNonNullTable
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.crud.metadata.assist.compareNullableNumbers
import site.addzero.platform.crud.metadata.assist.idValue
import site.addzero.platform.crud.metadata.assist.loadedAssociationId
import site.addzero.platform.crud.metadata.assist.loadedNumber
import site.addzero.platform.crud.metadata.assist.loadedValue
import site.addzero.platform.crud.metadata.assist.resolvePropertyOrIdAlias
import site.addzero.platform.crud.metadata.assist.toPropertyNumber
import site.addzero.platform.crud.tree.assist.buildCrudTree
import site.addzero.platform.crud.tree.model.CrudTreeBreadcrumb
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.crud.tree.model.CrudTreeSpec
import site.addzero.platform.persistence.Transaction
import kotlin.reflect.KClass

internal class PersistentCrudTreeOperations<E : Any>(
    private val entityClass: KClass<E>,
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
    private val spec: CrudTreeSpec,
    private val responseFetcher: Fetcher<E>,
    private val tenantIdProp: ImmutableProp?,
    private val dispatcher: CoroutineDispatcher,
) {
    private val immutableType = ImmutableType.get(entityClass.java)
    private val idProp = immutableType.idProp

    suspend fun tree(keyword: String?): List<E> = withContext(dispatcher) {
        buildCrudTree(findTreeRows(), entityClass, spec, keyword)
    }

    suspend fun breadcrumb(nodeId: Long): CrudTreeBreadcrumb<E> = withContext(dispatcher) {
        val rows = findTreeRows()
        val nodes = rows.findAncestorPath(nodeId)
        val nameProp = immutableType.props[spec.keywordProperty]
        CrudTreeBreadcrumb(
            nodeId = nodeId,
            nodes = nodes,
            breadcrumbText = nodes.joinToString(" / ") { node ->
                node.loadedValue(nameProp)?.toString().orEmpty()
            },
        )
    }

    suspend fun move(command: CrudTreeMoveCommand): Boolean = transaction {
        val rows = findTreeRows()
        val source = rows.findNode(command.sourceId)
            ?: throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：${command.sourceId}")
        val target = rows.findNode(command.targetId)
            ?: throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：${command.targetId}")
        if (command.sourceId == command.targetId) {
            throw BusinessException(TREE_SELF_PARENT, "不能设置自己为父节点")
        }
        if (command.dropType == TREE_DROP_INNER) {
            changeParent(command.sourceId, command.targetId, rows)
            return@transaction true
        }
        val sourceParentId = source.treeParentId()
        val targetParentId = target.treeParentId()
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
        )
        true
    }

    suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean = transaction {
        changeParent(command.nodeId, command.parentId, findTreeRows())
        true
    }

    private fun findTreeRows(): List<E> = sqlClient.createQuery(entityClass) {
        where(table.tenantCondition())
        select(table.fetch(responseFetcher))
    }.execute()

    private fun List<E>.findNode(id: Long): E? = firstOrNull { row -> row.loadedNumber(idProp) == id }

    private fun List<E>.findAncestorPath(nodeId: Long): List<E> {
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
            val parentId = current.treeParentId()?.takeUnless { id -> id == ROOT_TREE_NODE_ID }
            current = parentId?.let(byId::get)
        }
        return path.asReversed()
    }

    private fun changeParent(nodeId: Long, parentId: Long?, rows: List<E>) {
        rows.findNode(nodeId)
            ?: throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：$nodeId")
        val normalizedParentId = parentId?.takeUnless { id -> id == ROOT_TREE_NODE_ID }
        if (normalizedParentId == nodeId) {
            throw BusinessException(TREE_SELF_PARENT, "不能设置自己为父节点")
        }
        if (normalizedParentId != null && rows.findNode(normalizedParentId) == null) {
            throw BusinessException(TREE_NODE_NOT_FOUND, "树节点不存在：$normalizedParentId")
        }
        if (normalizedParentId != null && rows.isDescendant(nodeId, normalizedParentId)) {
            throw BusinessException(TREE_DESCENDANT_PARENT, "不能设置自己的子节点为父节点")
        }
        sqlClient.save(buildParentChangeDraft(nodeId, normalizedParentId)) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }

    private fun List<E>.isDescendant(nodeId: Long, targetId: Long): Boolean {
        val byId = associateBy { row -> row.loadedNumber(idProp) }
        val visited = hashSetOf<Long>()
        var currentId: Long? = targetId
        while (currentId != null && currentId != ROOT_TREE_NODE_ID && visited.add(currentId)) {
            if (currentId == nodeId) {
                return true
            }
            currentId = byId[currentId]?.treeParentId()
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
    ) {
        val sortProp = spec.sortProperty?.let(immutableType.props::get) ?: return
        val siblings = rows
            .filter { row -> row.treeParentId() == parentId && row.loadedNumber(idProp) != sourceId }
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
    private fun buildParentChangeDraft(nodeId: Long, parentId: Long?): E =
        Internal.produce(immutableType, null) { draft ->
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
    private fun buildSortDraft(id: Long, sort: Int, sortProp: ImmutableProp): E =
        Internal.produce(immutableType, null) { draft ->
            DraftObjects.set(draft, idProp, id)
            DraftObjects.set(draft, sortProp, sort.toPropertyNumber(sortProp))
            setUpdater(draft as Draft)
        } as E

    private fun setUpdater(draft: Draft) {
        val updater = callContextProvider.current.userId ?: return
        val updaterProperty = immutableType.props["updaterId"] ?: immutableType.props["updater"] ?: return
        DraftObjects.set(draft, updaterProperty, updaterProperty.idValue(updater))
    }

    private fun E.treeParentId(): Long? =
        loadedAssociationId(immutableType.resolvePropertyOrIdAlias(spec.parentIdProperty))

    private fun KNonNullTable<E>.tenantCondition(): KNonNullExpression<Boolean>? {
        val tenantId = callContextProvider.current.visitTenantId ?: return null
        val property = tenantIdProp ?: return null
        return get<Long>(property) eq tenantId
    }
}

private const val ROOT_TREE_NODE_ID = 0L
private const val TREE_DROP_AFTER = "after"
private const val TREE_DROP_INNER = "inner"
private const val TREE_NODE_NOT_FOUND = 1_052_004_000
private const val TREE_SELF_PARENT = 1_052_004_003
private const val TREE_DESCENDANT_PARENT = 1_052_004_005
private const val TREE_NOT_SAME_LEVEL = 1_052_004_006
