# 装配功能包（@zjarlin/iot-assembly-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-assembly-ui": "file:../studio/packages/biz/iot-assembly"`，
产品/设备详情页的六个装配页签（实时数据、采集历史、组件、接入、动作、事件）、
产品栏上的「组件库」按钮与「接入」里用的协议接入面板就同时到位，不需要再引用包内任何深层文件。

## 在市场里是热插拔条目

市场条目 `iot/assembly-panels`（`defaultEnabled: true`，**不是** `builtIn`）：它是**功能**
不是接线，卸掉之后「产品与设备」页面仍然完整可读，只是少了六个页签和组件库入口 ——
那正是用户可能想关掉的东西。

装/卸之所以真的生效，靠的是「页面不 import 本包」这条线：

| 提供物 | 贡献点 | 页面侧 |
| --- | --- | --- |
| 六个页签 | `ctx.di.contribute(WorkspacePanelContribution, …)`（id `iot.assembly.<section>`、`props: { section }`） | `useWorkspacePanel(key)` → `ComputedRef<boolean>`，装上有页签、卸掉没页签 |
| 组件库入口 | `ctx.di.contribute(WorkspaceToolContribution, …)`（`order: 60`） | `useWorkspaceTools()` → 按 `order` 排好的按钮列表 |

两者都在 `installAssemblyPanels(ctx)` 里写进容器，绑定挂在**这次装载的 Fiber** 上，
所以 Fiber 释放即全部摘除 —— 没有返回的清理函数，也没有第二张表要同步。

⚠️ 页面侧模板里**不要**写成 `panels.models` 这种「把 `ComputedRef` 收进普通对象」的形态：
`<script setup>` 只解包顶层 ref，对象里的 ref 恒为真，页签就再也卸不掉（真实缺陷）。
每个页签各用一个顶层 `const xxxPanel = useWorkspacePanel(...)`。

## 页面

**本包不提供任何菜单页面**：`grep -rl 'v-meta=' frontend/` 为空，没有页面锚点，也不会在侧栏
长出节点。装配是**详情页签**，由「产品与设备」的详情工作台按 `componentKey` 装载：

「模型」不再是独立页签：设备的能力来源（组件 / 本体模型 / 私有能力）是同一件事，
统一收进「组件」页分块呈现（`ComponentAssembly.vue`）。`iot.assembly.models` 仍然注册 ——
「本包提供哪些 section」是公开契约，与「默认详情页排哪几个页签」是两件事，别的宿主
仍可以自己把它挂出来。

| 入口 | 注册键 | 组件 |
| --- | --- | --- |
| `installAssemblyPanels()` | `iot.assembly.components` / `access` / `actions` / `events` / `observations` / `history`（`models` 仍注册，详情页不再开页签） | `frontend/views/iot/assembly/AssemblyWorkspace.vue`（按 `section` 渲染不同面板） |
| `installAssemblyPanels()` | 工具 `iot.assembly.component-library` | `frontend/views/iot/assembly/authoring/ComponentLibraryTool.vue`（图标按钮 + 抽屉，整块归本包） |

`pages.ts` 仍然 `import.meta.glob('./frontend/views/**/*.{vue,tsx}')`：门禁第 1 条要求
`exports['./pages']` 存在且指向包根 `pages.ts`，glob 让包内 `.vue` 都能被宿主构建器看见。
**不要因为「没有页面」就删 `pages.ts` 或改成空 glob** —— 那不是清理，是破契约。

宿主**不需要**在 `main.ts` 里手写任何装配代码：`virtual:cordis-plugins` 会发现本包的
`./cordis-plugin` 入口并登记成市场条目，`apply(ctx)` 负责两件事 ——

1. `installAssemblyPanels(ctx)`：贡献六个页签与组件库入口，绑定归本次 Fiber。
   **不要再在 `main.ts` 里调一次** —— 那会让 `contribute()` 撞「贡献重复注册」，
   也让卸载变成假动作；`di` 必须在静态 `inject` 里声明（缺了会在插件构造期抛
   `cannot get property "di" without inject`，症状是整个市场装载中断）；
