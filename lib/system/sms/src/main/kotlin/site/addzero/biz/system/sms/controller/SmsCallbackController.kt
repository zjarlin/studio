package site.addzero.biz.system.sms.controller

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import org.koin.core.annotation.Single
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous

@Single
class SmsCallbackController : Controller {
    override val routeKey: String = "/system/sms/callback"

    override fun install(route: Route) {
        route.installSmsCallbackEndpoints()
    }
}

internal fun Route.installSmsCallbackEndpoints() {
    allowAnonymous {
        route("/system/sms/callback") {
            listOf("aliyun", "tencent", "huawei", "qiniu").forEach { provider ->
                post("/$provider") {
                    call.respond(true)
                }
            }
        }
    }
}
