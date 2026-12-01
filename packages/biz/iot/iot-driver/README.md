# 驱动功能包（@zjarlin/iot-driver-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-driver-ui": "file:../studio/packages/biz/iot-driver"`，
「物联网 → 驱动插件」列表、插件详情（上传/重载/自检/测试 curl）与驱动连接配置就同时到位，
不需要再引用包内任何深层文件。

**后端半边也在这一个包里**：`/iot/driver` 的八条端点、协议目录、能力清单与试连端口
（见下面「后端半边」）。装这一个依赖 = 页面 + 端点 + 数据。

## 页面

两个页面锚点带 `v-meta`，由后端菜单 `component`（`iot/plugin/index`、`iot/plugin/detail/index`）装载：

| 页面 | 组件路径（相对包根） | 路径 | 路由记录名（`defineOptions({ name })`） |
| --- | --- | --- | --- |
| 驱动插件 | `frontend/views/iot/plugin/index.vue` | `/iot/plugin` | `IoTPlugin` |
| 插件详情 | `frontend/views/iot/plugin/detail/index.vue` | `/iot/plugin/detail/:id`（`hidden: true`） | `IoTPluginDetail` |

- 两条 `v-meta` 都写 `parentName: '物联网'` + `name`，详情页再多两项：

  ```vue
  <div v-meta="{ parentName: '物联网', name: '插件详情', path: '/iot/plugin/detail/:id', hidden: true }">
  ```

  「物联网」目录的 URL 由 `iot-device` 的 `iot/assets/index.vue` 里 `parent: '/iot'` 钉住
  （一个目录只钉一处）。字段清单见
  `studio/packages/common/infra-ui/permission-meta/frontend/catalog/meta-fields.ts`。
- `iot/plugin/index` 没写 `path`，由文件位置推导：去掉结尾 `index` → `/iot/plugin`。
- 插件详情必须 `hidden: true`：它不是列表页的第二份入口，只能从行内「查看」跳入。

包内还有**一个没写 `v-meta` 的页面**：`frontend/views/iot-driver-binding/index.vue`（连接配置，
`defineOptions({ name: 'IotDriverBinding' })`）+ `IotDriverBindingDetail.vue`。
它是 Studio 生成后固化为源码的单表**只读**页（Studio 的实体页模板，但这里只落成了
列表 + 详情弹窗：页面只有「查询 / 重置 / 查看」，HTTP 侧走 `shared/api.ts` 的
`HttpDriverBindingService`，只实现 `page` / `get` / `simple-list` / `list-by-condition`
四个读接口，没有 create/update/delete），
菜单目录里没有这个 component，当前也没有菜单入口，只能按 component 直连。
**不要顺手给它补 `v-meta`**：page-catalog 会把 `v-meta` 采进菜单声明，
等于凭空多出一项侧栏菜单；要变成可写页得先补 API 与按钮，不是补锚点。

## 目录结构

```
pages.ts                              页面入口（import.meta.glob('./frontend/views/**/*.{vue,tsx}')）
frontend/views/iot/plugin/
  index.vue                           插件列表（卡片/列表两种视图、重新加载、批量上传、测试 curl）
  detail/index.vue                    插件详情（配置项、健康状态、上传 jar、测试）
  （HTTP 适配器在 `shared/api.ts`：`HttpPluginConfigService` / `HttpIotDriverService`）
  driver-health.ts                    健康状态纯函数：状态 → 中文标签 / el-tag 类型 / 注册文案
  driverTestCurl.ts                   `renderDriverTestCurl()`：把测试参数渲染成可复制的 curl
  DriverTestCurlDialog.vue            测试 curl 弹窗（列表与详情共用）
  PluginConfigForm.vue                新建/编辑插件配置表单
  PluginImportForm.vue                单包上传（详情页用）
  PluginBatchImportForm.vue           批量上传（列表页用）
frontend/views/iot-driver-binding/           生成后固化的连接配置页（无 v-meta、无菜单入口）
```

- 本包**没有 `public.ts`**：不对外提供 SPI，宿主只按菜单 `component` 解析页面。
- `driver-health.ts` 是纯函数（无副作用、无 import）：`UP/DEGRADED/DOWN/UNKNOWN`
  → 正常/警告/异常/未测试，`success/warning/danger/info`；`registered` → 已注册/未注册/未知。
  列表与详情共用同一份，不要各写一个映射表。
- `driverTestCurl.ts` 同理：把「驱动 + 端点 + 参数」渲染成 `curl` 文本，弹窗只负责展示与复制。

## 边界与门禁

- 本包不导出组件，其他功能包不得 `import '@iot-driver/...'` 的深层文件（门禁第 5 条判跨包直连）。
  某天别的包要用健康标签，先在包内加 `public.ts`，而不是让对方伸手进来。
- 依赖只声明 `peerDependencies`，不自带 `node_modules`。前端侧要 `vue`、`vue-router`、
  `element-plus`、`@zjarlin/ui-kit`、`@zjarlin/ui-foundation`、`@zjarlin/system-dict-ui`；
  后端侧要 `@zjarlin/platform-http`、`@zjarlin/cordis-ext`、`@zjarlin/system-api`、
  `@zjarlin/plc4x-ts`（目录的 `options` 与 URI 解析都来自它）。注意**没有**
  `@ui-kit/system-services`：本包不走系统服务的实体 CRUD 客户端，全部接口都写在
  `shared/api.ts`，经容器里的 `HOST_REQUEST_CLIENT` 发出。
- 宿主别名 `@iot-driver` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、
  `studio/tsconfig.json` 三份都写了），必须排在 `@iot` 之前。