2. 把四条文案并进全局 i18n：`assemblyMessages` → `iotAssembly`、`modelMessages` → `iotModels`、
   `setupMessages` → `iotSetup`、`ingestionMessages` → `iotIngestion`
   （走 `i18n.registerMessages(flattenMessages(x, '<前缀>'))`）。

`inject: ['host:i18n']` 保证文案端口就绪后才 `apply`；`ctx.get('host:i18n')!` 的 `!` 只是
让 TS 与契约对齐（Cordis 的 `ctx.get` 类型区分不了「已 inject」）。

## 目录结构

两个功能切片，各自只暴露 `public.ts`：

```
pages.ts                          页面入口（glob，见上）
frontend/views/iot/assembly/
  install.ts                      把 iot.assembly.* 注册进 DetailWorkspacePanel
  public.ts                       公开入口：installAssemblyPanels / ComponentLibraryDrawer / 类型 / 三套文案
  AssemblyWorkspace.vue           唯一的装配工作台（按 section 切面板）
  access/                         本体 + 组件实例的接入编排、连接/点位聚合、隔离范围
  authoring/                      组件创建向导、组件库抽屉与工具栏入口、协议选择
  components/                     组件库表格、成套清单、实例只读列表
  connection/                     连接向导、端点字段、SSH 隧道、连接校验
  control/                        动作与事件编辑
  history/                        采集历史查询与时间窗口
  modbus/                         Modbus 地址口径、映射表、协议参数
  observations/                   实时采集、样本展示、值编辑
  shared/                         共享类型、三套文案、总草稿状态（useAssembly）
  thing-model/                    物模型编辑、导入导出、版本库
frontend/views/iot/ingestion/
  ProtocolIngestionPanel.vue      协议接入字段编辑（「接入」页签内嵌）
  SchemaFields / SchemaInput      按 JSON Schema 编辑标量、嵌套对象与数组行
  ProtocolPreview.vue             服务端报文预览
  useIngestionConfiguration.ts    读取、协议切换、草稿、保存、删除
  schema.ts / types.ts / messages.ts
  public.ts                       公开入口：ProtocolIngestionPanel + 文案
```

- `assembly/public.ts` 的导出面是：`installAssemblyPanels`、`ComponentLibraryDrawer`、
  类型 `ComponentDefinition | DriverDescriptor | ModelDocument`、
  `assemblyMessages{zhCN,en}`、`modelMessages{zhCN,en}`、`setupMessages{zhCN,en}`（在 `public.ts`
  里分别重命名为 `…ZhCN` / `…En`）。向导、物模型草稿、连接校验等内部实现保持私有。
- `ingestion/public.ts` 的导出面是：`ProtocolIngestionPanel` + `ingestionMessages{zhCN,en}`。
- **`ingestion` 不单独成包**：唯一调用点是 `assembly/access/AssemblyAccess.vue`，拆出去只多一条
  依赖、不增加可选性。
- `assembly/README.md` 与 `ingestion/README.md` 是切片内的实现说明（AG Grid 高度、地址口径、
  Modbus 映射校验、三元语义等），改动前先读。

## 边界与门禁

- **本包与 `iot-device` 之间已没有跨包 import**：组件库入口（`ComponentLibraryTool.vue`
  = 图标按钮 + 抽屉 + 打开状态）整块归本包，由 `installAssemblyPanels()` 注册进工作台的工具栏
  贡献点；`iot-device` 只渲染容器里拿到的组件，不认识本包。方向仍是单向
  （`iot-device` 消费 `iot-assembly` 的注册结果，不是 import 它），反向依旧不允许：
  `iot-assembly` 不得 import `@iot-device/*`，否则两个包成环。
  以前的 `peerDependencies` 里那条 `"@zjarlin/iot-assembly-ui": "workspace:*"` 已随编译期引用一起删除。
