# 驱动功能包（@zjarlin/iot-driver-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-driver-ui": "file:../studio/packages/biz/iot-driver"`，
驱动目录（协议、连接参数、能力清单与试连）、驱动连接配置与**运行期 TS 驱动作者面**
（`/iot/driver/runtime`，瀑布阵列 + 驱动族图标 + Monaco 源码编辑 + 启停）就同时到位，
不需要再引用包内任何深层文件。

**后端半边也在这一个包里**：`/iot/driver` 的八条端点 + `/iot/driver/runtime` 的九条端点、
协议目录、能力清单、试连端口与运行期声明持久化（见下面「后端半边」）。
装这一个依赖 = 页面 + 端点 + 数据。

## 页面

本包有两个页面：

| 页面 | 位置 | 菜单 |
| --- | --- | --- |
| 驱动运行时 | `frontend/views/iot/driver/runtime/index.vue`，`v-meta` 只写 `parentName: '物联网'` + `name: '驱动运行时'`，URL 由目录结构推出 `/iot/driver/runtime` | 有入口（「物联网」→「驱动运行时」） |
| 驱动连接配置 | `frontend/views/iot-driver-binding/index.vue` + `IotDriverBindingDetail.vue`，无 `v-meta` | 无入口，只能按 component 直连 |

运行期驱动页的细节、权限表与 API 契约见
[`frontend/views/iot/driver/runtime/README.md`](./frontend/views/iot/driver/runtime/README.md)。

### 驱动连接配置页为什么没有 `v-meta`

它是 Studio 生成后固化为源码的单表**只读**页（Studio 的实体页模板，但这里只落成了列表 +
详情弹窗：页面只有「查询 / 重置 / 查看」，HTTP 侧走 `shared/api.ts` 的 `HttpDriverBindingService`，
只实现 `page` / `get` / `simple-list` / `list-by-condition` 四个读接口，没有 create/update/delete）。
菜单目录里没有这个 component，当前也没有菜单入口。
**不要顺手给它补 `v-meta`**：page-catalog 会把 `v-meta` 采进菜单声明，等于凭空多出一项侧栏菜单；
要变成可写页得先补 API 与按钮，不是补锚点。

### 旧的驱动插件页

原来的「驱动插件 / 插件详情」两页（上传 jar、重载、启停、测试 curl）已随 JVM 运行时退役删除。
TS 驱动是进程内 `PlcDriver`，经 `plc.register()` 注册；对应菜单、按钮、授权映射与套餐引用由
`V20270115_120000__retire_iot_driver_plugin_menus.sql` 回收。它们的工作由运行期驱动页承担：
作者在页面上写 TS 源码、服务端校验、采集 worker 装载。

`V20270135_100000__enable_iot_driver_runtime_menu.sql` 补的是另一半：全新安装上「物联网」目录
被固定成隐藏，`buildNavigation()` 会把唯一孩子整支剪掉，这条迁移点亮目录与页面并清掉元数据
覆盖里钉死的 `visible: false`。

## 目录结构

```
pages.ts                              页面入口（import.meta.glob('./frontend/views/**/*.{vue,tsx}')）
frontend/views/iot/driver/runtime/     驱动运行时（v-meta 锚点「物联网 → 驱动运行时」，URL 由目录推出）
frontend/views/iot-driver-binding/    生成后固化的连接配置页（无 v-meta、无菜单入口）
shared/api.ts                         HTTP 适配器：`HttpIotDriverService` / `HttpDriverBindingService` / `HttpRuntimeDriverService`
shared/runtime-driver.ts              浏览器侧运行期驱动契约（与后端 PlcDriverDescriptor 对齐）
```

- 本包**没有 `public.ts`**：不对外提供 SPI，宿主按组件路径解析页面。

## 边界与门禁

- 本包不导出组件，其他功能包不得 `import '@iot-driver/...'` 的深层文件（门禁第 5 条判跨包直连）。
  某天别的包要用健康标签，先在包内加 `public.ts`，而不是让对方伸手进来。
- 依赖只声明 `peerDependencies`，不自带 `node_modules`。前端侧要 `vue`、`vue-router`、
  `element-plus`、`@zjarlin/ui-kit`、`@zjarlin/ui-foundation`、`@zjarlin/system-dict-ui`；
  后端侧要 `@zjarlin/platform-http`、`@zjarlin/cordis-ext`、`@zjarlin/system-api`、
  `@zjarlin/plc4x-ts`（目录的 `options` 与 URI 解析都来自它）。注意**没有**
  本包不走系统服务的实体 CRUD 客户端，全部接口都写在
  `shared/api.ts`，经容器里的 `HOST_REQUEST_CLIENT` 发出。
