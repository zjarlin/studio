package site.addzero.starter.captcha

import com.anji.captcha.model.vo.CaptchaVO
import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import site.addzero.platform.web.allowAnonymous
import site.addzero.platform.web.respondRaw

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