- 跨切片只认 `public.ts`：`assembly/**`、`ingestion/**` 内部文件（含 `api`、`useAssembly.ts`
  之外的子组件）不得被其他切片或宿主直连，门禁第 5 条会判。
- 依赖只声明 `peerDependencies`（`vue`、`vue-i18n`、`element-plus`、`ag-grid-community` /
  `ag-grid-vue3` 固定 `32.3.9`、`@zjarlin/ui-kit`、`@zjarlin/ui-foundation`、`pinyin-pro`），
  不自带 `node_modules`。`pinyin-pro` 是 `@zjarlin/ui-foundation/value/name-identifier`
  的运行期依赖 —— 物模型标识要靠它转拼音，所以本包必须声明这个 peer，不能指望宿主顺手装过。
  AG Grid 的两个包必须同版本，否则 `ag-grid-vue3` 运行期拿不到 `ag-grid-community` 的 API。
- 宿主别名 `@iot-assembly` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、
  `studio/tsconfig.json` 三份都写了），必须排在 `@iot` 之前。
- 门禁在仓库根跑：`node studio/scripts/feature-package-check/cli.mjs`，九条口径见
  `studio/scripts/feature-package-check/README.md`。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在。
- 第 9 条判两件事，都与本包无关（最近一次实测 `EXIT=0`）：A「页面锚点的键必须在 `meta-fields.ts`
  注册过」——本包没有任何 `v-meta`；B「共享目录推得出唯一 URL」——`物联网` 的页面全在 `iot/` 文件夹下。
  本包不供菜单页面，天然不参与这两半。
  **不要给 `frontend/` 里的组件补 `v-meta`**：装了锚点就从「详情页签」变成侧栏菜单项。
- 目录 URL（`物联网 → /iot`）只影响页面目录，与本包无关：这里没有页面，也就不需要为本包钉任何东西。

## 标识：由标题/名称派生，落库只读

物模型标识（库里的 `model_key`）、属性/动作/事件标识，全部由对应的**名称/标题**派生
（中文转拼音 + camelCase：`设备模型` → `sheBeiMoXing`、`温度` → `wenDu`），不接受手输：

| 位置 | 行为 |
| --- | --- |
| 模型标识输入框（`ThingModelDraft.vue`） | `readonly`，跟着「模型标题」实时变；已有模型（`keyLocked`）连标题也不再影响它 —— 改标题只发布新版本 |
| 属性/动作/事件「标识」列（`thingModelColumns.ts`） | `editable: false`；**新建草稿与导入文件里的行随「名称」重算**（它们还没进库、没有任何引用），已落库（`keyLocked`）的行永不动 |
| `parseThingModelRows(doc, { lockKeys })` | 新草稿/导入传 `false`（`ThingModelDraft` → `ThingModelEditor` 的 `key-locked`），编辑已有模型默认 `true`。两个语义差别只在「这一行还能不能重算」，键值本身不会因为锁定/解锁而回到旧值 |
| 导出文件名（`modelTransfer.mjs`） | 只是文件名的字符清洗（`sanitizeModelKey`），**不生成标识**、也不回写；导入时不再从文件名取键，一律按文档标题派生 |
| `POST /iot/component/models`（`publishModel`） | 标题必填，键按标题派生；客户端传的 `key` **只有该键在库里已存在时才沿用**（编辑旧模型：标题可变、键不变），不存在的键不予采信 |

派生规则只有一份：`@zjarlin/ui-foundation/value/name-identifier`（切词，全仓唯一拼音入口）
+ 同包 `value/identifier`（拼装、长度上限 128、重名加序号 `wenDu2`）。
同表重名按 `uniqueIdentifier` 加序号；跨表同名合法（属性 `wenDu` 与事件 `wenDu` 住在不同对象里）。

为什么要「落库只读」：标识是点位完整标识（`组件标识.实例键.属性键`）的一段，也是告警、组态绑定
的对齐键。允许改名等于把既有引用静默挂空，而库里没有任何线索能把它改回来。

## 接口

