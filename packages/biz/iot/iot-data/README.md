# @zjarlin/iot-data-ui

设备遥测数据（`iot_device_data`）的查询页 + 详情弹窗 + **自带采集 worker** + **设备采集 SPI**。

两种形态共用同一份页面与同一份读契约：

| 形态 | 入口 | 数据从哪来 | 适合谁 |
| --- | --- | --- | --- |
| **独立 npm 库** | `@zjarlin/iot-data-ui/standalone` | 自带的采集 worker（轮询 / SSE / WebSocket），或消费方实现的 `DeviceCollectionSpi` | 任意 Vue 项目：不想装 Cordis、权限、菜单、UI 框架，也不想自己写采集循环 |
| **宿主页面包** | `.` / `./pages` + `./cordis-plugin` | 宿主 `@zjarlin/http` 的 `HOST_REQUEST_CLIENT` → `/iot/device-data/*` | 本仓 `water-treatment` 里由插件市场装卸 |

独立形态的承诺只有四条：

1. **一个依赖**（运行时只 peer `vue`），**不要求任何 UI 框架**（Element Plus / Ant Design Vue / Naive UI 都不用装）；
2. **一行渲染 + 一行注册路由**；
3. **采集 worker 一起进来**：给一个端点地址就自己轮询 / 连接 / 退避重连 / 合批，不需要另装包；
4. 需要接自己的协议（MQTT / Modbus / PLC）时，再实现 `DeviceCollectionSpi` 这一层 SPI，页面一行不改。

```ts
import { createIotData } from '@zjarlin/iot-data-ui/standalone'

// 最短：自带采集 + 渲染 + 注册路由
createIotData({ sse: '/api/telemetry/stream', router }).render('#app')

// 或者拆成两行，便于保存运行时继续 dispose / 手动重连
const iotData = createIotData({ polling: '/api/telemetry/latest' })
iotData.render('#app')     // 一行渲染
iotData.register(router)   // 一行注册 `/iot/device-data`
```

页面里**没有** `fetch`、没有 URL、没有 axios，也不 import 任何 `@zjarlin/*` 宿主包；
连 `element-plus` 都不 import（只在 CSS 里把 `--el-*` 变量当**可选**主题输入）。
换数据源只换采集源或 SPI 实现，页面一行不用改。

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

运行时 peer **只有 `vue`**（`^3.4.0`）。`element-plus` 不是 peer，装不装都能用：

- 页面是语义化 HTML + 自带 CSS，类名全是 `iot-data-page__*`，没有任何 `el-*`；
- CSS 里的 `--el-*` 全部带回退值，所以宿主装了 Element Plus 就跟随主色 / 圆角 / 暗色，
  没装就按自带配色渲染成一套完整界面；
- 构建期 `scripts/build.mjs` 会检查产物，出现 `element-plus` 外链直接失败。

`vue-router` 只在注册路由时需要：本包的路由接口是结构类型（`addRoute` / `hasRoute` /
`removeRoute`），**类型声明也不 import `vue-router`**，所以只用 `render()` 的消费方不需要安装它。
已用一个只装 tarball + `vue` 的临时目录验证：`tsc` 0 错、Vite 生产构建成功，
`node_modules` 里既没有 `vue-router` 也没有 `element-plus`。

> 目前没有发布到公共 npm registry。tarball 的 `package.json` 已经是可发布的形状
> （`private: false`、`exports` 指向 `dist/`），但真正 `npm publish` 还需要 registry 凭据与一次发布决策，
> 不属于本包的日常构建。

## 2. 最快跑起来

### 2.1 自带采集：给个地址就能跑（推荐）

采集 worker 随库一起安装，不需要再引第二个包：

```ts
import { createIotData } from '@zjarlin/iot-data-ui/standalone'

// SSE：后端推流（浏览器原生 EventSource）
createIotData({ sse: '/api/telemetry/stream' }).render('#app')

// WebSocket：低延迟双向
createIotData({ websocket: 'wss://example.internal/telemetry' }).render('#app')

// 轮询：后端已经有一个返回 JSON 的接口（缺省 5s 一次）
createIotData({ polling: '/api/telemetry/latest' }).render('#app')
```

