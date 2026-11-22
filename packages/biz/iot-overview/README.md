# 物联网概览功能包（@zjarlin/iot-overview-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-overview-ui": "file:../studio/packages/biz/iot-overview"`，
「物联网 → 物联网概览」的页面、统计接口与按需注册的 echarts 就同时到位，
不需要再引用包内任何深层文件。

概览单独成包而不是 `biz/iot` 的一个切片：它只依赖 `@ui-kit` 与 `echarts`，与
「产品与设备 / 设备遥测数据」零代码耦合。合在一起会让「只想用产品与设备」的宿主
白背 echarts 的体积（`echarts/core` + 图表 + 渲染器，主 JS gzip 数百 KB）。

## 页面

一条页面锚点带 `v-meta`，由后端菜单 `component`（`iot/home/index`）装载，
宿主不写第二份路由表。

| 页面 | 组件路径（相对包根） | 路径 | 路由记录名（`defineOptions({ name })`） |
| --- | --- | --- | --- |
| 物联网概览 | `frontend/views/iot/home/index.vue` | `/iot/home` | `IoTHome` |

- 路径**不在页面里写**：`v-meta` 只有 `parentName: '物联网'` + `name: '物联网概览'`，
  目录 URL 由宿主 `ui/pages.config.json` 的 `directories`（`物联网 → /iot`）钉住，
  页面段由文件位置推导 —— `iot/home/index` 去掉结尾 `index` 得 `home`，拼成 `/iot/home`。
- 页面也没有 `v-meta:id`：身份按「包名 + 组件路径」推导（`@zjarlin/iot-overview-ui:iot-home`）。
  不要顺手补 `v-meta:id` 或 `v-meta="{ path: … }"` —— `path` / `hidden` / `disabled` / `button`
  这类功能性字段统一写在包根 `pages.config.json`（机制见
  `studio/packages/common/permission-meta/frontend/catalog/page-settings.ts`），本包目前没有需要覆盖的字段。
- 图表是 5 个 ref（设备数量、在线、离线、待激活、上下行消息量），`echarts.use([...])`
  只注册用到的 `Tooltip / Legend / Title / Toolbox / Grid` 组件、`Pie / Line / Gauge` 图表、
  `LabelLayout / UniversalTransition` 特性与 `CanvasRenderer`。**不要改成 `import * as echarts from 'echarts'`**：
  那会把整包打进产物，本包存在的理由就没了。

## 目录结构

```
pages.ts                            页面入口（import.meta.glob('./frontend/views/**/*.{vue,tsx}')）
frontend/views/iot/home/index.vue        概览页：统计卡片 + 四个分布图 + 上下行消息趋势
frontend/views/iot/home/api/statistics.ts 统计接口（`ProductCategoryApi` 两个方法）
```

- 没有 `public.ts`：本包不对外提供 SPI，宿主只按菜单 `component` 解析页面。
- `api/statistics.ts` 里的 `ProductCategoryApi` 是历史命名（照搬自产品分类接口对象），
  与 `/iot/product-category/*` 没有任何关系，不要按名字去找。

## 边界与门禁

- 本包只有页面锚点，不导出组件、不导出 composable；其他功能包/宿主不得 `import '@iot-overview/...'`
  的深层文件（门禁第 5 条会判跨包直连）。
- 依赖只声明 `peerDependencies`（`vue`、`element-plus`、`echarts`、`@zjarlin/ui-kit`），
  不自带 `node_modules`；宿主没装 `echarts` 时本包编不过 —— 这是刻意的，体积与版本由宿主决定。
- 宿主别名 `@iot-overview` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、
  `studio/tsconfig.json` 三份都写了），必须排在 `@iot` 之前：字符串前缀相同时短的那条会把
  `@iot-overview/...` 吃掉。
- 门禁在仓库根跑一次：`node studio/scripts/feature-package-check/cli.mjs`，九条判定的口径见
  `studio/scripts/feature-package-check/README.md`（1 包清单契约、2 半成品包、3 依赖声明、
  4 平行目录、5 跨切片/跨包直连、6 悬空引用、7 宿主菜单可达、8 宿主依赖可解析、
  9 页面锚点与目录登记）。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，不要照着那条命令找脚本。
- 第 9 条现在判两件事，本包都满足（最近一次实测 `EXIT=0`）：
  A「页面锚点只写名字」—— `iot/home/index.vue` 的 `v-meta` 只有 `parentName` + `name`；
  B「共享目录须在宿主目录表登记」—— `物联网` 已由宿主 `ui/pages.config.json` 的
  `directories` 登记为 `/iot`。**不要再往 `.vue` 里补 `parent` / `path`**：目录 URL 只由
  宿主目录表保证，页面字段归包根 `pages.config.json`。

## 接口

| 前端文件 | 接口 |
| --- | --- |
| `frontend/views/iot/home/api/statistics.ts` | `GET /iot/statistics/get-summary` |
| `frontend/views/iot/home/api/statistics.ts` | `GET /iot/statistics/get-log-summary?startTime=&endTime=` |

**本仓后端没有 `/iot/statistics` 路由**：`studio/lib/biz/iot` 下没有该前缀的 Controller
（全仓 grep 只有这个前端文件）。当前最接近的实现是 `iot-stats` 模块的
`/iot/stats/{dashboard,overview,message-trend,device-distribution}`（`IotStatsController`）
与 `/iot/home/statusCount`（`IotHomeStatsController`），**路径与响应结构都不同**
（`get-summary` 要的是 `productCategoryCount / deviceCount / deviceMessageCount / …` 那一组字段）。
因此：宿主不另外提供 `/iot/statistics/*` 时，概览页的卡片与图表会一直是 0 / 空，
控制台是一条 404 —— 这属于宿主的接口承诺，不是前端 bug，也不要在前端把它改成 `/iot/stats/*`
来「修好」（字段对不上，改动等于改契约）。

## 验证

```bash
# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

以下在宿主完整依赖下跑（本地已装 `ui/node_modules`，需 echarts 与打包）：

```bash
# echarts 按需注册的静态+构建断言：直接读本包 index.vue 的源码切片，
# 要求 frontend/views/iot/home/index.vue 里 import 的是 echarts/core 且含 'echarts/renderers'、
# 图表函数里出现 type: 'gauge'
cd ui && node scripts/verify-source-echarts.mjs
```

- 本包没有 `*.test.mjs`：唯一的纯逻辑是 echarts 注册表，`verify-source-echarts.mjs` 就是它的验收。
- `ui/scripts/verify-home-overview-menu.mjs` 验的是**组态首页菜单**（`/home` + `/iot/scada-asset/pages/home_overview`），
  与本页无关，不要拿它当概览页的证据。
- 界面验收在 182 流水线部署后做：概览页能出四张统计卡片（分类 / 产品 / 设备 / 设备消息数）
  与五个图表，时间范围切「最近1小时 / 最近24小时 / 近一周」或自己选日期区间后，上下行消息趋势图
  跟着变；数字与宿主提供的 `/iot/statistics/*` 返回一致（本仓后端没有该路由，见上节）。