- 门禁在仓库根跑：`node studio/scripts/feature-package-check/cli.mjs`，九条口径见
  `studio/scripts/feature-package-check/README.md`。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在。
- 第 9 条判两件事，本包都满足（最近一次实测 `EXIT=0`）：A「字段必须在注册表里」——
  两个 `v-meta` 用的 `parentName` / `name` / `path` / `hidden` 全部登记过；B「共享目录必须有人
  钉 URL」——`物联网` 由 `iot-device` 的 `iot/assets/index.vue` 里 `parent: '/iot'` 钉住，
  本包两页只写 `parentName` 跟着走。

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
| `backend/mapping/driver-mapping.ts` | 三套词汇收敛到一处：平台 `driverId`（`plc4x:s7`）、能力 `capabilityKey`（`S7`）、库协议名（`siemens-s7`）。**URI 解析不在这里**，在 `plc4x-ts/shared/uri.ts` |
| `backend/controller/driver-controller.ts` | `/iot/driver` 八条端点（见下表） |
| `backend/probe.ts` | 试连端口 `PLC_PROBE`：端口契约 + 调用期解析 |

### 为什么 `backend/` 里可以出现「目录」这类纯数据，而 `plc4x-ts` 的同类实现却住在 `backend/`

两边判据不同：`plc4x-ts` 的 `shared/` 是**浏览器可 import 的协议类型与纯函数**（`plc4x-ts`
的 `backend/` 才碰 socket）；本包的 `backend/` 是**服务端装配面**（Controller、DI、宿主端口），
前端永远从 `shared/` 取类型。所以本包的一条出口叫 `./backend` 就足够 —— 再拆
`shared/` + `backend/` 两半只会让「装配侧从哪儿拿目录」多一种选择。

`iot-assembly` 从本包的 `./backend/catalog` 与 `./backend/mapping` 取，**不**从 `./backend`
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
`iot-assembly` 的接入面板调前者，改一边会掉线。标题也刻意不同（「协议编解码能力清单」
vs「驱动能力列表」），否则接口库里是两张一模一样的卡片。

### 试连为什么要一个端口（`PLC_PROBE`）而不是 `resolveService(Symbol.for('plc'))`

实测（`iot-assembly/backend/runtime/plc-runtime.ts:36-43`）：`Plc4x` 起在
`PlcRuntime` 自己的 `Context.isolate('plc')` 域里，**从不进宿主 `root.di`**。
所以「HTTP 侧按服务名取 plc」恒为 `undefined` —— 那条分支永远走不到，症状是
「试连永远报『当前进程没有装载 plc 服务』」，看起来像部署问题。

端口由持有实例的一侧兑现：`backend-ts/src/app/host/plugins.ts` 在 worker 起来之后
`root.di.bindInstance(PLC_PROBE, { probe: worker.probe })`。`IOT_WORKER_ENABLED=false`
（独立进程形态）或 `listen: false`（契约夹具）时 token 缺席，端点如实报
`DOWN` + 「要在采集 worker 进程里跑」，**不返回假成功**。

### `/iot/plugin-config/*`（10 条）当前**未注册**

页面上有「驱动插件」这一栏（上传 jar、重载、启停），但那条链在 TS 侧没有落点：

- `iot_plugin_config` 表在任何迁移里都不存在（`grep -rn iot_plugin_config` 全仓零命中，
  Kotlin 冻结镜像里也没有这张表）；
- `PluginConfigVO` 的 `implementationClassName` / `cacheJarPath` / `fileName(.jar)`
  是 JVM 插件模型的字段，TS 侧驱动是进程内类，没有 jar 可装；
- 最接近的 `runtime_plugin` 表属于**前端插件市场**（`/system/runtime-plugin`），
  不是 IoT 驱动包。

所以这 10 条宁可 404 也不注册假实现：注册一组「返回成功」的端点会让页面显示
「上传成功/重载成功」而实际什么都没做，比 404 更难查。这条差距登记在
`docs/features/ts-backend-migration/migration-ledger.md`。

## 接口

| 适配器 | 接口 |
| --- | --- |
| `shared/api.ts` 的 `HttpPluginConfigService` | `/iot/plugin-config/{page,get?id,create,update,delete?id,update-status,reload,enable-uploaded,upload-files,artifact-list}`（**后端未注册**，见上节） |
| `shared/api.ts` 的 `HttpIotDriverService` | `/iot/driver/{list,capability-list,capability-group-list,rest-endpoint-list,test,match}` |
| `shared/api.ts` 的 `HttpDriverBindingService` | `/iot/driver-binding/{page,get?id,simple-list,list-by-condition}` |

- 上传是 `POST /iot/plugin-config/upload-files`（multipart，`file` 字段），上传后还要
  `POST /iot/plugin-config/enable-uploaded` 才会被加载；`artifact-list` 列出已落盘的 jar。
- `POST /iot/plugin-config/reload` 重新加载全部插件；`PUT /iot/plugin-config/update-status`
  开关单个插件。两者都会改运行期状态，验收时别在共享环境上反复点。
- 自检（试读 / `health`）走 `/iot/driver/test` 与插件配置上的 `health` 字段，
  不写库；`/iot/driver/match` 只做协议匹配建议。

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

前端那三个纯函数（`driver-health`、`driverTestCurl`、健康标签映射）仍没有单测 —— 想覆盖
先补 `*.test.mjs` 并写进这里，不要凭空引用不存在的脚本。
- 界面验收在 182 流水线部署后做（本地可跑静态门禁与类型检查）：
  插件列表能在卡片/列表视图切换、能批量上传并「重新加载」、健康标签随 `/iot/driver/test` 结果变化、
  详情页能上传单个 jar 并看到 `artifact-list`、测试 curl 弹窗里复制出的命令能直接跑。