三种源都只要求「JSON 能解析出数据」，并且都自动处理这些事：

| 能力 | 行为 |
| --- | --- |
| 解析形状 | 单批 `{ samples }`、批次数组、`{ data }` / `{ list }` / `{ records }` / `{ items }` / `{ rows }` 信封、**扁平记录数组**（`[{ deviceId, attributeKey, attributeValue, uploadTime }]`，本项目自己的 `/page` 就是这种） |
| 重新连接 | 断线后按 `[1s, 2s, 4s, 8s, 15s, 30s]` 退避，最多封顶 30s；`retry: 0` = 不重试 |
| 状态 | `connecting / live / retrying / stopped / failed`；第一批数据到了才算 `live`，`runtime.workerStatus` 是响应式引用 |
| 背压 | 有界队列（缺省 500 批），超了丢最旧的；单批样本超过 5000 截断并告警 |
| 去重 | 记录自带 `id` 时按 id 去重，反复轮询同一个端点不会让表格不断重复 |
| SSR | Nuxt / SSR 下**不自动开采集**（`autoStart` 缺省按「有没有 DOM」判定），避免服务端发请求 |

`runtime.worker` 上还有 `status()` / `reconnect()`，页面上的「采集器：运行中」就是它的状态：

```ts
const iotData = createIotData({ polling: '/api/telemetry/latest' })
iotData.render('#app')
iotData.worker?.reconnect()      // 例如页面从后台恢复
console.log(iotData.worker?.status())  // { state: 'live', batches, samples, failures }
```

不想让它在创建时就启动（例如先等登录完成）：

```ts
const iotData = createIotData({ sse: '/api/telemetry/stream', autoStart: false })
// …登录完成
iotData.start()   // 运行时与 worker 都有 `start()`，幂等
```

> `autoStart: false` 只影响「创建时是否连接」；`dispose()`（或 `renderIotDataPage()` 的
> `unmount()`）永远会停掉采集并释放连接，幂等。

> **「worker」是包内的采集引擎，不是浏览器 `new Worker()` 线程。** 轮询 / SSE / WebSocket
> 都是异步 I/O，主线程开销只在解析 JSON 与合批，量级很小；开独立线程反而要多一份
> postMessage 序列化、又拿不到 DOM。真正的重活（落库、协议解析）应该放在后端或 SPI 实现里。

### 2.2 只有页面，不接采集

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

### 2.3 一行 render + 一行注册路由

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
- `dispose()` 会退订 SPI、注销已注册路由、停掉采集并释放连接，幂等。

### 2.4 已经有一套 `/iot/device-data` 后端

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

## 3. 设备采集 SPI（自带 worker 之下的抽象层）

SPI 是**抽象**：采集侧不需要知道页面、表格或 Vue，只要在采到数据时调用 listener；
页面侧不需要知道数据来自 MQTT、Modbus、PLC worker 还是 HTTP 推送。

内部因此分成三层，各自只有一个职责：

| 层 | 公开 API | 谁负责 |
| --- | --- | --- |
| 源 | `createPollingSource` / `createSseSource` / `createWebSocketSource` / 自定义 `CollectionSource` | **只**连上、解析、断开。**不重试** |
| worker | `CollectionWorker`（`createNpmCollection` 内部创建） | 退避重连、状态机、有界队列、去重与计数 |
| 集合 | `createNpmCollection({ source, store? })` → 完整 `DeviceCollectionSpi` | 把 worker 包成页面认的 SPI；历史读 `store`，实时写内存 |

所以只有一种「谁重试」的答案：**worker**。自定义源不要自己写重连循环，否则会出现
「源 3s + worker 30s」两套节奏，状态机也就不可信了。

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

### 3.1 只换数据源、保留自带 worker

最常见的定制是「协议不一样，但别的东西都要」：连接、退避、队列、状态都还想用现成的。

```ts
import {
  createIotData,
  createNpmCollection,
  createPollingSource
} from '@zjarlin/iot-data-ui/standalone'

const collection = createNpmCollection({
  source: createPollingSource({
    url: () => `/api/telemetry?cursor=${cursor}`,  // 每次都重新求值
    intervalMs: 3000,
    headers: () => ({ Authorization: `Bearer ${token}` })
  })
})
createIotData({ collection }).render('#app')
```

