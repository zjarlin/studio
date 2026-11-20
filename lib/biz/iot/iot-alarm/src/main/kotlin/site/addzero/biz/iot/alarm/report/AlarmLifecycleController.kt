package site.addzero.biz.iot.alarm.report

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.notify.AlarmLifecycleService
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.Controller

/**
 * 告警记录页的生命周期入口：查看状态轨迹与投递回执、人工确认与恢复。
 *
 * 查询走手写 JDBC（见 [AlarmLifecycleQueries]），状态推进复用 [AlarmLifecycleService]，
 * 避免与规则引擎/SCADA 的既有写入路径产生第二套状态机。
 */
@Single
class AlarmLifecycleController(
    private val queries: AlarmLifecycleQueries,
    private val lifecycle: AlarmLifecycleService,
    private val context: CallContextProvider,
) : Controller {
    override val routeKey: String = "/iot/alarm-lifecycle"

    override fun install(route: Route) {
        route.route(routeKey) {
            get("/detail") {
                val alarmId: Long by call.queryParameters
                call.respond(queries.detail(alarmId))
            }
            post("/acknowledge") {
                val input = call.receive<AlarmIdInput>()
                val userId = context.current.userId ?: throw ValidationException("请先登录")
                if (!lifecycle.acknowledge(input.alarmId, userId)) {
                    throw ValidationException("只有 FIRING 状态的告警可以确认")
                }
                call.respond(true)
            }
            post("/recover") {
                val input = call.receive<AlarmIdInput>()
                val userId = context.current.userId ?: throw ValidationException("请先登录")
                call.respond(lifecycle.forceRecover(input.alarmId, userId))
            }
        }
    }

    data class AlarmIdInput(val alarmId: Long)
}
