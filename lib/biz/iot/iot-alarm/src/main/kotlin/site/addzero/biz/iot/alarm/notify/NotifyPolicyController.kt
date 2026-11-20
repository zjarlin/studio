package site.addzero.biz.iot.alarm.notify

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.Controller

/**
 * 通知策略管理接口。前端「通知策略」页通过本控制器维护策略与通知组，
 * 检测规则只持有策略引用（match_conditions.ruleCodes），不再自带收件人与模板。
 */
@Single
class NotifyPolicyController(
    private val store: NotifyPolicyStore,
    private val service: NotifyPolicyService,
    private val dispatcher: NotificationDispatcher,
    private val context: CallContextProvider,
) : Controller {
    override val routeKey: String = "/iot/notify-policy"

    override fun install(route: Route) {
        route.route(routeKey) {
            get("/list") {
                call.respond(store.listPolicies())
            }
            // 通知组：收件人的唯一维护入口。策略通过 match_conditions.groupIds 引用组。
            get("/group/list") {
                call.respond(store.listGroups())
            }
            post("/group/save") {
                val input = call.receive<NotifyPolicyStore.NotifyGroupInput>()
                if (input.name.isBlank()) throw ValidationException("通知组名称不能为空")
                if (input.status !in 0..1) throw ValidationException("通知组状态无效")
                call.respond(store.saveGroup(input))
            }
            delete("/group/delete") {
                val id: Long by call.queryParameters
                store.deleteGroup(id)
                call.respond(true)
            }
            get("/group/members") {
                val groupId: Long by call.queryParameters
                call.respond(store.listMembers(groupId))
            }
            post("/group/member/save") {
                val input = call.receive<NotifyPolicyStore.NotifyGroupMemberInput>()
                if (input.groupId <= 0) throw ValidationException("必须指定通知组")
                if (input.memberType !in setOf("USER", "ROLE")) {
                    throw ValidationException("成员类型只能是 USER 或 ROLE")
                }
                if (input.memberId <= 0) throw ValidationException("成员 id 无效")
                if (input.channel != null && input.channel !in NotifyChannels.ALL) {
                    throw ValidationException("未知通知渠道：${input.channel}")
                }
                call.respond(store.saveMember(input))
            }
            delete("/group/member/delete") {
                val id: Long by call.queryParameters
                store.deleteMember(id)
                call.respond(true)
            }
            post("/save") {
                val input = call.receive<NotifyPolicyStore.NotifyPolicyInput>()
                if (input.name.isBlank()) throw ValidationException("策略名称不能为空")
                if (input.channels.isEmpty()) throw ValidationException("至少配置一个级别渠道")
                input.channels.forEach {
                    if (it.channel !in NotifyChannels.ALL) throw ValidationException("未知通知渠道：${it.channel}")
                }
                call.respond(store.savePolicy(input))
            }
            delete("/delete") {
                val id: Long by call.queryParameters
                store.deletePolicy(id)
                call.respond(true)
            }
            // 解析预览：给一段事件快照，返回将被投递的计划与抑制原因，便于配置后自检。
            // 未显式指定 tenantId 时回退到当前登录租户，否则预览只会看到全局静默/抑制，
            // 与真实告警链路（IotAlarmBroadcaster 传告警 tenantId）口径不一致。
            post("/resolve") {
                val input = call.receive<ResolvePreviewInput>()
                val event = NotifyEvent(
                    eventId = input.eventId,
                    tenantId = previewTenant(input),
                    level = input.level,
                    labels = input.labels,
                    variables = input.variables,
                )
                call.respond(service.resolve(event))
            }
            // 手动投递一条事件（联调/补偿入口）。正常由宿主在告警落库后自动调用 dispatcher。
            post("/dispatch") {
                val input = call.receive<ResolvePreviewInput>()
                val event = NotifyEvent(
                    eventId = input.eventId,
                    tenantId = previewTenant(input),
                    level = input.level,
                    labels = input.labels,
                    variables = input.variables,
                )
                call.respond(dispatcher.dispatch(event))
            }
            // 重试未完成的投递（由宿主定时任务调用）。
            post("/retry") {
                call.respond(dispatcher.retryPending())
            }
            // 静默窗口管理：创建必须带结束时间与原因，撤销只置停用保留审计。
            get("/silences") {
                call.respond(store.listSilences())
            }
            post("/silence") {
                val input = call.receive<NotifyPolicyStore.SilenceInput>()
                call.respond(store.createSilence(input))
            }
            put("/silence") {
                val id: Long by call.queryParameters
                val input = call.receive<NotifyPolicyStore.SilenceInput>()
                call.respond(store.updateSilence(id, input))
            }
            delete("/silence") {
                val id: Long by call.queryParameters
                store.revokeSilence(id)
                call.respond(true)
            }
        }
    }

    /** 预览/手动投递未指定租户时，回退到当前登录租户，保持与真实告警链路一致。 */
    private fun previewTenant(input: ResolvePreviewInput): Long? =
        input.tenantId ?: context.current.visitTenantId

    data class ResolvePreviewInput(
        val eventId: String,
        val tenantId: Long? = null,
        val level: Int,
        val labels: Map<String, String> = emptyMap(),
        val variables: Map<String, Any?> = emptyMap(),
    )
}
