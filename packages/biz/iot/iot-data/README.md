# @zjarlin/iot-data-ui

设备遥测数据（`iot_device_data`）的查询页 + 详情弹窗 + **设备采集 SPI**。

两种形态共用同一份页面与同一份读契约：

| 形态 | 入口 | 数据从哪来 | 适合谁 |
| --- | --- | --- | --- |
| **独立 npm 库** | `@zjarlin/iot-data-ui/standalone` | 消费方实现的 `DeviceCollectionSpi`，或现成的内存 / HTTP 适配器 | 别的项目只想要一张遥测页，不想装 Cordis、权限、菜单、后端 |
| **宿主页面包** | `.` / `./pages` / `./di` | 宿主 `@zjarlin/http` 的 `HOST_REQUEST_CLIENT` → `/iot/device-data/*` | 本仓 `water-treatment` 里由插件市场装卸 |

独立形态的承诺很短：

```ts
import { createIotData } from '@zjarlin/iot-data-ui/standalone'

// 最紧凑：一条语句同时注册路由并渲染页面
createIotData({ router }).render('#app')

// 或者拆成两行，便于保存运行时继续 push / dispose
const iotData = createIotData({ collection: mySpi })
iotData.render('#app')     // 一行渲染
iotData.register(router)   // 一行注册 `/iot/device-data`
```

页面里**没有** `fetch`、没有 URL、没有 axios，也不 import 任何 `@zjarlin/*` 宿主包。
换数据源只换 SPI 实现，页面一行不用改。

---

## 1. 安装

本包在工作区里是 `private: true`（功能包门禁要求），跨仓使用走 `bun run pack` 生成的 tarball：

```bash
# 仓库根先构建并打包
cd studio/packages/biz/iot/iot-data
bun run pack
# → <repo>/artifacts/zjarlin-iot-data-ui-0.1.0.tgz

# 在消费方项目里
bun add ./artifacts/zjarlin-iot-data-ui-0.1.0.tgz
# Node / npm 消费方也可以用等价的 npm 安装命令，tarball 本身与包管理器无关
```

`vue` / `element-plus` 是 peer 依赖，消费方自己装。`vue-router` 只在注册路由时需要：
本包的路由接口是结构类型（`addRoute` / `hasRoute` / `removeRoute`），**类型声明也不 import
`vue-router`**，所以只用 `render()` 的消费方不需要安装它。已用一个只装 tarball + `vue` +
`element-plus` 的临时项目验证：`tsc` 0 错，`node_modules` 里确实没有 `vue-router`。

> 目前没有发布到公共 npm registry。tarball 的 `package.json` 已经是可发布的形状
> （`private: false`、`exports` 指向 `dist/`），但真正 `npm publish` 还需要 registry 凭据与一次发布决策，
> 不属于本包的日常构建。

## 2. 最快跑起来

### 2.1 只有页面，不接路由

```ts
import { createIotData } from '@zjarlin/iot-data-ui/standalone'

createIotData().render('#app')
```

不传 `collection` 时使用内置内存实现：页面立刻渲染成空表，实时徽标显示「实时采集已连接」。
接着往同一份内存集合里 `push` 一批采集数据，表格会在 200ms 合并窗口后自动刷新：

```ts
import { createIotData, createMemoryDeviceCollection } from '@zjarlin/iot-data-ui/standalone'

const collection = createMemoryDeviceCollection()
const iotData = createIotData({ collection, title: '设备遥测数据' })
iotData.render('#app')

collection.push({
  deviceId: 'dev-1',
  collectedAt: new Date(),
  samples: [
    { attributeKey: 'temperature', attributeValue: 23.5, description: '进水温度' },
    { attributeKey: 'pressure', attributeValue: 0.62 },
    { attributeKey: 'level', attributeValue: true }
  ]
})
```

`attributeValue` 允许任意值；适配层会统一成文本（`number` / `boolean` / `bigint` → `String()`，
对象 → `JSON.stringify`，`null` / `undefined` → 空串），因此页面只有一套展示规则。

### 2.2 一行 render + 一行注册路由

```ts
import { createIotData } from '@zjarlin/iot-data-ui/standalone'
import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({ history: createWebHistory(), routes: [] })
const iotData = createIotData({
  collection: mySpi,
  path: '/iot/device-data',   // 默认就是这个
  routeName: 'IotDeviceData'  // 默认就是这个
})

iotData.render('#app')
iotData.register(router)
```

- 路由记录**不带菜单语义**：不写 `hidden` / `permission`，也不假设消费方用哪套侧栏。
  要不要出现在导航里由消费方决定；本库只保证 URL 能打开页面。
