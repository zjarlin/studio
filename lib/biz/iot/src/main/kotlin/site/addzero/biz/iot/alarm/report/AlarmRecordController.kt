package site.addzero.biz.iot.alarm.report

import io.ktor.server.application.call
import io.ktor.server.application.ApplicationCall
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.platform.web.Controller
import java.time.Instant

/** 报警记录查询 Controller：白皮书 §5.7.11「查询报警数据」与 §5.7.8 的类别/级别筛选。 */
@Single
class AlarmRecordController(
    private val queries: AlarmRecordQueries,
    private val locator: AlarmTargetLocator,
) : Controller {
    override val routeKey: String = "/iot/fault-alarm/report"

    override fun install(route: Route) {
        route.route(routeKey) {
            get("/records") {
                val window = call.alarmWindow()
                val (pageNo, pageSize) = call.alarmPaging()
                val sort = call.alarmSort()
                call.respond(
                    queries.page(
                        from = window.first,
                        to = window.second,
                        filter = call.alarmFilter(),
                        pageNo = pageNo,
                        pageSize = pageSize,
                        sortField = sort.first,
                        descending = sort.second,
                    ),
                )
            }
            // 报警 → 画面图元定位：SCADA 位号报警可反查到引用它的画面与图元，供界面一键跳转。
            get("/target") {
                val projectId: String by call.queryParameters
                val metricCode: String by call.queryParameters
                call.respond(locator.locate(projectId, metricCode))
            }
        }
    }
}

private fun ApplicationCall.alarmWindow(): Pair<Instant, Instant> {
    val from: String? by request.queryParameters
    val to: String? by request.queryParameters
    val end = to?.let(Instant::parse) ?: Instant.now()
    val start = from?.let(Instant::parse) ?: end.minusSeconds(86400)
    return start to end
}

private fun ApplicationCall.alarmPaging(): Pair<Int, Int> {
    val pageNo: Int? by request.queryParameters
    val pageSize: Int? by request.queryParameters
    return (pageNo ?: 1) to (pageSize ?: 20)
}

private fun ApplicationCall.alarmFilter(): AlarmFilter {
    val deviceId: Long? by request.queryParameters
    val level: String? by request.queryParameters
    val type: String? by request.queryParameters
    val metric: String? by request.queryParameters
    val categoryId: Long? by request.queryParameters
    return AlarmFilter(
        deviceId = deviceId,
        levels = level.csv(),
        types = type.csv(),
        metric = metric?.takeIf { it.isNotBlank() },
        categoryId = categoryId,
    )
}

private fun ApplicationCall.alarmSort(): Pair<AlarmSortField, Boolean> {
    val sort: String? by request.queryParameters
    val order: String? by request.queryParameters
    val field = AlarmSortField.entries.firstOrNull { it.name.equals(sort?.trim(), ignoreCase = true) }
        ?: AlarmSortField.ALARM_TIME
    val descending = !order.orEmpty().trim().equals("asc", ignoreCase = true)
    return field to descending
}

private fun String?.csv(): List<String> =
    this?.split(",").orEmpty().map { it.trim() }.filter { it.isNotEmpty() }
