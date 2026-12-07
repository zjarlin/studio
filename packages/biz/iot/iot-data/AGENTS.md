# 遥测数据功能包维护约定

`@zjarlin/iot-data-ui` 同时交付两种形态：**独立 npm 库**（`./standalone`）与**宿主页面包**（`.` / `./pages`）。
完整用法、SPI 契约与验收证据见 [README](README.md)；不要在两处各写一份。

## 目录与边界

```
shared/                  纯类型 + 服务读契约 + 采集 SPI；零宿主运行时依赖
frontend/standalone/     独立 npm 形态：页面、runtime、路由、内存/HTTP 适配器、SPI 桥
frontend/views/          宿主页面薄壳（只 useService 取服务）
frontend/cordis-plugin.ts 市场条目 host/iot-device-data-service
pages.ts                 宿主页面 glob（组件路径 iot-device-data/index）
tests/                   bun test；不与源码同目录
scripts/                 build / pack
```

- **`shared/` 只放类型与契约**，不 import Cordis、HTTP、Vue 或任何 `@zjarlin/*`。它被独立消费方
  连同类型一起安装；一旦拖进宿主包，整个「一个 npm 依赖」前提就没了。
- **`frontend/standalone/` 禁止 import 任何 `@zjarlin/*`**。`scripts/build.mjs` 会在
  `dist/standalone.js` 里检查 `from "@zjarlin/..."`，出现即构建失败。Vue / Element Plus /
  vue-router 是 peer，不打包；路由只依赖 `router.ts` 的三方法结构接口，**不要 import
  `vue-router` 的类型**，否则只用 `render()` 的消费方会被迫安装它。
- **宿主页面只做适配**：`frontend/views/iot-device-data/index.vue` 只 `useService(token)`，
  页面实现必须复用 `frontend/standalone/DeviceDataPage.vue`，不要在宿主再复制一份。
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
- **组件必须自给自足**：路由形态下页面由消费方的 app 渲染，本库不替它 `app.use`。
  所以样式注入、`v-loading` 指令、Element Plus 语言包都放在页面组件自己的 `setup` 里，
  不要挪回 `render()` —— 只调 `register()` 不调 `render()` 的消费方会得到白板 + 指令报错。
  语言包解析顺序是「显式 `locale` → 消费方已设 → `zh-cn`」，不要硬改成中文。
- `CollectionBridge` 是唯一的采集订阅点：页面刷新与 `onCollected` 共用一条回调链。
  不要在页面里再 `subscribe` 一次（会双刷），也不要把回调异常抛回采集循环。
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
```

- `test` 必须覆盖 SPI 适配、内存采集 `push`、HTTP 适配器、路由注册与时间格式化；测试放 `tests/`。
- 浏览器验收的夹具是 `ui/scripts/iot-data-standalone/`，只 import 包入口
  `@zjarlin/iot-data-ui/standalone`，并用真实 `vue-router` + `window.fetch` 记账证明「零后端请求」。
  两个夹具各测一种形态：`main.ts`（本库 `createApp` 渲染）、`embed.ts`（消费方自己的 app +
  `<router-view>`，**不** `app.use(ElementPlus)`）。改页面时两种形态都要绿，后者专防
  「指令/样式/语言包只在 `render()` 里准备好」这类只在路由形态暴露的回归。
- 静态检查与本地浏览器通过**不能**替代 182 上的宿主 `ui` 构建 / 部署后回归；未跑的项在
  [README 验收表](README.md#2026-12-07-验收证据) 与活动规格里明确标「未验收」。
- 门禁：仓库根 `node studio/scripts/feature-package-check/cli.mjs`；包内 `AGENTS.md` 也计入
  `scripts/check-agents-budget.mjs` 的 32768B 合并预算，新增规则先考虑挪进 README。
