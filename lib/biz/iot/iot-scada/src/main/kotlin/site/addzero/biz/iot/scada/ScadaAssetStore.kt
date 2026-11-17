package site.addzero.biz.iot.scada

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.*
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.NotFoundException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.model.SnowflakeIdGenerator
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import java.security.MessageDigest
import java.sql.Connection
import java.sql.ResultSet

/** 配置修订、租户隔离、图身份和批量画面保存必须在同一事务中完成。 */
@Single
class ScadaAssetStore(
    private val database: AssemblyDatabase,
    private val context: CallContextProvider,
    // 默认实例只在没有依赖注入的测试与脚本里使用；应用内由 Koin 注入同一单例。
    private val guard: ScadaReferenceGuard = ScadaReferenceGuard(NodeScadaEvaluator(ScadaNodeSettings())),
) {
    private val ids = SnowflakeIdGenerator()

    fun state(): ScadaAssetState {
        authorize()
        return database.transaction { connection ->
            connection.lockAggregate(lockKey())
            // 图元目录对所有登录用户可见：内置图元已经是数据库里的真实资产，
            // 图纸按 code 引用它们，普通查看者拿不到就等于画面画不出来。
            // 只读与可写的差别留在写路径（saveSymbol / deleteSymbol / importSymbols）。
            readState(connection)
        }
    }

    /**
     * 为当前租户补齐首页所需的宿主接口声明。
     *
     * 这是受控的系统初始化，普通租户成员也能触发；它只允许新增内置声明，不能覆盖或恢复同名资产。
     * 名称与标识都按「包含回收站记录」检查，避免归档资产被初始化流程悄悄复活或重复创建。
     */
    fun ensureDefaultApis(): ScadaAssetState {
        authorize()
        for (asset in DEFAULT_SCADA_PAGE_APIS) {
            validateHeader(asset.code, asset.name, "API")
            validateResource("API", asset.content)
            validateSize(asset.content)
        }
        return database.transaction { connection ->
            val previous = lockedState(connection)
            val occupied = connection.rows(
                "SELECT code,name FROM iot_scada_asset WHERE tenant_id=? AND kind='API'",
                tenant(),
            ) { it.getString("code") to it.getString("name") }
            val occupiedCodes = occupied.mapTo(mutableSetOf<String>()) { it.first }
            val occupiedNames = occupied.mapTo(mutableSetOf<String>()) { it.second }
            val missing = DEFAULT_SCADA_PAGE_APIS.filter { asset ->
                asset.code !in occupiedCodes && asset.name !in occupiedNames
            }
            if (previous.assets.count { it.kind == "API" } + missing.size > 500) {
                throw ValidationException("一个租户最多保存 500 个接口资产")
            }
            for (asset in missing) {
                persist(
                    connection,
                    ScadaResourceSave(
                        expectedRevision = "0",
                        code = asset.code,
                        name = asset.name,
                        kind = "API",
                        content = asset.content,
                    ),
                    existing = null,
                )
            }
            if (missing.isNotEmpty()) {
                advance(connection)
            }
            readState(connection)
        }
    }

    fun saveDrawings(input: ScadaDrawingSave): ScadaAssetState {
        authorize(write = true)
        if (input.views.size > 500) {
            throw ValidationException("一个租户最多保存 500 个画面")
        }
        val incoming = input.views.map { view ->
            val code = view["id"] as? String ?: throw ValidationException("画面缺少标识")
            val name = view["name"] as? String ?: throw ValidationException("画面缺少名称")
            validateHeader(code, name, "SCREEN")
            validateSize(view)
            ScadaResourceSave(expectedRevision = "0", code = code, name = name, kind = "SCREEN", content = view)
        }
        if (incoming.map { it.code }.distinct().size != incoming.size) {
            throw ValidationException("画面标识重复")
        }
        validateSize(input.layout)
        return database.transaction { connection ->
            val previous = lockedState(connection)
            requireRevision(input.expectedRevision, previous.revision)
            val existing = previous.assets.filter { it.kind == "SCREEN" }.associateBy { it.code }
            val incomingAssets = incoming.map {
                ScadaAsset("draft:${it.code}", it.code, it.name, it.kind, "0", it.content)
            }
            val validationAssets = previous.assets.filter { it.kind != "SCREEN" } + incomingAssets
            for (item in incoming) {
                validateSnapshots(connection, item.kind, item.code, item.name, item.content)
                validateDrawingReferences(item.content, validationAssets)
                validateDrawingDevices(connection, item.content)
            }
            val retained = incoming.map { it.code }.toSet()
            val removed = existing.values.filter { it.code !in retained }
            for (screen in removed) {
                val users = previous.assets.filter { it.kind == "DASHBOARD" && references(it, screen) }
                if (users.isNotEmpty()) {
                    throw BusinessException(409, "画面仍被大屏引用：${users.joinToString { it.name }}")
                }
            }
            // 画面集合整批替换，因此按替换后的结果做一次引用完整性检查。
            val replacedCodes = incoming.map { it.code }.toSet()
            guard.requireIntactBlocking(
                previous.assets.filter { it.kind != "SCREEN" || it.code !in replacedCodes } + incomingAssets,
                scope = replacedCodes,
            )
            val changed = removed.isNotEmpty() || input.layout != previous.layout || incoming.any { item ->
                val current = existing[item.code]
                current == null || current.name != item.name || current.content != item.content
            }
            if (!changed) return@transaction previous
            for (item in incoming) {
                persist(connection, item, existing[item.code])
            }
            val codes = incoming.map { it.code }.toSet()
            for (asset in existing.values.filter { it.code !in codes }) {
                archive(connection, asset)
            }
            connection.execute(
                "UPDATE iot_scada_state SET layout=${connection.jsonParameter},revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0 WHERE tenant_id=?",
                database.mapper.writeValueAsString(input.layout), tenant(),
            )
            readState(connection)
        }
    }

    /** 全局目录仅暴露图元定义，不携带任何租户业务资产。 */
    fun symbols(): List<ScadaAsset> {
        authorizeSymbolRead()
        return database.read { connection -> readSymbols(connection) }
    }

    /**
     * 图元保存直接复用提交事务里已经拿到的快照：全局图元目录单条可达数 MB，
     * 保存后再回表整库重读一次，等于把同一份 JSON 再解析一遍，纯属白干。
     */
    fun saveSymbol(input: ScadaResourceSave): List<ScadaAsset> {
        if (input.kind != "SYMBOL") throw ValidationException("图元入口只接受 SYMBOL")
        return saveResource(input).assets.filter { it.kind == "SYMBOL" }
    }

    private fun canWriteSymbols(): Boolean = context.current.principal?.permissions.orEmpty()
        .any { it in setOf("*:*", "scada:engineering:access", "scada:symbol:access") }

    private fun canReadSymbols(): Boolean = context.current.principal?.permissions.orEmpty()
        .any { it in setOf("*:*", "scada:engineering:access", "scada:symbol:access") }

    private fun authorizeSymbolRead() {
        if (!canReadSymbols()) {
            throw AuthorizationException("需要图元查看权限")
        }
    }

    private fun authorizeSymbolWrite() {
        if (!canWriteSymbols()) {
            throw AuthorizationException("需要图元菜单权限")
        }
    }

    /**
     * 按标识读取有效图元，供发布快照补齐缺失的内置图元（旧快照把图元留在了前端代码里）。
     * 只读、不按租户过滤：图元本来就是跨租户共享的全局目录。
     */
    internal fun symbolAssets(connection: Connection, codes: Collection<String>): List<ScadaAsset> {
        if (codes.isEmpty()) return emptyList()
        val ordered = codes.toSortedSet()
        val placeholders = ordered.joinToString(",") { "?" }
        return connection.rows(
            "SELECT * FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0 AND code IN ($placeholders) ORDER BY name,id",
            *ordered.map { it as Any? }.toTypedArray(), map = ::asset,
        )
    }

    private fun readSymbols(connection: Connection): List<ScadaAsset> {
        val symbols = connection.rows(
            "SELECT * FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0 ORDER BY name,id", map = ::asset,
        )
        val duplicates = symbols.groupBy { it.code }.filterValues { it.size > 1 }
        if (duplicates.isNotEmpty()) {
            throw BusinessException(409, "全局图元迁移存在同标识冲突，请运行迁移预检：" + duplicates.keys.sorted().joinToString())
        }
        return symbols
    }

    private fun symbolState(connection: Connection) = symbolState(readSymbols(connection))

    private fun symbolState(symbols: List<ScadaAsset>) = ScadaAssetState(true, "0", symbols, emptyMap())

    /**
     * 保存后的返回状态：图元列表用事务里已经读到的快照，不再回表重读。
     * 工程视角仍要返回租户全量资产，此时只补读非图元部分（图元已经在手上）。
     */
    private fun symbolSaveState(connection: Connection, symbols: List<ScadaAsset>): ScadaAssetState {
        val engineering = context.current.principal?.permissions.orEmpty().any { it in setOf("*:*", "scada:engineering:access") }
        return if (context.current.visitTenantId != null && engineering) readState(connection, symbols = symbols) else symbolState(symbols)
    }

    fun saveResource(input: ScadaResourceSave): ScadaAssetState {
        val global = input.kind == "SYMBOL"
        if (global) {
            authorizeSymbolWrite()
            // 内置图元随迁移种入，原地改写会让升级种子的幂等判定与真实内容对不上。
            requireWritableSymbolCode(input.code)
        } else {
            authorize(write = true)
        }
        validateHeader(input.code, input.name, input.kind)
        validateResource(input.kind, input.content)
        validateSize(input.content)
        return database.transaction { connection ->
            val previous = if (global) {
                connection.lockAggregate("iot.scada:symbols")
                symbolState(connection)
            } else lockedState(connection)
            val existing = validateIdentity(previous, input)
            // 快照校验只在写入前做一次（persist 内），这里重复一遍等于把数 MB 的图元再校验一次。
            val dashboard = input.kind == "DASHBOARD"
            val symbol = input.kind == "SYMBOL"
            val control = input.kind == "CONTROL_LOGIC"
            val api = input.kind == "API"
            if (existing == null) {
                val counted = when {
                    dashboard -> setOf("DASHBOARD")
                    symbol -> setOf("SYMBOL")
                    control -> setOf("CONTROL_LOGIC")
                    api -> setOf("API")
                    else -> setOf("VARIABLE", "FUNCTION")
                }
                // 图库上限 1000：内置 578 条（批 1 254 + 批 2 108 + 批 3 108 + 批 4 108）随迁移种入，余下 422 留给项目图元。
                val maximum = when {
                    dashboard -> 200
                    symbol -> 1000
                    control -> 200
                    api -> 500
                    else -> 1000
                }
                if (previous.assets.count { it.kind in counted } >= maximum) {
                    throw ValidationException(
                        when {
                            dashboard -> "一个租户最多保存 200 个大屏"
                            symbol -> "全局目录最多保存 1000 个图库图元"
                            control -> "一个租户最多保存 200 个控制逻辑"
                            api -> "一个租户最多保存 500 个接口资产"
                            else -> "一个租户最多保存 1000 个变量与函数"
                        },
                    )
                }
            }
            if (dashboard) {
                // 大屏只保存引用与摆放，变量与设备归属仍在保存前校验。
                validateDashboardReferences(input.content, previous.assets)
                validateDashboardDevices(connection, input.content)
            } else if (input.kind == "FLOW") {
                // 流程的设备读写节点只能引用当前租户内的设备。
                validateFlowDevices(connection, input.content)
            } else {
                validateDevice(connection, input.content)
            }
            // 悬空引用与循环依赖在这里整批拒绝；候选集合是「其他资产 + 本次写入的内容」。
            val candidate = ScadaAsset(existing?.id ?: "draft:${input.code}", input.code, input.name, input.kind, "0", input.content)
            guard.requireIntactBlocking(
                previous.assets.filter { it.id != existing?.id } + candidate,
                scope = setOf(input.code),
            )
            if (existing != null && existing.name == input.name && existing.content == input.content) {
                // 内容没变就不会走到 persist，快照校验在这里补上，保持「每次提交都过同一道关」。
                validateSnapshots(connection, input.kind, input.code, input.name, input.content)
                return@transaction if (global) symbolSaveState(connection, previous.assets) else previous
            }
            val saved = persist(connection, input, existing)
            if (global) {
                symbolSaveState(connection, previous.assets.replacing(saved))
            } else {
                advance(connection)
                readState(connection)
            }
        }
    }

    /** 运行画面只能改内部变量的当前值；类型、引用和租户修订仍走资产事务。 */
    fun setInternalVariable(code: String, value: Any?): ScadaAssetState {
        authorize(write = true)
        return database.transaction { connection ->
            val previous = lockedState(connection)
            val existing = previous.assets.find { it.kind == "VARIABLE" && it.code == code }
                ?: throw NotFoundException("变量不存在或不属于当前租户：$code")
            if (existing.content["source"] != "INTERNAL") {
                throw ValidationException("只有内部变量允许由画面动作写入：$code")
            }
            val content = existing.content + ("value" to value)
            validateResource("VARIABLE", content)
            validateSize(content)
            if (content == existing.content) {
                return@transaction previous
            }
            persist(
                connection,
                ScadaResourceSave(existing.id, existing.revision, existing.code, existing.name, existing.kind, content),
                existing,
            )
            advance(connection)
            readState(connection)
        }
    }

    /** 变量点表预览：只读当前保存版本与设备归属，返回新增/修改/未变化/删除与逐行问题。 */
    fun variableTable(input: ScadaTableInput): ScadaTablePlan {
        authorize()
        return database.read { connection ->
            val state = readState(connection)
            planVariableTable(input.text, state.assets, readDevices(connection, tenant()), state.revision, input.deleteMissing)
        }
    }

    /** 变量点表导出与导入同一列顺序，导出的文本可以直接再次导入。 */
    fun exportVariableTable(): ScadaTableExport {
        authorize()
        return database.read { connection -> ScadaTableExport(exportVariableTable(readState(connection).assets)) }
    }

    fun saveVariableTable(input: ScadaTableSave): ScadaAssetState = saveTable(input, "VARIABLE")

    /** 函数点表预览：函数不引用设备归属，只读当前保存版本。 */
    fun functionTable(input: ScadaTableInput): ScadaTablePlan {
        authorize()
        return database.read { connection ->
            val state = readState(connection)
            planFunctionTable(input.text, state.assets, state.revision, input.deleteMissing)
        }
    }

    fun exportFunctionTable(): ScadaTableExport {
        authorize()
        return database.read { connection -> ScadaTableExport(exportFunctionTable(readState(connection).assets)) }
    }

    fun saveFunctionTable(input: ScadaTableSave): ScadaAssetState = saveTable(input, "FUNCTION")

    private fun planTable(kind: String, text: String, assets: List<ScadaAsset>, devices: Set<String>, revision: String, deleteMissing: Boolean): ScadaTablePlan =
        if (kind == "VARIABLE") {
            planVariableTable(text, assets, devices, revision, deleteMissing)
        } else {
            planFunctionTable(text, assets, revision, deleteMissing)
        }

    private fun parseTable(kind: String, text: String, allowEmpty: Boolean): List<ScadaTableRow> =
        if (kind == "VARIABLE") {
            parseVariableTable(text, allowEmpty).rows
        } else {
            parseFunctionTable(text, allowEmpty).rows
        }

    /** 点表提交共用实现：整批校验通过才写入，任一行有问题都不落库，也不增加租户修订。 */
    private fun saveTable(input: ScadaTableSave, kind: String): ScadaAssetState {
        authorize(write = true)
        return database.transaction { connection ->
            val previous = lockedState(connection)
            requireRevision(input.expectedRevision, previous.revision)
            val devices = if (kind == "VARIABLE") readDevices(connection, tenant()) else emptySet()
            val plan = planTable(kind, input.text, previous.assets, devices, previous.revision, input.deleteMissing)
            if (plan.issues.isNotEmpty()) {
                throw ValidationException("点表校验未通过：" + plan.issues.take(3).joinToString("；") { "第 ${it.line} 行 ${it.message}" })
            }
            if (plan.rows.isEmpty()) {
                throw ValidationException(if (kind == "VARIABLE") "点表没有可保存的变量" else "点表没有可保存的函数")
            }
            val rows = parseTable(kind, input.text, input.deleteMissing).associateBy { it.code }
            val existing = previous.assets.filter { it.kind == kind }.associateBy { it.code }
            // 未变化的行不写入、不增加资产修订；整批没有变化时也不惊动租户修订与后台运行。
            val changed = plan.rows.filter { it.action == "CREATE" || it.action == "UPDATE" }
            // 点表整批替换：先按「本次提交后的租户资产」拼出候选集合，再做一次引用完整性检查。
            // 未变化的行沿用当前内容，DELETE 行不在候选集合里（提交后已归档）。
            val drafting = changed.associate { row ->
                row.code to ScadaAsset(
                    existing[row.code]?.id ?: "draft:${row.code}", row.code, row.name, kind, "0",
                    requireNotNull(rows[row.code]).content,
                )
            }
            val removed = plan.rows.filter { it.action == "DELETE" }.map { it.code }.toSet()
            // 候选集合 = 其他类型资产 + 保留的同类型资产（用本次新内容替换）+ 本次新建的行。
            guard.requireIntactBlocking(
                previous.assets.filter { it.kind != kind } +
                    previous.assets.filter { it.kind == kind && it.code !in removed }.map { drafting[it.code] ?: it } +
                    drafting.values.filter { row -> previous.assets.none { it.id == row.id } },
                scope = drafting.keys,
            )
            for (row in changed) {
                val content = requireNotNull(rows[row.code]).content
                val resource = ScadaResourceSave(expectedRevision = "0", code = row.code, name = row.name, kind = kind, content = content)
                persist(connection, resource, existing[row.code])
            }
            // 删除只作用于点表中缺失且未被引用的现有资产；引用方在计划阶段已被拦下。
            val removals = plan.rows.filter { it.action == "DELETE" }
            for (row in removals) {
                existing[row.code]?.let { archive(connection, it) }
            }
            if (changed.isNotEmpty() || removals.isNotEmpty()) {
                advance(connection)
            }
            readState(connection)
        }
    }

    /**
     * 导出工程包：只读当前保存版本，引用写成位号标识，可离线保存或迁移到别的租户。
     *
     * 内置图元（不带 `custom_` 前缀的那些）由迁移随应用交付，不进入工程包：
     * 它们只读、在所有部署里字节相同，带上只是把 520 KB 几何复制一份，
     * 导入到另一台机器还会撞上「内置图元只读」的拦截面。
     */
    fun exportBundle(symbolsOnly: Boolean = false): ScadaBundle {
        if (symbolsOnly) authorizeSymbolWrite() else authorize()
        return database.read { connection ->
            val state = if (symbolsOnly) symbolState(connection) else readState(connection)
            exportBundle(
                state.assets.filterNot { it.kind == "SYMBOL" && !it.code.startsWith(CUSTOM_SYMBOL_PREFIX) },
                state.layout,
                state.revision,
                System.currentTimeMillis(),
            )
        }
    }

    /**
     * 工程包导入计划：只读，不写库、不增加租户修订。
     * 与提交走同一份判定，因此「先预览再导入」不会出现预览通过而提交失败的分歧。
     */
    fun planBundle(bundle: ScadaBundle, overwrite: Boolean = false, symbolsOnly: Boolean = false): ScadaBundlePlan {
        if (symbolsOnly) authorizeSymbolWrite() else authorize(write = true)
        if (symbolsOnly && (bundle.assets.any { it.kind != "SYMBOL" } || bundle.layout.isNotEmpty())) {
            throw ValidationException("图元包只能包含 SYMBOL 且不能包含业务布局")
        }
        requireBundle(bundle)
        // 内置图元由迁移提供：工程包里出现它们，说明包来自旧版本或被手工改过。
        // 这里直接报冲突而不是静默跳过，否则用户会以为「导入了」而图库里什么都没变。
        val builtIns = bundle.assets.filter { it.kind == "SYMBOL" && !it.code.startsWith(CUSTOM_SYMBOL_PREFIX) }
        return database.transaction { connection ->
            connection.lockAggregate("iot.scada:symbols")
            val previous = if (symbolsOnly) symbolState(connection) else {
                connection.lockAggregate(lockKey())
                // 预览只锁定一致性读，不创建租户状态；真正提交才初始化。
                readState(connection)
            }
            if (builtIns.isNotEmpty()) {
                return@transaction ScadaBundlePlan(
                    previous.revision,
                    builtIns.map { ScadaBundlePlanItem(it.code, it.name, it.kind, "CONFLICT", "内置图元由应用迁移提供，不能通过工程包导入") },
                    0, 0, 0,
                    builtIns.map { ScadaBundleConflict(it.code, it.name, "内置图元由应用迁移提供，不能通过工程包导入") },
                    false,
                )
            }
            val existing = previous.assets.associateBy { it.code }
            val codes = existing.values.associate { it.code to it.id }.toMutableMap()
            val drafts = mutableListOf<ScadaAsset>()
            val conflicts = mutableListOf<ScadaBundleConflict>()
            val items = mutableListOf<ScadaBundlePlanItem>()
            var creates = 0
            var updates = 0
            var skipped = 0
            for (asset in bundle.assets) {
                val current = existing[asset.code]
                when {
                    current != null && current.kind != asset.kind -> {
                        conflicts += ScadaBundleConflict(asset.code, asset.name, "目标租户里已有同标识的${kindLabel(current.kind)}，类型不一致")
                        items += ScadaBundlePlanItem(asset.code, asset.name, asset.kind, "CONFLICT", "类型不一致")
                    }
                    current != null && !overwrite -> {
                        skipped += 1
                        items += ScadaBundlePlanItem(asset.code, asset.name, asset.kind, "SKIP", "已存在同标识资产，默认不覆盖")
                    }
                    else -> {
                        if (current == null) creates += 1 else updates += 1
                        items += ScadaBundlePlanItem(asset.code, asset.name, asset.kind, if (current == null) "CREATE" else "UPDATE")
                        // 计划不分配真实主键：覆盖时沿用目标租户已有身份，新建时用 draft 身份。
                        // 引用映射与候选集合必须用同一个身份，否则会出现「画面指向真实身份、候选集合里却是 draft」的假冲突。
                        val id = current?.id ?: "draft:${asset.code}"
                        codes[asset.code] = id
                        drafts += ScadaAsset(id, asset.code, asset.name, asset.kind, "0", asset.content)
                    }
                }
            }
            // 引用还原与校验在这里做一次：缺失标识、非法内容、设备越权都以冲突形式回报，而不是抛异常。
            val restored = drafts.mapNotNull { asset ->
                runCatching { asset.copy(content = fromBundleContent(asset.content, codes)) }
                    .onFailure { failure ->
                        conflicts += ScadaBundleConflict(asset.code, asset.name, failure.message ?: "引用无法还原")
                    }
                    .getOrNull()
            }
            val universe = previous.assets.filter { item -> restored.none { it.code == item.code } } + restored
            if (universe.count { it.kind == "CONTROL_LOGIC" } > 200) {
                conflicts += ScadaBundleConflict("controls", "控制逻辑", "一个租户最多保存 200 个控制逻辑")
            }
            if (universe.count { it.kind == "API" } > 500) {
                conflicts += ScadaBundleConflict("apis", "接口资产", "一个租户最多保存 500 个接口资产")
            }
            conflictCodes(connection, restored, universe).forEach { (code, reason) ->
                val asset = restored.first { it.code == code }
                conflicts += ScadaBundleConflict(code, asset.name, reason)
            }
            val conflicted = conflicts.map { it.code }.toSet()
            val finalItems = items.map { item -> if (item.code in conflicted) item.copy(action = "CONFLICT", reason = conflicts.first { it.code == item.code }.reason) else item }
            // 没有冲突就可以提交：全部跳过也是合法结果（重复导入是幂等的无操作）。
            ScadaBundlePlan(
                previous.revision, finalItems, creates, updates, skipped, conflicts,
                conflicts.isEmpty(),
            )
        }
    }

    /**
     * 导入工程包：按标识重建引用，整包校验通过才写入。
     * 已存在同标识资产默认跳过（不覆盖现网配置），`overwrite` 打开时才更新；同名不同类整包拒绝。
     */
    fun importBundle(bundle: ScadaBundle, overwrite: Boolean = false, symbolsOnly: Boolean = false): ScadaBundleResult {
        if (symbolsOnly) authorizeSymbolWrite() else authorize(write = true)
        if (symbolsOnly && (bundle.assets.any { it.kind != "SYMBOL" } || bundle.layout.isNotEmpty())) {
            throw ValidationException("图元包只能包含 SYMBOL 且不能包含业务布局")
        }
        requireBundle(bundle)
        // 与 planBundle 同一条判定：预览说不能导入，提交也必须拒绝，不能出现两条路径结论不一致。
        val builtIns = bundle.assets.filter { it.kind == "SYMBOL" && !it.code.startsWith(CUSTOM_SYMBOL_PREFIX) }
        if (builtIns.isNotEmpty()) {
            throw ValidationException("内置图元由应用迁移提供，不能通过工程包导入：" + builtIns.joinToString { it.code })
        }
        return database.transaction { connection ->
            val previous = if (symbolsOnly) {
                connection.lockAggregate("iot.scada:symbols")
                symbolState(connection)
            } else lockedState(connection)
            val existing = previous.assets.associateBy { it.code }
            val codes = existing.values.associate { it.code to it.id }.toMutableMap()
            // 先把可直接写入的资产登记进标识表，供同一批次内的画面与大屏引用。
            var created = 0
            var skipped = 0
            val drafts = mutableListOf<ScadaAsset>()
            val allocatedIds = mutableMapOf<String, Long>()
            for (asset in bundle.assets) {
                val current = existing[asset.code]
                if (current != null && current.kind != asset.kind) {
                    throw ValidationException("标识 ${asset.code} 在目标租户里已是${current.kind}，类型不一致")
                }
                if (current != null && !overwrite) {
                    skipped += 1
                    continue
                }
                // 先分配真实主键，让同一批次内的画面/大屏引用与最终落库的行指向同一个身份。
                val allocated = current?.id?.toLongOrNull() ?: ids.generate(null)
                val id = allocated.toString()
                codes[asset.code] = id
                allocatedIds[asset.code] = allocated
                drafts += ScadaAsset(id, asset.code, asset.name, asset.kind, "0", asset.content)
            }
            // 引用还原：按标识找回目标身份，缺标识即整包拒绝。
            val restored = drafts.map { it.copy(content = fromBundleContent(it.content, codes)) }
            if (restored.isEmpty()) {
                return@transaction ScadaBundleResult(0, skipped, previous)
            }
            // 整包校验：任一资产不合法或引用缺失都不落库，也不改动目标租户已有内容。
            val universe = previous.assets.filter { it.code !in restored.map { item -> item.code } } + restored
            if (universe.count { it.kind == "CONTROL_LOGIC" } > 200) {
                throw ValidationException("一个租户最多保存 200 个控制逻辑")
            }
            if (universe.count { it.kind == "API" } > 500) {
                throw ValidationException("一个租户最多保存 500 个接口资产")
            }
            for (asset in restored) {
                validateHeader(asset.code, asset.name, asset.kind)
                validateSize(asset.content)
                validateSnapshots(connection, asset.kind, asset.code, asset.name, asset.content)
                when (asset.kind) {
                    "SCREEN" -> {
                        validateDrawingReferences(asset.content, universe)
                        validateDrawingDevices(connection, asset.content)
                    }
                    "VARIABLE" -> {
                        validateResource(asset.kind, asset.content)
                        validateDevice(connection, asset.content)
                    }
                    "DASHBOARD" -> {
                        validateResource(asset.kind, asset.content)
                        validateDashboardDevices(connection, asset.content)
                    }
                    else -> {
                        // 流程与脚本：内容校验 + 设备归属（脚本无设备节点，这里对空集合安全）。
                        validateResource(asset.kind, asset.content)
                        validateFlowDevices(connection, asset.content)
                    }
                }
            }
            // 整包引用完整性：导入后不得留下悬空引用或循环依赖。
            guard.requireIntactBlocking(universe, scope = restored.map { it.code }.toSet())
            for (asset in restored) {
                val current = existing[asset.code]?.takeIf { overwrite }
                val input = ScadaResourceSave(
                    expectedRevision = current?.revision ?: "0", code = asset.code, name = asset.name,
                    kind = asset.kind, content = asset.content,
                )
                // 新建时沿用已分配给引用映射的主键；覆盖时 persist 走更新分支，主键参数不会被使用。
                persist(connection, input, current, allocatedIds[asset.code])
                created += 1
            }
            // 画面型的导航布局按本次包内画面补齐：只添加不存在的画面标识。
            val layout = previous.layout.toMutableMap()
            val views = layout["views"] as? List<*> ?: emptyList<Any?>()
            val existingViews = views.mapNotNull { (it as? Map<*, *>)?.get("id") as? String }.toMutableSet()
            val added = restored.filter { it.kind == "SCREEN" && existingViews.add(it.code) }
            if (added.isNotEmpty()) {
                layout["views"] = views + added.map { mapOf("id" to it.code, "name" to it.name, "editor" to "drawing") }
            }
            if (bundle.layout.isNotEmpty() && layout.isEmpty()) {
                layout.putAll(bundle.layout)
            }
            if (created > 0 && !symbolsOnly) {
                connection.execute(
                    "UPDATE iot_scada_state SET layout=${connection.jsonParameter},revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0 WHERE tenant_id=?",
                    database.mapper.writeValueAsString(layout), tenant(),
                )
            }
            ScadaBundleResult(created, skipped, if (symbolsOnly) symbolState(connection) else readState(connection))
        }
    }

    /**
     * 资产变更历史：按租户查最近的变更，可选按资产收窄。
     * 只读；`assetId` 为空表示整个租户。分页参数与历史曲线一致（每页最多 100 条）。
     */
    fun changes(assetId: String?, pageNo: Int, pageSize: Int, symbolsOnly: Boolean = false): ScadaAssetChangePage {
        if (symbolsOnly) authorizeSymbolWrite() else authorize()
        require(pageNo in 1..100000 && pageSize in 1..100) { "分页参数无效" }
        val tenant = if (symbolsOnly) null else tenant()
        val owner = assetId?.let { it.toLongOrNull() ?: throw ValidationException("资产标识无效") }
        return database.read { connection ->
            val total = connection.rows(
                "SELECT count(*) FROM iot_scada_asset_change WHERE ((kind='SYMBOL' AND ?) OR (kind<>'SYMBOL' AND tenant_id=?)) AND (CAST(? AS BIGINT) IS NULL OR asset_id=?)",
                canWriteSymbols(), tenant, owner, owner,
            ) { it.getLong(1) }.single()
            val list = connection.rows(
                """SELECT id,asset_id,code,name,kind,action,revision,operator_id,changed_at,digest,content_bytes,
                          content_snapshot IS NOT NULL AS restorable
                   FROM iot_scada_asset_change
                   WHERE ((kind='SYMBOL' AND ?) OR (kind<>'SYMBOL' AND tenant_id=?)) AND (CAST(? AS BIGINT) IS NULL OR asset_id=?)
                   ORDER BY changed_at DESC,id DESC LIMIT ? OFFSET ?""",
                canWriteSymbols(), tenant, owner, owner, pageSize, (pageNo - 1) * pageSize,
            ) { row ->
                ScadaAssetChange(
                    row.getLong("id").toString(), row.getLong("asset_id").toString(),
                    row.getString("code"), row.getString("name"), row.getString("kind"),
                    row.getString("action"), row.getLong("revision").toString(),
                    row.getObject("operator_id")?.let { row.getLong("operator_id").toString() },
                    row.getString("changed_at"),
                    row.getString("digest"),
                    row.getObject("content_bytes")?.let { row.getInt("content_bytes") },
                    row.getBoolean("restorable"),
                )
            }
            ScadaAssetChangePage(list, total)
        }
    }

    /** 只向当前租户成员返回指定资产的一次历史内容；旧记录没有快照时明确拒绝。 */
    fun version(assetId: String, changeId: String, symbolsOnly: Boolean = false): ScadaAssetVersion {
        if (symbolsOnly) authorizeSymbolWrite() else authorize()
        val assetKey = assetId.toLongOrNull() ?: throw ValidationException("资产标识无效")
        val changeKey = changeId.toLongOrNull() ?: throw ValidationException("变更标识无效")
        return database.read { connection ->
            connection.rows(
                """SELECT id,asset_id,code,name,kind,revision,content_snapshot
                   FROM iot_scada_asset_change
                   WHERE id=? AND asset_id=? AND ((kind='SYMBOL' AND ?) OR (kind<>'SYMBOL' AND tenant_id=?))""",
                changeKey, assetKey, canWriteSymbols(), if (symbolsOnly) null else tenant(),
            ) { row ->
                val snapshot = row.getString("content_snapshot")
                    ?: throw BusinessException(409, "该历史记录没有内容快照，无法恢复")
                ScadaAssetVersion(
                    row.getLong("id").toString(), row.getLong("asset_id").toString(),
                    row.getString("code"), row.getString("name"), row.getString("kind"),
                    row.getLong("revision").toString(), content(snapshot),
                )
            }.singleOrNull() ?: throw NotFoundException("资产历史版本不存在")
        }
    }

    /** 试算读取保存版本与设备归属；不初始化租户、不增加修订或抢占后台运行租约。 */
    internal fun controlPreviewState(input: ScadaControlPreviewInput): ScadaPreviewState {
        authorize(write = true)
        if (input.mode !in setOf("fbd", "sfc")) {
            throw ValidationException("请选择功能块图或顺序功能图")
        }
        validateSize(input.state.orEmpty())
        return database.transaction { connection ->
            connection.lockAggregate(lockKey())
            val state = readState(connection)
            val resource = state.assets.singleOrNull { it.id == input.assetId && it.kind == "CONTROL_LOGIC" }
                ?: throw NotFoundException("控制逻辑不存在或已归档")
            requireRevision(input.expectedRevision, resource.revision)
            ScadaPreviewState(state.revision, state.assets, resource, readDevices(connection, tenant()))
        }
    }

    internal fun previewState(input: ScadaPreviewInput): ScadaPreviewState {
        authorize(write = true)
        val resource = input.resource
        validateHeader(resource.code, resource.name, resource.kind)
        validateResource(resource.kind, resource.content)
        validateSize(resource.content)
        val invalidArgument = input.arguments.any { value ->
            when (value) {
                is Number -> !value.toDouble().isFinite()
                is String -> value.length > 16384
                is Boolean -> false
                else -> true
            }
        }
        if (input.arguments.size > 16 || invalidArgument) {
            throw ValidationException("试算参数最多 16 项，仅接受数值、文本或布尔值")
        }
        return database.transaction { connection ->
            connection.lockAggregate(lockKey())
            val state = readState(connection)
            val existing = validateIdentity(state, resource)
            validateDevice(connection, resource.content)
            val draft = ScadaAsset(existing?.id ?: "draft", resource.code, resource.name, resource.kind, existing?.revision ?: "0", resource.content)
            ScadaPreviewState(state.revision, state.assets.filter { it.kind != "SCREEN" }, draft, readDevices(connection, tenant()))
        }
    }

    internal fun readDevices(connection: Connection, tenantId: Long): Set<String> = connection.rows(
        """SELECT d.id FROM iot_device d JOIN iot_node n ON n.source_type='iot_device' AND n.source_id=d.id
            WHERE d.deleted=0 AND n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id=?)""",
        tenantId,
    ) { it.getLong(1).toString() }.toSet()

    private fun validateIdentity(state: ScadaAssetState, input: ScadaResourceSave): ScadaAsset? {
        val existing = input.id?.let { id ->
            state.assets.find { it.id == id } ?: throw NotFoundException("资产不存在或不属于当前租户")
        }
        requireRevision(input.expectedRevision, existing?.revision ?: "0")
        if (existing != null && (existing.code != input.code || existing.kind != input.kind)) {
            throw ValidationException("资产标识与类型不可修改；名称可以修改")
        }
        if (state.assets.any { it.id != existing?.id && it.kind != "SCREEN" && it.code == input.code }) {
            throw BusinessException(409, "变量或函数标识已存在")
        }
        return existing
    }

    /** 大屏组件的直接设备绑定与画面绑定走同一归属校验。 */
    private fun validateDashboardDevices(connection: Connection, content: Map<String, Any?>) {
        val widgets = content["widgets"] as? List<*> ?: return
        for (widget in widgets) {
            val binding = (widget as? Map<*, *>)?.get("binding") as? Map<*, *> ?: continue
            if (binding["variableId"] == null && binding["deviceId"] != null) {
                validateDevice(connection, mapOf("source" to "DEVICE", "deviceId" to binding["deviceId"]))
            }
        }
    }

    /** 流程的设备节点归属校验：DEVICE_READ / DEVICE_WRITE 的 deviceId 必须是当前租户内的设备。 */
    private fun validateFlowDevices(connection: Connection, content: Map<String, Any?>) {
        val nodes = content["nodes"] as? List<*> ?: return
        for (node in nodes) {
            val item = node as? Map<*, *> ?: continue
            val type = item["type"] as? String ?: continue
            if (type != "DEVICE_READ" && type != "DEVICE_WRITE") {
                continue
            }
            val deviceId = (item["config"] as? Map<*, *>)?.get("deviceId") ?: continue
            validateDevice(connection, mapOf("source" to "DEVICE", "deviceId" to deviceId))
        }
    }

    private fun validateDrawingDevices(connection: Connection, content: Map<String, Any?>) {
        val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
        val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
        for (node in objects) {
            val binding = (node as? Map<*, *>)?.get("binding") as? Map<*, *> ?: continue
            if (binding["variableId"] == null && binding["deviceId"] != null) {
                validateDevice(connection, mapOf("source" to "DEVICE", "deviceId" to binding["deviceId"]))
            }
        }
    }

    /** 运行时仅取当前租户的单个接口声明，不加载图纸和全局源码图元。 */
    fun apiContent(code: String): Map<String, Any?> {
        authorize()
        return database.transaction { connection ->
            connection.rows(
                "SELECT content FROM iot_scada_asset WHERE tenant_id=? AND kind='API' AND code=? AND deleted=0",
                tenant(), code,
            ) { content(it.getString("content")) }.singleOrNull()
                ?: throw NotFoundException("接口不存在或无权访问")
        }
    }

    /** 流程列表：只返回标识、名称、启用与修订，不返回完整文档。 */
    fun flows(): List<ScadaFlowSummary> {
        authorize()
        return database.transaction { connection ->
            readState(connection).assets
                .filter { it.kind == "FLOW" }
                .map { asset ->
                    val nodes = (asset.content["nodes"] as? List<*>).orEmpty().size
                    ScadaFlowSummary(asset.id, asset.code, asset.name, asset.revision, nodes)
                }
        }
    }

    /** 读取单个流程资产；找不到时抛 404，避免把空文档当成空流程保存。 */
    fun flow(code: String): ScadaAsset {
        authorize()
        return database.transaction { connection ->
            readState(connection).assets.find { it.kind == "FLOW" && it.code == code }
                ?: throw NotFoundException("流程不存在：$code")
        }
    }

    fun deleteResource(input: ScadaResourceDelete, symbolsOnly: Boolean = false): ScadaAssetState {
        if (symbolsOnly) authorizeSymbolWrite() else authorize(write = true)
        return database.transaction { connection ->
            val previous = if (symbolsOnly) {
                connection.lockAggregate("iot.scada:symbols")
                symbolState(connection)
            } else lockedState(connection)
            val existing = previous.assets.find { it.id == input.id && it.kind != "SCREEN" }
                ?: throw NotFoundException("资产不存在")
            if (existing.kind == "SYMBOL") requireWritableSymbolCode(existing.code)
            requireRevision(input.expectedRevision, existing.revision)
            val candidates = if (existing.kind == "SYMBOL") connection.rows(
                "SELECT * FROM iot_scada_asset WHERE deleted=0", map = ::asset,
            ) else previous.assets
            val users = candidates.filter { it.id != existing.id && references(it, existing) }
            if (users.isNotEmpty()) {
                val detail = if (existing.kind == "SYMBOL") "${users.size} 项" else users.joinToString { it.name }
                throw BusinessException(409, "资产仍被引用：$detail")
            }
            archive(connection, existing)
            if (symbolsOnly) symbolState(connection) else {
                advance(connection)
                readState(connection)
            }
        }
    }

    /** 租户资产回收站按类型分页，归档历史仍沿用原资产身份。 */
    fun archived(kind: String, pageNo: Int, pageSize: Int): ScadaArchivedAssetPage {
        if (kind == "SYMBOL") authorizeSymbolWrite() else authorize()
        if (kind !in setOf("SCREEN", "VARIABLE", "FUNCTION", "SCRIPT", "FLOW", "SYMBOL", "CONTROL_LOGIC", "API") || pageNo !in 1..100000 || pageSize !in 1..100) {
            throw ValidationException("回收站类型或分页参数无效")
        }
        return database.read { connection ->
            val total = connection.rows(
                "SELECT count(*) FROM iot_scada_asset WHERE (kind='SYMBOL' OR tenant_id=?) AND kind=? AND deleted=1",
                if (kind == "SYMBOL") null else tenant(), kind,
            ) { it.getLong(1) }.single()
            val rows = connection.rows(
                """SELECT id,code,name,kind,revision FROM iot_scada_asset
                   WHERE (kind='SYMBOL' OR tenant_id=?) AND kind=? AND deleted=1
                   ORDER BY update_time DESC,id DESC LIMIT ? OFFSET ?""",
                if (kind == "SYMBOL") null else tenant(), kind, pageSize, (pageNo - 1) * pageSize,
            ) { row ->
                ScadaArchivedAsset(row.getLong("id").toString(), row.getString("code"), row.getString("name"),
                    row.getString("kind"), row.getLong("revision").toString())
            }
            ScadaArchivedAssetPage(rows, total)
        }
    }

    /** 恢复原身份，当前租户的同标识资产与依赖变化不能被旧内容覆盖。 */
    fun restoreResource(input: ScadaResourceRestore, symbolsOnly: Boolean = false): ScadaAssetState {
        if (symbolsOnly) authorizeSymbolWrite() else authorize(write = true)
        val id = input.id.toLongOrNull() ?: throw ValidationException("资产标识无效")
        return database.transaction { connection ->
            val previous = if (symbolsOnly) {
                connection.lockAggregate("iot.scada:symbols")
                symbolState(connection)
            } else lockedState(connection)
            val archived = connection.rows(
                """SELECT * FROM iot_scada_asset WHERE id=? AND (kind='SYMBOL' OR tenant_id=?)
                   AND deleted=1 AND kind IN ('SCREEN','VARIABLE','FUNCTION','SCRIPT','FLOW','SYMBOL','CONTROL_LOGIC','API')""",
                id, if (symbolsOnly) null else tenant(), map = ::asset,
            ).singleOrNull() ?: throw NotFoundException("已归档的资产不存在")
            if (archived.kind == "SYMBOL") requireWritableSymbolCode(archived.code)
            requireRevision(input.expectedRevision, archived.revision)
            if (previous.assets.any { (archived.kind == "SCREEN" || it.kind != "SCREEN") && it.code == archived.code }) {
                throw BusinessException(409, "资产标识已被占用，无法恢复：${archived.code}")
            }
            if (archived.kind == "SCREEN") {
                if (previous.assets.count { it.kind == "SCREEN" } >= 500) {
                    throw ValidationException("一个租户最多保存 500 个画面")
                }
                validateDrawingReferences(archived.content, previous.assets)
                validateDrawingDevices(connection, archived.content)
            } else {
                if (archived.kind in setOf("VARIABLE", "FUNCTION") &&
                    previous.assets.count { it.kind == "VARIABLE" || it.kind == "FUNCTION" } >= 1000) {
                    throw ValidationException("一个租户最多保存 1000 个变量与函数")
                }
                if (archived.kind == "SYMBOL" && previous.assets.count { it.kind == "SYMBOL" } >= 1000) {
                    throw ValidationException("全局目录最多保存 1000 个图库图元")
                }
                if (archived.kind == "CONTROL_LOGIC" && previous.assets.count { it.kind == "CONTROL_LOGIC" } >= 200) {
                    throw ValidationException("一个租户最多保存 200 个控制逻辑")
                }
                if (archived.kind == "API" && previous.assets.count { it.kind == "API" } >= 500) {
                    throw ValidationException("一个租户最多保存 500 个接口资产")
                }
                validateResource(archived.kind, archived.content)
                if (archived.kind == "FLOW") {
                    validateFlowDevices(connection, archived.content)
                } else {
                    validateDevice(connection, archived.content)
                }
            }
            validateSnapshots(connection, archived.kind, archived.code, archived.name, archived.content)
            validateHeader(archived.code, archived.name, archived.kind)
            validateSize(archived.content)
            guard.requireIntactBlocking(previous.assets + archived, scope = setOf(archived.code))
            connection.execute(
                "UPDATE iot_scada_asset SET deleted=0,revision=revision+1,update_time=${connection.nowSql} WHERE id=?",
                id,
            )
            recordChange(connection, id, archived.code, archived.name, archived.kind, "UPDATE",
                archived.revision.toLong() + 1, database.mapper.writeValueAsString(archived.content))
            if (archived.kind == "SCREEN") {
                val layout = previous.layout.toMutableMap()
                val views = (layout["views"] as? List<*>).orEmpty()
                if (views.none { (it as? Map<*, *>)?.get("id") == archived.code }) {
                    layout["views"] = views + mapOf("id" to archived.code, "name" to archived.name,
                        "editor" to if (archived.content.containsKey("scadaDrawing")) "drawing" else "unsupported")
                }
                val navigation = (layout["navigation"] as? Map<*, *>)?.entries
                    ?.associate { (key, value) -> key as String to value }.orEmpty().toMutableMap()
                val items = (navigation["items"] as? List<*>).orEmpty()
                if (items.none { (it as? Map<*, *>)?.get("view") == archived.code }) {
                    navigation["items"] = items + mapOf("icon" to "dashboard", "view" to archived.code,
                        "text" to archived.name, "link" to "")
                    layout["navigation"] = navigation
                }
                connection.execute(
                    "UPDATE iot_scada_state SET layout=${connection.jsonParameter} WHERE tenant_id=?",
                    database.mapper.writeValueAsString(layout), tenant(),
                )
            }
            if (symbolsOnly) symbolState(connection) else {
                advance(connection)
                readState(connection)
            }
        }
    }

    internal fun authorize(write: Boolean = false) {
        tenant()
        if (!write) {
            return
        }
        val principal = context.current.principal ?: throw AuthorizationException()
        if ("*:*" !in principal.permissions && "scada:engineering:access" !in principal.permissions) {
            throw AuthorizationException("需要工程权限")
        }
    }

    private fun tenant(): Long = context.current.visitTenantId
        ?: throw AuthorizationException("资产需要明确的租户上下文")

    private fun lockKey() = "iot.scada:${tenant()}"

    private fun lockedState(connection: Connection): ScadaAssetState {
        connection.lockAggregate("iot.scada:symbols")
        connection.lockAggregate(lockKey())
        connection.execute(
            "INSERT INTO iot_scada_state(tenant_id) VALUES (?) ON CONFLICT(tenant_id) DO NOTHING",
            tenant(),
        )
        return readState(connection)
    }

    /** `symbols` 非空表示调用方已经持有图元快照，本次不再回表读图元。 */
    internal fun readState(
        connection: Connection,
        tenantId: Long = tenant(),
        symbols: List<ScadaAsset>? = null,
    ): ScadaAssetState {
        val state = connection.rows(
            "SELECT revision,layout FROM iot_scada_state WHERE tenant_id=?",
            tenantId,
        ) { it.getLong("revision").toString() to content(it.getString("layout")) }.singleOrNull()
        val assets = connection.rows(
            "SELECT * FROM iot_scada_asset WHERE kind<>'SYMBOL' AND tenant_id=? AND deleted=0 ORDER BY kind,name,id",
            tenantId, map = ::asset,
        ) + (symbols ?: readSymbols(connection))
        return ScadaAssetState(state != null, state?.first ?: "0", assets, state?.second ?: emptyMap())
    }

    /** 写入一条资产并返回落库后的快照（新建时带回新标识与修订 1），供调用方免去回表重读。 */
    private fun persist(connection: Connection, input: ScadaResourceSave, existing: ScadaAsset?, allocatedId: Long? = null): ScadaAsset {
        validateSnapshots(connection, input.kind, input.code, input.name, input.content)
        val json = database.mapper.writeValueAsString(input.content)
        if (existing == null) {
            val id = allocatedId ?: ids.generate(null)
            connection.execute(
                """INSERT INTO iot_scada_asset(id,tenant_id,code,name,kind,content)
                   VALUES (?,?,?,?,?,${connection.jsonParameter})""",
                id, if (input.kind == "SYMBOL") 0L else tenant(), input.code, input.name, input.kind, json,
            )
            recordChange(connection, id, input.code, input.name, input.kind, "CREATE", 1, json)
            return ScadaAsset(id.toString(), input.code, input.name, input.kind, "1", input.content)
        }
        if (existing.name == input.name && existing.content == input.content) {
            return existing
        }
        val revision = existing.revision.toLong() + 1
        connection.execute(
            "UPDATE iot_scada_asset SET name=?,content=${connection.jsonParameter},revision=revision+1,update_time=${connection.nowSql} WHERE id=?",
            input.name, json, existing.id.toLong(),
        )
        recordChange(connection, existing.id.toLong(), input.code, input.name, input.kind, "UPDATE", revision, json)
        return ScadaAsset(existing.id, input.code, input.name, input.kind, revision.toString(), input.content)
    }

    private fun archive(connection: Connection, asset: ScadaAsset) {
        connection.execute(
            "UPDATE iot_scada_asset SET deleted=1,revision=revision+1,update_time=${connection.nowSql} WHERE id=?",
            asset.id.toLong(),
        )
        recordChange(connection, asset.id.toLong(), asset.code, asset.name, asset.kind, "DELETE", asset.revision.toLong() + 1,
            database.mapper.writeValueAsString(asset.content))
    }

    /**
     * 追加一条资产变更历史：谁、何时、把哪个资产改成了第几版。
     * 只在事务内调用，与资产写入同生共死；`operator_id` 取当前登录用户，后台运行没有登录态时留空。
     */
    private fun recordChange(
        connection: Connection,
        assetId: Long,
        code: String,
        name: String,
        kind: String,
        action: String,
        revision: Long,
        // 已序列化的内容：写入与历史共用同一份字节，超大图元不必再序列化一遍。
        json: String,
    ) {
        // 摘要只对内容计算（不含名称），因此改名与改内容可以区分；大小用于辨认改动规模。
        val bytes = json.toByteArray(Charsets.UTF_8)
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
            .joinToString("") { "%02x".format(it) }.take(16)
        connection.execute(
            """INSERT INTO iot_scada_asset_change(id,asset_id,tenant_id,code,name,kind,action,revision,operator_id,changed_at,digest,content_bytes,content_snapshot)
               VALUES (?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,?,?,?)""",
            ids.generate(null), assetId, if (kind == "SYMBOL") 0L else tenant(), code, name, kind, action, revision,
            context.current.principal?.userId, digest, bytes.size, String(bytes, Charsets.UTF_8),
        )
    }

    private fun advance(connection: Connection) {
        connection.execute("UPDATE iot_scada_state SET revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0 WHERE tenant_id=?", tenant())
    }

    /** 包格式与规模的基本约束：计划与导入共用，避免两边判定不一致。 */
    private fun requireBundle(bundle: ScadaBundle) {
        if (bundle.format != SCADA_BUNDLE_FORMAT) {
            throw ValidationException("不是本平台的工程包")
        }
        if (bundle.version != SCADA_BUNDLE_VERSION) {
            throw ValidationException("工程包版本不受支持：${bundle.version}")
        }
        if (bundle.assets.isEmpty() || bundle.assets.size > SCADA_BUNDLE_MAX_ASSETS) {
            throw ValidationException("工程包资产数量不合理")
        }
        val duplicates = bundle.assets.groupBy { it.code }.filterValues { it.size > 1 }.keys
        if (duplicates.isNotEmpty()) {
            throw ValidationException("工程包内标识重复：" + duplicates.joinToString("、").take(120))
        }
    }

    /**
     * 计划阶段的候选冲突：内容非法、设备越权、引用完整性不通过。
     * 逐项收集而不是抛第一个异常，界面才能一次看清所有问题。
     */
    private fun conflictCodes(
        connection: Connection,
        restored: List<ScadaAsset>,
        universe: List<ScadaAsset>,
    ): List<Pair<String, String>> = buildList {
        for (asset in restored) {
            runCatching {
                validateHeader(asset.code, asset.name, asset.kind)
                validateSize(asset.content)
                validateSnapshots(connection, asset.kind, asset.code, asset.name, asset.content)
                when (asset.kind) {
                    "SCREEN" -> {
                        validateDrawingReferences(asset.content, universe)
                        validateDrawingDevices(connection, asset.content)
                    }
                    "VARIABLE" -> {
                        validateResource(asset.kind, asset.content)
                        validateDevice(connection, asset.content)
                    }
                    "DASHBOARD" -> {
                        validateResource(asset.kind, asset.content)
                        validateDashboardDevices(connection, asset.content)
                    }
                    "FLOW" -> {
                        validateResource(asset.kind, asset.content)
                        validateFlowDevices(connection, asset.content)
                    }
                    else -> {
                        validateResource(asset.kind, asset.content)
                        validateDashboardDevices(connection, asset.content)
                    }
                }
            }.onFailure { add(asset.code to (it.message ?: "内容不合法")) }
        }
        runCatching { guard.requireIntactBlocking(universe, scope = restored.map { it.code }.toSet()) }
            .onFailure { failure ->
                // 引用完整性是一次整体判定，归到本次导入的资产上，说明清楚是哪一类问题。
                val reason = failure.message?.removePrefix("画面引用校验未通过：") ?: "引用完整性不通过"
                restored.forEach { asset -> add(asset.code to reason) }
            }
    }

    private fun validateDevice(connection: Connection, content: Map<String, Any?>) {
        if (content["source"] != "DEVICE") {
            return
        }
        val id = (content["deviceId"] as? String)?.toLongOrNull()
            ?: throw ValidationException("设备变量需要有效的设备标识")
        val found = connection.rows(
            """SELECT d.id FROM iot_device d JOIN iot_node n ON n.source_type='iot_device' AND n.source_id=d.id
                WHERE d.id=? AND d.deleted=0 AND n.archived=false
                AND (n.tenant_id IS NULL OR n.tenant_id=?)""",
            id, tenant(),
        ) { it.getLong(1) }.isNotEmpty()
        if (!found) {
            throw AuthorizationException("变量只能引用当前租户内的设备")
        }
    }

    /** 内容核验在同一事务内读取真实版本，禁止凭客户端声明的版本身份信任快照。 */
    private fun validateSnapshots(connection: Connection, kind: String, code: String, name: String, content: Map<String, Any?>) {
        if (kind == "SYMBOL") {
            if (content.containsKey("assetVersion")) {
                throw ValidationException("保存根图元不能携带自身 assetVersion")
            }
            val root = content + mapOf("code" to code, "name" to name)
            validateSymbolSnapshot(root) { snapshot ->
                if (snapshot !== root) {
                    verifySnapshotVersion(connection, snapshot)
                }
            }
        }
        if (kind == "SCREEN") {
            drawingSymbolSnapshots(content).forEach { snapshot ->
                validateSymbolSnapshot(snapshot) { verifySnapshotVersion(connection, it) }
            }
        }
    }

    private fun verifySnapshotVersion(connection: Connection, snapshot: Map<String, Any?>) {
        val code = snapshot["code"] as String
        val version = snapshot["assetVersion"] as? Map<*, *>
        if (!code.startsWith("custom_")) {
            if (snapshot.containsKey("assetVersion")) {
                throw ValidationException("内置图元不能声明资产版本")
            }
            return
        }
        val id = version?.get("id") as? String
        val revision = version?.get("revision") as? Number
        if (version?.keys != setOf("id", "revision") || id == null || !Regex("[A-Za-z0-9_-]{1,80}").matches(id) ||
            revision == null || revision.toDouble() < 1 || revision.toDouble() > 9007199254740991.0 ||
            revision.toDouble() != revision.toLong().toDouble()) {
            throw ValidationException("自定义图元快照需要真实的资产 id 和整数 revision")
        }
        val assetKey = id.toLongOrNull()?.takeIf { it > 0 }
            ?: throw ValidationException("图元快照资产 id 无效：$code")
        val current = connection.rows(
            "SELECT code,name,content FROM iot_scada_asset WHERE id=? AND revision=? AND kind='SYMBOL'",
            assetKey, revision.toLong(),
        ) { Triple(it.getString("code"), it.getString("name"), content(it.getString("content"))) }.singleOrNull()
        val stored = current ?: connection.rows(
            "SELECT code,name,content_snapshot FROM iot_scada_asset_change WHERE asset_id=? AND revision=? AND kind='SYMBOL' AND content_snapshot IS NOT NULL",
            assetKey, revision.toLong(),
        ) { Triple(it.getString("code"), it.getString("name"), content(it.getString("content_snapshot"))) }.singleOrNull()
        if (stored == null) {
            throw ValidationException("图元快照版本不存在：$code")
        }
        val expected = stored.third + mapOf("code" to stored.first, "name" to stored.second)
        val actual = snapshot - "assetVersion"
        if (normalizedSnapshot(expected) != normalizedSnapshot(actual)) {
            throw ValidationException("图元快照内容与真实资产版本不一致：$code")
        }
    }

    /**
     * 空参数是前端规范化时补充的默认值，其余内容逐字段比较。
     * 直接比对规范化后的 Map：这些快照动辄数 MB，先转成 Json 树再比较要多分配一整份结构。
     */
    private fun normalizedSnapshot(value: Map<String, Any?>): Map<String, Any?> {
        val normalized = value.toMutableMap()
        for (field in listOf("html", "template")) {
            val renderer = value[field] as? Map<*, *> ?: continue
            if (!renderer.containsKey("parameters")) {
                normalized[field] = renderer + mapOf("parameters" to emptyList<Any>())
            }
        }
        val chart = value["chart"] as? Map<*, *>
        if (chart != null && !chart.containsKey("decimals")) {
            normalized["chart"] = chart + mapOf("decimals" to 1)
        }
        val html = normalized["html"] as? Map<*, *>
        if (html?.get("script") is String && (html["script"] as String).isBlank()) {
            normalized["html"] = html - "script"
        }
        return normalized
    }

    private fun validateSize(value: Map<String, Any?>) {
        if (database.mapper.writeValueAsBytes(value).size > 4 * 1024 * 1024) {
            throw ValidationException("单项资产内容不得超过 4 MiB")
        }
    }

    /**
     * 用刚写入的快照替换同一标识的旧快照，并按 `readSymbols` 的 `ORDER BY name,id` 重新落位：
     * 改名会换位置，新建要插进对应位置，否则保存返回的目录与回表结果次序不一致。
     * 比较用 JVM 字符串序；库里的排序规则只在非 ASCII 名称上可能有差异，标识与修订不受影响。
     */
    private fun List<ScadaAsset>.replacing(saved: ScadaAsset): List<ScadaAsset> {
        val rest = filterNot { it.id == saved.id }
        val order = saved.id.toLongOrNull() ?: Long.MAX_VALUE
        val index = rest.indexOfFirst {
            it.name > saved.name || (it.name == saved.name && (it.id.toLongOrNull() ?: Long.MAX_VALUE) > order)
        }
        return if (index < 0) rest + saved else rest.toMutableList().apply { add(index, saved) }
    }

    private fun asset(row: ResultSet) = ScadaAsset(
        row.getLong("id").toString(), row.getString("code"), row.getString("name"),
        row.getString("kind"), row.getLong("revision").toString(), content(row.getString("content")),
    )

    @Suppress("UNCHECKED_CAST")
    private fun content(json: String): Map<String, Any?> = database.mapper.readValue(json, Map::class.java) as Map<String, Any?>
}

