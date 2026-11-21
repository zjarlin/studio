# 装配功能包（@zjarlin/iot-assembly-ui）

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-assembly-ui": "file:../studio/packages/biz/iot-assembly"`，
产品/设备详情页的七个装配页签（模型、组件、接入、动作、事件、实时数据、采集历史）
与「接入」里用的协议接入面板就同时到位，不需要再引用包内任何深层文件。

## 页面

**本包不提供任何菜单页面**：`grep -rl 'v-meta=' frontend/` 为空，没有页面锚点，也不会在侧栏
长出节点。装配是**详情页签**，由「产品与设备」的详情工作台按 `componentKey` 装载：

| 入口 | 注册键 | 组件 |
| --- | --- | --- |
| `installAssemblyPanels()` | `iot.assembly.models` / `components` / `access` / `actions` / `events` / `observations` / `history` | `frontend/views/iot/assembly/AssemblyWorkspace.vue`（按 `section` 渲染不同面板） |

`pages.ts` 仍然 `import.meta.glob('./frontend/views/**/*.{vue,tsx}')`：门禁第 1 条要求
`exports['./pages']` 存在且指向包根 `pages.ts`，glob 让包内 `.vue` 都能被宿主构建器看见。
**不要因为「没有页面」就删 `pages.ts` 或改成空 glob** —— 那不是清理，是破契约。

宿主必须做的两件事（`ui/src/main.ts` 已具备）：

1. mount 之前调一次 `installAssemblyPanels()`：不调时注册表为空，产品/设备详情除「基本信息」
   外的每个页签都显示「未注册详情面板」；
2. 把三条文案并进全局 i18n：`assemblyMessages` → `iotAssembly`、`modelMessages` → `iotModels`、
   `setupMessages` → `iotSetup`，接入面板文案 `ingestionMessages` → `iotIngestion`
   （走 `configureMessages(..., flattenMessages(x, '<前缀>'))`）。

## 目录结构

两个功能切片，各自只暴露 `public.ts`：

```
pages.ts                          页面入口（glob，见上）
frontend/views/iot/assembly/
  install.ts                      把 iot.assembly.* 注册进 DetailWorkspacePanel
  public.ts                       公开入口：installAssemblyPanels / ComponentLibraryDrawer / 类型 / 三套文案
  AssemblyWorkspace.vue           唯一的装配工作台（按 section 切面板）
  access/                         本体 + 组件实例的接入编排、连接/点位聚合、隔离范围
  authoring/                      组件创建向导、组件库抽屉、协议选择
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

- 唯一跨包引用点：`biz/iot` 的 `AssetsWorkspace.vue` 从
  `@iot-assembly/views/iot/assembly/public` 取 `ComponentLibraryDrawer`（产品栏上方的「组件库」
  图标）。**这是设计好的单向依赖**（`iot` → `iot-assembly`），反向不允许：`iot-assembly`
  不得 import `@iot-device/*`，否则两个包成环。`biz/iot-device` 的 `peerDependencies` 里那条
  `"@zjarlin/iot-assembly-ui": "workspace:*"` 就是为了它。
- 跨切片只认 `public.ts`：`assembly/**`、`ingestion/**` 内部文件（含 `api`、`useAssembly.ts`
  之外的子组件）不得被其他切片或宿主直连，门禁第 5 条会判。
- 依赖只声明 `peerDependencies`（`vue`、`vue-i18n`、`element-plus`、`ag-grid-community` /
  `ag-grid-vue3` 固定 `32.3.9`、`@zjarlin/ui-kit`），不自带 `node_modules`。
  AG Grid 的两个包必须同版本，否则 `ag-grid-vue3` 运行期拿不到 `ag-grid-community` 的 API。
- 宿主别名 `@iot-assembly` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、
  `studio/tsconfig.json` 三份都写了），必须排在 `@iot` 之前。
- 门禁在仓库根跑：`node studio/scripts/feature-package-check/cli.mjs`，九条口径见
  `studio/scripts/feature-package-check/README.md`。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在。
- 第 9 条现在判两件事，都与本包无关（最近一次实测 `EXIT=0`）：A「页面锚点只写名字」——
  本包没有任何 `v-meta`；B「共享目录须在宿主目录表登记」——`物联网` 已由宿主
  `ui/pages.config.json` 的 `directories` 登记为 `/iot`。本包不供菜单页面，天然不参与这两半。
  **不要给 `frontend/` 里的组件补 `v-meta`**：装了锚点就从「详情页签」变成侧栏菜单项。
- 宿主 `pages.config.json` 的 `directories`（`物联网 → /iot`）只影响页面目录 URL，与本包无关：
  这里没有页面，目录表里也不需要为本包加条目。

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
# 纯函数单测（17 个用例：连接校验、实例作用域、物模型文件往返命名）
cd studio/packages/biz/iot-assembly && node --test \
  frontend/views/iot/assembly/access/instanceScope.test.mjs \
  frontend/views/iot/assembly/connection/connectionValidation.test.mjs \
  frontend/views/iot/assembly/thing-model/modelTransfer.test.mjs

# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

- 三个 `*.test.mjs` 是纯 `.mjs`、无依赖，**本机可跑**（实测 `pass 17 / fail 0`）。
- 切片内 README 提到的 `node --test scripts/thing-model-document.test.mjs`、`componentKeys.test.mjs`、
  `ui/scripts/{access-instances,protocol-setup,ingestion-fields,modbus-configuration}.e2e.mjs`、
  `ui/scripts/{connection-endpoint,product-template,modbus-mapping,connection-parameters,protocol-address,assembly-i18n}.test.mjs`、
  `./studio/kotlin test -m iot-assembly` —— **这些文件在当前仓库里都不存在**，不要照着跑。
- 界面验收在 182 流水线部署后做（本机只编辑与只读静态检查，不构建、不安装）：产品/设备详情能进
  七个页签、组件库能建「协议 + 物模型」组件、接入页能加连接并试读、保存后重进数据一致、
  未调 `installAssemblyPanels()` 时页签显示「未注册详情面板」（负样本）。
