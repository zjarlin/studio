package site.addzero.starter.studio

import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.request.path
import site.addzero.platform.web.markRawResponse

/** 使嵌入式 Studio 与 Console 协议不受宿主响应包络影响。 */
internal val StudioProtocolResponse = createApplicationPlugin("StudioProtocolResponse") {
    onCall { call ->
        if (call.request.path().isStudioProtocolPath()) {
            call.markRawResponse()
        }
    }
}

private fun String.isStudioProtocolPath(): Boolean =
    this == STUDIO_PATH || startsWith("$STUDIO_PATH/") || this == CONSOLE_PATH || startsWith("$CONSOLE_PATH/")

private const val STUDIO_PATH = "/studio"
private const val CONSOLE_PATH = "/console"
