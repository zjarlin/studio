# OpenAPI Starter

Maven 坐标：`site.addzero:starter-openapi`

该模块负责从 Ktor 路由树采集基础 OpenAPI，并调用 `openapi-compiler` 合并低代码 REST contract。
确定性的 Schema 和操作编译逻辑不属于 starter。
文档配置通过 `OpenApiConfigSpi` 暴露。