private fun kindLabel(kind: String): String = when (kind) {
    "SCREEN" -> "画面"
    "VARIABLE" -> "位号"
    "FUNCTION" -> "函数"
    "DASHBOARD" -> "大屏"
    "FLOW" -> "流程"
    "SCRIPT" -> "脚本"
    "SYMBOL" -> "图元"
    "CONTROL_LOGIC" -> "控制逻辑"
    "API" -> "接口"
    else -> kind
}

private data class DefaultScadaApi(
    val code: String,
    val name: String,
    val content: Map<String, Any?>,
)

private val DEFAULT_SCADA_PAGE_APIS = listOf(
    DefaultScadaApi(
        code = "scada_page_read",
        name = "读取发布页面",
        content = mapOf(
            "transport" to "host",
            "method" to "GET",
            "url" to "/iot/scada-asset/pages/{{code}}",
            "params" to "{{params}}",
        ),
    ),
    DefaultScadaApi(
        code = "scada_page_history",
        name = "读取发布历史",
        content = mapOf(
            "transport" to "host",
            "method" to "GET",
            "url" to "/iot/scada-asset/pages/{{code}}/history",
            "params" to "{{params}}",
        ),
    ),
    DefaultScadaApi(
        code = "scada_page_publish",
        name = "发布页面",
        content = mapOf(
            "transport" to "host",
            "method" to "POST",
            "url" to "/iot/scada-asset/pages",
            "data" to "{{data}}",
        ),
    ),
    DefaultScadaApi(
        code = "scada_page_rollback",
        name = "回滚发布页面",
        content = mapOf(
            "transport" to "host",
            "method" to "POST",
            "url" to "/iot/scada-asset/pages/{{code}}/rollback",
            "data" to "{{data}}",
        ),
    ),
    DefaultScadaApi(
        code = "page_api_7d99c3fec2169696c7e3",
        name = "读取个人资料",
        content = mapOf(
            "transport" to "host",
            "method" to "GET",
            "url" to "/system/user/profile/get",
        ),
    ),
    DefaultScadaApi(
        code = "page_api_0a36a5119818202dee10",
        name = "读取当前权限",
        content = mapOf(
            "transport" to "host",
            "method" to "GET",
            "url" to "/system/auth/get-permission-info",
        ),
    ),
    DefaultScadaApi(
        code = "page_api_07bf0a60bd2125c436e2",
        name = "上传头像",
        content = mapOf(
            "transport" to "host",
            "method" to "POST",
            "url" to "/infra/file/upload",
            "requestType" to "multipart",
        ),
    ),
    DefaultScadaApi(
        code = "page_api_3153e05ddfb1a9caeb3d",
        name = "更新个人资料",
        content = mapOf(
            "transport" to "host",
            "method" to "PUT",
            "url" to "/system/user/profile/update",
            "data" to "{{data}}",
        ),
    ),
    DefaultScadaApi(
        code = "page_api_27a2a0246513954b8ac6",
        name = "更新登录密码",
        content = mapOf(
            "transport" to "host",
            "method" to "PUT",
            "url" to "/system/user/profile/update-password",
            "data" to "{{data}}",
        ),
    ),
)

private fun requireRevision(expected: String, actual: String) {
    if (expected != actual) {
        throw BusinessException(409, "资产已被其他成员修改，请保留草稿并重新加载")
    }
}
