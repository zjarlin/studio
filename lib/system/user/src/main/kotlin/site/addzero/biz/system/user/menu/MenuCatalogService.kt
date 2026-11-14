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
import java.sql.Connection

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
                    synchronizeBlocking(catalog, connection, connection.metaData.supportsSelectForUpdate())
                }
            }
            return result ?: throw ValidationException("菜单目录正在同步，请重试")
        } catch (cause: IllegalArgumentException) {
            throw ValidationException(cause.message ?: "菜单目录无效")
        }
    }

    private fun synchronizeBlocking(catalog: MenuCatalog, connection: Connection, lockRows: Boolean): Int {
        val menuQuery = sqlClient.createQuery(SystemMenu::class) {
            select(table.fetch(MENU_FETCHER))
        }
        // 支持行锁的数据库在读取时锁住菜单，防止同步覆盖并发的人工编辑；SQLite 写冲突由事务回滚。
        val existing = (if (lockRows) menuQuery.forUpdate() else menuQuery).execute().associateBy(SystemMenu::id).toMutableMap()
        // menu_id 上有唯一约束：声明换包（metaId 改名）后 identity 变了，但菜单仍是同一条，
        // 必须接管原元数据行，否则会按新 identity 再插一行撞唯一键、整批同步回滚并 500。
        //
        // 认领依据是「与包名无关的页内身份」：一个功能拆成独立包时只会换 metaId 前缀
        //（`@zjarlin/iot-ui:` → `@zjarlin/biz-alarm-ui:`），component 与按钮文案都不动。
        // 按钮若按「文案 + 权限码」在全站范围里认，只换包名就会命中几十个同名行
        //（`重置` 全站 35 条、`搜索` 31 条，其中 108/247 个按钮根本没有权限码），
        // legacy.size <= 1 当场失败，整批同步 400 回滚。
        val states = sqlClient.createQuery(MenuMetadata::class) {
            where(table.application eq catalog.application)
            select(table.fetch(METADATA_FETCHER))
        }.execute().associateBy(MenuMetadata::id)
        val statesByMenuId = states.values.associateBy(MenuMetadata::menuId)
        // 同一菜单可能被其他应用的元数据接管；清理重复行前先排除任何已声明的 menu_id。
        val claimedMenuIds = sqlClient.createQuery(MenuMetadata::class) {
            select(table.menuId)
        }.execute().toSet()
        // 旧元数据行的页内身份（去掉 `<应用>:` 与 `<包名>:` 两段前缀），用来给改了包名的声明找回自己那一行。
        val ownKeyByMenuId = states.values.associate { it.menuId to ownKeyOfMetadataRow(it.id) }
        val identities = LinkedHashMap<String, Long>()
        // 按钮的兜底认领要收窄到同一页，得先知道父级落在哪个 menu_id；目录可以递归嵌套，
        // 父级可能排在自己后面，所以多轮推进：每轮只解析「父级已有落点」的声明。
        // validateCatalog 已保证父级存在且不成环，所以轮数有上界，不会在这里死循环。
        val pending = catalog.menus.sortedBy(MenuDeclaration::type).toMutableList()
        while (pending.isNotEmpty()) {
            val ready = pending.filter { it.parentMetaId == null || identities.containsKey(it.parentMetaId) }
            require(ready.isNotEmpty()) { "菜单父级无法解析：${pending.first().metaId}" }
            ready.forEach { declaration ->
                val identity = "${catalog.application}:${declaration.metaId}"
                val state = states[identity]
                val parentId = declaration.parentMetaId?.let(identities::get) ?: 0L
                val legacy = legacyMenusOf(declaration, existing, ownKeyByMenuId, parentId)
                require(state != null || legacy.size <= 1) { "菜单声明匹配到多个旧菜单：${declaration.metaId}" }
                val menuId = state?.menuId ?: legacy.singleOrNull()?.id ?: stableMenuId(identity)
                require(state != null || statesByMenuId.containsKey(menuId) || legacy.isNotEmpty() || menuId !in existing) {
                    "菜单 ID 冲突：$identity"
                }
                identities[declaration.metaId] = menuId
            }
            pending.removeAll(ready.toSet())
        }
        require(identities.values.distinct().size == identities.size) { "多个菜单声明映射到同一菜单" }
        val present = hashSetOf<String>()
        // 被换包接管的 menu_id：旧 identity 行已并入新行，不能再走「已移除」分支把它停用。
        val takenOver = hashSetOf<Long>()
        // menuId -> 同步后生效的 (父级, 状态)；只放本次声明的行。
        val settled = hashMapOf<Long, Pair<Long, Int>>()
        catalog.menus.sortedBy(MenuDeclaration::type).forEach { declaration ->
            val identity = "${catalog.application}:${declaration.metaId}"
            present.add(identity)
            val menuId = identities.getValue(declaration.metaId)
            val parentId = declaration.parentMetaId?.let(identities::getValue) ?: 0L
            val defaults = declaration.values(parentId)
            val state = states[identity] ?: statesByMenuId[menuId]
            val current = existing[menuId]?.values()
            val overrides = when {
                state != null && current != null -> captureOverrides(decode(state.overrides), decode(state.applied), current)
                state != null -> decode(state.overrides) + mapOf("status" to "0", "visible" to "false")
                current != null -> current.filter { (key, value) -> defaults[key] != value }
                else -> emptyMap()
            }
            val effective = defaults + overrides + mapOf("component" to declaration.component, "componentName" to declaration.componentName)
            val unchanged = state != null && state.active && state.id == identity && current == effective &&
                decode(state.defaults) == defaults && decode(state.overrides) == overrides
            if (!unchanged) {
                if (state != null && state.id != identity) takenOver.add(menuId)
                persist(identity, state?.id, catalog.application, menuId, defaults, overrides, effective, true)
            }
            // 元数据已接管某行后，同 component/路径/父级的旧行就是种子或外部写入留下的重复；
            // 不合并的话，同步只维护自己那行，另一行会永久留在侧栏。
            removeDuplicateMenus(connection, declaration, menuId, parentId, existing, claimedMenuIds)
            // 记录本次同步后的父子与状态。判断目录是否还有孩子时必须用它，不能用 existing：
            // existing 是同步前的快照，页面刚被改挂到新目录时旧 parent_id 还在，会把旧目录
            // 判成「还有孩子」而保活，结果侧栏留下一个点不开的空壳目录。
            settled[menuId] = parentId to effective["status"]!!.toInt()
        }
        // 已经不再声明、但菜单行还亮着的目录也要一起复查：早先的版本会把「刚被改挂走的旧目录」
        // 判成还有孩子而保活，留下 visible 的空壳。这里让同步顺手治愈这类历史遗留，
        // 否则那些空壳永远没人管（元数据已是 inactive，不进 active 分支）。
        val removed = states.values.filter {
            it.id !in present && it.menuId !in takenOver &&
                (it.active || existing[it.menuId]?.status == 1)
        }
        val removedIds = removed.map { it.menuId }.toSet()
        // 被保活的已移除目录自己也算活着的父级：嵌套目录（目录套目录）要一层层往上传。
        // 目录深度有限，按「本轮是否有变化」收敛即可。
        val keptAlive = hashSetOf<Long>()
        var changed = true
        while (changed) {
            changed = false
            removed.forEach { state ->
                if (state.menuId in keptAlive) return@forEach
                val current = existing[state.menuId]?.values() ?: decode(state.applied)
                if (current["type"] != "1") return@forEach
                // 过渡期目录可能还被未声明的旧菜单使用；不能因一个包卸载而隐藏其他包的页面。
                val hasRemainingChildren = existing.values.any { menu ->
                    if (menu.id in removedIds && menu.id !in keptAlive) return@any false
                    val (parentId, status) = settled[menu.id] ?: (menu.parent?.id ?: 0L) to menu.status
                    parentId == state.menuId && status == 1
                }
                if (hasRemainingChildren) {
                    keptAlive.add(state.menuId)
                    changed = true
                }
            }
        }
        removed.forEach { state ->
            val current = existing[state.menuId]?.values() ?: decode(state.applied)
            val overrides = captureOverrides(decode(state.overrides), decode(state.applied), current)
            val effective = if (state.menuId in keptAlive) current else current + mapOf("status" to "0", "visible" to "false")
            // 已经停用且没有变化的行不必每次同步都重写一遍。
            if (!state.active && effective == current) return@forEach
            persist(state.id, state.id, state.application, state.menuId, decode(state.defaults), overrides, effective, false)
        }
        return present.size
    }

    /** 只处理与声明完全同构、且没有元数据接管的旧菜单行；合并角色授权后删除。 */
    private fun removeDuplicateMenus(
        connection: Connection,
        declaration: MenuDeclaration,
        keeperId: Long,
        parentId: Long,
        existing: MutableMap<Long, SystemMenu>,
        claimedMenuIds: Set<Long>,
    ) {
        if (declaration.type != 2) return
        val path = declaration.path.trim('/')
        val duplicates = existing.values.filter { menu ->
            menu.id != keeperId && menu.type == 2 && menu.id !in claimedMenuIds &&
                matchesLegacyPage(declaration, menu) &&
                menu.path.orEmpty().trim('/') == path &&
                (menu.parent?.id ?: 0L) == parentId
        }
        duplicates.forEach { duplicate ->
            // 有子菜单的异常行不动，避免只删授权不删菜单。
            val hasChildren = connection.prepareStatement("SELECT 1 FROM system_menu WHERE parent_id = ? LIMIT 1").use { statement ->
                statement.setLong(1, duplicate.id)
                statement.executeQuery().use { it.next() }
            }
            if (hasChildren) return@forEach
            // 授权先并入保留行；再删重复行的授权与菜单，避免外键顺序问题。
            connection.prepareStatement(
                """
                    INSERT INTO role_menu_mapping (role_id, menu_id)
                    SELECT mapping.role_id, ?
                    FROM role_menu_mapping mapping
                    WHERE mapping.menu_id = ?
                      AND NOT EXISTS (
                          SELECT 1 FROM role_menu_mapping kept
                          WHERE kept.menu_id = ? AND kept.role_id = mapping.role_id
                      )
                """.trimIndent(),
            ).use { statement ->
                statement.setLong(1, keeperId)
                statement.setLong(2, duplicate.id)
                statement.setLong(3, keeperId)
                statement.executeUpdate()
            }
            connection.prepareStatement("DELETE FROM role_menu_mapping WHERE menu_id = ?").use { statement ->
                statement.setLong(1, duplicate.id)
                statement.executeUpdate()
            }
            connection.prepareStatement("DELETE FROM system_menu WHERE id = ? AND type = 2").use { statement ->
                statement.setLong(1, duplicate.id)
                statement.executeUpdate()
            }
            existing.remove(duplicate.id)
        }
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
            persist(state.id, state.id, state.application, menuId, defaults, emptyMap(), effective, state.active)
            true
        }
    } ?: throw ValidationException("菜单目录正在同步，请重试")

    private fun persist(
        identity: String, previousId: String?, application: String, menuId: Long,
        defaults: Map<String, String>, overrides: Map<String, String>, effective: Map<String, String>, active: Boolean,
    ) {
        val menu = menuDraft(menuId, effective)
        sqlClient.save(menu)
        // 换包接管：先删掉旧 identity 的元数据行，再写新行，同一事务内不会撞 menu_id 唯一键。
        if (previousId != null && previousId != identity) {
            sqlClient.deleteById(MenuMetadata::class, previousId)
        }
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

/**
 * 找出这条声明可能对应的旧菜单行。
 *
 * 每一类都先用「强特征」精确认领，认不到再退回弱特征；弱特征一旦被拿来当首选，
 * 「换个包」这种本该无感的操作就会误命中别人的行（见 synchronizeBlocking 里的注释）。
 *
 * | 类型 | 首选 | 兜底 |
 * | --- | --- | --- |
 * | 目录 | URL 相同且在根级 | 无（URL 就是目录的身份） |
 * | 页面 | component 相同 | 页内身份相同（包内路径改过、但写了 v-meta:id） |
 * | 按钮 | 页内身份相同 | 文案 + 权限码 + **同一父级**（早期种子数据没有元数据行） |
 */
private fun legacyMenusOf(
    declaration: MenuDeclaration,
    existing: Map<Long, SystemMenu>,
    ownKeyByMenuId: Map<Long, String>,
    parentId: Long,
): List<SystemMenu> {
    val ownKey = ownKeyOfDeclaration(declaration)
    return when (declaration.type) {
        1 -> existing.values.filter { matchesLegacyDirectory(declaration, it) }
        2 -> existing.values.filter { matchesLegacyPage(declaration, it) }
            .ifEmpty { uniqueOrNone(existing.values.filter { ownKeyByMenuId[it.id] == ownKey }) }
        // 按钮的页内身份 `<页面>#btn-<文案>` 只在包内唯一，跨包的两个 `index` 页会撞，
        // 所以再叠一次父级；父级已是解析出来的 menu_id，等价于「同一页」。
        else -> existing.values.filter {
            ownKeyByMenuId[it.id] == ownKey && (it.parent?.id ?: 0L) == parentId
        }.ifEmpty {
            uniqueOrNone(existing.values.filter { matchesSeededButton(declaration, it, parentId) })
        }
    }
}

/**
 * 弱认领只在**唯一**命中时才算数。
 *
 * 撞多行说明这几行分不出谁是谁（同名的另一个包、同页两个文案一样的按钮），
 * 这时宁可当新菜单，也不能让整批同步抛 400 —— 一条认不准的按钮不该拖垮全部菜单。
 * 强特征（目录 URL、页面 component）撞多行仍是错误，走 `legacy.size <= 1` 的 require。
 */
private fun uniqueOrNone(candidates: List<SystemMenu>): List<SystemMenu> =
    if (candidates.size == 1) candidates else emptyList()

/** 目录：URL（去掉首尾斜杠）相同，且都挂在根级。 */
private fun matchesLegacyDirectory(declaration: MenuDeclaration, menu: SystemMenu): Boolean =
    menu.type == 1 && menu.path?.trim('/') == declaration.path.trim('/') && menu.parent?.id in setOf(null, 0L)

/** 页面：component 相同；`views/` 前缀与 `.vue` 后缀不算差异。 */
private fun matchesLegacyPage(declaration: MenuDeclaration, menu: SystemMenu): Boolean =
    menu.type == 2 &&
        menu.component?.substringBefore('?')?.removeSuffix(".vue")?.trimStart('/')?.removePrefix("views/") == declaration.component

/**
 * 没有元数据行的按钮（早期种子数据）：同名 + 同权限码 + **同一父级**。
 *
 * 必须带上父级：全站有 35 个页面各有一个「重置」，不限定父级就会一次命中几十行。
 */
private fun matchesSeededButton(declaration: MenuDeclaration, menu: SystemMenu, parentId: Long): Boolean =
    menu.type == 3 &&
        (menu.parent?.id ?: 0L) == parentId &&
        menu.name == declaration.name &&
        menu.permission.orEmpty() == declaration.permission

/** 页面与按钮的页内身份：`<包名>:<页内身份>` 去掉包名前缀；换包时这一段不变。 */
private fun ownKeyOfDeclaration(declaration: MenuDeclaration): String =
    declaration.metaId.removePrefix("${declaration.packageName}:")

/**
 * 元数据行 id 是 `<应用>:<包名>:<页内身份>`；应用标识与 npm 包名都不含 `:`，
 * 所以剥掉前两段就落到页内身份上（表单本身带着脱敏后的历史值，不参与拼装）。
 */
private fun ownKeyOfMetadataRow(metadataId: String): String =
    metadataId.substringAfter(':').substringAfter(':')

private val STRING_MAP = object : TypeReference<Map<String, String>>() {}
private val MENU_FETCHER = FetcherImpl(SystemMenu::class.java).allScalarFields().add("parent")
private val METADATA_FETCHER = FetcherImpl(MenuMetadata::class.java).allScalarFields()