- `register()` 是幂等的：同名路由已存在时先移除再添加。
- 也可以把 `router` 直接传给 `createIotData({ router })`，效果相同。
- `dispose()` 会退订 SPI 并注销所有已注册路由，幂等。

### 2.3 已经有一套 `/iot/device-data` 后端

```ts
import { createHttpDeviceCollection, createIotData } from '@zjarlin/iot-data-ui/standalone'

const iotData = createIotData({
  collection: createHttpDeviceCollection({
    baseUrl: '/admin-api',
    headers: () => ({ Authorization: `Bearer ${token}` })
  })
})
```

三个端点与宿主一致：

| 方法 | 请求 |
| --- | --- |
| `page` | `GET ${baseUrl}/iot/device-data/page?pageNo=&pageSize=&deviceId=&attributeKey=` |
| `get` | `GET ${baseUrl}/iot/device-data/get?id=` |
| `list` | `POST ${baseUrl}/iot/device-data/list-by-condition` |

响应支持裸数据或 `{ code, data, msg }` 信封；`code` 不是 `0` / `200` 时抛错。HTTP 适配器只负责
历史查询，不提供 `subscribe`，所以页面显示「历史查询」而不是实时徽标。

## 3. 设备采集 SPI

这是本库唯一认识的「实时数据入口」。采集侧不需要知道页面、表格或 Vue，只要在采到数据时
调用 listener；页面侧不需要知道数据来自 MQTT、Modbus、PLC worker 还是 HTTP 推送。

```ts
import type {
  DeviceCollectionBatch,
  DeviceCollectionListener,
  DeviceCollectionSpi,
  DeviceDataPageResult,
  DeviceDataQuery,
  EntityId,
  IotDeviceDataRecord
} from '@zjarlin/iot-data-ui/standalone'

export interface DeviceCollectionSpi {
  /** 拉取一页历史数据。`total` 是过滤后的总数。 */
  page(query: DeviceDataQuery): Promise<DeviceDataPageResult>

  /** 按主键取一条详情；不存在返回 undefined，不要抛「记录不存在」。 */
  get(id: EntityId): Promise<IotDeviceDataRecord | undefined>

  /** 条件列表（不翻页）。缺省时库退化为「page + 很大的 pageSize」。 */
  list?(query?: DeviceDataQuery): Promise<readonly IotDeviceDataRecord[]>

  /** 订阅采集回调；返回幂等退订函数。不实现实时能力时整个方法缺省。 */
  subscribe?(listener: DeviceCollectionListener): () => void

  /** 释放 SPI 自带的连接/定时器；库卸载时调用（可选，幂等）。 */
  close?(): void
}

export type DeviceCollectionListener = (batch: DeviceCollectionBatch) => void | Promise<void>
```

> `shared/spi.ts` 里的类型名是 `DeviceDataPage`；入口为了避免和页面组件同名导出，
> 以 `DeviceDataPageResult` 导出。两者是同一个类型。

### 3.1 自己实现一个 SPI

```ts
import type {
  DeviceCollectionBatch,
  DeviceCollectionSpi,
  IotDeviceDataRecord
} from '@zjarlin/iot-data-ui/standalone'

export function createMqttCollection(client: MqttClient): DeviceCollectionSpi {
  const listeners = new Set<(batch: DeviceCollectionBatch) => void>()
  const history: IotDeviceDataRecord[] = []

  client.on('message', (topic, payload) => {
    const batch: DeviceCollectionBatch = {
      deviceId: topic.split('/')[1],
      collectedAt: new Date(),
      samples: Object.entries(JSON.parse(payload.toString())).map(([attributeKey, attributeValue]) => ({
        attributeKey,
        attributeValue
      }))
    }
    // 实时入口：本库的桥只订阅一次，页面刷新与 onCollected 共用这一条回调链
    for (const listener of listeners) listener(batch)
  })

  return {
    async page(query) {
      // 用你自己的历史库查询；语义见上面的契约
      return queryHistory(history, query)
    },
    async get(id) {
      return history.find((record) => String(record.id) === String(id))
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close() {
      client.disconnect()
    }
  }
}
```

约定（页面与适配器都按这个口径工作）：

- `deviceId` / `attributeKey` 为空字符串或 `undefined` 时当作「不过滤」。
- `page` 返回的 `total` 是**过滤后的总数**，不是当前页长度。
- `get` 找不到时返回 `undefined`；页面会渲染一张空白详情，而不是把异常甩给点击事件。
- `subscribe` 返回的退订函数必须幂等；不实现实时能力时整个方法缺省即可。
- 回调抛错不会向采集侧抛出：默认 `console.error('[iot-data] 设备采集回调失败', error)`，
  也可以用 `onCollectionError` 接管。

