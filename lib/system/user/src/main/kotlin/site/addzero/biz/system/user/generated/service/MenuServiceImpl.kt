package site.addzero.biz.system.user.generated.service

import site.addzero.biz.system.user.*

import site.addzero.util.str.optionalTrim
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.MenuChangeParentCommand
import site.addzero.biz.system.user.generated.dto.MenuMoveCommand
import site.addzero.biz.system.user.generated.dto.MenuQuery
import site.addzero.biz.system.user.generated.service.MenuService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction

@Single
class MenuServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val overrides: site.addzero.biz.system.user.menu.MenuOverrides,
) : MenuService {
    override suspend fun findList(query: MenuQuery): List<SystemMenu> = withContext(Dispatchers.IO) {
        query.status?.validateStatus()
        sqlClient.createQuery(SystemMenu::class) {
            query.name.optionalTrim()?.let { value -> where(table.name ilike value) }
            query.status?.let { value -> where(table.status eq value) }
            orderBy(table.sort.asc(), table.id.asc())
            select(table.fetch(MENU_TREE_FETCHER))
        }.execute()
    }

    override suspend fun findSimpleList(): List<SystemMenu> = withContext(Dispatchers.IO) {
        val menus = findAllBlocking()
        val enabledIds = enabledMenuIds(menus)
        if (enabledIds.isEmpty()) {
            return@withContext emptyList()
        }
        sqlClient.createQuery(SystemMenu::class) {
            where(table.id valueIn enabledIds)
            orderBy(table.sort.asc(), table.id.asc())
            select(table.fetch(SIMPLE_MENU_FETCHER))
        }.execute()
    }

    override suspend fun findTree(keyword: String?): List<SystemMenu> =
        buildMenuTree(findAll(), keyword.optionalTrim())

    override suspend fun findBreadcrumb(nodeId: Long): List<SystemMenu> =
        buildMenuBreadcrumb(findAll(), nodeId)

    override suspend fun changeParent(command: MenuChangeParentCommand): Boolean =
        transaction {
            val menus = findAllBlocking()
            validateMenuParentChange(menus, command.nodeId, command.parentId)
            val update = menuParentDraft(command.nodeId, command.parentId)
            sqlClient.save(update) {
                setMode(SaveMode.UPDATE_ONLY)
            }
            overrides.record(update)
            true
        }

    override suspend fun move(command: MenuMoveCommand): Boolean = transaction {
        if (command.dropType !in VALID_DROP_TYPES) {
            throw ValidationException("请求参数 dropType 只能是 before、after 或 inner")
        }
        val menus = findAllBlocking()
        val source = menus.firstOrNull { menu -> menu.id == command.sourceId }
            ?: throw ValidationException("树节点不存在: ${command.sourceId}")
        val target = menus.firstOrNull { menu -> menu.id == command.targetId }
            ?: throw ValidationException("树节点不存在: ${command.targetId}")
        if (command.dropType == "inner") {
            validateMenuParentChange(menus, source.id, target.id)
            val update = menuParentDraft(source.id, target.id)
            sqlClient.save(update) {
                setMode(SaveMode.UPDATE_ONLY)
            }
            overrides.record(update)
            return@transaction true
        }
        if (source.parent?.id != target.parent?.id) {
            throw ValidationException("拖拽排序仅支持同级节点")
        }
        reorderSiblings(menus, source, target, command.dropType)
        true
    }

    private suspend fun findAll(): List<SystemMenu> = withContext(Dispatchers.IO) {
        findAllBlocking()
    }

    private fun findAllBlocking(): List<SystemMenu> = sqlClient.createQuery(SystemMenu::class) {
        orderBy(table.sort.asc(), table.id.asc())
        select(table.fetch(MENU_TREE_FETCHER))
    }.execute()

    private fun reorderSiblings(
        menus: List<SystemMenu>,
        source: SystemMenu,
        target: SystemMenu,
        dropType: String,
    ) {
        val siblings = menus
            .filter { menu -> menu.parent?.id == target.parent?.id && menu.id != source.id }
            .toMutableList()
        var targetIndex = siblings.indexOfFirst { menu -> menu.id == target.id }
        if (targetIndex < 0) {
            throw ValidationException("目标节点不在当前层级")
        }
        if (dropType == "after") {
            targetIndex += 1
        }
        siblings.add(targetIndex, source)
        val updates = siblings.mapIndexed { index, menu ->
            SystemMenu {
                id = menu.id
                sort = index + 1
            }
        }
        sqlClient.saveEntities(updates) {
            setMode(SaveMode.UPDATE_ONLY)
        }
        updates.forEach(overrides::record)
    }
}

private fun validateMenuParentChange(menus: List<SystemMenu>, nodeId: Long, parentId: Long?) {
    val byId = menus.associateBy(SystemMenu::id)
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

private fun menuParentDraft(nodeId: Long, parentId: Long?): SystemMenu = SystemMenu {
    id = nodeId
    parent = parentId?.takeIf { id -> id != 0L }?.let { id ->
        SystemMenu { this.id = id }
    }
}

private fun Int.validateStatus() {
    if (this !in VALID_STATUSES) {
        throw ValidationException("状态只能是 0 或 1")
    }
}


private val VALID_STATUSES = setOf(0, 1)
private val VALID_DROP_TYPES = setOf("before", "after", "inner")
private val MENU_TREE_FETCHER: Fetcher<SystemMenu> = FetcherImpl<SystemMenu>(SystemMenu::class.java)
    .allScalarFields()
    .add("parent")
private val SIMPLE_MENU_FETCHER = newFetcher(SystemMenu::class).by {
    name()
    parent()
}
