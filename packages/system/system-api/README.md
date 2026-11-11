# @zjarlin/system-api

系统管理 / 基础设施 REST 客户端的**唯一实现**。页面包（`studio/packages/biz|system`）与应用壳都只依赖本包，
直接 `import ... from '@zjarlin/system-api/...'`；宿主不再保留 `src/api/**` 转发别名。

## 约定

- 请求走 `import request from '@ui-kit/http'`（可注入门面）。宿主启动时用
  `configureHttpClient()` 注入自己的传输层：iot-platform 注入 axios 实现
  （`@ui-kit/http/axios`），water-treatment 注入它自己的 fetch 客户端。
- 路径按后端契约分层：`src/system/**`、`src/infra/**`。
- 对外导出：`@zjarlin/system-api/system/user`、`@zjarlin/system-api/infra/file` 等，
  目录下的 `index.ts` 即模块入口。
- 宿主侧**不生成** `src/api/**`：CLI 不再写转发层，宿主源码直接引用本包，
  **不允许**再复制实现或手写别名（见 `cli/test/frontend.test.js` 的「不生成 src/api」断言）。

## 新增接口

1. 在对应目录加/改 TS 模块，`import request from '@ui-kit/http'`。
2. 页面包直接 `import * as XxxApi from '@zjarlin/system-api/system/xxx'`。
3. 宿主需要新接口时直接 `import * as XxxApi from '@zjarlin/system-api/system/xxx'`，不要重建转发别名。
