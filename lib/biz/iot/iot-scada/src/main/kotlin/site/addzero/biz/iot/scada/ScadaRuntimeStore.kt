package site.addzero.biz.iot.scada

import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.IotAlarmEvent
import site.addzero.biz.iot.alarm.IotAlarmEventPublisher
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.assembly.utc
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.model.SnowflakeIdGenerator
import java.sql.Connection
import java.time.Instant
import java.util.UUID

/** 项目授权与持久化运行租约；计算期间不持有数据库连接或用户令牌。 */
@Single
class ScadaRuntimeStore(
    private val database: AssemblyDatabase,
    private val assets: ScadaAssetStore,
    private val context: CallContextProvider,
    // 宿主未装配 WebSocket 推送实现时为 null：告警照常落库，只是不发实时事件。
    private val alarmEvents: IotAlarmEventPublisher? = null,
) {
    private val ids = SnowflakeIdGenerator()

    fun configure(projectId: String, input: ScadaRuntimeConfiguration): ScadaRuntimeView {
        assets.authorize(projectId, write = true)
        if (input.intervalMillis !in 1000..3600000 || input.retentionDays !in 1..365) {
            throw ValidationException("运行周期须为 1 秒至 1 小时，历史保留须为 1 至 365 天")
        }
        database.transaction { connection ->
            val tenant = requireNotNull(context.current.visitTenantId)
            connection.lockAggregate("iot.scada:$tenant:$projectId")
            connection.execute("INSERT INTO iot_scada_state(project_id,tenant_id) VALUES (?,?) ON CONFLICT(project_id,tenant_id) DO NOTHING", projectId.toLong(), tenant)
            val changed = connection.execute("""UPDATE iot_scada_state SET enabled=?,interval_millis=?,history_enabled=?,retention_days=?,
                revision=revision+1,next_run_at=0,run_token=NULL,lease_until=0,last_error=NULL
                WHERE project_id=? AND tenant_id=? AND revision=?""",
                input.enabled, input.intervalMillis, input.historyEnabled, input.retentionDays,
                projectId.toLong(), tenant, input.expectedRevision.toLongOrNull() ?: -1)
            if (changed != 1) throw BusinessException(409, "运行配置已被修改，请重新加载后保存")
        }
        return view(projectId)
    }

    fun view(projectId: String, now: Long = System.currentTimeMillis()): ScadaRuntimeView {
        assets.authorize(projectId)
        return database.transaction { connection ->
            val tenant = requireNotNull(context.current.visitTenantId)
            connection.lockAggregate("iot.scada:$tenant:$projectId")
            val state = assets.readState(connection, projectId)
            val settings = connection.settings(projectId, tenant)
            val enabled = settings?.enabled ?: false
            val interval = settings?.intervalMillis ?: 1000
            val latest = connection.rows("SELECT * FROM iot_scada_variable_latest WHERE project_id=? AND tenant_id=? AND configuration_revision=?",
                projectId.toLong(), tenant, state.revision.toLong()) { row ->
                row.getLong("asset_id").toString() to ScadaVariableReading(row.getLong("asset_id").toString(), "", "",
                    row.getString("value")?.let { database.mapper.readValue(it, Any::class.java) }, row.getString("quality"),
                    row.nullableLong("sampled_at"), row.getString("error"),
                    row.getString("alarm") ?: "NORMAL", row.nullableDouble("alarm_limit"), row.getString("alarm_level"))
            }.toMap()
            val status = when {
                !enabled -> "DISABLED"
                settings.lastRunAt == null || latest.isEmpty() -> "WAITING"
                now - settings.lastRunAt > maxOf(interval * 2, 10000) -> "STALE"
                settings.error != null -> "ERROR"
                else -> "RUNNING"
            }
            val readings = state.assets.filter { it.kind == "VARIABLE" }.map { asset ->
                val sample = latest[asset.id]
                if (status in setOf("DISABLED", "WAITING", "STALE") || sample == null) {
                    ScadaVariableReading(asset.id, asset.code, asset.name, null, status, sample?.sampledAt)
                } else {
                    // 报警状态在计算提交时判定并持久化；这里只读取，不在查询时重算。
                    sample.copy(code = asset.code, name = asset.name)
                }
            }
            ScadaRuntimeView(state.revision, enabled, interval, settings?.historyEnabled ?: true, settings?.retentionDays ?: 30,
                settings?.lastRunAt, status, readings, listOfNotNull(settings?.error))
        }
    }

    fun history(projectId: String, assetId: String, from: Long, to: Long, pageNo: Int, pageSize: Int): ScadaVariableHistoryPage {
        assets.authorize(projectId)
        if (from < 0 || to <= from || to - from > 31L * 86400000 || pageNo !in 1..100000 || pageSize !in 1..100) {
            throw ValidationException("历史范围须不超过 31 天，页码与每页 1 至 100 条须有效")
        }
        return database.read { connection ->
            val tenant = requireNotNull(context.current.visitTenantId)
            val id = assetId.toLongOrNull() ?: throw ValidationException("变量标识无效")
            val found = connection.rows("SELECT id FROM iot_scada_asset WHERE id=? AND project_id=? AND tenant_id=? AND kind='VARIABLE'",
                id, projectId.toLong(), tenant) { it.getLong(1) }
            if (found.isEmpty()) throw ValidationException("变量不存在或不属于当前项目")
            val total = connection.rows("SELECT count(*) FROM iot_scada_variable_history WHERE asset_id=? AND recorded_at>=? AND recorded_at<?",
                id, from, to) { it.getLong(1) }.single()
            val rows = connection.rows("""SELECT * FROM iot_scada_variable_history WHERE asset_id=? AND recorded_at>=? AND recorded_at<?
                ORDER BY recorded_at DESC,id DESC LIMIT ? OFFSET ?""", id, from, to, pageSize, (pageNo - 1) * pageSize) { row ->
                ScadaVariableHistory(row.getLong("id").toString(), row.getLong("configuration_revision").toString(),
                    row.nullableLong("sampled_at"), row.getLong("recorded_at"),
                    row.getString("value")?.let { database.mapper.readValue(it, Any::class.java) }, row.getString("quality"), row.getString("error"))
            }
            ScadaVariableHistoryPage(rows, total)
        }
    }

    internal fun due(now: Long): List<Pair<String, Long>> = database.read { connection ->
        connection.rows("""SELECT s.project_id,s.tenant_id FROM iot_scada_state s JOIN iot_project p ON p.id=s.project_id
            WHERE s.enabled=true AND s.next_run_at<=? AND s.lease_until<=? AND p.deleted=0
            ORDER BY s.next_run_at,s.project_id LIMIT 16""", now, now) { it.getLong(1).toString() to it.getLong(2) }
    }

    internal fun claim(projectId: String, tenant: Long, now: Long): ScadaRuntimeClaim? = database.transaction { connection ->
        connection.lockAggregate("iot.scada:$tenant:$projectId")
        val token = UUID.randomUUID().toString()
        val changed = connection.execute("""UPDATE iot_scada_state SET run_token=?,lease_until=? WHERE project_id=? AND tenant_id=?
            AND enabled=true AND next_run_at<=? AND lease_until<=? AND EXISTS(SELECT 1 FROM iot_project WHERE id=? AND deleted=0)""",
            token, now + 15000, projectId.toLong(), tenant, now, now, projectId.toLong())
        if (changed == 0) return@transaction null
        val state = assets.readState(connection, projectId, tenant)
        val settings = requireNotNull(connection.settings(projectId, tenant))
        ScadaRuntimeClaim(projectId, tenant, token, state.revision, settings.intervalMillis, now, state.assets)
    }

    internal fun devices(claim: ScadaRuntimeClaim): Set<String> = database.read { connection ->
        assets.readDevices(connection, claim.projectId, claim.tenantId)
    }

    internal fun complete(claim: ScadaRuntimeClaim, values: List<ScadaVariableReading>, error: String?, now: Long): Boolean {
        // 告警事件先收集、提交成功后再广播：回滚的采样不应该出现在推送里。
        val events = mutableListOf<IotAlarmEvent>()
        val committed = completeTransaction(claim, values, error, now, events)
        if (committed) events.forEach { event -> alarmEvents?.publish(event) }
        return committed
    }

    private fun completeTransaction(
        claim: ScadaRuntimeClaim,
        values: List<ScadaVariableReading>,
        error: String?,
        now: Long,
        events: MutableList<IotAlarmEvent>,
    ): Boolean = database.transaction { connection ->
        connection.lockAggregate("iot.scada:${claim.tenantId}:${claim.projectId}")
        val changed = connection.execute("""UPDATE iot_scada_state SET run_token=NULL,lease_until=0,next_run_at=?,last_run_at=?,last_error=?
            WHERE project_id=? AND tenant_id=? AND revision=? AND run_token=? AND lease_until>? AND enabled=true
            AND EXISTS(SELECT 1 FROM iot_project WHERE id=? AND deleted=0)""",
            maxOf(now, claim.startedAt + claim.intervalMillis), now, error, claim.projectId.toLong(), claim.tenantId,
            claim.revision.toLong(), claim.token, now, claim.projectId.toLong())
        if (changed != 1) return@transaction false
        val variables = claim.assets.filter { it.kind == "VARIABLE" }.map { it.id }.toSet()
        check(values.map { it.id }.toSet() == variables && values.size == variables.size) { "计算结果与变量定义不一致" }
        val settings = requireNotNull(connection.settings(claim.projectId, claim.tenantId))
        // 每个位号可以单独关闭归档或声明死区；未配置时维持每次采样都归档的旧行为。
        val definitions = claim.assets.filter { it.kind == "VARIABLE" }.associateBy { it.id }
        val archive = definitions.values.associate { it.id to archiveConfig(it.content) }
        // 报警回差以上一次持久化的报警状态为基准；先读再删，保证即使关闭历史也能正确复位。
        val previousAlarm = connection.rows(
            "SELECT asset_id,alarm FROM iot_scada_variable_latest WHERE project_id=? AND tenant_id=?",
            claim.projectId.toLong(), claim.tenantId,
        ) { it.getLong("asset_id").toString() to (it.getString("alarm") ?: "NORMAL") }.toMap()
        connection.execute("DELETE FROM iot_scada_variable_latest WHERE project_id=? AND tenant_id=?", claim.projectId.toLong(), claim.tenantId)
        for (value in values) {
            val json = value.value?.let(database.mapper::writeValueAsString)
            val definition = definitions[value.id]
            val previousState = previousAlarm[value.id] ?: "NORMAL"
            val alarm = definition?.let { evaluateAlarm(value.value, value.quality, alarmConfig(it.content), previousState) }
                ?: ScadaAlarmState("NORMAL", null, null)
            // 报警产生、升级与恢复写入既有告警记录表，供告警中心查询；状态未变时不写。
            if (definition != null) {
                syncAlarm(connection, claim, definition, value, alarm, previousState, now)?.let(events::add)
            }
            connection.execute("""INSERT INTO iot_scada_variable_latest(asset_id,project_id,tenant_id,configuration_revision,sampled_at,recorded_at,value,quality,error,alarm,alarm_limit,alarm_level)
                VALUES (?,?,?,?,?,?,${connection.jsonParameter},?,?,?,?,?)""", value.id.toLong(), claim.projectId.toLong(), claim.tenantId,
                claim.revision.toLong(), value.sampledAt, now, json, value.quality, value.message,
                alarm.state, alarm.limit, alarm.level)
            val config = archive[value.id] ?: ScadaArchiveConfig(true, 0.0, 0L, 0L)
            val previous = if (config.gated) previousArchive(connection, claim, value.id) else null
            val suppressed = settings.historyEnabled && config.enabled &&
                suppressArchive(previous, value.value, value.quality, value.message, config, now)
            if (settings.historyEnabled && config.enabled && !suppressed) {
                connection.execute("""INSERT INTO iot_scada_variable_history(id,asset_id,project_id,tenant_id,configuration_revision,sampled_at,recorded_at,value,quality,error)
                    VALUES (?,?,?,?,?,?,?,${connection.jsonParameter},?,?)""", ids.generate(null), value.id.toLong(), claim.projectId.toLong(), claim.tenantId,
                    claim.revision.toLong(), value.sampledAt, now, json, value.quality, value.message)
            }
        }
        prune(connection, claim, archive, settings, now)
        true
    }

    /**
     * 位号报警的告警记录闭环，复用既有 `iot_fault_alarm` 表（与规则引擎同一张表、同一套查询）：
     * 产生时插入 ACTIVE，状态升级/降级时更新同一条记录的等级与命中的限值，恢复时补 recover_time。
     * 只有状态发生变化才写库，避免每个采样周期反复产生记录。
     */
    private fun syncAlarm(
        connection: Connection,
        claim: ScadaRuntimeClaim,
        asset: ScadaAsset,
        value: ScadaVariableReading,
        alarm: ScadaAlarmState,
        previous: String,
        now: Long,
    ): IotAlarmEvent? {
        val raised = alarm.active
        val wasRaised = previous != "NORMAL"
        if (!raised && !wasRaised) {
            return null
        }
        val active = connection.rows(
            """SELECT id FROM iot_fault_alarm WHERE tenant_id=? AND deleted=0 AND trigger_source='SCADA_ALARM'
                AND alarm_type='SCADA_VARIABLE' AND alarm_status='ACTIVE' AND metric_code=? ORDER BY alarm_time DESC,id DESC LIMIT 1""",
            claim.tenantId, asset.code,
        ) { it.getLong(1) }.firstOrNull()
        val text = value.value?.toString().orEmpty()
        if (raised && !wasRaised) {
            val alarmId = ids.generate(null)
            val alarmTime = Instant.now().utc()
            val content = "${asset.name} 触发 ${alarm.state} 报警"
            connection.execute(
                """INSERT INTO iot_fault_alarm(id,create_time,deleted,tenant_id,rule_code,rule_name,alarm_level,alarm_status,
                       alarm_type,trigger_source,metric_code,metric_name,metric_value,threshold_value,alarm_content,alarm_time,process_status)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                alarmId, alarmTime, 0, claim.tenantId, asset.code, asset.name,
                alarm.level ?: "ALARM", "ACTIVE", "SCADA_VARIABLE", "SCADA_ALARM",
                asset.code, asset.name, text, alarm.limit?.toString(),
                content, alarmTime, "PENDING",
            )
            return IotAlarmEvent(
                id = alarmId,
                tenantId = claim.tenantId,
                eventType = IotAlarmEvent.CREATED,
                alarmLevel = alarm.level ?: "ALARM",
                alarmStatus = "ACTIVE",
                alarmType = "SCADA_VARIABLE",
                triggerSource = "SCADA_ALARM",
                ruleCode = asset.code,
                ruleName = asset.name,
                metricCode = asset.code,
                metricName = asset.name,
                metricValue = text,
                thresholdValue = alarm.limit?.toString(),
                alarmContent = content,
                alarmTime = alarmTime.toString(),
                processStatus = "PENDING",
            )
        }
        if (raised && wasRaised) {
            // 报警等级变化（如 HI → HIHI）就地更新，不产生第二条未恢复记录。
            if (active != null && previous != alarm.state) {
                connection.execute(
                    """UPDATE iot_fault_alarm SET alarm_level=?,metric_value=?,threshold_value=?,alarm_content=?,
                           update_time=? WHERE id=?""",
                    alarm.level ?: "ALARM", text, alarm.limit?.toString(),
                    "${asset.name} 触发 ${alarm.state} 报警", Instant.now().utc(), active,
                )
                return IotAlarmEvent(
                    id = active,
                    tenantId = claim.tenantId,
                    eventType = IotAlarmEvent.UPDATED,
                    alarmLevel = alarm.level ?: "ALARM",
                    alarmStatus = "ACTIVE",
                    alarmType = "SCADA_VARIABLE",
                    triggerSource = "SCADA_ALARM",
                    ruleCode = asset.code,
                    ruleName = asset.name,
                    metricCode = asset.code,
                    metricName = asset.name,
                    metricValue = text,
                    thresholdValue = alarm.limit?.toString(),
                    alarmContent = "${asset.name} 触发 ${alarm.state} 报警",
                    processStatus = "PENDING",
                )
            }
            return null
        }
        // 恢复：补恢复时间并结束这条 ACTIVE 记录，历史仍可查询。
        if (active != null) {
            val recoverTime = Instant.now().utc()
            connection.execute(
                """UPDATE iot_fault_alarm SET alarm_status='RECOVERED',recover_time=?,metric_value=?,
                       update_time=? WHERE id=?""",
                recoverTime, text, recoverTime, active,
            )
            return IotAlarmEvent(
                id = active,
                tenantId = claim.tenantId,
                eventType = IotAlarmEvent.RECOVERED,
                alarmLevel = alarm.level,
                alarmStatus = "RECOVERED",
                alarmType = "SCADA_VARIABLE",
                triggerSource = "SCADA_ALARM",
                ruleCode = asset.code,
                ruleName = asset.name,
                metricCode = asset.code,
                metricName = asset.name,
                metricValue = text,
                alarmTime = recoverTime.toString(),
                processStatus = "PENDING",
            )
        }
        return null
    }

    /**
     * 保留策略：未声明保留天数的位号沿用项目默认；声明了的位号按自己的天数清理。
     * 项目默认清理跳过这些位号，避免覆盖位号刚写的历史被默认策略顺手删掉。
     */
    private fun prune(
        connection: Connection,
        claim: ScadaRuntimeClaim,
        archive: Map<String, ScadaArchiveConfig>,
        settings: Settings,
        now: Long,
    ) {
        val overrides = archive.filterValues { it.retentionDays > 0L }
        val projectCutoff = now - settings.retentionDays * 86400000L
        if (overrides.isEmpty()) {
            connection.execute("DELETE FROM iot_scada_variable_history WHERE project_id=? AND tenant_id=? AND recorded_at<?",
                claim.projectId.toLong(), claim.tenantId, projectCutoff)
            return
        }
        val ids = overrides.keys.map { it.toLong() }
        connection.execute(
            "DELETE FROM iot_scada_variable_history WHERE project_id=? AND tenant_id=? AND recorded_at<? AND asset_id NOT IN (${ids.joinToString(",") { "?" }})",
            claim.projectId.toLong(), claim.tenantId, projectCutoff, *ids.toTypedArray(),
        )
        // 按保留天数分组，语句数只与不同天数有关，不与位号数量有关。
        for ((days, group) in overrides.entries.groupBy({ it.value.retentionDays }, { it.key })) {
            val groupIds = group.map { it.toLong() }
            connection.execute(
                "DELETE FROM iot_scada_variable_history WHERE project_id=? AND tenant_id=? AND recorded_at<? AND asset_id IN (${groupIds.joinToString(",") { "?" }})",
                claim.projectId.toLong(), claim.tenantId, now - days * 86400000L, *groupIds.toTypedArray(),
            )
        }
    }

    /** 周期与死区比较都需要上一条已归档采样；只有配置了闸门的位号才会查询，走 (asset_id, recorded_at, id) 索引。 */
    private fun previousArchive(connection: Connection, claim: ScadaRuntimeClaim, assetId: String): ScadaArchiveSample? = connection.rows(
        """SELECT value,quality,error,recorded_at FROM iot_scada_variable_history
            WHERE asset_id=? AND project_id=? AND tenant_id=? ORDER BY recorded_at DESC,id DESC LIMIT 1""",
        assetId.toLong(), claim.projectId.toLong(), claim.tenantId,
    ) { row ->
        ScadaArchiveSample(
            row.getString("value")?.let { database.mapper.readValue(it, Any::class.java) },
            row.getString("quality"), row.getString("error"), row.getLong("recorded_at"),
        )
    }.firstOrNull()

    private fun Connection.settings(projectId: String, tenant: Long): Settings? = rows(
        "SELECT * FROM iot_scada_state WHERE project_id=? AND tenant_id=?", projectId.toLong(), tenant,
    ) { Settings(it.getBoolean("enabled"), it.getLong("interval_millis"), it.getBoolean("history_enabled"), it.getInt("retention_days"), it.nullableLong("last_run_at"), it.getString("last_error")) }.singleOrNull()

    private data class Settings(val enabled: Boolean, val intervalMillis: Long, val historyEnabled: Boolean, val retentionDays: Int, val lastRunAt: Long?, val error: String?)
}
