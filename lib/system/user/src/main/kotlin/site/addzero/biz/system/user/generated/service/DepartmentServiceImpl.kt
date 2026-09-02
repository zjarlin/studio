package site.addzero.biz.system.user.generated.service

import site.addzero.biz.system.user.*

import site.addzero.util.str.optionalTrim

import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.DepartmentChangeParentCommand
import site.addzero.biz.system.user.generated.dto.DepartmentMoveCommand
import site.addzero.biz.system.user.generated.service.DepartmentService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction

@Single
class DepartmentServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
) : DepartmentService {
    override suspend fun findTree(keyword: String?): List<SystemDept> {
        val departments = findAll()
        return buildDepartmentTree(departments, keyword.optionalTrim())
    }

    override suspend fun findBreadcrumb(nodeId: Long): List<SystemDept> =
        buildDepartmentBreadcrumb(findAll(), nodeId)

    override suspend fun changeParent(command: DepartmentChangeParentCommand): Boolean =
        transaction {
            val departments = findAllBlocking()
            validateDepartmentParentChange(departments, command.nodeId, command.parentId)
            val entity = departmentParentDraft(command.nodeId, command.parentId)
            sqlClient.save(entity) {
                setMode(SaveMode.UPDATE_ONLY)
            }
            true
        }

    override suspend fun move(command: DepartmentMoveCommand): Boolean =
        transaction {
            if (command.dropType !in VALID_DROP_TYPES) {
                throw ValidationException("请求参数 dropType 只能是 before、after 或 inner")
            }
            val departments = findAllBlocking()
            val source = departments.firstOrNull { department -> department.id == command.sourceId }
                ?: throw ValidationException("树节点不存在: ${command.sourceId}")
            val target = departments.firstOrNull { department -> department.id == command.targetId }
                ?: throw ValidationException("树节点不存在: ${command.targetId}")
            if (command.dropType == "inner") {
                validateDepartmentParentChange(departments, source.id, target.id)
                val entity = departmentParentDraft(source.id, target.id)
                sqlClient.save(entity) {
                    setMode(SaveMode.UPDATE_ONLY)
                }
                return@transaction true
            }
            if (source.parent?.id != target.parent?.id) {
                throw ValidationException("拖拽排序仅支持同级节点")
            }
            reorderSiblings(departments, source, target, command.dropType)
            true
        }

    private suspend fun findAll(): List<SystemDept> = withContext(Dispatchers.IO) {
        findAllBlocking()
    }

    private fun findAllBlocking(): List<SystemDept> = sqlClient.createQuery(SystemDept::class) {
        callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
        orderBy(table.sort.asc(), table.id.asc())
        select(table.fetch(DEPARTMENT_TREE_FETCHER))
    }.execute()

    private fun reorderSiblings(
        departments: List<SystemDept>,
        source: SystemDept,
        target: SystemDept,
        dropType: String,
    ) {
        val siblings = departments
            .filter { department -> department.parent?.id == target.parent?.id && department.id != source.id }
            .toMutableList()
        var targetIndex = siblings.indexOfFirst { department -> department.id == target.id }
        if (targetIndex < 0) {
            throw ValidationException("目标节点不在当前层级")
        }
        if (dropType == "after") {
            targetIndex += 1
        }
        siblings.add(targetIndex, source)
        val updates = siblings.mapIndexed { index, department ->
            SystemDept {
                id = department.id
                sort = index + 1
            }
        }
        sqlClient.saveEntities(updates) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }
}

private fun validateDepartmentParentChange(
    departments: List<SystemDept>,
    nodeId: Long,
    parentId: Long?,
) {
    val byId = departments.associateBy(SystemDept::id)
    if (nodeId !in byId) {
        throw ValidationException("树节点不存在: $nodeId")
    }
    if (parentId == null || parentId == 0L) {
        return
    }
    if (nodeId == parentId) {
        throw ValidationException("不能设置自己为父节点")
    }
    var current = byId[parentId] ?: throw ValidationException("树节点不存在: $parentId")
    val visited = hashSetOf<Long>()
    while (visited.add(current.id)) {
        if (current.id == nodeId) {
            throw ValidationException("不能设置自己的子节点为父节点")
        }
        current = current.parent?.id?.let(byId::get) ?: break
    }
}

private fun departmentParentDraft(nodeId: Long, parentId: Long?): SystemDept = SystemDept {
    id = nodeId
    parent = parentId?.takeIf { id -> id != 0L }?.let { id ->
        SystemDept { this.id = id }
    }
}

private val DEPARTMENT_TREE_FETCHER: Fetcher<SystemDept> = FetcherImpl<SystemDept>(SystemDept::class.java)
    .allScalarFields()
    .add("parent")
    .add("leafFlag")
private val VALID_DROP_TYPES = setOf("before", "after", "inner")