### 3.2 `push()`：已经有采集循环时的窄接口

```ts
export interface DeviceCollectionSink {
  push(batch: DeviceCollectionBatch): void
}
```

`createMemoryDeviceCollection()` 同时实现 `DeviceCollectionSpi` 与 `DeviceCollectionSink`。
如果宿主已经有 MQTT / Modbus / worker 采集循环，不必再包一层 `subscribe`：

```ts
const collection = createMemoryDeviceCollection()
const iotData = createIotData({
  collection,
  onCollected: (batch) => console.log('收到采集', batch.samples.length),
  onCollectionError: (error) => report(error)
})
iotData.render('#app')

// 采集循环里
collection.push(batch)
```

`runtime.collection` 会保留具体类型：传内存实现时可以继续 `runtime.collection.push(batch)`；
传自定义 SPI 时只暴露 SPI 契约（没有 `push` 就不该有）。

`createMemoryDeviceCollection` 不持久化：刷新页面就丢。要持久化就实现以外部数据库为真源的
`DeviceCollectionSpi`，或用 `createHttpDeviceCollection` 读后端历史。

## 4. 页面能力

```ts
createIotData({
  collection,              // 设备采集 SPI；缺省内存实现
  initial,                 // 仅内存实现：首屏种子记录
  title: '设备遥测数据',    // 标题
  pageSize: 10,            // 初始每页条数
  path: '/iot/device-data',// 路由地址
  routeName: 'IotDeviceData',
  routeMeta: { keepAlive: true },
  elementPlus: true,       // false = 消费方已装 Element Plus，不重复注入 CSS
  locale,                  // Element Plus 语言包；不传则沿用消费方设置，再否则 zh-cn
  router,                  // 可选：创建时立即注册路由
  onCollected,             // 每批采集回调
  onCollectionError        // 采集回调异常
})
```

`locale` 的解析顺序是「显式传入 → 消费方 `app.use(ElementPlus, { locale })` / 外层
`ElConfigProvider` → `zh-cn`」。所以默认不会把英文界面硬改成中文，也不会让中文界面
混进英文分页。最省事的 Consumer 只写 `createIotData({ router }).render('#app')` 就够了。

如果你不想让本库自己 `createApp`，而是把页面嵌进现有 Vue 应用（**路由形态**）：

```ts
import { createIotData } from '@zjarlin/iot-data-ui/standalone'

const iotData = createIotData({ collection, elementPlus: false }) // 已引 Element Plus CSS 时
iotData.register(router)   // 只注册路由，不调用 render()
```

这条路径下页面由消费方的 app 经 `<router-view>` 渲染，本库**不**替消费方 `app.use`。
因此页面组件自己负责三件事，消费方不需要额外准备：

| 能力 | 为什么必须在组件里 |
| --- | --- |
| 样式注入 | 只注册路由时 `render()` 从未执行过，样式只挂在那里就是白板 |
| `v-loading` 指令 | 消费方 app 不装 Element Plus 时该指令无人注册，页面会报 `Failed to resolve directive` |
| Element Plus 语言包 | 同上，缺了会让「共 25 条」旁边出现英文 `10/page` |

本页样式与 Element Plus 样式按 `<style id>` 判重，`register()` 后再 `render()`、或同一页
挂两次都不会重复插入。

需要手动控制注入时机时仍可用 `injectIotDataStyles()`（幂等）。

`runtime.dispose()` 会退订采集回调、注销已注册路由，并在 SPI 提供 `close()` 时释放连接。
用便捷入口 `renderIotDataPage()` 时，返回句柄的 `unmount()` 会自动 `dispose()`；
用 `runtime.render()` 时由调用方自己 `app.unmount()` + `runtime.dispose()`。

页面包含：

- 设备编号（等值）与属性标识（子串）筛选、重置、刷新；
- 服务端分页（`10 / 20 / 50 / 100`），采集时间倒序；
- 详情弹窗（只读），详情缺失时回退到列表行；
- 区分「没有符合筛选条件」与「还没有采集到数据」两种空态；
- 实时 / 历史徽标：只有 SPI 真的提供 `subscribe` 时才显示「实时采集已连接」；
- 采集回调短时间连发时合并成一次刷新（200ms 窗口），并用请求 token 防翻页竞态。

样式：独立形态由页面组件自己注入 Element Plus CSS（含暗色变量）与本页样式，所以 `render()`
与「只注册路由」两条路都有完整样式；宿主页面走普通 CSS import，
不调用注入函数。独立渲染的产物只有一个 `dist/standalone.js`，CSS 以 `?inline` 形式内联。

