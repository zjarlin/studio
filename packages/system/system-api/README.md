# @zjarlin/system-api

系统管理 / 基础设施 REST 客户端的**唯一实现**。页面包（`studio/packages/biz|system`）只依赖本包，
不再 import 宿主壳的 `@/api/**`；应用壳里的 `ui/src/api/**` 只能是对本包的转发别名。

## 约定

- 请求走 `import request from '@ui-kit/http'`（可注入门面）。宿主启动时用
  `configureHttpClient()` 注入自己的传输层：iot-platform 注入 axios 实现
  （`@ui-kit/http/axios`），water-treatment 注入它自己的 fetch 客户端。
- 路径按后端契约分层：`src/system/**`、`src/infra/**`。
- 对外导出：`@zjarlin/system-api/system/user`、`@zjarlin/system-api/infra/file` 等，
  目录下的 `index.ts` 即模块入口。
- 宿主侧 `ui/src/api/**` 由 CLI 的 `frontend-api.js` 生成为单行 `export * from ...`，
  **不允许**再复制实现（见 `cli/test/frontend.test.js` 的格式版本 2 断言）。

## 新增接口

1. 在对应目录加/改 TS 模块，`import request from '@ui-kit/http'`。
2. 页面包直接 `import * as XxxApi from '@zjarlin/system-api/system/xxx'`。
3. 如果宿主仍需要 `@/api/system/xxx` 这个别名，把它加进 `cli/src/frontend-api.js` 的 `API_FILES`。
