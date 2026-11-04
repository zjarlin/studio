package site.addzero.starter

import io.ktor.server.application.Application
import site.addzero.platform.plugin.InstallablePlugin

/**
 * Ktor 应用启动器 SPI。
 *
 * 启动器由宿主应用通过 Koin 注入，按顺序安装到当前 Ktor 应用。
 */
interface AppStarter : InstallablePlugin<Application>