要接自己的协议就实现 `CollectionSource`（`start` 里收数据、`stop` 里断开，别自己重试），
其余全部复用；也可以用 `runtime.ts` 的 `source` 选项直接给一个：

```ts
createIotData({
  source: {
    name: 'mqtt',
    start(emit) {
      client.on('message', (_topic, payload) => emit(JSON.parse(payload)))
    },
    stop() {
      client.off('message', handler)
    }
  }
}).render('#app')
```

### 3.2 自己实现一个 SPI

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

### 3.3 `push()`：已经有采集循环时的窄接口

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
  // —— 数据源（三选一，都不给就是纯内存演示）——————
  sse: '/api/telemetry/stream',   // 或者 { url, events, withCredentials }
  websocket: 'wss://host/t',      // 或者 { url, protocols, onOpen }
  polling: '/api/telemetry/latest', // 或者 { url, intervalMs, headers }
  source: myCustomSource,         // 自定义 `CollectionSource`
  collection: mySpi,              // 已有完整 SPI（与上面四项互斥，优先它）
  store: myHistorySpi,            // 只换历史来源；实时仍由 worker 写内存

  // —— 采集调优 ————————————————————————————
  autoStart: true,                // 缺省：浏览器 true / SSR false
  retry: [1000, 2000, 4000, 8000, 15000, 30000],
  queueLimit: 500,
  maxSamplesPerBatch: 5000,
  onWorkerStatus: (status) => {},  // connecting/live/retrying/stopped/failed

  // —— 页面 ————————————————————————————————
  title: '设备遥测数据',
  texts: { search: 'Search' },       // 文案覆盖（不要求 vue-i18n；未覆盖的键保持中文默认）
  styles: true,                     // 严格 CSP 时可 false，自己引 `@zjarlin/iot-data-ui/style.css`
  pageSize: 10,
  path: '/iot/device-data',        // 路由地址
  routeName: 'IotDeviceData',
  routeMeta: { keepAlive: true },
  router,                          // 可选：创建时立即注册路由
  initial,                         // 仅内存实现：首屏种子记录
  onCollected,                     // 每批采集回调（与页面刷新共用一条链，只调一次）
  onCollectionError                // 采集回调异常
})
```

运行时句柄：

| 成员 | 用途 |
| --- | --- |
| `render(target)` | 挂载页面，返回 Vue `App`（调用方负责 `unmount`） |
| `register(router)` | 注册路由，返回注销函数 |
| `component` | 页面组件；想自己塞进既有布局时直接用 |
| `service` | 页面读的 `IotDeviceDataService` |
| `collection` | 实际 SPI（泛型保留 `push` 之类具体能力） |
| `worker` / `workerStatus` | 采集器（`status` / `start` / `stop` / `reconnect`）与其响应式状态 |
| `start()` / `stop()` / `reconnect()` | 对采集器的转发；没有自带采集时是空操作 |
| `live` / `mode` | 是否有实时订阅能力 / `'live' \| 'history'` |
| `dispose()` | 退订、注销路由、停采集、释放连接；幂等 |

如果你不想让本库自己 `createApp`，而是把页面嵌进现有 Vue 应用（**路由形态**）：

```ts
import { createIotData } from '@zjarlin/iot-data-ui/standalone'