- 宿主别名 `@iot-driver` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、
  `studio/tsconfig.json` 三份都写了），必须排在 `@iot` 之前。
- 门禁在仓库根跑：`node studio/scripts/feature-package-check/cli.mjs`，九条口径见
  `studio/scripts/feature-package-check/README.md`。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在。
- 第 9 条（`v-meta` 字段与目录 URL 推导）对运行期驱动页生效：菜单锚点是「物联网 → 驱动运行时」，
  URL 由 `views/iot/driver/runtime/` 的目录结构推出（`/iot` + `driver/runtime`），页面本身没写
  `path`。连接配置页没有 `v-meta`，这一条不适用于它。

## 后端半边

本包不只出页面，还出 `/iot/driver` 的**端点**与**数据**。三块出口，判据是「谁是生产者」：

```
@zjarlin/iot-driver-ui/backend            # 仓库内唯一入口（后端半边 + 数据再导出 + Controller）
@zjarlin/iot-driver-ui/backend/catalog    # 纯数据：设备协议目录 + 编解码能力清单 + 两份通用 schema
@zjarlin/iot-driver-ui/backend/mapping    # 纯函数：平台 driverId → plc4x-ts 协议与连接参数
@zjarlin/iot-driver-ui/controllers        # 宿主副作用 import 的 Controller 清单
```

| 文件 | 职责 |
| --- | --- |
| `backend/catalog/driver-catalog.ts` | 设备协议下拉项（`DriverDescriptor`）。连接参数（`options`）**由 `plc4x-ts` 的驱动声明生成**，不手抄 —— 手抄的症状是「界面能填、库不认」 |
| `backend/catalog/capability-catalog.ts` | `/iot/driver/capabilities` 的 6 个编解码能力 + `/iot/ingestion/*-schema` 的两份通用 JSON schema |
| `backend/mapping/driver-mapping.ts` | 三套词汇收敛到一处：平台 `driverId`（`plc4x:siemens-s7-200smart`，旧 `plc4x:s7` / `plc4x:siemens-s7` 仍按别名认）、能力 `capabilityKey`（`S7`）、库协议名（`siemens-s7-200smart`）。**URI 解析不在这里**，在 `plc4x-ts/shared/uri.ts` |
| `backend/controller/driver-controller.ts` | `/iot/driver` 八条端点（见下表） |
| `backend/probe.ts` | 试连端口 `PLC_PROBE`：端口契约 + 调用期解析 |

### 为什么 `backend/` 里可以出现「目录」这类纯数据，而 `plc4x-ts` 的同类实现却住在 `backend/`

两边判据不同：`plc4x-ts` 的 `shared/` 是**浏览器可 import 的协议类型与纯函数**（`plc4x-ts`
的 `backend/` 才碰 socket）；本包的 `backend/` 是**服务端装配面**（Controller、DI、宿主端口），
前端永远从 `shared/` 取类型。所以本包的一条出口叫 `./backend` 就足够 —— 再拆
`shared/` + `backend/` 两半只会让「装配侧从哪儿拿目录」多一种选择。

`iot-device` 的装配从本包的 `./backend/catalog` 与 `./backend/mapping` 取，**不**从 `./backend`
取：前者是数据、后者带 Controller，装配包的读服务不该把 HTTP 装配拖进来。

### `/iot/driver` 八条端点

| 方法 | 路径 | 数据来源 |
| --- | --- | --- |
| GET | `/iot/driver/list` | `visibleDriversOf()`（界面可见的协议目录） |
| GET | `/iot/driver/capabilities` | `listCapabilities()`（库形状：含 configSchema / bindingSchema） |
| GET | `/iot/driver/capability-list` | 同上，投影成 `IotDriverCapabilityVO[]`（前端形状） |
| GET | `/iot/driver/capability-group-list` | 同上，按 `vendor` 分组 |
| GET | `/iot/driver/capabilities/{key}` | 单条能力；不存在 → 404 |
| GET | `/iot/driver/rest-endpoint-list` | **恒空数组**：TS 驱动是进程内类，没有 REST 描述符 |
| GET | `/iot/driver/test?driverKey=&url=` | `PLC_PROBE` 端口 → `plc.probe()` |
| GET | `/iot/driver/match?protocolKey=` | 能力清单 + 协议名归一化 |

