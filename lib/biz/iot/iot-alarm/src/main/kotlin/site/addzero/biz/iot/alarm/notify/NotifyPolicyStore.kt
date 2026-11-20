package site.addzero.biz.iot.alarm.notify

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.platform.core.CallContextProvider
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet
import java.sql.Timestamp
import java.time.Instant

/**
 * 通知策略的手写 JDBC 存储。
 *
 * iot-alarm 模块不含 AssemblyDatabase，沿用 report 包的 HikariDataSource + 手写 SQL 范式。
 * JSON 列读取统一 getString 后经 assemblyMapper 解析，PG(jsonb) 与 SQLite(text) 均返回字符串。
 * 查询按租户隔离：visitTenantId 为空时仅取 tenant_id IS NULL 的全局策略，避免跨租户串数据。
 */
@Single
class NotifyPolicyStore(
    private val source: HikariDataSource,
    private val context: CallContextProvider,
) {
    /** 取当前租户可见的启用策略（含全局策略），并加载其渠道配置。 */
    fun enabledPolicies(): List<NotifyPolicy> = source.connection.use { connection ->
        val tenant = context.current.visitTenantId
        val select =
            "SELECT id,tenant_id,name,status,match_conditions,effective_window,repeat_interval_seconds,escalation_policy_id " +
                "FROM iot_notify_policy WHERE status=1 "
        val rows = if (tenant == null) {
            connection.query(select + "AND tenant_id IS NULL ORDER BY id", emptyList()) { row -> policyRow(row) }
        } else {
            connection.query(
                select + "AND (tenant_id IS NULL OR tenant_id=?) ORDER BY id",
                listOf(tenant),
            ) { row -> policyRow(row) }
        }
        rows.map { row -> row.toNotifyPolicy(connection) }
    }

    private fun policyChannels(connection: Connection, policyId: Long): List<NotifyPolicyChannel> =
        connection.query(
            "SELECT id,level,channel,template_code FROM iot_notify_policy_channel WHERE policy_id=? ORDER BY level,channel",
            listOf(policyId),
        ) { row ->
            NotifyPolicyChannel(
                id = row.getLong("id"),
                level = row.getInt("level"),
                channel = row.getInt("channel"),
                templateCode = row.getString("template_code"),
            )
        }

    /** 解析策略关联的通知组成员。成员 id 语义由 USER/ROLE 决定，联系方式解析交给上层。 */
    fun groupMembers(groupId: Long): List<NotifyGroupMember> = source.connection.use { connection ->
        connection.query(
            "SELECT member_type,member_id,channel,contact_override FROM iot_notify_group_member WHERE group_id=? ORDER BY id",
            listOf(groupId),
        ) { row ->
            NotifyGroupMember(
                memberType = row.getString("member_type"),
                memberId = row.getLong("member_id"),
                channel = row.getInt("channel").takeIf { !row.wasNull() },
                contactOverride = row.getString("contact_override"),
            )
        }
    }

    /** 通知组列表（含停用项），按租户隔离。 */
    fun listGroups(): List<NotifyGroup> = source.connection.use { connection ->
        val tenant = context.current.visitTenantId
        val select = "SELECT id,tenant_id,name,description,status FROM iot_notify_group WHERE "
        if (tenant == null) {
            connection.query(select + "tenant_id IS NULL ORDER BY id", emptyList()) { row -> notifyGroup(row) }
        } else {
            connection.query(
                select + "tenant_id IS NULL OR tenant_id=? ORDER BY id",
                listOf(tenant),
            ) { row -> notifyGroup(row) }
        }
    }

    /** 新增或更新通知组；返回组 id。 */
    fun saveGroup(input: NotifyGroupInput): Long = source.connection.use { connection ->
        val tenant = context.current.visitTenantId
        val now = Timestamp.from(Instant.now())
        if (input.id == null) {
            connection.prepareStatement(
                "INSERT INTO iot_notify_group(tenant_id,name,description,status,created_at,updated_at) " +
                    "VALUES(?,?,?,?,?,?) RETURNING id",
            ).use { statement ->
                setNullableLong(statement, 1, tenant)
                statement.setString(2, input.name)
                setNullableString(statement, 3, input.description)
                statement.setInt(4, input.status)
                statement.setTimestamp(5, now)
                statement.setTimestamp(6, now)
                statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else 0L }
            }
        } else {
            connection.prepareStatement(
                "UPDATE iot_notify_group SET name=?,description=?,status=?,updated_at=? WHERE id=?",
            ).use { statement ->
                statement.setString(1, input.name)
                setNullableString(statement, 2, input.description)
                statement.setInt(3, input.status)
                statement.setTimestamp(4, now)
                statement.setLong(5, input.id)
                statement.executeUpdate()
                input.id
            }
        }
    }

    /** 删除通知组及其成员（成员先删，避免孤儿数据）。 */
    fun deleteGroup(id: Long) = source.connection.use { connection ->
        connection.prepareStatement("DELETE FROM iot_notify_group_member WHERE group_id=?").use { statement ->
            statement.setLong(1, id)
            statement.executeUpdate()
        }
        connection.prepareStatement("DELETE FROM iot_notify_group WHERE id=?").use { statement ->
            statement.setLong(1, id)
            statement.executeUpdate()
        }
    }

    /** 列出组成员（含成员记录 id，供编辑与删除）。 */
    fun listMembers(groupId: Long): List<NotifyGroupMemberView> = source.connection.use { connection ->
        connection.query(
            "SELECT id,group_id,member_type,member_id,channel,contact_override " +
                "FROM iot_notify_group_member WHERE group_id=? ORDER BY id",
            listOf(groupId),
        ) { row ->
            NotifyGroupMemberView(
                id = row.getLong("id"),
                groupId = row.getLong("group_id"),
                memberType = row.getString("member_type"),
                memberId = row.getLong("member_id"),
                channel = row.getInt("channel").takeIf { !row.wasNull() },
                contactOverride = row.getString("contact_override"),
            )
        }
    }

    /** 新增或更新组成员。 */
    fun saveMember(input: NotifyGroupMemberInput): Long = source.connection.use { connection ->
        if (input.id == null) {
            connection.prepareStatement(
                "INSERT INTO iot_notify_group_member(tenant_id,group_id,member_type,member_id,channel,contact_override) " +
                    "VALUES(?,?,?,?,?,?) RETURNING id",
            ).use { statement ->
                setNullableLong(statement, 1, context.current.visitTenantId)
                statement.setLong(2, input.groupId)
                statement.setString(3, input.memberType)
                statement.setLong(4, input.memberId)
                if (input.channel == null) statement.setNull(5, java.sql.Types.INTEGER)
                else statement.setInt(5, input.channel)
                setNullableString(statement, 6, input.contactOverride)
                statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else 0L }
            }
        } else {
            connection.prepareStatement(
                "UPDATE iot_notify_group_member SET member_type=?,member_id=?,channel=?,contact_override=? WHERE id=?",
            ).use { statement ->
                statement.setString(1, input.memberType)
                statement.setLong(2, input.memberId)
                if (input.channel == null) statement.setNull(3, java.sql.Types.INTEGER)
                else statement.setInt(3, input.channel)
                setNullableString(statement, 4, input.contactOverride)
                statement.setLong(5, input.id)
                statement.executeUpdate()
                input.id
            }
        }
    }

    /** 删除组成员。 */
    fun deleteMember(id: Long) = source.connection.use { connection ->
        connection.prepareStatement("DELETE FROM iot_notify_group_member WHERE id=?").use { statement ->
            statement.setLong(1, id)
            statement.executeUpdate()
        }
    }

    data class NotifyGroup(
        val id: Long,
        val tenantId: Long?,
        val name: String,
        val description: String?,
        val status: Int,
    )

    data class NotifyGroupInput(
        val id: Long? = null,
        val name: String,
        val description: String? = null,
        val status: Int = 1,
    )

    data class NotifyGroupMemberView(
        val id: Long,
        val groupId: Long,
        val memberType: String,
        val memberId: Long,
        val channel: Int?,
        val contactOverride: String?,
    )

    data class NotifyGroupMemberInput(
        val id: Long? = null,
        val groupId: Long,
        val memberType: String,
        val memberId: Long,
        val channel: Int? = null,
        val contactOverride: String? = null,
    )

    /** 取策略中声明的通知组 id（match_conditions.groupIds）。 */
    fun groupIds(policy: NotifyPolicy): List<Long> =
        (policy.matchConditions["groupIds"] as? List<*>).orEmpty().mapNotNull { (it as? Number)?.toLong() }

    /** 查找当前生效的静默窗口。静默只抑制通知，不改告警状态。 */
    fun activeSilence(event: NotifyEvent): String? = source.connection.use { connection ->
        val tenant = event.tenantId
        val now = Timestamp.from(event.occurredAt)
        val select =
            "SELECT matcher,reason FROM iot_notify_silence WHERE status=1 AND starts_at<=? AND ends_at>? "
        val rows = if (tenant == null) {
            connection.query(select + "AND tenant_id IS NULL", listOf(now, now)) { row -> silenceMatchRow(row) }
        } else {
            connection.query(
                select + "AND (tenant_id IS NULL OR tenant_id=?)",
                listOf(now, now, tenant),
            ) { row -> silenceMatchRow(row) }
        }
        rows.firstOrNull { row -> matches(readMap(row.matcher), event) }?.reason
    }

    /** 查找抑制规则：source 告警在库且 label 相等时，压住 target 告警的通知。 */
    fun inhibited(event: NotifyEvent): Boolean = source.connection.use { connection ->
        val tenant = event.tenantId
        val select =
            "SELECT source_matcher,target_matcher,equal_labels FROM iot_notify_inhibit WHERE status=1 "
        val rules = if (tenant == null) {
            connection.query(select + "AND tenant_id IS NULL", emptyList()) { row -> inhibitRow(row) }
        } else {
            connection.query(select + "AND (tenant_id IS NULL OR tenant_id=?)", listOf(tenant)) { row ->
                inhibitRow(row)
            }
        }
        rules.any { row ->
            val sourceMatcher = readMap(row.sourceMatcher)
            val targetMatcher = readMap(row.targetMatcher)
            val equalLabels = readList(row.equalLabels).filterIsInstance<String>()
            matches(targetMatcher, event) && equalLabels.isNotEmpty() &&
                equalLabels.all { label ->
                    val value = event.labels[label] ?: return@any false
                    sourceActiveWithLabel(connection, sourceMatcher, label, value, tenant)
                }
        }
    }

    private fun sourceActiveWithLabel(
        connection: Connection,
        sourceMatcher: Map<String, Any?>,
        label: String,
        value: String,
        tenant: Long?,
    ): Boolean {
        val columns = when (label) {
            "deviceId" -> "device_id"
            "ruleCode" -> "rule_code"
            "alarmLevel" -> "alarm_level"
            else -> return false
        }
        val level = sourceMatcher["level"]?.toString()
        val sql = StringBuilder("SELECT 1 FROM iot_fault_alarm WHERE alarm_status='ACTIVE' AND deleted=0 AND $columns=?")
        val values = mutableListOf<Any?>(value)
        if (level != null) { sql.append(" AND alarm_level=?"); values.add(level) }
        if (tenant != null) { sql.append(" AND tenant_id=?"); values.add(tenant) }
        sql.append(" LIMIT 1")
        return connection.query(sql.toString(), values) { true }.isNotEmpty()
    }

    /** 记录一条投递计划（PENDING），返回主键作为 event 维度幂等键的载体。 */
    fun insertDelivery(plan: DeliveryPlan): Long {
        val now = Timestamp.from(Instant.now())
        return source.connection.use { connection ->
            val sql =
                "INSERT INTO iot_notify_delivery(event_id,tenant_id,policy_id,channel,recipient,message,repeat_interval_seconds,state,attempts,created_at) " +
                    "VALUES(?,?,?,?,?,?,?,'PENDING',0,?) RETURNING id"
            connection.prepareStatement(sql).use { statement ->
                statement.setString(1, plan.eventId)
                setNullableLong(statement, 2, plan.tenantId)
                statement.setLong(3, plan.policyId)
                statement.setInt(4, plan.channel)
                statement.setString(5, plan.recipient.take(1000))
                statement.setString(6, plan.message.take(2000))
                setNullableLong(statement, 7, plan.repeatIntervalSeconds)
                statement.setTimestamp(8, now)
                statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else 0L }
            }
        }
    }

    /** 列出当前租户可见的策略（管理页），含停用项。 */
    fun listPolicies(): List<NotifyPolicy> = source.connection.use { connection ->
        val tenant = context.current.visitTenantId
        val select =
            "SELECT id,tenant_id,name,status,match_conditions,effective_window,repeat_interval_seconds,escalation_policy_id " +
                "FROM iot_notify_policy WHERE "
        val rows = if (tenant == null) {
            connection.query(select + "tenant_id IS NULL ORDER BY id", emptyList()) { row -> policyRow(row) }
        } else {
            connection.query(
                select + "tenant_id IS NULL OR tenant_id=? ORDER BY id",
                listOf(tenant),
            ) { row -> policyRow(row) }
        }
        rows.map { row -> row.toNotifyPolicy(connection) }
    }

    /** 新增或更新策略；id 为空时新增。返回策略 id。 */
    fun savePolicy(input: NotifyPolicyInput): Long = source.connection.use { connection ->
        val conditionsJson = assemblyMapper.writeValueAsString(input.matchConditions)
        val windowJson = input.effectiveWindow?.let { assemblyMapper.writeValueAsString(it) }
        // PG 的 match_conditions/effective_window 是 jsonb：字符串参数必须显式转 jsonb，
        // 否则 JDBC setString 会以 varchar 绑定，PG 拒绝隐式转换。SQLite 列为 TEXT，保持 "?"。
        val jsonParam = if (connection.metaData.databaseProductName == "SQLite") "?" else "?::jsonb"
        val tenant = context.current.visitTenantId
        val now = Timestamp.from(Instant.now())
        if (input.id == null) {
            connection.prepareStatement(
                "INSERT INTO iot_notify_policy(tenant_id,name,status,match_conditions,effective_window,repeat_interval_seconds,escalation_policy_id,created_at,updated_at) " +
                    "VALUES(?,?,?,$jsonParam,$jsonParam,?,?,?,?) RETURNING id",
            ).use { statement ->
                setNullableLong(statement, 1, tenant)
                statement.setString(2, input.name)
                statement.setInt(3, input.status)
                statement.setString(4, conditionsJson)
                statement.setString(5, windowJson)
                setNullableLong(statement, 6, input.repeatIntervalSeconds)
                setNullableLong(statement, 7, input.escalationPolicyId)
                statement.setTimestamp(8, now)
                statement.setTimestamp(9, now)
                statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else 0L }
            }.also { newId -> if (newId > 0) replaceChannels(connection, newId, input.channels) }
        } else {
            val id = input.id
            connection.prepareStatement(
                "UPDATE iot_notify_policy SET name=?,status=?,match_conditions=$jsonParam,effective_window=$jsonParam,repeat_interval_seconds=?,escalation_policy_id=?,updated_at=? WHERE id=?",
            ).use { statement ->
                statement.setString(1, input.name)
                statement.setInt(2, input.status)
                statement.setString(3, conditionsJson)
                statement.setString(4, windowJson)
                setNullableLong(statement, 5, input.repeatIntervalSeconds)
                setNullableLong(statement, 6, input.escalationPolicyId)
                statement.setTimestamp(7, now)
                statement.setLong(8, id)
                statement.executeUpdate()
            }
            replaceChannels(connection, id, input.channels)
            id
        }
    }

    /** 删除策略及其渠道配置。 */
    fun deletePolicy(id: Long) = source.connection.use { connection ->
        connection.prepareStatement("DELETE FROM iot_notify_policy_channel WHERE policy_id=?").use { statement ->
            statement.setLong(1, id); statement.executeUpdate()
        }
        connection.prepareStatement("DELETE FROM iot_notify_policy WHERE id=?").use { statement ->
            statement.setLong(1, id); statement.executeUpdate()
        }
    }

    private fun replaceChannels(connection: Connection, policyId: Long, channels: List<NotifyPolicyChannelInput>) {
        connection.prepareStatement("DELETE FROM iot_notify_policy_channel WHERE policy_id=?").use { statement ->
            statement.setLong(1, policyId); statement.executeUpdate()
        }
        channels.forEach { channel ->
            connection.prepareStatement(
                "INSERT INTO iot_notify_policy_channel(tenant_id,policy_id,level,channel,template_code,created_at) VALUES(?,?,?,?,?,?)",
            ).use { statement ->
                setNullableLong(statement, 1, context.current.visitTenantId)
                statement.setLong(2, policyId)
                statement.setInt(3, channel.level)
                statement.setInt(4, channel.channel)
                statement.setString(5, channel.templateCode)
                statement.setTimestamp(6, Timestamp.from(Instant.now()))
                statement.executeUpdate()
            }
        }
    }

    /** 匹配条件：level 用数字，其余用字符串；groupIds 为通知组 id 列表。 */
    data class NotifyPolicyInput(
        val id: Long? = null,
        val name: String,
        val status: Int = 1,
        val matchConditions: Map<String, Any?>,
        val effectiveWindow: Map<String, Any?>? = null,
        val repeatIntervalSeconds: Long? = null,
        val escalationPolicyId: Long? = null,
        val channels: List<NotifyPolicyChannelInput> = emptyList(),
    )

    data class NotifyPolicyChannelInput(
        val level: Int,
        val channel: Int,
        val templateCode: String? = null,
    )

    /** 记录一次重试尝试：累加次数但保持 PENDING（失败可继续重试）。 */
    fun markDeliveryRetrying(deliveryId: Long, error: String) = source.connection.use { connection ->
        connection.prepareStatement(
            "UPDATE iot_notify_delivery SET attempts=attempts+1,error=? WHERE id=? AND state='PENDING'",
        ).use { statement ->
            statement.setString(1, error.take(1000))
            statement.setLong(2, deliveryId)
            statement.executeUpdate()
        }
    }

    /** 更新投递回执成功态。 */
    fun markDeliverySent(deliveryId: Long, externalId: String?) = source.connection.use { connection ->
        connection.prepareStatement(
            "UPDATE iot_notify_delivery SET state='SENT',attempts=attempts+1,sent_at=?,external_id=? WHERE id=?",
        ).use { statement ->
            statement.setTimestamp(1, Timestamp.from(Instant.now()))
            statement.setString(2, externalId)
            statement.setLong(3, deliveryId)
            statement.executeUpdate()
        }
    }

    /** 更新投递失败态并累加尝试次数，保留错误信息供排查。 */
    fun markDeliveryFailed(deliveryId: Long, error: String) = source.connection.use { connection ->
        connection.prepareStatement(
            "UPDATE iot_notify_delivery SET state='FAILED',attempts=attempts+1,error=? WHERE id=?",
        ).use { statement ->
            statement.setString(1, error.take(1000))
            statement.setLong(2, deliveryId)
            statement.executeUpdate()
        }
    }

    data class PendingDelivery(val deliveryId: Long, val plan: DeliveryPlan, val attempts: Int)

    /** 取尚未完成的投递计划（含原始内容，供真实重试）。 */
    fun pendingPlans(limit: Int): List<PendingDelivery> = source.connection.use { connection ->
        connection.query(
            "SELECT id,event_id,tenant_id,policy_id,channel,recipient,message,repeat_interval_seconds,attempts " +
                "FROM iot_notify_delivery WHERE state='PENDING' ORDER BY id LIMIT ?",
            listOf(limit),
        ) { row ->
            val plan = DeliveryPlan(
                eventId = row.getString("event_id"),
                tenantId = row.getLong("tenant_id").takeIf { !row.wasNull() },
                policyId = row.getLong("policy_id"),
                level = 0,
                channel = row.getInt("channel"),
                recipient = row.getString("recipient").orEmpty(),
                message = row.getString("message").orEmpty(),
                repeatIntervalSeconds = row.getLong("repeat_interval_seconds").takeIf { !row.wasNull() },
            )
            PendingDelivery(row.getLong("id"), plan, row.getInt("attempts"))
        }
    }

    /** 列出当前租户的静默窗口（含已过期，供界面查看与审计）。 */
    fun listSilences(): List<SilenceView> = source.connection.use { connection ->
        val tenant = context.current.visitTenantId
        val select = "SELECT id,matcher,starts_at,ends_at,reason,status FROM iot_notify_silence WHERE "
        if (tenant == null) {
            connection.query(select + "tenant_id IS NULL ORDER BY starts_at DESC", emptyList()) { row ->
                silenceView(row)
            }
        } else {
            connection.query(
                select + "tenant_id IS NULL OR tenant_id=? ORDER BY starts_at DESC",
                listOf(tenant),
            ) { row -> silenceView(row) }
        }
    }

    /** 新增静默窗口；ends_at 必须由参数校验保证晚于 starts_at。 */
    fun createSilence(input: SilenceInput): Long = source.connection.use { connection ->
        val (startsAt, endsAt) = validateSilenceWindow(input)
        val jsonParam = if (connection.metaData.databaseProductName == "SQLite") "?" else "?::jsonb"
        connection.prepareStatement(
            "INSERT INTO iot_notify_silence(tenant_id,matcher,starts_at,ends_at,reason,status,created_at) VALUES(?,$jsonParam,?,?,?,1,?) RETURNING id",
        ).use { statement ->
            setNullableLong(statement, 1, context.current.visitTenantId)
            statement.setString(2, assemblyMapper.writeValueAsString(input.matcher))
            statement.setTimestamp(3, Timestamp.from(startsAt))
            statement.setTimestamp(4, Timestamp.from(endsAt))
            statement.setString(5, input.reason.take(1000))
            statement.setTimestamp(6, Timestamp.from(Instant.now()))
            statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else 0L }
        }
    }

    /** 编辑静默窗口：只改 matcher/时间/原因，不动 status（撤销需走 revoke）。仅允许改本租户记录。 */
    fun updateSilence(id: Long, input: SilenceInput): Boolean = source.connection.use { connection ->
        val (startsAt, endsAt) = validateSilenceWindow(input)
        val jsonParam = if (connection.metaData.databaseProductName == "SQLite") "?" else "?::jsonb"
        val tenant = context.current.visitTenantId
        val sql = buildString {
            append("UPDATE iot_notify_silence SET matcher=$jsonParam,starts_at=?,ends_at=?,reason=? WHERE id=? AND status=1")
            if (tenant == null) append(" AND tenant_id IS NULL") else append(" AND tenant_id=?")
        }
        connection.prepareStatement(sql).use { statement ->
            statement.setString(1, assemblyMapper.writeValueAsString(input.matcher))
            statement.setTimestamp(2, Timestamp.from(startsAt))
            statement.setTimestamp(3, Timestamp.from(endsAt))
            statement.setString(4, input.reason.take(1000))
            statement.setLong(5, id)
            if (tenant != null) setNullableLong(statement, 6, tenant)
            statement.executeUpdate() > 0
        }
    }

    private fun validateSilenceWindow(input: SilenceInput): Pair<Instant, Instant> {
        val startsAt = runCatching { Instant.parse(input.startsAt) }
            .getOrElse { throw IllegalArgumentException("静默开始时间格式无效：${input.startsAt}") }
        val endsAt = runCatching { Instant.parse(input.endsAt) }
            .getOrElse { throw IllegalArgumentException("静默结束时间格式无效：${input.endsAt}") }
        require(endsAt.isAfter(startsAt)) { "静默结束时间必须晚于开始时间" }
        require(input.reason.isNotBlank()) { "静默必须填写原因" }
        return startsAt to endsAt
    }

    /** 撤销静默（置停用而非物理删除，保留审计）。 */
    fun revokeSilence(id: Long) = source.connection.use { connection ->
        connection.prepareStatement("UPDATE iot_notify_silence SET status=0 WHERE id=?").use { statement ->
            statement.setLong(1, id); statement.executeUpdate()
        }
    }

    data class SilenceInput(
        val matcher: Map<String, Any?>,
        val startsAt: String,
        val endsAt: String,
        val reason: String,
    )

    data class SilenceView(
        val id: Long,
        val matcher: Map<String, Any?>,
        val startsAt: Instant,
        val endsAt: Instant,
        val reason: String,
        val status: Int,
    )

    private data class PolicyRow(
        val id: Long,
        val tenantId: Long?,
        val name: String,
        val status: Int,
        val matchConditions: String?,
        val effectiveWindow: String?,
        val repeatIntervalSeconds: Long?,
        val escalationPolicyId: Long?,
    )

    private fun notifyGroup(row: ResultSet): NotifyGroup = NotifyGroup(
        id = row.getLong("id"),
        tenantId = row.getLong("tenant_id").takeIf { !row.wasNull() },
        name = row.getString("name"),
        description = row.getString("description"),
        status = row.getInt("status"),
    )

    private fun policyRow(row: ResultSet): PolicyRow = PolicyRow(
        id = row.getLong("id"),
        tenantId = row.getLong("tenant_id").takeIf { !row.wasNull() },
        name = row.getString("name"),
        status = row.getInt("status"),
        matchConditions = row.getString("match_conditions"),
        effectiveWindow = row.getString("effective_window"),
        repeatIntervalSeconds = row.getLong("repeat_interval_seconds").takeIf { !row.wasNull() },
        escalationPolicyId = row.getLong("escalation_policy_id").takeIf { !row.wasNull() },
    )

    private fun PolicyRow.toNotifyPolicy(connection: Connection): NotifyPolicy = NotifyPolicy(
        id = id,
        tenantId = tenantId,
        name = name,
        status = status,
        matchConditions = readMap(matchConditions),
        effectiveWindow = effectiveWindow?.let(::readMap),
        repeatIntervalSeconds = repeatIntervalSeconds,
        escalationPolicyId = escalationPolicyId,
        channels = policyChannels(connection, id),
    )

    private data class SilenceMatchRow(val matcher: String?, val reason: String?)

    private fun silenceMatchRow(row: ResultSet): SilenceMatchRow =
        SilenceMatchRow(matcher = row.getString("matcher"), reason = row.getString("reason"))

    private data class InhibitRow(
        val sourceMatcher: String?,
        val targetMatcher: String?,
        val equalLabels: String?,
    )

    private fun inhibitRow(row: ResultSet): InhibitRow = InhibitRow(
        sourceMatcher = row.getString("source_matcher"),
        targetMatcher = row.getString("target_matcher"),
        equalLabels = row.getString("equal_labels"),
    )

    private fun silenceView(row: ResultSet): SilenceView = SilenceView(
        id = row.getLong("id"),
        matcher = readMap(row.getString("matcher")),
        startsAt = row.getTimestamp("starts_at").toInstant(),
        endsAt = row.getTimestamp("ends_at").toInstant(),
        reason = row.getString("reason"),
        status = row.getInt("status"),
    )

    private fun matches(matcher: Map<String, Any?>, event: NotifyEvent): Boolean {
        if (matcher.isEmpty()) return true
        return matcher.all { (key, expected) ->
            when (key) {
                "level" -> expected?.toString() == event.level.toString()
                else -> event.labels[key] == expected?.toString()
            }
        }
    }

    private fun readMap(json: String?): Map<String, Any?> =
        if (json.isNullOrBlank()) emptyMap()
        else runCatching {
            @Suppress("UNCHECKED_CAST")
            assemblyMapper.readValue(json, Map::class.java) as Map<String, Any?>
        }.getOrDefault(emptyMap())

    private fun readList(json: String?): List<Any?> =
        if (json.isNullOrBlank()) emptyList()
        else runCatching { assemblyMapper.readValue(json, List::class.java) as List<Any?> }.getOrDefault(emptyList())

    private fun setNullableLong(statement: PreparedStatement, index: Int, value: Long?) {
        if (value == null) statement.setNull(index, java.sql.Types.BIGINT) else statement.setLong(index, value)
    }

    private fun setNullableString(statement: PreparedStatement, index: Int, value: String?) {
        if (value == null) statement.setNull(index, java.sql.Types.VARCHAR) else statement.setString(index, value)
    }

    private fun <T> Connection.query(sql: String, values: List<Any?>, map: (java.sql.ResultSet) -> T): List<T> =
        prepareStatement(sql).use { statement ->
            var index = 1
            for (value in values) statement.setObject(index++, value)
            statement.executeQuery().use { result -> buildList { while (result.next()) add(map(result)) } }
        }
}