const iotData = createIotData({ polling: '/api/telemetry/latest' })
iotData.register(router)   // 只注册路由，不调用 render()
```

这条路径下页面由消费方的 app 经 `<router-view>` 渲染，本库**不**替消费方 `app.use`
任何东西。因此页面组件自己负责两件事，消费方不需要额外准备：

| 能力 | 为什么必须在组件里 |
| --- | --- |
| 样式注入 | 只注册路由时 `render()` 从未执行过，样式只挂在那里就是白板 |
| 全部交互（表格 / 分页 / 弹窗） | 都是原生元素，不依赖任何 UI 框架的指令或语言包 |

本页样式按 `<style id>` 判重，`register()` 后再 `render()`、或同一页挂两次都不会重复插入。
需要手动控制注入时机时可用 `injectIotDataStyles()`（幂等）。

`runtime.dispose()` 会退订采集回调、注销已注册路由，并停掉采集器 / 释放 SPI 连接。
用便捷入口 `renderIotDataPage()` 时，返回句柄的 `unmount()` 会自动 `dispose()`；
用 `runtime.render()` 时由调用方自己 `app.unmount()` + `runtime.dispose()`。

页面包含：

- 设备编号（等值）与属性标识（子串）筛选、重置、刷新；
- 分页（`10 / 20 / 50 / 100`），采集时间倒序；
- 详情弹窗（只读，`Teleport` 到 `body`，ESC 关闭），详情缺失时回退到列表行；
- 区分「没有符合筛选条件」与「还没有采集到数据」两种空态；
- 实时 / 历史徽标：只有真的有实时订阅能力时才显示「实时采集已连接」；
- 「采集器：连接中 / 运行中 / 重试中 / 已停止 / 已失败」取自 worker 状态；
- 采集回调短时间连发时合并成一次刷新（200ms 窗口），并用请求 token 防翻页竞态。

样式：页面自己注入本页 CSS（`?inline` 进 `dist/standalone.js`），**不注入任何 UI 框架 CSS**。
宿主页面走普通 CSS import，不调用注入函数。

严格 CSP（`style-src` 不允许内联）或想自己控制样式顺序/顺序加载时：

```ts
import { createIotData, IOT_DATA_PAGE_CSS } from '@zjarlin/iot-data-ui/standalone'
import '@zjarlin/iot-data-ui/style.css'   // 或者把 IOT_DATA_PAGE_CSS 放进带 nonce 的 <style>

createIotData({ sse: '/api/telemetry/stream', styles: false })
```

`styles: false` 只是不自动注入；页面结构不变，样式由消费方决定。

## 5. 宿主页面包形态（本仓）

宿主在 `ui/package.json` 加一条 `"@zjarlin/iot-data-ui": "workspace:*"`，`pages.ts` 用
`import.meta.glob('./frontend/views/**/*.{vue,tsx}')` 收集页面；页面组件路径保持
`iot-device-data/index`（后端该模型的 `menu.enabled` 是 `false`，不进菜单目录，只能按
component 直连）。

- `frontend/views/iot-device-data/index.vue` 只是薄适配层：`useService(IOT_DEVICE_DATA_SERVICE, { reactive: true })`，
  真正的页面与独立形态共用 `frontend/standalone/DeviceDataPage.vue`。
- `shared/api.ts` 是 `HttpIotDeviceDataService`（纯类，端点固定为
  `/iot/device-data/{page,get,list-by-condition}`）；它**不**用 `@Single` 自注册。
- `frontend/cordis-plugin.ts` 是市场条目 `host/iot-device-data-service`，也是该服务的**唯一**
  安装点：`defaultEnabled: true`（构建期就装上）+ 不带 `builtIn`（市场里能勾掉）。
  `apply()` 里 `ctx.di.bindInstance(IOT_DEVICE_DATA_SERVICE, new HttpIotDeviceDataService(request))`，
  解绑随安装 Fiber 一起回收 —— 这就是「界面勾选 = 容器里有/没有」。
- 页面没有 `v-meta`，条目也**不写** `pages`：它不进菜单目录，写完不会有一行被市场隐藏。
  卸载只解绑服务，直连 `iot-device-data/index` 仍会打开页面并显示「遥测服务未启用」。
- 页面没有 `v-meta`。**不要顺手补**：page-catalog 会把 `v-meta` 采进菜单声明，等于凭空多出一条侧栏菜单。

## 6. 构建、打包与验证

```bash
cd studio/packages/biz/iot/iot-data

