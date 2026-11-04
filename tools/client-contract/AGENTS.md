# 宿主 Vue 页面契约生成指南

- 共享传输模型位于 `studio/lib/common/metadata/metadata-core/src/site/addzero/studio/contract/`；端点及 operationId 在本模块 `ConsoleClientContract.kt` 声明。与服务器真实 Controller 同步维护。
- 在包含 `studio/` 和 `./kotlin` 的宿主仓库根目录运行：

```sh
./kotlin run -m client-contract -- studio/lib/common/studio/impl-development-host/src/main/resources/site/addzero/studio/development/openapi.json
```

- 生成的 OpenAPI 是宿主 Vue 页面使用的传输契约。Studio 不再生成或打包内嵌 Web 客户端；具体 TypeScript 客户端生成物应落在宿主 Vue 工程，并由宿主的类型检查与构建命令验收，不手改生成物。
- 本模块需要 JDK 21。通过真实 Controller 测试验证路由，再在宿主 Vue 工程运行其契约生成、类型检查和构建；仅生成 OpenAPI 不代表接口已运行或部署。
