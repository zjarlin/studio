# Console 客户端契约生成指南

- 共享传输模型位于 `studio/lib/metadata/metadata-core/src/site/addzero/studio/contract/`；端点及 operationId 在本模块 `ConsoleClientContract.kt` 声明。与服务器真实 Controller 同步维护。
- 在包含 `studio/` 和 `./kotlin` 的宿主仓库根目录运行：

```sh
./kotlin run -m client-contract -- studio/lib/studio/impl-development-host/src/main/resources/site/addzero/studio/development/openapi.json
```

- 然后在 `studio/packages/console-ui` 运行 `pnpm generate:api`。OpenAPI 和 TypeScript 客户端均为生成物，不手改。
- 需要 JDK 21、Node 22+ 和项目声明的 pnpm。通过真实 Controller 测试验证路由，再运行受影响的前端测试；仅生成成功不代表接口已运行或部署。