`capabilities` 与 `capability-list` 同源不同形，两条都留：前端 `shared/api.ts` 调后者、
`iot-device` 的接入面板调前者，改一边会掉线。标题也刻意不同（「协议编解码能力清单」
vs「驱动能力列表」），否则接口库里是两张一模一样的卡片。

### 网关上报预览

`POST /iot/driver/decode-preview`、`POST /iot/ingestion/decode-preview` 与 HTTP、MQTT 被动上报共用只读解码器。
`SIXIN_WG` 使用连接配置解析四信子设备数据，属性编号按 `nodeMappings` 中首个命中的区间或额外编号选择来源设备。
已验证目录默认时间格式 `yyyy/MM/dd HH:mm:ss`、偏移小时、自定义数字日期和默认编号正则。含本地化月份名称的格式需要额外语言支持，Java 专有正则语法尚未覆盖。
`XUNRAO_WG1` 展开讯饶设备测量数组，按 `decimalScale` 对十进制数做 HALF_UP 舍入，结果保留指定精度的文本。单个非零测值的十进制展开超过一百万位时预览报错。

被动上报按物模型绑定上的 `sourceNodeKey` 与 `thingIdentifier` 过滤事件，再核对属性是否属于绑定模型。通过的样本归当前绑定的设备。旧遥测历史、最新值和规则事件的租户在 HTTP 上报时取设备图节点的租户，在 MQTT 上报时取当前连接绑定的租户。WoT 绑定只接受该设备未归档图节点下的本体和组件属性，聚合历史使用该设备图节点的租户。

报文缺设备时间时沿用本帧接收时刻，重试复用该时刻。负设备时间按零毫秒入库，超出可存储日期的正毫秒返回业务码 400。

包内 `tests/sixin-telemetry.test.ts`、`tests/xunrao-telemetry.test.ts` 覆盖解码；接入包的 `backend/tests/ingestion-preview.test.ts` 和 `backend/tests/push-ingestion-store.test.ts` 分别覆盖预览与被动上报。

### 网关编码预览

`POST /iot/driver/encode-preview` 与 `POST /iot/ingestion/encode-preview` 共用文本编码器。
四信 `SIXIN_WG_DIANLI` 按配置包裹完整的 `parameters`。讯饶 `XUNRAO_WG1_KK` 选取配置指定的值字段，连同来源设备键和物模型标识生成 JSON；来源缺省时写入 JSON `null`。
两者均以 `attributes.gatewayDeviceKey` 替换频道模板内的同名占位符，返回的 `attributes.qos` 缺省为字符串 `"1"`。
接入包 `backend/tests/ingestion-preview.test.ts` 从两个 HTTP 前缀检查响应，覆盖数字样式键的写入顺序、19 位整数、字段覆盖及配置错误的先后顺序。

### 试连为什么要一个端口（`PLC_PROBE`）而不是 `resolveService(Symbol.for('plc'))`

实测（`iot-device/backend/runtime/worker.ts`）：`Plc4x` 起在 `ClientRuntime` 自己的
`Context` 域里（`@zjarlin/device-client-ts/backend/client-runtime.ts`），**从不进宿主 `root.di`**。
所以「HTTP 侧按服务名取 plc」恒为 `undefined` —— 那条分支永远走不到，症状是
「试连永远报『当前进程没有装载 plc 服务』」，看起来像部署问题。

端口由持有实例的一侧兑现：`backend-ts/src/app/host/plugins.ts` 在 worker 起来之后
`root.di.bindInstance(PLC_PROBE, { probe: worker.probe })`。`IOT_WORKER_ENABLED=false`
（独立进程形态）或 `listen: false`（契约夹具）时 token 缺席，端点如实报
`DOWN` + 「要在采集 worker 进程里跑」，**不返回假成功**。

### 旧的 `/iot/plugin-config/*` 已整体退役

「驱动插件 / 插件详情」页面、`HttpPluginConfigService` 与 JVM jar 上传链已删除，没有
兼容端点。`iot_plugin_config` 表在任何迁移里都不存在；TS 驱动是进程内实现，没有 jar 可装。
`runtime_plugin` 表属于前端插件市场（`/system/runtime-plugin`），与 IoT 驱动无关。

