# 遥测数据功能包维护约定

`@zjarlin/iot-data-ui` 同时交付两种形态：**独立 npm 库**（`./standalone`）与**宿主页面包**（`.` / `./pages`）。
完整用法、SPI 契约与验收证据见 [README](README.md)；不要在两处各写一份。

## 目录与边界

```
shared/                        纯类型 + 服务读契约 + 采集 SPI；零宿主运行时依赖
frontend/standalone/           独立 npm 形态：页面、runtime、路由、内存/HTTP 适配器、SPI 桥
frontend/standalone/worker/    自带采集 worker：轮询 / SSE / WebSocket 源、退避、有界队列、去重
frontend/views/                宿主页面薄壳（只 useService 取服务）
frontend/cordis-plugin.ts      市场条目 host/iot-device-data-service（服务的唯一安装点）
pages.ts                       宿主页面 glob（组件路径 iot-device-data/index）
tests/                         bun test；不与源码同目录
scripts/                       build / pack
```

- **`shared/` 只放类型与契约**，不 import Cordis、HTTP、Vue 或任何 `@zjarlin/*`。它被独立消费方
  连同类型一起安装；一旦拖进宿主包，整个「一个 npm 依赖」前提就没了。
- **`frontend/standalone/` 禁止 import 任何 `@zjarlin/*`，也禁止 import `element-plus`
  与 `vue-router`**。`scripts/build.mjs` 现在只放行 `vue` 一个外链：`@zjarlin/*`、`element-plus`、
  `vue-router`、任何其他裸包都会让构建失败。路由只依赖 `router.ts` 的三方法结构接口，
  **不要 import `vue-router` 的类型**，否则只用 `render()` 的消费方会被迫安装它。
- **宿主页面只做适配**：`frontend/views/iot-device-data/index.vue` 只 `useService(token)`，
  页面实现必须复用 `frontend/standalone/DeviceDataPage.vue`，不要在宿主再复制一份。
- **服务绑定归市场 Fiber，不写 `@Single`**：`shared/api.ts` 只放 `HttpIotDeviceDataService`
  纯类；`frontend/cordis-plugin.ts` 在 `apply()` 里 `ctx.di.bindInstance(...)`，
  清单是 `defaultEnabled: true` 且不带 `builtIn`。判据是「卸掉后 `getAll` 为空」
  （`tests/market-entry.test.ts` + 宿主 `ui/test/iot-data-market-entry.test.ts`）。
  `package.json` 必须同时导出 `./di`（类）与 `./cordis-plugin`（绑定动作）——
  少了后者，服务会退回启动期无条件绑定，卡片根本不出现。
- 页面**没有 `v-meta`**，也不要补：它不进菜单目录，按 component `iot-device-data/index` 直连；
  补了会让 page-catalog 凭空多出一条侧栏菜单。
- 包在工作区里必须保持 `private: true`（功能包门禁）；跨仓发布走 `bun run pack` 生成的 tarball，
  发布清单在 `.pack/` 临时重建，不要手改 `.pack/` 或提交 `dist/`。

## 契约改动

- 设备采集回调的抽象是 `shared/spi.ts` 的 `DeviceCollectionSpi`：
  `page` / `get` 必选，`list` / `subscribe` / `close` 可选；`subscribe` 返回幂等退订函数。
  改签名属于破坏性变更，同步改 `frontend/standalone/service.ts`（SPI→页面读接口）与 `README.md`。
- 页面只认 `IotDeviceDataService`（`shared/service.ts`），不认 SPI。新增数据源要加适配器，
  不要在 `DeviceDataPage.vue` 里加 `fetch` / URL / 协议判断。
- **页面不依赖 UI 框架**：模板只允许语义化 HTML（`table` / `button` / `select` / `input`）
  与 `Teleport`；类名一律 `iot-data-page__*`。出现 `<el-*>`、`v-loading`、`el-` 前缀类名
  就等于把「任意 Vue 项目都能用」降级成「必须先装 Element Plus」。Element Plus 只以
  `--el-*` CSS 变量的形式作为**可选**主题输入，且每条都要有回退值。
- **组件必须自给自足**：路由形态下页面由消费方的 app 渲染，本库不替它 `app.use` 任何东西。
  样式注入放在页面组件自己的 `setup` 里（不是 `render()`），否则只调 `register()` 的消费方
  会得到白板。
- **文案不许硬编码在模板里**：全部走 `frontend/standalone/texts.ts` 的 `IotDataTexts`，
  消费方用 `texts` 逐键覆盖。不要引入 `vue-i18n`（会把「任意 Vue 项目」变成「必须装 i18n」），
  也不要在模板里写死 `共 N 条` / `10 条/页`。
- `CollectionBridge` 是唯一的采集订阅点：页面刷新与 `onCollected` 共用一条回调链。
  不要在页面里再 `subscribe` 一次（会双刷），也不要把回调异常抛回采集循环。
  **`buildCollection()` 不许把 `onCollected` 接到 `createNpmCollection` 的 `onBatch`**
  —— 那等于同一批数据分发两次，`onCollected` 会被调两遍。
- **worker 的分工不许合并**：源（`CollectionSource`）只管连上 / 解析 / 断开，**不重试**；
  退避重连、状态机、有界队列、去重只在 `CollectionWorker` / `createNpmCollection` 里。
  新增来源一律实现 `CollectionSource`，不要复制一份重试循环。
- **`autoStart` 缺省按环境判定**（`canStartCollecting()` = 有 DOM）。SSR / Nuxt 里不许
  自动开采集；想强制启动的消费方显式传 `autoStart: true`。
- `attributeValue` 落库/展示统一为文本（`stringifySampleValue`）；`total` 统一收成 number。
  空 `deviceId` / `attributeKey` 表示不过滤；`get` 找不到返回 `undefined`。
- 实时徽标只在 SPI 真的提供 `subscribe` 时显示「实时采集已连接」，不要用空实现凑接口。

## 验证

改完至少跑：

```bash
cd studio/packages/biz/iot/iot-data
bun run typecheck
bun run test
bun run build

cd <repo>/ui
bun run test:iot-data-standalone:browser
bun run test:iot-data-hotplug:browser    # 市场装卸：装→有数据，卸→「未启用」且不再发请求
```

- `test` 必须覆盖 SPI 适配、内存采集 `push`、HTTP 适配器、路由注册与时间格式化、市场装卸
  （`tests/market-entry.test.ts`），以及
  worker 的队列 / 三种源 / 状态机 / 扁平记录解析 / 显式 id 去重 / 内存上限；测试放 `tests/`。
- 浏览器验收的夹具是 `ui/scripts/iot-data-standalone/`，只 import 包入口
  `@zjarlin/iot-data-ui/standalone`，并用真实 `vue-router` + `window.fetch` 记账证明「零后端请求」。
  两个夹具各测一种形态：`main.ts`（本库 `createApp` + **自带 worker 真链路**，后端给扁平记录
  数组）、`embed.ts`（消费方自己的 app + `<router-view>`，**零 UI 框架**）。改页面时两种形态
  都要绿；后者专防「样式只在 `render()` 里准备好」与「页面又偷偷用回 `el-*`」两类回归。
- 静态检查与本地浏览器通过**不能**替代 182 上的宿主 `ui` 构建 / 部署后回归；未跑的项在
  [README 验收表](README.md#2026-12-07-验收证据) 与活动规格里明确标「未验收」。
- 门禁：仓库根 `node studio/scripts/feature-package-check/cli.mjs`；包内 `AGENTS.md` 也计入
  `scripts/check-agents-budget.mjs` 的 32768B 合并预算，新增规则先考虑挪进 README。