后端路径前缀 `/iot`。装配工作台的取数与保存在 `shared/useAssembly.ts`，`kind` 由
`owner.modelCode === 'iotProduct'` 判定（产品 → `product`，其余 → `device`），`prefix` 是
`/iot/{product|device}/assembly`，所有请求都带 `id`：

| 前端文件 | 接口 |
| --- | --- |
| `assembly/shared/useAssembly.ts` | `GET {prefix}`（整份装配视图）、`GET {prefix}/models`（按关键词可选）、`GET {prefix}/capabilities`、`GET {prefix}/effective-model`、`GET {prefix}/description`（下载物模型描述文件）、`PUT {prefix}`（保存，body 为整份 configuration + `enabled`） |
| `assembly/authoring/ComponentLibraryDrawer.vue` | `/iot/component`（列表/创建/更新/删除）、`/iot/component/models`（模型库）、`/iot/component/models/{modelId}`、`/iot/component/protocols` |
| `assembly/components/ProductTemplatePicker.vue` | `/iot/product/page`（套用机型成套清单时选产品） |
| `ingestion/useIngestionConfiguration.ts` | 读 `GET /iot/driver/capabilities`、`GET /iot/thing-model/page`、`GET /iot/driver-binding/page`、`GET /iot/thing-binding/page`、`GET /iot/ingestion/connection-schema`、`GET /iot/ingestion/binding-schema`、`POST /iot/ingestion/decode-preview` 与 `POST /iot/ingestion/encode-preview`（报文预览，不发送真实控制命令）；写 `/iot/driver-binding/{create,update,delete}` 与 `/iot/thing-binding/{create,update,delete}` |

- 保存时的删除顺序是**先删映射再删连接**：连接被映射引用时后端会拒删，反过来会留下悬空映射。
- 协议/驱动目录一律来自运行时 `/capabilities` 与 `/iot/driver/capabilities`，不读协议数据库字典，
  也不在包内维护第二份驱动清单。
- 设备侧控制走 `/write`、`/invoke`（在装配视图的协议侧），网络错误后保留操作请求标识，
  不自动重发为新请求。

## 验证

```bash
# 纯函数单测（24 个用例：连接校验、实例作用域、物模型文件命名、标识派生与锁定）
cd studio/packages/biz/iot/iot-assembly && node --test tests/*.mjs

# 类型（宿主侧，含页面包）
cd ui && bun run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

- 四个 `*.test.mjs` 在包的 `tests/`（纯 `.mjs`、无依赖），**本机可跑**（实测 `pass 24 / fail 0`）。
  `thingModelDocument.test.mjs` 守的是标识口径：标题转拼音、未锁定行随名称重算、已锁定行不动、
  重名加序号、发布文档用派生键且不带 `keyLocked` 这类界面状态。
- 切片内 README 提到的 `node --test scripts/thing-model-document.test.mjs`、`componentKeys.test.mjs`、
  `ui/scripts/{access-instances,protocol-setup,ingestion-fields,modbus-configuration}.e2e.mjs`、
  `ui/scripts/{connection-endpoint,product-template,modbus-mapping,connection-parameters,protocol-address,assembly-i18n}.test.mjs`、
  `./studio/kotlin test -m iot-assembly` —— **这些文件在当前仓库里都不存在**，不要照着跑。
- 「装上/卸掉」的机器判据在宿主夹具：`cd ui && bun run test:iot-hotplug:browser`
  （7 项，含「卸掉本包 → 组件库按钮消失、六个页签只剩基本信息、产品数据不受影响」与
  「再装回来不刷新即复原」）。这条已经接进 182 流水线，本地也能跑。
- 界面验收在 182 流水线部署后做（本地可跑静态门禁与轻量检查）：产品/设备详情能进
  六个页签、组件库能建「协议 + 物模型」组件、接入页能加连接并试读、保存后重进数据一致。
  负样本不是「显示未注册详情面板」——提供方没装时那六个页签**根本不渲染**（见上文热插拔一节）。
  真正会显示「未注册详情面板」的是另一种情况：容器里有这个 key、但 loader 解析不到组件。
