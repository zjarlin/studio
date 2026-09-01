# Ktor Starter SPI

Maven 坐标：`site.addzero:starter-core`

该模块提供 Ktor 应用启动器 SPI 和统一安装入口。宿主应用通过 Koin 注入
`AppStarter` 实现；`AppStarter` 是 `Plugin<Application>`，安装时先过滤禁用插件，
再满足 `dependsOn`，按 `order` 排序并调用 `install`。每个 starter 的开关和业务
配置由宿主提供的 SPI 实现负责。

开发服务可在运行前通过 `prepareDevelopmentPort` 接管监听端口。开发环境默认执行，
可通过 `DEVELOPMENT_PORT_TAKEOVER_ENABLED=false` 显式关闭；Unix 使用
`lsof` 定位旧进程，Windows 使用 `netstat` 和 `taskkill`。