bun run typecheck   # vue-tsc --noEmit
bun run test        # bun test tests
bun run build       # dist/standalone.js + 全部 .d.ts
bun run pack        # 生成 <repo>/artifacts/zjarlin-iot-data-ui-0.1.0.tgz
```

`build` 的顺序是 Vite（JS + 内联 CSS）→ `vue-tsc`（只出 `.d.ts`）。产物校验只放行 `vue`
这一个外链，另外三类会直接构建失败：`@zjarlin/*`（宿主被装回来）、`element-plus`（又要求
消费方装 UI 框架）、`vue-router`（只用 `render()` 的消费方没装它）。

浏览器验收（在仓库根 / `ui` 下，本地即可跑，不需要 182）：

```bash
cd ui
bun run test:iot-data-standalone:browser
# 等价于 node scripts/verify-iot-data-standalone.mjs
```

夹具 `ui/scripts/iot-data-standalone/` 只 import 包入口 `@zjarlin/iot-data-ui/standalone`：

- `main.ts` 走**自带 worker 真链路**：`createIotData({ polling })` + 一行 `render` + 一行
  `register`，后端响应是普通「扁平记录数组」（消费方没写 `parse`）；`window.fetch` 记账，
  出现计划外请求即红。
- `embed.ts` 走**路由形态**：消费方自己的 `createApp` + `<router-view>`，**不装任何 UI 框架**；
  断言页面 DOM 里没有 `el-*` 类名、只注入本页样式、无 Vue 警告、分页文案为中文。

### 2026-12-07 验收证据

| 项 | 结果 |
| --- | --- |
| `bun run typecheck`（包内） | 0 错 |
| `bun run test`（包内） | **61 pass / 0 fail**（171 条 expect）：含 worker 队列 / 三种源 / 状态机 / 扁平记录解析 / 内存去重与上限 / 钩子只调一次 / 文案字典 |
| `bun run build` | `dist/standalone.js` 约 82 KB（gzip 约 24 KB），唯一外链 `vue` + `style.css` + 全部 `.d.ts` |
| `bun run pack` | `artifacts/zjarlin-iot-data-ui-0.1.0.tgz` 约 99 KB / 33 文件（含 README / AGENTS / LICENSE） |
| 浏览器验收 | **13/13 PASS**：一行入口渲染、**worker 创建即连接且只打声明的端点**、**扁平记录数组无需 parse 即可成批**、重复记录不白刷、真实路由注册、筛选真的过滤、卸载无错误；**路由形态**（消费方 app + `router-view`，**零 UI 框架**）渲染、无 `el-*` 类名、只注入本页样式、跟随 `html.dark`、文案字典可逐键覆盖、无 Vue 警告、分页文案为中文 |
| 截图 | `ui/artifacts/iot-data-standalone/standalone-rows.png`、`standalone-router-embed.png` |
| 市场装卸（宿主） | `ui && bun run test:iot-data-hotplug:browser` **5/5 PASS**：默认装上取到数据 → 卸掉后「遥测服务未启用」且不再发请求 → 装回来数据复原；截图 `ui/artifacts/iot-data-hotplug/*.png` |

另做了一次**脱离本仓的消费方验证**（临时目录，**只装 tarball + `vue`**，`npm` 侧同理）：
`tsc --noEmit` 0 错；Vite 生产构建成功；`node_modules` 里既没有 `vue-router` 也没有
`element-plus`，产物的唯一外链是 `vue`。这证明「任意 Vue 项目、一个依赖」在类型与打包两层成立，
但**不是** 182 部署验收。

**未验收**：182 TeamCity 上的宿主 `ui` 构建与部署后浏览器回归、真实后端 / PostgreSQL / SQLite
数据链路、公共 npm registry 发布。静态门禁与本地浏览器验收不能替代这些。

## 7. 边界

- 不负责菜单、权限、i18n、登录、应用壳；这些由消费方或宿主提供。
- **不依赖任何 UI 框架**：没有 `el-*` 类名、不 import `element-plus`、不注入它的 CSS；
  `--el-*` 只作为可选主题变量读取。
- 自带 worker 只覆盖「浏览器能直接连」的三类端点（轮询 / SSE / WebSocket）与 JSON 解析。
  MQTT / Modbus / OPC UA / PLC 的协议栈不在这里：实现 `CollectionSource` 或 `DeviceCollectionSpi`。
- worker 是**内存内**的：刷新页面即丢，队列也不持久化。要持久化就用 `store` 指向真实历史源。
- 不把 `@zjarlin/*` 宿主包拖进独立产物；`shared/` 的类型零宿主依赖。
- 独立形态与宿主形态共用同一份页面实现，不要在两边各改一份。
