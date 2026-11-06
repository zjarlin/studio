package site.addzero.biz.system.user.menu

import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.entity.SystemMenu
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseLock
import site.addzero.platform.persistence.Transaction
import tools.jackson.core.type.TypeReference
import tools.jackson.databind.ObjectMapper

interface MenuCatalogOperations {
    suspend fun synchronize(catalog: MenuCatalog): Int
    suspend fun hasDefaults(menuId: Long): Boolean
    suspend fun reset(menuId: Long): Boolean
}

/** 将声明物化到原菜单表；人工覆盖独立持久化，不自动创建角色授权。 */
@Single
class MenuCatalogService(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val lock: DatabaseLock,
    private val mapper: ObjectMapper,
) : MenuCatalogOperations {
    override suspend fun synchronize(catalog: MenuCatalog): Int {
        try {
            validateCatalog(catalog)
            val result = lock.tryExecute("system-menu-catalog") {
                transaction { connection ->
                    synchronizeBlocking(catalog, connection.metaData.supportsSelectForUpdate())
                }
            }
            return result ?: throw ValidationException("菜单目录正在同步，请重试")
        } catch (cause: IllegalArgumentException) {
            throw ValidationException(cause.message ?: "菜单目录无效")
        }
    }

    private fun synchronizeBlocking(catalog: MenuCatalog, lockRows: Boolean): Int {
        val menuQuery = sqlClient.createQuery(SystemMenu::class) {
            select(table.fetch(MENU_FETCHER))
        }
        // 支持行锁的数据库在读取时锁住菜单，防止同步覆盖并发的人工编辑；SQLite 写冲突由事务回滚。
        val existing = (if (lockRows) menuQuery.forUpdate() else menuQuery).execute().associateBy(SystemMenu::id)
        val states = sqlClient.createQuery(MenuMetadata::class) {
            where(table.application eq catalog.application)
            select(table.fetch(METADATA_FETCHER))
        }.execute().associateBy(MenuMetadata::id)
        val identities = catalog.menus.associate { declaration ->
            val identity = "${catalog.application}:${declaration.metaId}"
            val state = states[identity]
            val legacy = existing.values.filter { menu -> matchesLegacy(declaration, menu) }
            require(state != null || legacy.size <= 1) { "菜单声明匹配到多个旧菜单：${declaration.metaId}" }
            val menuId = state?.menuId ?: legacy.singleOrNull()?.id ?: stableMenuId(identity)
            require(state != null || legacy.isNotEmpty() || menuId !in existing) { "菜单 ID 冲突：$identity" }
            declaration.metaId to menuId
        }
        require(identities.values.distinct().size == identities.size) { "多个菜单声明映射到同一菜单" }
        val present = hashSetOf<String>()
        catalog.menus.sortedBy(MenuDeclaration::type).forEach { declaration ->
            val identity = "${catalog.application}:${declaration.metaId}"
            present.add(identity)
            val menuId = identities.getValue(declaration.metaId)
            val parentId = declaration.parentMetaId?.let(identities::getValue) ?: 0L
            val defaults = declaration.values(parentId)
            val state = states[identity]
            val current = existing[menuId]?.values()
            val overrides = when {
                state != null && current != null -> captureOverrides(decode(state.overrides), decode(state.applied), current)
                state != null -> decode(state.overrides) + mapOf("status" to "0", "visible" to "false")
                current != null -> current.filter { (key, value) -> defaults[key] != value }
                else -> emptyMap()
            }
            val effective = defaults + overrides + mapOf("component" to declaration.component, "componentName" to declaration.componentName)
            val unchanged = state != null && state.active && current == effective &&
                decode(state.defaults) == defaults && decode(state.overrides) == overrides
            if (!unchanged) {
                persist(identity, catalog.application, menuId, defaults, overrides, effective, true)
            }
        }
        val removed = states.values.filter { it.id !in present && it.active }
        val removedIds = removed.map { it.menuId }.toSet()
        removed.forEach { state ->
            val current = existing[state.menuId]?.values() ?: decode(state.applied)
            val overrides = captureOverrides(decode(state.overrides), decode(state.applied), current)
            // 过渡期目录可能还被未声明的旧菜单使用；不能因一个包卸载而隐藏其他包的页面。
            val hasRemainingChildren = current["type"] == "1" && existing.values.any { menu ->
                menu.parent?.id == state.menuId && menu.id !in removedIds && menu.status == 1
            }
            val effective = if (hasRemainingChildren) current else current + mapOf("status" to "0", "visible" to "false")
            persist(state.id, state.application, state.menuId, decode(state.defaults), overrides, effective, false)
        }
        return present.size
    }

    override suspend fun hasDefaults(menuId: Long): Boolean = transaction {
        sqlClient.createQuery(MenuMetadata::class) {
            where(table.menuId eq menuId)
            select(table.id)
        }.execute().isNotEmpty()
    }

    override suspend fun reset(menuId: Long): Boolean = lock.tryExecute("system-menu-catalog") {
        transaction {
            val states = sqlClient.createQuery(MenuMetadata::class) {
                where(table.menuId eq menuId)
                select(table.fetch(METADATA_FETCHER))
            }.execute()
            val state = states.singleOrNull() ?: return@transaction false
            val defaults = decode(state.defaults)
            val effective = if (state.active) defaults else defaults + mapOf("status" to "0", "visible" to "false")
            persist(state.id, state.application, menuId, defaults, emptyMap(), effective, state.active)
            true
        }
    } ?: throw ValidationException("菜单目录正在同步，请重试")

    private fun persist(
        identity: String, application: String, menuId: Long,
        defaults: Map<String, String>, overrides: Map<String, String>, effective: Map<String, String>, active: Boolean,
    ) {
        val menu = menuDraft(menuId, effective)
        sqlClient.save(menu)
        val state = MenuMetadata {
            id = identity
            this.application = application
            this.menuId = menuId
            this.defaults = mapper.writeValueAsString(defaults)
            this.overrides = mapper.writeValueAsString(overrides)
            applied = mapper.writeValueAsString(effective)
            this.active = active
        }
        sqlClient.save(state)
    }

    private fun decode(value: String): Map<String, String> = mapper.readValue(value, STRING_MAP)
}

private fun matchesLegacy(declaration: MenuDeclaration, menu: SystemMenu): Boolean = when (declaration.type) {
    1 -> menu.type == 1 && menu.path?.trim('/') == declaration.path.trim('/') && menu.parent?.id in setOf(null, 0L)
    else -> menu.type == 2 && menu.component?.substringBefore('?')?.removeSuffix(".vue")?.trimStart('/')?.removePrefix("views/") == declaration.component
}

private val STRING_MAP = object : TypeReference<Map<String, String>>() {}
private val MENU_FETCHER = FetcherImpl(SystemMenu::class.java).allScalarFields().add("parent")
private val METADATA_FETCHER = FetcherImpl(MenuMetadata::class.java).allScalarFields()