## 5. 宿主页面包形态（本仓）

宿主在 `ui/package.json` 加一条 `"@zjarlin/iot-data-ui": "workspace:*"`，`pages.ts` 用
`import.meta.glob('./frontend/views/**/*.{vue,tsx}')` 收集页面；页面组件路径保持
`iot-device-data/index`（后端该模型的 `menu.enabled` 是 `false`，不进菜单目录，只能按
component 直连）。

- `frontend/views/iot-device-data/index.vue` 只是薄适配层：`useService(IOT_DEVICE_DATA_SERVICE, { reactive: true })`，
  真正的页面与独立形态共用 `frontend/standalone/DeviceDataPage.vue`。
- `shared/api.ts` 是 `@Single(IOT_DEVICE_DATA_SERVICE)` 的 HTTP 实现，端点固定为
  `/iot/device-data/{page,get,list-by-condition}`。
- `frontend/cordis-plugin.ts` 是市场条目 `host/iot-device-data-service`；装卸由 Fiber 管理。
- 页面没有 `v-meta`。**不要顺手补**：page-catalog 会把 `v-meta` 采进菜单声明，等于凭空多出一条侧栏菜单。

## 6. 构建、打包与验证

```bash
cd studio/packages/biz/iot/iot-data

bun run typecheck   # vue-tsc --noEmit
bun run test        # bun test tests
bun run build       # dist/standalone.js + 全部 .d.ts
bun run pack        # 生成 <repo>/artifacts/zjarlin-iot-data-ui-0.1.0.tgz
```

`build` 的顺序是 Vite（JS + 内联 CSS）→ `vue-tsc`（只出 `.d.ts`）。产物校验会拒绝任何
`from '@zjarlin/...'` 的外链——独立产物不允许把宿主再装回来。

浏览器验收（在仓库根 / `ui` 下，本地即可跑，不需要 182）：

```bash
cd ui
bun run test:iot-data-standalone:browser
# 等价于 node scripts/verify-iot-data-standalone.mjs
```

夹具 `ui/scripts/iot-data-standalone/` 只 import 包入口 `@zjarlin/iot-data-ui/standalone`，
用真实 `vue-router`（内存 history）注册路由，并给 `window.fetch` 记账，任何非静态资源的请求都会让
「零后端请求」断言变红。

### 2026-12-07 验收证据

| 项 | 结果 |
| --- | --- |
| `bun run typecheck`（包内） | 0 错 |
| `bun run test`（包内） | **26 pass / 0 fail**（71 条 expect） |
| `bun run build` | `dist/standalone.js` 约 402 KB（gzip 约 62 KB）+ 全部 `.d.ts` |
| `bun run pack` | `artifacts/zjarlin-iot-data-ui-0.1.0.tgz` 约 96 KB / 22 文件（含 README / AGENTS / LICENSE） |
| 浏览器验收 | **10/10 PASS**：一行入口渲染、真实路由注册、零后端请求、`push()` 后自动刷新、筛选真的过滤、卸载无错误；**路由形态**（消费方自己的 app + `router-view`，不装 Element Plus）渲染、无 Vue 警告、样式真的注入、分页文案为中文 |
| 截图 | `ui/artifacts/iot-data-standalone/standalone-rows.png`、`standalone-router-embed.png` |

另做了一次**脱离本仓的消费方验证**（临时目录，只装 tarball + `vue` / `element-plus` / `vue-router`）：
`vue-tsc` 0 错；Vite 生产构建成功（直接渲染与路由两个入口）；`vite preview` 下
`/embed.html` 与 `/iot/device-data` 都能打开，`push()` 后表格出现 1 行且值/说明正确，
标题 / 实时徽标正确，没有页面错误。这证明「别人引入一个依赖」在类型、打包与运行时三层都成立，
但**不是** 182 部署验收。

**未验收**：182 TeamCity 上的宿主 `ui` 构建与部署后浏览器回归、真实后端 / PostgreSQL / SQLite
数据链路、公共 npm registry 发布。静态门禁与本地浏览器验收不能替代这些。

## 7. 边界

- 不负责菜单、权限、i18n、登录、应用壳；这些由消费方或宿主提供。
- 不负责采集协议本身（MQTT / Modbus / OPC UA / PLC）；那正是 SPI 存在的原因。
- 不把 `@zjarlin/*` 宿主包拖进独立产物；`shared/` 的类型零宿主依赖。
- 独立形态与宿主形态共用同一份页面实现，不要在两边各改一份。
