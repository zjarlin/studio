package site.addzero.starter.captcha

import com.anji.captcha.model.vo.CaptchaVO
import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import site.addzero.platform.web.allowAnonymous
import site.addzero.platform.web.respondRaw

/** 登录页只读取服务端公布的开关和类型，避免构建变量与认证校验策略不一致。 */
data class CaptchaClientConfiguration(
    val enabled: Boolean,
    val type: String,
)

fun Route.installCaptchaConfigurationController(config: CaptchaClientConfiguration) {
    allowAnonymous {
        get("/system/captcha/config") {
            call.respond(config)
        }
    }
}

context(service: BehaviorCaptchaService)
fun Route.installCaptchaController() {
    allowAnonymous {
        route("/system/captcha") {
            post("/get") {
                val command = call.receive<CaptchaVO>()
                val response = service.get(command)
                call.respondRaw(response)
            }
            post("/check") {
                val command = call.receive<CaptchaVO>()
                val response = service.check(command)
                call.respondRaw(response)
            }
        }
    }
}
