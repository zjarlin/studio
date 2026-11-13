package site.addzero.biz.iot.alarm.report

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.platform.web.Controller
import java.time.Instant

/** 告警统计 Controller：白皮书 §5.7.1 的告警时长、告警尖峰与尖峰时刻。 */
@Single
class AlarmReportController(
    private val queries: AlarmStatisticsQueries,
) : Controller {
    override val routeKey: String = "/iot/fault-alarm/report"

    override fun install(route: Route) {
        route.route(routeKey) {
            get("/statistics") {
                val (start, end, bucketMillis, filter) = call.reportQuery()
                val response = queries.summary(start, end, bucketMillis, filter)
                call.respond(response)
            }
            // 按位号分组：白皮书要求自动算定位号的告警时长与尖峰。
            get("/statistics/by-metric") {
                val (start, end, bucketMillis, filter) = call.reportQuery()
                val response = queries.byMetric(start, end, bucketMillis, filter)
                call.respond(response)
            }
        }
    }
}

private data class ReportQuery(
    val from: Instant,
    val to: Instant,
    val bucketMillis: Long,
    val filter: AlarmFilter,
)

private fun io.ktor.server.application.ApplicationCall.reportQuery(): ReportQuery {
    // 与仓库既有 Controller 一致，直接按请求读取查询参数。
    val from: String? by request.queryParameters
    val to: String? by request.queryParameters
    val bucketMillis: Long? by request.queryParameters
    val deviceId: Long? by request.queryParameters
    val level: String? by request.queryParameters
    val type: String? by request.queryParameters
    val metric: String? by request.queryParameters
    val categoryId: Long? by request.queryParameters
    val end = to?.let(Instant::parse) ?: Instant.now()
    val start = from?.let(Instant::parse) ?: end.minusSeconds(86400)
    return ReportQuery(
        from = start,
        to = end,
        bucketMillis = bucketMillis ?: 3_600_000,
        filter = AlarmFilter(
            deviceId = deviceId,
            levels = level?.split(",").orEmpty().map { it.trim() }.filter { it.isNotEmpty() },
            types = type?.split(",").orEmpty().map { it.trim() }.filter { it.isNotEmpty() },
            metric = metric?.takeIf { it.isNotBlank() },
            categoryId = categoryId,
        ),
    )
}
