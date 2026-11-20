package site.addzero.biz.iot.alarm.notify

import org.koin.core.annotation.Single

/**
 * 通知策略解析服务：把一条检测层事件解析为若干待投递计划。
 *
 * 单一事实来源：收件人、渠道、模板、重复间隔只在这里从策略表解析，
 * 检测规则与自动化动作都不再自带这些参数。
 *
 * 处理顺序（参考 Alertmanager）：
 * 1. 静默 / 抑制判定 —— 命中则只记 suppressed，不改告警状态；
 * 2. 匹配启用的策略（match_conditions 全等匹配 + 生效时段）；
 * 3. 按事件级别选渠道组合（level 精确命中，无命中回退到 level=0 默认档）；
 * 4. 解析通知组成员联系方式（USER 走用户表，ROLE 走角色用户，override 优先）；
 * 5. 用白名单变量渲染消息模板，缺失变量直接报错而非静默变空串。
 */
@Single
class NotifyPolicyService(
    private val store: NotifyPolicyStore,
    private val contacts: NotifyContactResolver,
) {
    fun resolve(event: NotifyEvent): ResolveResult {
        store.activeSilence(event)?.let { reason ->
            return ResolveResult(emptyList(), true, "静默中：$reason")
        }
        if (store.inhibited(event)) {
            return ResolveResult(emptyList(), true, "被上级告警抑制")
        }

        val plans = mutableListOf<DeliveryPlan>()
        for (policy in store.enabledPolicies()) {
            if (!matches(policy.matchConditions, event)) continue
            if (!inEffectiveWindow(policy.effectiveWindow, event)) continue

            val groupIds = store.groupIds(policy)
            val members = groupIds.flatMap(store::groupMembers)
            if (members.isEmpty()) continue

            val selected = policy.channels.filter { it.level == event.level }
                .ifEmpty { policy.channels.filter { it.level == 0 } }
            for (channel in selected) {
                if (channel.channel !in NotifyChannels.ALL) continue
                val recipients = members.mapNotNull { contacts.resolve(it, channel.channel, event.tenantId) }
                if (recipients.isEmpty()) continue
                val template = channel.templateCode?.let(contacts::templateContent)
                    ?: DEFAULT_TEMPLATE
                val message = render(template, event.variables)
                for (recipient in recipients.distinct()) {
                    plans += DeliveryPlan(
                        eventId = event.eventId,
                        tenantId = event.tenantId,
                        policyId = policy.id,
                        level = event.level,
                        channel = channel.channel,
                        recipient = recipient,
                        message = message,
                        repeatIntervalSeconds = policy.repeatIntervalSeconds,
                    )
                }
            }
        }
        return ResolveResult(plans, false, null)
    }

    private fun matches(conditions: Map<String, Any?>, event: NotifyEvent): Boolean {
        if (conditions.isEmpty()) return true
        return conditions.all { (key, expected) ->
            when (key) {
                "level" -> expected?.toString() == event.level.toString()
                "groupIds" -> true // 收件人分组，单独处理，不参与事件字段匹配
                "ruleCodes" -> matchesRuleCodes(expected, event)
                else -> event.labels[key] == expected?.toString()
            }
        }
    }

    /**
     * 规则编码集合匹配：迁移自旧告警配置的策略用 ruleCodes 限定生效规则。
     * 空集合表示"不限制规则"（历史关联无法解析时的保守取值）。
     */
    private fun matchesRuleCodes(expected: Any?, event: NotifyEvent): Boolean {
        val codes = when (expected) {
            is Collection<*> -> expected.mapNotNull { it?.toString() }
            is Array<*> -> expected.mapNotNull { it?.toString() }
            else -> return true // 非集合值视为未限定，避免误伤
        }
        if (codes.isEmpty()) return true
        return event.labels["ruleCode"] in codes
    }

    private fun inEffectiveWindow(window: Map<String, Any?>?, event: NotifyEvent): Boolean {
        if (window == null || window.isEmpty()) return true
        val startHour = (window["startHour"] as? Number)?.toInt() ?: 0
        val endHour = (window["endHour"] as? Number)?.toInt() ?: 24
        if (startHour == 0 && endHour == 24) return true
        val hour = event.occurredAt.atZone(java.time.ZoneOffset.UTC).hour
        return if (startHour <= endHour) hour in startHour until endHour else hour >= startHour || hour < endHour
    }

    /**
     * 模板渲染：仅允许 ${key} 占位符，白名单来自事件变量本身。
     * 缺失变量抛异常，避免生成空消息后静默投递；值统一做 HTML 敏感字符转义由各渠道适配器负责。
     */
    fun render(template: String, variables: Map<String, Any?>): String {
        val pattern = Regex("\\$\\{([A-Za-z0-9_.]+)\\}")
        val missing = mutableSetOf<String>()
        val result = pattern.replace(template) { match ->
            val key = match.groupValues[1]
            if (key in variables) variables[key]?.toString().orEmpty()
            else {
                missing += key
                match.value
            }
        }
        require(missing.isEmpty()) { "消息模板缺少变量：${missing.joinToString(", ")}" }
        return result.take(2000)
    }

    companion object {
        const val DEFAULT_TEMPLATE = "\${deviceName} 触发告警：\${metricName}=\${metricValue}"
    }
}
