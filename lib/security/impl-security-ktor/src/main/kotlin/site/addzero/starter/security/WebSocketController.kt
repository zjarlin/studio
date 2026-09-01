package site.addzero.starter.security

import io.ktor.server.routing.Route
import io.ktor.server.util.getValue
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import io.ktor.websocket.send
import org.koin.ktor.ext.inject
import site.addzero.platform.web.JwtTokenService

fun Route.installWebSocketController(tokenValidationEnabled: Boolean) {
    val tokenService by inject<JwtTokenService>()
    webSocket("/infra/ws") {
        if (tokenValidationEnabled) {
            val token: String? by call.request.queryParameters
            val refreshToken = token?.takeIf(String::isNotBlank)
            if (refreshToken == null) {
                close(CloseReason(CloseReason.Codes.VIOLATED_POLICY, "缺少刷新令牌"))
                return@webSocket
            }
            val authenticated = runCatching { tokenService.verifyRefreshToken(refreshToken) }.isSuccess
            if (!authenticated) {
                close(CloseReason(CloseReason.Codes.VIOLATED_POLICY, "刷新令牌无效"))
                return@webSocket
            }
        }

        for (frame in incoming) {
            if (frame is Frame.Text && frame.readText() == "ping") {
                send("pong")
            }
        }
    }
}
