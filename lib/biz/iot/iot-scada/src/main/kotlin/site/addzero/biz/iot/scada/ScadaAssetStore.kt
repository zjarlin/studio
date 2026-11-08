package site.addzero.biz.iot.scada

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.project.ProjectAccess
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

/** 配置修订、项目隔离、图身份和批量画面保存必须在同一事务中完成。 */
@Single
class ScadaAssetStore(
    private val database: AssemblyDatabase,
    private val access: ProjectAccess,
    private val context: CallContextProvider,
    // 默认实例只在没有依赖注入的测试与脚本里使用；应用内由 Koin 注入同一单例。
    private val guard: ScadaReferenceGuard = ScadaReferenceGuard(NodeScadaEvaluator(ScadaNodeSettings())),
) {
    private val ids = SnowflakeIdGenerator()

    fun state(projectId: String): ScadaAssetState {
        authorize(projectId)
        return database.transaction { connection ->
            connection.lockAggregate(lockKey(projectId))
            readState(connection, projectId)
        }
    }

    fun saveDrawings(projectId: String, input: ScadaDrawingSave): ScadaAssetState {
        authorize(projectId, write = true)
        if (input.views.size > 500) {
            throw ValidationException("一个项目最多保存 500 个画面")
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
            val previous = lockedState(connection, projectId)
            requireRevision(input.expectedRevision, previous.revision)
            val existing = previous.assets.filter { it.kind == "SCREEN" }.associateBy { it.code }
            val incomingAssets = incoming.map {
                ScadaAsset("draft:${it.code}", it.code, it.name, it.kind, "0", it.content)
            }
            val validationAssets = previous.assets.filter { it.kind != "SCREEN" } + incomingAssets
            for (item in incoming) {
                validateDrawingReferences(item.content, validationAssets)
                validateDrawingDevices(connection, projectId, item.content)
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
                persist(connection, projectId, item, existing[item.code])
            }
            val codes = incoming.map { it.code }.toSet()
            for (asset in existing.values.filter { it.code !in codes }) {
                archive(connection, projectId, asset)
            }
            connection.execute(
                "UPDATE iot_scada_state SET layout=${connection.jsonParameter},revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0 WHERE project_id=? AND tenant_id=?",
                database.mapper.writeValueAsString(input.layout), projectId.toLong(), tenant(),
            )
            readState(connection, projectId)
        }
    }

    fun saveResource(projectId: String, input: ScadaResourceSave): ScadaAssetState {
        authorize(projectId, write = true)
        validateHeader(input.code, input.name, input.kind)
        validateResource(input.kind, input.content)
        validateSize(input.content)
        return database.transaction { connection ->
            val previous = lockedState(connection, projectId)
            val existing = validateIdentity(previous, input)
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
                val maximum = when {
                    dashboard -> 200
                    symbol -> 500
                    control -> 200
                    api -> 500
                    else -> 1000
                }
                if (previous.assets.count { it.kind in counted } >= maximum) {
                    throw ValidationException(
                        when {
                            dashboard -> "一个项目最多保存 200 个大屏"
                            symbol -> "一个项目最多保存 500 个图库图元"
                            control -> "一个项目最多保存 200 个控制逻辑"
                            api -> "一个项目最多保存 500 个接口资产"
                            else -> "一个项目最多保存 1000 个变量与函数"
                        },
                    )
                }
            }
            if (dashboard) {
                // 大屏只保存引用与摆放，变量与设备归属仍在保存前校验。
                validateDashboardReferences(input.content, previous.assets)
                validateDashboardDevices(connection, projectId, input.content)
            } else if (input.kind == "FLOW") {
                // 流程的设备读写节点只能引用当前项目内的设备。
                validateFlowDevices(connection, projectId, input.content)
            } else {
                validateDevice(connection, projectId, input.content)
            }
            // 悬空引用与循环依赖在这里整批拒绝；候选集合是「其他资产 + 本次写入的内容」。
            val candidate = ScadaAsset(existing?.id ?: "draft:${input.code}", input.code, input.name, input.kind, "0", input.content)
            guard.requireIntactBlocking(
                previous.assets.filter { it.id != existing?.id } + candidate,
                scope = setOf(input.code),
            )
            if (existing != null && existing.name == input.name && existing.content == input.content) {
                return@transaction previous
            }
            persist(connection, projectId, input, existing)
            advance(connection, projectId)
            readState(connection, projectId)
        }
    }

    /** 运行画面只能改内部变量的当前值；类型、引用和项目修订仍走资产事务。 */
    fun setInternalVariable(projectId: String, code: String, value: Any?): ScadaAssetState {
        authorize(projectId, write = true)
        return database.transaction { connection ->
            val previous = lockedState(connection, projectId)
            val existing = previous.assets.find { it.kind == "VARIABLE" && it.code == code }
                ?: throw NotFoundException("变量不存在或不属于当前项目：$code")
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
                projectId,
                ScadaResourceSave(existing.id, existing.revision, existing.code, existing.name, existing.kind, content),
                existing,
            )
            advance(connection, projectId)
            readState(connection, projectId)
        }
    }

    /** 变量点表预览：只读当前保存版本与设备归属，返回新增/修改/未变化/删除与逐行问题。 */
    fun variableTable(projectId: String, input: ScadaTableInput): ScadaTablePlan {
        authorize(projectId)
        return database.read { connection ->
            val state = readState(connection, projectId)
            planVariableTable(input.text, state.assets, readDevices(connection, projectId, tenant()), state.revision, input.deleteMissing)
        }
    }

    /** 变量点表导出与导入同一列顺序，导出的文本可以直接再次导入。 */
    fun exportVariableTable(projectId: String): ScadaTableExport {
        authorize(projectId)
        return database.read { connection -> ScadaTableExport(exportVariableTable(readState(connection, projectId).assets)) }
    }

    fun saveVariableTable(projectId: String, input: ScadaTableSave): ScadaAssetState = saveTable(projectId, input, "VARIABLE")

    /** 函数点表预览：函数不引用设备归属，只读当前保存版本。 */
    fun functionTable(projectId: String, input: ScadaTableInput): ScadaTablePlan {
        authorize(projectId)
        return database.read { connection ->
            val state = readState(connection, projectId)
            planFunctionTable(input.text, state.assets, state.revision, input.deleteMissing)
        }
    }

    fun exportFunctionTable(projectId: String): ScadaTableExport {
        authorize(projectId)
        return database.read { connection -> ScadaTableExport(exportFunctionTable(readState(connection, projectId).assets)) }
    }

    fun saveFunctionTable(projectId: String, input: ScadaTableSave): ScadaAssetState = saveTable(projectId, input, "FUNCTION")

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

    /** 点表提交共用实现：整批校验通过才写入，任一行有问题都不落库，也不增加项目修订。 */
    private fun saveTable(projectId: String, input: ScadaTableSave, kind: String): ScadaAssetState {
        authorize(projectId, write = true)
        return database.transaction { connection ->
            val previous = lockedState(connection, projectId)
            requireRevision(input.expectedRevision, previous.revision)
            val devices = if (kind == "VARIABLE") readDevices(connection, projectId, tenant()) else emptySet()
            val plan = planTable(kind, input.text, previous.assets, devices, previous.revision, input.deleteMissing)
            if (plan.issues.isNotEmpty()) {
                throw ValidationException("点表校验未通过：" + plan.issues.take(3).joinToString("；") { "第 ${it.line} 行 ${it.message}" })
            }
            if (plan.rows.isEmpty()) {
                throw ValidationException(if (kind == "VARIABLE") "点表没有可保存的变量" else "点表没有可保存的函数")
            }
            val rows = parseTable(kind, input.text, input.deleteMissing).associateBy { it.code }
            val existing = previous.assets.filter { it.kind == kind }.associateBy { it.code }
            // 未变化的行不写入、不增加资产修订；整批没有变化时也不惊动项目修订与后台运行。
            val changed = plan.rows.filter { it.action == "CREATE" || it.action == "UPDATE" }
            // 点表整批替换：先按「本次提交后的项目资产」拼出候选集合，再做一次引用完整性检查。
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
                persist(connection, projectId, resource, existing[row.code])
            }
            // 删除只作用于点表中缺失且未被引用的现有资产；引用方在计划阶段已被拦下。
            val removals = plan.rows.filter { it.action == "DELETE" }
            for (row in removals) {
                existing[row.code]?.let { archive(connection, projectId, it) }
            }
            if (changed.isNotEmpty() || removals.isNotEmpty()) {
                advance(connection, projectId)
            }
            readState(connection, projectId)
        }
    }

    /** 导出工程包：只读当前保存版本，引用写成位号标识，可离线保存或迁移到别的项目。 */
    fun exportBundle(projectId: String): ScadaBundle {
        authorize(projectId)
        return database.read { connection ->
            val state = readState(connection, projectId)
            exportBundle(state.assets, state.layout, state.revision, System.currentTimeMillis())
        }
    }

    /**
     * 工程包导入计划：只读，不写库、不增加项目修订。
     * 与提交走同一份判定，因此「先预览再导入」不会出现预览通过而提交失败的分歧。
     */
    fun planBundle(projectId: String, bundle: ScadaBundle, overwrite: Boolean = false): ScadaBundlePlan {
        authorize(projectId, write = true)
        requireBundle(bundle)
        return database.transaction { connection ->
            val previous = lockedState(connection, projectId)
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
                        conflicts += ScadaBundleConflict(asset.code, asset.name, "目标项目里已有同标识的${kindLabel(current.kind)}，类型不一致")
                        items += ScadaBundlePlanItem(asset.code, asset.name, asset.kind, "CONFLICT", "类型不一致")
                    }
                    current != null && !overwrite -> {
                        skipped += 1
                        items += ScadaBundlePlanItem(asset.code, asset.name, asset.kind, "SKIP", "已存在同标识资产，默认不覆盖")
                    }
                    else -> {
                        if (current == null) creates += 1 else updates += 1
                        items += ScadaBundlePlanItem(asset.code, asset.name, asset.kind, if (current == null) "CREATE" else "UPDATE")
                        // 计划不分配真实主键：覆盖时沿用目标项目已有身份，新建时用 draft 身份。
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
                conflicts += ScadaBundleConflict("controls", "控制逻辑", "一个项目最多保存 200 个控制逻辑")
            }
            if (universe.count { it.kind == "API" } > 500) {
                conflicts += ScadaBundleConflict("apis", "接口资产", "一个项目最多保存 500 个接口资产")
            }
            conflictCodes(connection, projectId, restored, universe).forEach { (code, reason) ->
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
    fun importBundle(projectId: String, bundle: ScadaBundle, overwrite: Boolean = false): ScadaBundleResult {
        authorize(projectId, write = true)
        requireBundle(bundle)
        return database.transaction { connection ->
            val previous = lockedState(connection, projectId)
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
                    throw ValidationException("标识 ${asset.code} 在目标项目里已是${current.kind}，类型不一致")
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
                return@transaction ScadaBundleResult(0, skipped, readState(connection, projectId))
            }
            // 整包校验：任一资产不合法或引用缺失都不落库，也不改动目标项目已有内容。
            val universe = previous.assets.filter { it.code !in restored.map { item -> item.code } } + restored
            if (universe.count { it.kind == "CONTROL_LOGIC" } > 200) {
                throw ValidationException("一个项目最多保存 200 个控制逻辑")
            }
            if (universe.count { it.kind == "API" } > 500) {
                throw ValidationException("一个项目最多保存 500 个接口资产")
            }
            for (asset in restored) {
                validateHeader(asset.code, asset.name, asset.kind)
                validateSize(asset.content)
                when (asset.kind) {
                    "SCREEN" -> {
                        validateDrawingReferences(asset.content, universe)
                        validateDrawingDevices(connection, projectId, asset.content)
                    }
                    "VARIABLE" -> {
                        validateResource(asset.kind, asset.content)
                        validateDevice(connection, projectId, asset.content)
                    }
                    "DASHBOARD" -> {
                        validateResource(asset.kind, asset.content)
                        validateDashboardDevices(connection, projectId, asset.content)
                    }
                    else -> {
                        // 流程与脚本：内容校验 + 设备归属（脚本无设备节点，这里对空集合安全）。
                        validateResource(asset.kind, asset.content)
                        validateFlowDevices(connection, projectId, asset.content)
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
                persist(connection, projectId, input, current, allocatedIds[asset.code])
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
            if (created > 0) {
                connection.execute(
                    "UPDATE iot_scada_state SET layout=${connection.jsonParameter},revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0 WHERE project_id=? AND tenant_id=?",
                    database.mapper.writeValueAsString(layout), projectId.toLong(), tenant(),
                )
            }
            ScadaBundleResult(created, skipped, readState(connection, projectId))
        }
    }

    /**
     * 资产变更历史：按项目查最近的变更，可选按资产收窄。
     * 只读；`assetId` 为空表示整个项目。分页参数与历史曲线一致（每页最多 100 条）。
     */
    fun changes(projectId: String, assetId: String?, pageNo: Int, pageSize: Int): ScadaAssetChangePage {
        authorize(projectId)
        require(pageNo in 1..100000 && pageSize in 1..100) { "分页参数无效" }
        val tenant = tenant()
        val owner = assetId?.toLongOrNull()
        return database.read { connection ->
            val total = connection.rows(
                "SELECT count(*) FROM iot_scada_asset_change WHERE project_id=? AND tenant_id=? AND (CAST(? AS BIGINT) IS NULL OR asset_id=?)",
                projectId.toLong(), tenant, owner, owner,
            ) { it.getLong(1) }.single()
            val list = connection.rows(
                """SELECT id,asset_id,code,name,kind,action,revision,operator_id,changed_at,digest,content_bytes,
                          content_snapshot IS NOT NULL AS restorable
                   FROM iot_scada_asset_change
                   WHERE project_id=? AND tenant_id=? AND (CAST(? AS BIGINT) IS NULL OR asset_id=?)
                   ORDER BY changed_at DESC,id DESC LIMIT ? OFFSET ?""",
                projectId.toLong(), tenant, owner, owner, pageSize, (pageNo - 1) * pageSize,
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

    /** 只向当前项目成员返回指定资产的一次历史内容；旧记录没有快照时明确拒绝。 */
    fun version(projectId: String, assetId: String, changeId: String): ScadaAssetVersion {
        authorize(projectId)
        val assetKey = assetId.toLongOrNull() ?: throw ValidationException("资产标识无效")
        val changeKey = changeId.toLongOrNull() ?: throw ValidationException("变更标识无效")
        return database.read { connection ->
            connection.rows(
                """SELECT id,asset_id,code,name,kind,revision,content_snapshot
                   FROM iot_scada_asset_change
                   WHERE id=? AND asset_id=? AND project_id=? AND tenant_id=?""",
                changeKey, assetKey, projectId.toLong(), tenant(),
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

    /** 试算读取保存版本与设备归属；不初始化项目、不增加修订或抢占后台运行租约。 */
    internal fun controlPreviewState(projectId: String, input: ScadaControlPreviewInput): ScadaPreviewState {
        authorize(projectId, write = true)
        if (input.mode !in setOf("fbd", "sfc")) {
            throw ValidationException("请选择功能块图或顺序功能图")
        }
        validateSize(input.state.orEmpty())
        return database.transaction { connection ->
            connection.lockAggregate(lockKey(projectId))
            val state = readState(connection, projectId)
            val resource = state.assets.singleOrNull { it.id == input.assetId && it.kind == "CONTROL_LOGIC" }
                ?: throw NotFoundException("控制逻辑不存在或已归档")
            requireRevision(input.expectedRevision, resource.revision)
            ScadaPreviewState(state.revision, state.assets, resource, readDevices(connection, projectId, tenant()))
        }
    }

    internal fun previewState(projectId: String, input: ScadaPreviewInput): ScadaPreviewState {
        authorize(projectId, write = true)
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
            connection.lockAggregate(lockKey(projectId))
            val state = readState(connection, projectId)
            val existing = validateIdentity(state, resource)
            validateDevice(connection, projectId, resource.content)
            val draft = ScadaAsset(existing?.id ?: "draft", resource.code, resource.name, resource.kind, existing?.revision ?: "0", resource.content)
            ScadaPreviewState(state.revision, state.assets.filter { it.kind != "SCREEN" }, draft, readDevices(connection, projectId, tenant()))
        }
    }

    internal fun readDevices(connection: Connection, projectId: String, tenantId: Long): Set<String> = connection.rows(
        """SELECT d.id FROM iot_device d JOIN iot_node n ON n.source_type='iot_device' AND n.source_id=d.id
            WHERE d.project_id=? AND d.deleted=0 AND n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id=?)""",
        projectId.toLong(), tenantId,
    ) { it.getLong(1).toString() }.toSet()

    private fun validateIdentity(state: ScadaAssetState, input: ScadaResourceSave): ScadaAsset? {
        val existing = input.id?.let { id ->
            state.assets.find { it.id == id } ?: throw NotFoundException("资产不存在或不属于当前项目")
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

    internal fun importSnapshot(projectId: String, input: ScadaImportInput): ScadaImportSnapshot {
        authorize(projectId, write = true)
        authorize(input.sourceProjectId)
        if (projectId == input.sourceProjectId) {
            throw ValidationException("来源项目不能与当前项目相同")
        }
        if (input.modules.isEmpty() || input.modules.size > 8 || input.modules.any { it !in setOf("views", "variables", "functions", "scripts", "flows", "dashboards", "symbols", "controls") }) {
            throw ValidationException("请选择画面、变量、函数、脚本、流程、大屏或项目图库")
        }
        if (input.reuseIds.size > 1000 || input.bindings.size > 5000 || input.reuseIds.any { it.toLongOrNull() == null }) {
            throw ValidationException("引入选择无效或超出限制")
        }
        val invalidBinding = input.bindings.any {
            it.sourceDeviceId.toLongOrNull() == null || it.sourceKey.isBlank() || it.sourceKey.length > 255 ||
                (it.deviceId.isNotEmpty() && it.deviceId.toLongOrNull() == null) || it.key.length > 255
        }
        if (invalidBinding) {
            throw ValidationException("设备点位映射无效")
        }
        return database.transaction { connection ->
            lockImport(connection, projectId, input.sourceProjectId)
            ScadaImportSnapshot(readState(connection, input.sourceProjectId), readState(connection, projectId),
                readDevices(connection, projectId, tenant()))
        }
    }

    internal fun importAssets(projectId: String, sourceProjectId: String, snapshot: ScadaImportSnapshot, plan: ScadaImportPlan): ScadaAssetState {
        authorize(projectId, write = true)
        authorize(sourceProjectId)
        return database.transaction { connection ->
            lockImport(connection, projectId, sourceProjectId)
            val source = readState(connection, sourceProjectId)
            val target = readState(connection, projectId)
            requireImportRevision(snapshot.source.revision, source.revision)
            requireImportRevision(snapshot.target.revision, target.revision)
            val identities = plan.assets.associate { it.id to ids.generate(null).toString() }.toMutableMap()
            plan.items.filter { it.action == "REUSE" }.forEach { item ->
                identities[item.id] = item.targetId ?: throw ValidationException("复用资产缺少目标身份")
            }
            val created = plan.assets.map { asset -> asset.copy(id = identities.getValue(asset.id), revision = "1", content = asset.importContent(identities)) }
            val all = target.assets + created
            for (asset in created) {
                validateHeader(asset.code, asset.name, asset.kind)
                validateSize(asset.content)
                when (asset.kind) {
                    "SCREEN" -> {
                        validateDrawingReferences(asset.content, all)
                        validateDrawingDevices(connection, projectId, asset.content)
                    }
                    "FLOW" -> {
                        validateResource(asset.kind, asset.content)
                        validateFlowDevices(connection, projectId, asset.content)
                    }
                    "DASHBOARD" -> {
                        validateResource(asset.kind, asset.content)
                        validateDashboardReferences(asset.content, all)
                        validateDashboardDevices(connection, projectId, asset.content)
                    }
                    else -> {
                        validateResource(asset.kind, asset.content)
                        validateDevice(connection, projectId, asset.content)
                    }
                }
            }
            validateSize(plan.layout)
            // 只有校验全部通过才初始化目标状态；失败时整个事务回滚，源项目始终只读。
            lockedState(connection, projectId)
            guard.requireIntactBlocking(all, scope = created.map { it.code }.toSet())
            for (asset in created) {
                val input = ScadaResourceSave(expectedRevision = "0", code = asset.code, name = asset.name, kind = asset.kind, content = asset.content)
                persist(connection, projectId, input, null, asset.id.toLong())
            }
            connection.execute("UPDATE iot_scada_state SET layout=${connection.jsonParameter} WHERE project_id=? AND tenant_id=?",
                database.mapper.writeValueAsString(plan.layout), projectId.toLong(), tenant())
            advance(connection, projectId)
            readState(connection, projectId)
        }
    }

    private fun lockImport(connection: Connection, projectId: String, sourceProjectId: String) {
        listOf(projectId, sourceProjectId).sorted().forEach { connection.lockAggregate(lockKey(it)) }
    }

    /** 大屏组件的直接设备绑定与画面绑定走同一归属校验。 */
    private fun validateDashboardDevices(connection: Connection, projectId: String, content: Map<String, Any?>) {
        val widgets = content["widgets"] as? List<*> ?: return
        for (widget in widgets) {
            val binding = (widget as? Map<*, *>)?.get("binding") as? Map<*, *> ?: continue
            if (binding["variableId"] == null && binding["deviceId"] != null) {
                validateDevice(connection, projectId, mapOf("source" to "DEVICE", "deviceId" to binding["deviceId"]))
            }
        }
    }

    /** 流程的设备节点归属校验：DEVICE_READ / DEVICE_WRITE 的 deviceId 必须是当前项目内的设备。 */
    private fun validateFlowDevices(connection: Connection, projectId: String, content: Map<String, Any?>) {
        val nodes = content["nodes"] as? List<*> ?: return
        for (node in nodes) {
            val item = node as? Map<*, *> ?: continue
            val type = item["type"] as? String ?: continue
            if (type != "DEVICE_READ" && type != "DEVICE_WRITE") {
                continue
            }
            val deviceId = (item["config"] as? Map<*, *>)?.get("deviceId") ?: continue
            validateDevice(connection, projectId, mapOf("source" to "DEVICE", "deviceId" to deviceId))
        }
    }

    private fun validateDrawingDevices(connection: Connection, projectId: String, content: Map<String, Any?>) {
        val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
        val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
        for (node in objects) {
            val binding = (node as? Map<*, *>)?.get("binding") as? Map<*, *> ?: continue
            if (binding["variableId"] == null && binding["deviceId"] != null) {
                validateDevice(connection, projectId, mapOf("source" to "DEVICE", "deviceId" to binding["deviceId"]))
            }
        }
    }

    /** 流程列表：只返回标识、名称、启用与修订，不返回完整文档。 */
    fun flows(projectId: String): List<ScadaFlowSummary> {
        authorize(projectId)
        return database.transaction { connection ->
            readState(connection, projectId).assets
                .filter { it.kind == "FLOW" }
                .map { asset ->
                    val nodes = (asset.content["nodes"] as? List<*>).orEmpty().size
                    ScadaFlowSummary(asset.id, asset.code, asset.name, asset.revision, nodes)
                }
        }
    }

    /** 读取单个流程资产；找不到时抛 404，避免把空文档当成空流程保存。 */
    fun flow(projectId: String, code: String): ScadaAsset {
        authorize(projectId)
        return database.transaction { connection ->
            readState(connection, projectId).assets.find { it.kind == "FLOW" && it.code == code }
                ?: throw NotFoundException("流程不存在：$code")
        }
    }

    fun deleteResource(projectId: String, input: ScadaResourceDelete): ScadaAssetState {
        authorize(projectId, write = true)
        return database.transaction { connection ->
            val previous = lockedState(connection, projectId)
            val existing = previous.assets.find { it.id == input.id && it.kind != "SCREEN" }
                ?: throw NotFoundException("资产不存在")
            requireRevision(input.expectedRevision, existing.revision)
            val users = previous.assets.filter { it.id != existing.id && references(it, existing) }
            if (users.isNotEmpty()) {
                throw BusinessException(409, "资产仍被引用：${users.joinToString { it.name }}")
            }
            archive(connection, projectId, existing)
            advance(connection, projectId)
            readState(connection, projectId)
        }
    }

    /** 项目资产回收站按类型分页，归档历史仍沿用原资产身份。 */
    fun archived(projectId: String, kind: String, pageNo: Int, pageSize: Int): ScadaArchivedAssetPage {
        authorize(projectId)
        if (kind !in setOf("SCREEN", "VARIABLE", "FUNCTION", "SCRIPT", "FLOW", "SYMBOL", "CONTROL_LOGIC", "API") || pageNo !in 1..100000 || pageSize !in 1..100) {
            throw ValidationException("回收站类型或分页参数无效")
        }
        return database.read { connection ->
            val total = connection.rows(
                "SELECT count(*) FROM iot_scada_asset WHERE project_id=? AND tenant_id=? AND kind=? AND deleted=1",
                projectId.toLong(), tenant(), kind,
            ) { it.getLong(1) }.single()
            val rows = connection.rows(
                """SELECT id,code,name,kind,revision FROM iot_scada_asset
                   WHERE project_id=? AND tenant_id=? AND kind=? AND deleted=1
                   ORDER BY update_time DESC,id DESC LIMIT ? OFFSET ?""",
                projectId.toLong(), tenant(), kind, pageSize, (pageNo - 1) * pageSize,
            ) { row ->
                ScadaArchivedAsset(row.getLong("id").toString(), row.getString("code"), row.getString("name"),
                    row.getString("kind"), row.getLong("revision").toString())
            }
            ScadaArchivedAssetPage(rows, total)
        }
    }

    /** 恢复原身份，当前项目的同标识资产与依赖变化不能被旧内容覆盖。 */
    fun restoreResource(projectId: String, input: ScadaResourceRestore): ScadaAssetState {
        authorize(projectId, write = true)
        val id = input.id.toLongOrNull() ?: throw ValidationException("资产标识无效")
        return database.transaction { connection ->
            val previous = lockedState(connection, projectId)
            val archived = connection.rows(
                """SELECT * FROM iot_scada_asset WHERE id=? AND project_id=? AND tenant_id=?
                   AND deleted=1 AND kind IN ('SCREEN','VARIABLE','FUNCTION','SCRIPT','FLOW','SYMBOL','CONTROL_LOGIC','API')""",
                id, projectId.toLong(), tenant(), map = ::asset,
            ).singleOrNull() ?: throw NotFoundException("已归档的资产不存在")
            requireRevision(input.expectedRevision, archived.revision)
            if (previous.assets.any { (archived.kind == "SCREEN" || it.kind != "SCREEN") && it.code == archived.code }) {
                throw BusinessException(409, "资产标识已被占用，无法恢复：${archived.code}")
            }
            if (archived.kind == "SCREEN") {
                if (previous.assets.count { it.kind == "SCREEN" } >= 500) {
                    throw ValidationException("一个项目最多保存 500 个画面")
                }
                validateDrawingReferences(archived.content, previous.assets)
                validateDrawingDevices(connection, projectId, archived.content)
            } else {
                if (archived.kind in setOf("VARIABLE", "FUNCTION") &&
                    previous.assets.count { it.kind == "VARIABLE" || it.kind == "FUNCTION" } >= 1000) {
                    throw ValidationException("一个项目最多保存 1000 个变量与函数")
                }
                if (archived.kind == "SYMBOL" && previous.assets.count { it.kind == "SYMBOL" } >= 500) {
                    throw ValidationException("一个项目最多保存 500 个图库图元")
                }
                if (archived.kind == "CONTROL_LOGIC" && previous.assets.count { it.kind == "CONTROL_LOGIC" } >= 200) {
                    throw ValidationException("一个项目最多保存 200 个控制逻辑")
                }
                if (archived.kind == "API" && previous.assets.count { it.kind == "API" } >= 500) {
                    throw ValidationException("一个项目最多保存 500 个接口资产")
                }
                validateResource(archived.kind, archived.content)
                if (archived.kind == "FLOW") {
                    validateFlowDevices(connection, projectId, archived.content)
                } else {
                    validateDevice(connection, projectId, archived.content)
                }
            }
            validateHeader(archived.code, archived.name, archived.kind)
            validateSize(archived.content)
            guard.requireIntactBlocking(previous.assets + archived, scope = setOf(archived.code))
            connection.execute(
                "UPDATE iot_scada_asset SET deleted=0,revision=revision+1,update_time=${connection.nowSql} WHERE id=?",
                id,
            )
            recordChange(connection, projectId, id, archived.code, archived.name, archived.kind, "UPDATE",
                archived.revision.toLong() + 1, archived.content)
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
                    "UPDATE iot_scada_state SET layout=${connection.jsonParameter} WHERE project_id=? AND tenant_id=?",
                    database.mapper.writeValueAsString(layout), projectId.toLong(), tenant(),
                )
            }
            advance(connection, projectId)
            readState(connection, projectId)
        }
    }

    internal fun authorize(projectId: String, write: Boolean = false) {
        access.requireAccess(projectId)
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

    private fun lockKey(projectId: String) = "iot.scada:${tenant()}:$projectId"

    private fun lockedState(connection: Connection, projectId: String): ScadaAssetState {
        connection.lockAggregate(lockKey(projectId))
        connection.execute(
            "INSERT INTO iot_scada_state(project_id,tenant_id) VALUES (?,?) ON CONFLICT(project_id,tenant_id) DO NOTHING",
            projectId.toLong(), tenant(),
        )
        return readState(connection, projectId)
    }

    internal fun readState(connection: Connection, projectId: String, tenantId: Long = tenant()): ScadaAssetState {
        val state = connection.rows(
            "SELECT revision,layout FROM iot_scada_state WHERE project_id=? AND tenant_id=?",
            projectId.toLong(), tenantId,
        ) { it.getLong("revision").toString() to content(it.getString("layout")) }.singleOrNull()
        val assets = connection.rows(
            "SELECT * FROM iot_scada_asset WHERE project_id=? AND tenant_id=? AND deleted=0 ORDER BY kind,name,id",
            projectId.toLong(), tenantId, map = ::asset,
        )
        return ScadaAssetState(state != null, state?.first ?: "0", assets, state?.second ?: emptyMap())
    }

    private fun persist(connection: Connection, projectId: String, input: ScadaResourceSave, existing: ScadaAsset?, allocatedId: Long? = null) {
        val json = database.mapper.writeValueAsString(input.content)
        if (existing == null) {
            val id = allocatedId ?: ids.generate(null)
            connection.execute(
                """INSERT INTO iot_scada_asset(id,project_id,tenant_id,code,name,kind,content)
                   VALUES (?,?,?,?,?,?,${connection.jsonParameter})""",
                id, projectId.toLong(), tenant(), input.code, input.name, input.kind, json,
            )
            recordChange(connection, projectId, id, input.code, input.name, input.kind, "CREATE", 1, input.content)
            return
        }
        if (existing.name == input.name && existing.content == input.content) {
            return
        }
        connection.execute(
            "UPDATE iot_scada_asset SET name=?,content=${connection.jsonParameter},revision=revision+1,update_time=${connection.nowSql} WHERE id=?",
            input.name, json, existing.id.toLong(),
        )
        recordChange(connection, projectId, existing.id.toLong(), input.code, input.name, input.kind, "UPDATE", existing.revision.toLong() + 1, input.content)
    }

    private fun archive(connection: Connection, projectId: String, asset: ScadaAsset) {
        connection.execute(
            "UPDATE iot_scada_asset SET deleted=1,revision=revision+1,update_time=${connection.nowSql} WHERE id=?",
            asset.id.toLong(),
        )
        recordChange(connection, projectId, asset.id.toLong(), asset.code, asset.name, asset.kind, "DELETE", asset.revision.toLong() + 1, asset.content)
    }

    /**
     * 追加一条资产变更历史：谁、何时、把哪个资产改成了第几版。
     * 只在事务内调用，与资产写入同生共死；`operator_id` 取当前登录用户，后台运行没有登录态时留空。
     */
    private fun recordChange(
        connection: Connection,
        projectId: String,
        assetId: Long,
        code: String,
        name: String,
        kind: String,
        action: String,
        revision: Long,
        content: Map<String, Any?>,
    ) {
        // 摘要只对内容计算（不含名称），因此改名与改内容可以区分；大小用于辨认改动规模。
        val bytes = database.mapper.writeValueAsBytes(content)
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
            .joinToString("") { "%02x".format(it) }.take(16)
        connection.execute(
            """INSERT INTO iot_scada_asset_change(id,asset_id,project_id,tenant_id,code,name,kind,action,revision,operator_id,changed_at,digest,content_bytes,content_snapshot)
               VALUES (?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,?,?,?)""",
            ids.generate(null), assetId, projectId.toLong(), tenant(), code, name, kind, action, revision,
            context.current.principal?.userId, digest, bytes.size, String(bytes, Charsets.UTF_8),
        )
    }

    private fun advance(connection: Connection, projectId: String) {
        connection.execute("UPDATE iot_scada_state SET revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0 WHERE project_id=? AND tenant_id=?", projectId.toLong(), tenant())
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
        projectId: String,
        restored: List<ScadaAsset>,
        universe: List<ScadaAsset>,
    ): List<Pair<String, String>> = buildList {
        for (asset in restored) {
            runCatching {
                validateHeader(asset.code, asset.name, asset.kind)
                validateSize(asset.content)
                when (asset.kind) {
                    "SCREEN" -> {
                        validateDrawingReferences(asset.content, universe)
                        validateDrawingDevices(connection, projectId, asset.content)
                    }
                    "VARIABLE" -> {
                        validateResource(asset.kind, asset.content)
                        validateDevice(connection, projectId, asset.content)
                    }
                    "DASHBOARD" -> {
                        validateResource(asset.kind, asset.content)
                        validateDashboardDevices(connection, projectId, asset.content)
                    }
                    "FLOW" -> {
                        validateResource(asset.kind, asset.content)
                        validateFlowDevices(connection, projectId, asset.content)
                    }
                    else -> {
                        validateResource(asset.kind, asset.content)
                        validateDashboardDevices(connection, projectId, asset.content)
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

    private fun validateDevice(connection: Connection, projectId: String, content: Map<String, Any?>) {
        if (content["source"] != "DEVICE") {
            return
        }
        val id = (content["deviceId"] as? String)?.toLongOrNull()
            ?: throw ValidationException("设备变量需要有效的设备标识")
        val found = connection.rows(
            """SELECT d.id FROM iot_device d JOIN iot_node n ON n.source_type='iot_device' AND n.source_id=d.id
                WHERE d.id=? AND d.project_id=? AND d.deleted=0 AND n.archived=false
                AND (n.tenant_id IS NULL OR n.tenant_id=?)""",
            id, projectId.toLong(), tenant(),
        ) { it.getLong(1) }.isNotEmpty()
        if (!found) {
            throw AuthorizationException("变量只能引用当前项目内的设备")
        }
    }

    private fun validateSize(value: Map<String, Any?>) {
        if (database.mapper.writeValueAsBytes(value).size > 4 * 1024 * 1024) {
            throw ValidationException("单项资产内容不得超过 4 MiB")
        }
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

private fun requireRevision(expected: String, actual: String) {
    if (expected != actual) {
        throw BusinessException(409, "资产已被其他成员修改，请保留草稿并重新加载")
    }
}
