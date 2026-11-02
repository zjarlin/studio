# HTTP JSON 与 MTConnect 设备采集

复用统一 `DeviceClient` 读取 HTTP JSON 与 MTConnect current 文档。平台通过现有产品连接与属性绑定配置点位，沿用统一采集、质量和历史链路。

仓库依赖 `//studio/lib/biz/iot/protocol-http`，JDK 21；尚未发布 Maven 制品。公共入口、地址语法、生命周期、质量边界与验证命令见 [AGENTS.md](AGENTS.md)。