## 接口

| 适配器 | 接口 |
| --- | --- |
| `shared/api.ts` 的 `HttpIotDriverService` | `/iot/driver/{list,capability-list,capability-group-list,rest-endpoint-list,test,match}` |
| `shared/api.ts` 的 `HttpDriverBindingService` | `/iot/driver-binding/{page,get?id,simple-list,list-by-condition}` |

试连走 `/iot/driver/test` 的 `PLC_PROBE` 端口，不写库；`/iot/driver/match` 只做协议匹配建议。

## 验证

```bash
# 后端半边类型（本包 tsconfig 只含 backend/** 与 shared/index.ts）
cd studio/packages/biz/iot/iot-driver && bun run typecheck

# 后端单测：目录/映射纯函数 + `/iot/driver` 八条的文档元数据
cd studio/packages/biz/iot/iot-driver && bun run test

# 类型（宿主侧，含页面包）
cd ui && bun run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

`tests/` 里四份：

| 文件 | 守什么 |
| --- | --- |
| `driver-catalog-options.test.ts` | 「页面能填的每个键，库都认得」—— 参数来自驱动声明，不是手抄；**枚举参数的取值域随契约下发且每项都能被 `parsePlcUri` 接受** |
| `driver-mapping.test.ts` | 平台 `driverId` → 库协议与协议参数（S7 的 rack/slot、MC 的四项、FINS 的节点号） |
| `route-metadata.test.ts` | `/iot/driver` 八条的 `summary` / `tags` / 不匿名 / 无 rawBody |
| `catalog-uri-closure.test.ts` | 表单键 ⊆ URI 接受的键；`min` / `max` / `enums` 与库声明逐项一致 |

### 连接参数的契约字段（`DriverOption`）

| 字段 | 谁生产 | 页面怎么用 |
| --- | --- | --- |
| `name` / `type` / `required` / `defaultValue` | `plc4x-ts` 的 `PlcParameterSpec`（或本包手写的 `mqtt` / `opcua` 两条） | 控件的键名、控件类型、必填标记、占位 |
| `title` | 同上（库的中文标题） | 标签文案，优先级：i18n 词条 → `title` → 键名 |
| `min` / `max` | 同上 | 数字框的上下界。**页面不再自己写死**（`unit-id` 的 0..255 / 1..247 曾经就是这么来的） |
| `enums` | 同上（库的 `values`） | 有它 → 渲染下拉；缺它 → 渲染输入框。缺了它的**有限取值**参数就是缺陷（`byte-order` 曾因此变成自由文本） |
| `secret` | 同上 | 密码框 + `redactPlcUri()` |
| `transport` | 本包（串口四项只在串口传输下出现） | 按地址里的传输段过滤 |

- 界面验收在 182 流水线部署后做（本地可跑静态门禁与类型检查）：驱动绑定页能按条件查询、
  打开详情弹窗；`/iot/driver/test` 的结果能区分已连接、示例地址与端口缺席三种状态。

## 驱动运行时（运行期 TS 驱动）

`frontend/views/iot/driver/runtime/` 是运行期 PLC4X 驱动的作者面，路由 `/iot/driver/runtime`，
菜单「驱动运行时」挂在「物联网」下。瀑布阵列合并内置驱动与持久化声明，每张卡带由协议名前缀
推导的驱动族图标；抽屉提供模板、Monaco 编辑、
服务端校验、草稿保存与启停。源码在采集 worker 主进程执行，启用前二次确认信任边界。

- HTTP 适配器：`shared/api.ts` 的 `HttpRuntimeDriverService`，端点前缀 `/iot/driver/runtime`。
- 浏览器安全契约：`shared/runtime-driver.ts`（包导出 `@zjarlin/iot-driver-ui/shared/runtime-driver`），
  与后端 `loadDriverSource()` 的 `PlcDriverDescriptor` 逐字对齐，不把 `plc4x-ts` 的后端入口引进浏览器。
- 校验与写操作需要 `iot:driver:manage`；`list` / `get` / `template` 登录可读。
- 卡片只描述声明与装载状态，**不显示连接健康**；运行期真源是持久化声明加 worker 注册表。

页面细节、权限表与 API 契约见
[`frontend/views/iot/driver/runtime/README.md`](./frontend/views/iot/driver/runtime/README.md)。
