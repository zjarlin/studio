package site.addzero.starter

import io.ktor.server.application.Application
import site.addzero.platform.plugin.resolveEnabledPluginOrder

/**
 * 安装宿主应用发现的全部启动器。
 */
fun Application.installStarters(starters: Iterable<AppStarter>) {
    starters
        .resolveEnabledPluginOrder()
        .forEach { starter -> starter.install(this) }
    configureSidecarHandshake()
}
