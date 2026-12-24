# 产品与设备工作台

通过 `public.ts` 暴露 `installAssemblyPanels()`（内部 `install.ts`）注册 `iot.assembly.*`，由元数据生成详情页加载。`useAssembly.ts` 管理共享草稿和修订；模型、装配、接入（连接 + 点位）、动作、事件、实时数据和采集历史分别由单一职责面板维护；设备模拟不在应用内，统一使用独立部署的 ProtoForge。所有根对象 ID 用字符串传输。

## 目录边界

根目录只保留页面编排、安装入口和公共导出；具体能力按下表就近维护。跨目录优先依赖 `shared/` 中的共享类型与用例，不直接穿透另一个目录的内部组件。

| 目录 | 职责 |
| --- | --- |
| `access/` | 本体与组件实例的接入编排、连接/点位聚合和隔离范围 |
| `authoring/` | 产品与设备共用的编写流程和草稿编排 |
| `components/` | 组件库、成套清单和装配选择 |
| `connection/` | 连接向导、传输端点、SSH 隧道与连接校验 |
| `control/` | 动作与事件编辑 |
| `history/` | 采集历史查询与时间窗口 |
| `modbus/` | Modbus 地址显示口径、映射表和协议参数 |
| `observations/` | 实时采集、样本展示和值编辑 |
| `shared/` | 共享类型、消息、总草稿状态与跨目录用例 |
| `thing-model/` | 物模型编辑、导入导出、版本库与单元格控件 |

`access ↔ connection ↔ modbus` 仍共享连接槽位和协议决策，`authoring ↔ shared ↔ thing-model` 仍共享草稿/模型工具，因此本轮只完成文件级解耦与目录归位，没有把它们伪装成独立包。后续抽 contract 时，连接描述应由 `connection` 拥有，Modbus 只负责寄存器映射，`access` 只负责把实例、连接和点位串起来。

菜单实际入口为 `IotDevice/index` 和 `IotProduct/index`；不可手改生成页。新面板复用 `/iot/{device|product}/assembly` 聚合接口，协议与驱动来自 `/capabilities`，不使用协议数据库字典。

设备详情默认进入实时采集页，列表只展示常用识别字段与产品归属；列可见性、筛选顺序和默认页签由 PG 元数据维护。实时页显示连接状态、点位标题/单位、采集质量与本地时间，可暂停自动刷新或手动读取。点位总数的分母是**可读点**（绑定了读取地址的属性），不是物模型属性总数：只写点（心跳、绿灯、限速）永远收不到样本，算进分母会让「49 / 52」看起来像丢了三个点。刷新失败保留最后成功数据并显示错误、暂停轮询；离开页面后不再调度刷新。只读设备不展示空的写入控制区，操作请求标识继续按原规则复用。

Modbus RTU/ASCII 串口连接在接入页当前实例的连接卡里直接编辑串口、波特率、数据位、停止位、校验位和从站地址。连接地址是唯一配置源，表单即时读写其串口参数并保留其他选项；RTU over TCP 不显示串口表单。

连接参数按实际驱动元数据与当前传输方式编辑，点位地址紧挨在同一个实例的连接下方。点位的地址设置按连接协议区分 Modbus、S7、OPC UA 与 MQTT；连接与标签的上下文分别维护，读写地址继续是唯一持久化字段，不引入重复配置状态。MQTT 地址使用具体主题与可选 RFC 6901 JSON Pointer。复杂地址保留原始模式。规范依据和验证边界见仓库 `docs/iot-refactor/plc4x-address-editor.md`。

“接入”是连接与点位的唯一页签，按「本体 + 各组件实例」分组：每个实例一行，行内既有该实例的连接卡，也有该实例点位表（属性地址、读写方向、标定和映射关系）。连接与点位本是一体（点位每行都要落到一条连接），所以不按工序拆成两个页签；组件从 1 个增加到 10 个只是多一行实例，不会多一个页签。PLC4X/MQTT 的点位采集继续使用连接地址与读写地址；通用 JSON、MQTT、HTTP 及四信/讯饶等专有驱动使用 `iot_driver_binding` 和 `iot_thing_binding` 配置连接及物模型映射。连接草稿保存时会先落库，再把真实连接 ID 回填给物模型映射。

标准物模型用主工作区渲染与管理。模型库默认只列每个模型键的最新版本，可按需显示旧版本，支持按名称或标识搜索；每行常驻“编辑 / 删除”，并显示被产品、设备或组件引用的次数。行首单选按钮是唯一的选用入口：点选未选中的行即选用，再次点击已选用的行即解除选用。最后一条未引用版本删除后归档，不物理清除版本历史，后续发布仍分配递增版本号；后端与装配保存共用锁，并在删除时再次检查引用，已引用版本必须先从产品、设备或组件解除引用并保存。当前装配草稿仍在选用的版本不会被清理。

## 组件 / 成套清单 / 装配（三元语义）

- **组件 = 一种协议 + 一个物模型**（如「Modbus 电表」「Modbus 三色灯」），**一个组件内不能加第二种协议**：组件是物模型的最小单元，一台讲两种协议的设备（如 24 米钢化炉：Modbus 读电流 + S7 读信号）就装两个组件。组件只定义有哪些属性、读写方向；寄存器地址、倍率与偏移不属于组件，在设备「接入」页按实例绑定（那里才有连接、从站、存储区这些 plc4x 上下文）。向导第一步与组件库抽屉都写明这条，避免有人建一个「大组件」再往里塞第二种协议。组件属于租户组件库（`/iot/component`），不绑定现场连接、不挂在某个产品下，可被任意产品与设备复用。维护入口在产品栏上方的「组件库」图标（`ComponentLibraryDrawer`），产品和设备只勾选，不再提供第二份新建/编辑入口。
- **产品物模型 = 组件物模型并集**：产品不保存第二份字段，`GET /iot/{product|device}/assembly/effective-model` 按本体 + 各组件实例前缀导出，例如钢化炉的三色灯心跳是 `light.instance1.heartbeat`；`EffectiveModelPanel` 只预览与导出。
- **成套清单（BOM）= 产品（机型）** 由哪些组件构成，各几个：钢化炉、均质炉、高压釜都可以是「本体 + 三色灯×1 + 电表×N」。产品只描述「这种型号」，不含现场地址与凭据。
- **装配 = 设备** 实际装了哪几个组件、每个接哪条连接。装配是实例化概念，只放设备。

创建组件是两步向导（选协议 → 物模型）：物模型这一步默认「新建 / 导入」，可直接定义或导入 `.json` / `.tm.json`，也可切到「选择已有」复用租户模型库版本；保存时先把草稿发布为模型版本（同内容不重复发布）。物模型库与向导共用 `ThingModelDraft` 的表格/JSON 编辑和导入导出。服务端派生出组件标识（`协议码-模型键` 小写化），用户不需要起名，也没有单独填标题的输入框。**组件标题就是物模型标题**，不再拼「协议名 · 」前缀 —— 协议在组件库里是独立一列（`protocolTitle()` 按 `driverId` 解析展示名），拼进标题等于同一事实存两份，还会让「组件」列看起来像「协议 · 名字」。

编辑组件不是「重新挑一个模型」：向导直接铺开这个组件**当前指向的那一版物模型**（没有「选择已有」，也没有模型下拉），键锁定为库里那一条。改了就按同一模型标识发布成下一版，组件标识与已装配实例的点位前缀不变；内容与库里那版语义相同（忽略键顺序与服务端回写的 `id`，判定在 `thingModelDocument.ts` 的 `sameThingModelDocument()`）时只保存组件本身，不产生空版本。换协议或换物模型都会改变组件标识（`协议码-模型键`），已装配实例保存的是当时的旧键，所以编辑态**不提供**这两个入口；要换就新建组件，旧组件的点位前缀与历史数据原地保留。

弹窗正文限高落在**非 scoped** 样式里（`.component-wizard-dialog .el-dialog__body`）：`el-dialog` 会 teleport 到 body，它内部的 `__header/__body/__footer` 由 ElDialog 渲染、不带本组件的 scope id，写在 `<style scoped>` 里的同类选择器一条都命中不了。限高用 flex 分配而不是手算 header/footer 像素（手算漏掉 `el-dialog` 的 15vh 顶部外边距，超高内容会把按钮挤出 900px 视口）。浏览器验收 `bun run test:iot-component-wizard` 会塞入超高内容，断言正文出现内部滚动且按钮仍在视口内。

装配交互有四条入口（三条添加/删除 + 一条改台数），**每一条都写在用户会找的位置**：

| 入口 | 语义 | 位置 |
| --- | --- | --- |
| 行首勾选框 | 勾选＝装 1 台；取消＝整套移除 | `ComponentCatalogTable` 第一列，表头写「加入」 |
| 「加入清单」按钮 | 未装配行的显式添加动作（等价于勾选） | 数量列（未装配时） |
| 行内「从清单移除」 | 整套移除（等价于取消勾选） | 操作列（已装配时） |
| 数量 stepper | 改台数；减到 0 等同整套移除 | 数量列（已装配时） |

以前只有行首一个没有表头文字的复选框：未装配行数量列只有「—」、已装配行没有删除按钮，数量输入框 `min=1` 又把「减到 0」堵死，现场反馈就是「清单怎么删不了也加不了」。现在数量下限是 0。

删除判据只有一处：`ComponentAssembly.confirmDoomed()`。勾选表的三条（取消勾选 / 减到 0 / 从清单移除）与同页「装配明细」、旧条目表里按台删除的按钮都走它，**只在真的会丢东西时问一句**——被删实例已绑现场连接、或挂着点位/动作/事件映射才弹确认；把 6 台减到 5 台且第 6 台没接线时不打断。（明细表的行内删除以前直接 `remove()`，已绑连接与点位映射会静默消失，这是同一次修复里补上的。）

![组件页：清单与可见的增删入口](./components/docs/01-assembly-list.png)

加入一台后的状态（摘要、装配计数标签、「从清单移除」与未绑定提示）。产品页的计数标签写「已选 N」，
设备页写「已装配 N」——产品描述的是型号，说「已装配」会让人以为现场已经装好：

![组件页：加入一台之后](./components/docs/02-assembly-selected.png)

产品页的同一张表（标题是「成套清单」；产品只描述型号，所以没有机型选择、没有拷贝栏、
也没有现场连接——地址与凭据都在设备的「接入」页）：

![产品页：成套清单](./components/docs/03-product-bom.png)

产品页是「成套清单」，设备页是「装配」；设备另外用 `ComponentInstances` 只读列出实例与绑定结果（绑定与点位地址都在「接入」页，那里不设第二份实例表），并可用上方「机型与成套清单」把某机型的清单整份套过来。实例键在同一组件键下自动取最小空闲序号（`instance1`、`instance2`），完整点位键仍是 `组件键.实例键.属性键`；增减数量保留前 N 个实例的标识与历史。前端只负责实例序号分配（`componentKeys.mjs`），单测为 `componentKeys.test.mjs`。

页面顶部的「组件库」按钮直接打开 `ComponentLibraryDrawer`（新建 / 编辑 / 删除组件），关闭抽屉后自动重取组件表 —— 在抽屉里新建的组件不必刷新整页就能勾选。搜索框仍是本地过滤（`entries` 来自一次 `list()`），摘要标签显示「已选 N 种 · 共 M 台」。

单体资产（没有子设备）不需要组件：本体协议与点位直接写在「模型」页的「本体协议」，点位键不带前缀。

`AssemblyModels.vue` 只负责检索、选用、删除和发布编排，`ModelLibraryTable.vue` 负责列表，`ModelDocumentEditor.vue` 负责编辑状态。

编辑状态直接占据页内主要空间，紧凑元数据栏承载模型键，AG Grid（`ag-grid-vue3`，quartz 主题）占据主要编辑区域，另提供 JSON 源码视图。表格按属性、动作、事件分行编辑平台实际消费的字段（类型、单位、只读/只写、枚举、默认值、范围、动作输入/输出、事件数据）。`thingModelDocument.ts` 负责 Thing Model 文档与表格行的双向映射，未建模字段保留在 extra 中无损回写，发布前用 `validateThingModelRows` 做本地校验；纯逻辑由 `scripts/thing-model-document.test.mjs` 覆盖。

AG Grid 高度注意：`.ag-root-wrapper` 自带 `height:100%`，宿主 `.thing-model-grid` 必须是**可解析的确定高度**。
在「弹窗 → 页签 → 网格」的嵌套 flex 里，若宿主高度只由 flex 分配，百分比会退化为 auto，wrapper 塌缩到 2px（只剩边框），
表现为「属性 (8) 计数正常但表格空白」。因此 `ThingModelGrid` 把宿主做成 flex 纵向容器、wrapper 用 `flex:1 1 auto;height:auto` 撑开，
并保留 320px 最小可用高度；页签内容区空间不足时滚动（`overflow:auto`），不再裁掉表格。回归用例：`cd studio/packages/biz/iot/iot-device && bun test tests/agGridWiring.test.mjs`（模块注册 / 行对象不被深拷贝 / legacy 主题三条接线约束）。

AG Grid 集成注意：网格直接改写传入的原始行对象，`发布预览` 等派生展示必须在 `commit()` 里显式刷新，不能依赖 computed；增删与上移/下移必须整体替换数组；替换 `rowData` 会清空选中，需在 `@row-data-updated` 时按行对象恢复选择；不要设置 `getRowId`（配合 `resetRowDataOnUpdate` 会清空选中，单独使用则重排不生效）。

AG Grid 33+ 的两个静默坑（2026-12 实测，升级 `ag-grid-community` 到 36.3.0 后连中两条）：

- **模块必须注册**：社区功能已拆成模块，不注册不报错、只是不生效。症状是表格照常渲染，但双击/F2 进不了编辑、行选择与 `refreshCells()` 静默失灵，控制台只有 `AG Grid: error #200 ... moduleName=RowSelection/RenderApi`。`thing-model/agGridSetup.ts` 统一注册 `AllCommunityModule`，并由 `ThingModelGrid.vue` 以副作用 import 引入。
- **`row-data` 属性会被深拷贝**：`ag-grid-vue3` 33+ 把普通对象行克隆一份再交给网格，网格里编辑的是副本，`rows` 与物模型文档拿不到改动（症状：能输入、保存后丢失、名称改了标识不刷新）。`ThingModelGrid` 因此不绑定 `:row-data`，而是在 `@grid-ready` 与行数组替换时调用 `api.setGridOption('rowData', toRaw(rows))`，让网格与调用方共享同一批行对象。
- 同时引入了 `ag-grid.css` 与 `ag-theme-quartz.css` 时，还要给组件加 `theme="legacy"`，否则 v33 起默认的 Theming API 与旧 CSS 并存（`AG Grid: error #239`）。

设备控制使用 `/write`、`/invoke`。网络错误后保留操作请求标识，禁止自动重发为新请求。模型按 WoT TM 导入、发布新版本和导出。

产品/设备的子页结构由低代码元数据生成，注册 `iot.assembly.observations`、`history`、`components`、`access`、`actions`、`events` 六个 section（`iot.assembly.models` 仍由本包注册，但详情页不再为它开页签 —— 模型已并入「组件」页）。`AssemblyWorkspace` 按注册时传入的 section 展示对应面板；离开未保存配置时提示。采集历史紧挨实时数据（两者是同一份数据的「此刻 / 过去」），由元数据注册 `iot.assembly.history` 面板，仍使用 `/history-page` 服务端分页。`AssemblySamples` 统一实时与历史的模型标题、单位、质量和本地时间，找不到当前模型的旧属性保留原标识。历史默认最近 24 小时；同一轮翻页固定时间上界，刷新重置到最新第一页。请求失败保留已有数据和页码，旧请求与离开后的响应不覆盖当前视图。

「组件」页（`ComponentAssembly.vue`）是这台产品/设备的**能力来源**：组件库勾选 → 组件实例列表 → 存量能力迁移提示 → 有效物模型（`EffectiveModelPanel`，只读并集）。物模型的入口只剩组件库；存量装配仍带着的本体模型 / 本体协议 / 私有能力由 `LegacyCapabilitiesMigration` 给一条显式转换路径（`private_model` 列保留，不静默丢）。「成套清单 / 装配」只负责勾选组件与实例数量。「接入」页（`AssemblyAccess` + `useAccessInstances`）按实例承载现场连接与属性地址：左列是本体与组件实例导航，右侧是当前实例的连接卡与点位表，未绑定连接的实例只有一个「绑定已有连接」下拉；对不上任何实例的遗留点位由 `AccessOrphanPoints` 折叠收纳；动作页只负责服务调用；事件页只负责事件配置与触发。

### OPC UA 事件类型浏览

事件绑定里的“浏览”从设备 BaseEventType 子树读取 ObjectType，不再要求现场用别的
客户端手工复制 NodeId。树最多返回 1000 个节点；达到上限时页面显示“列表可能不完整”。
浏览器验收用真实 Chromium 打开事件面板，勾选 `AlarmType` / `MaintenanceType` 后确认
写回 `subscription.eventTypes`，页面无 JavaScript 异常。

![OPC UA 事件类型浏览](docs/event-type-browser.png)

## 为什么不是一工序一页签

设备的每个子页签都必须对应用户脑子里的一件事，而不是实现里的一道工序。原先「连接」和「点位」分成两个页签，等于把「把这个实例接进来」拆成两半：点位每行都要落到某条连接，来回跳页签才能确认自己配的是同一台表。现在两者合成「接入」，用**实例**做分组轴：

- 分组轴是「本体 + 各组件实例」，不是「配置步骤」。组件从 1 个到 10 个，页签数不变，只多一行实例；每个实例内部的连接卡与点位表紧挨着，天然回答「这条连接接的是哪几个点」。
- 页签按**对象**命名（实时数据 / 采集历史 / 组件 / 接入 / 动作 / 事件），不按动作命名（填连接 / 填点位）。新增能力先问「它属于哪个对象的哪个面」，答不上来就不该新开页签 —— 「模型」曾是独立页签，但它与「组件」回答的是同一个问题（这台设备的能力从哪来），于是并进同一页分块，而不是各占一个标签。
- 同一个动作只有一个可见入口：「添加连接」只在接入页头部；实例未绑定时只有一个「绑定已有连接」下拉，不再给行内、右键、「⋯」各来一份。
- 实例归属由点位键前缀决定（`instanceScope.mjs`：本体要排除所有组件前缀，`组件键.实例键.属性键` 归该实例），导航与过滤共用同一份纯函数，避免「列表里有一个实例、点位却挂到别处」。

第一轮收敛已完成：「模型」并入「组件」、「采集历史」紧跟「实时数据」。再往下若还要收敛，方向是「动作 + 事件 → 控制」，把实时数据与采集历史移出配置工作台；不新增页签来承载同一对象的另一道工序。


## Modbus 配置顺序

设备「编辑 → 接入」默认落在第一个已接线的实例，直接填写 IP / 主机名、端口、从站地址、采集周期和超时。`ConnectionEditor` 负责单个连接，**表单按协议各自成块**（`ProtocolParameterPanel` + `protocolPanels.ts`）：Modbus 看主机/端口/从站（串口连接换成设备名 + 波特率/数据位/停止位/校验位），S7 看机架/槽位/PDU，三菱看 3E 帧头四项，FINS 看节点号；MQTT / OPC UA 等没有摆放的协议回落到「端点 + 通用参数表」。字段集合、取值域、进制（三菱 PC 号是十六进制）**全部来自驱动契约**（`DriverOption` 的 `scope` / `base` / `link`），布局只决定摆哪儿，不造字段。`link: true` 的四项（波特率 / 数据位 / 停止位 / 校验位）与串口设备名同格，建链超时 / 往返超时 / 断链重连留在「传输参数」—— 与 TCP 连接同一位置，同一个参数不会在两种连接里换一个分组。所有分块共用一套 `auto-fill` 格子（不是 `auto-fit`）：最后一行只剩一格时不会被拉满整行，串口「目标」行里的从站地址框也不会变成 1400px 宽。

连接 URI 仍是唯一持久化来源，但界面上它是**计算结果**：上面每个控件写回同一份 `connectionString`，「高级连接参数」里的 URI 只读并带「复制 URI」，不提供手改入口 —— 手改等于绕过所有字段校验，而字段与串不一致时后端只会在采集时表现为「连不上」。协议参数、传输参数、通用参数三块也按契约的 `scope` 分块渲染，页面不再持有「谁显示在哪一块」的排除清单。高级参数保留重试、响应字节数规避及 SSH 隧道；上报接入折叠在后面，与轮询连接共用工作台唯一的保存入口。

当前实例的全 Modbus 连接场景下，点位表使用 `ModbusMappingTable`：物模型字段逐行落在该实例已绑定的连接上，直接编辑寄存器区、地址、协议类型、读写方向、数量及备注，实例视图隐藏连接列。`ModbusAddressColumns` 承载协议列，`useModbusMapping` 管理可校验草稿（已绑连接但尚无映射的新点位不要求先填地址，也不会自动生成默认地址；用户点「填写地址」才开始草稿，只有已有映射被清空才报错）；`PropertyConversionColumns` 与其他协议编辑器共享工程换算、历史精度和字典字段。混合或其他协议仍使用 `GenericPoints`，地址输入直接建立或删除映射，不再要求先选连接。

地址口径可切换 PDU 0 基、1 基编号、传统引用号。切换只重绘显示，不修改持久化的地址；传统引用号不推测厂商的六位扩展。严格校验驱动只允许单点 BOOL / INT / UINT 读取，从站地址只在连接中配置；不展示可写能力，不生成该驱动不支持的数组、浮点和点级字节序。复杂或独立读写地址保留原编辑器，已有自定义参数不会被表格编辑覆盖。

验证（仓库根）：`node --test studio/packages/biz/iot/iot-device/tests/connectionAddress.test.mjs studio/packages/biz/iot/iot-device/tests/connectionValidation.test.mjs studio/packages/biz/iot/iot-device/tests/modbusStationRange.test.mjs studio/packages/biz/iot/iot-device/tests/i18nKeys.test.mjs`。浏览器侧本轮只在 `ui/scripts/iot-assembly-copy/` 留下真实组件的验收夹具（见下文「从别的设备拷贝」）；真实设备试读需要单独通过宿主 API 验证，不能用浏览器样本冒充现场结果。


## 协议配置入口

协议目录不再作为独立菜单。产品「编辑 → 模型」选本体物模型与本体协议（内置驱动 + 型号点位映射）；多组件机型再到「成套清单」勾选组件并填数量，组件本身在向导里创建（选协议 → 选物模型；现场地址在设备「接入」页按实例填）。设备在「装配」页勾选实际组件并按实例绑定连接。产品详情由 PostgreSQL 元数据生成，仅保留基本信息、模型和成套清单。旧协议地址兼容进入产品与设备页。

设备套用模板后，在「编辑 → 接入 → 添加连接」按「本体 + 各组件实例」接入（`useConnectionSetup` 的 `slots` 统一表示本体与组件实例，本体 slot 为 `core`）：确认模板协议 → 填写现场参数或复用兼容连接 → 顶部保存配置 → 验证数据。已有连接仍直接编辑；向导不另设保存入口。现场端点、密码及 ClientId 不从协议示例或产品模板复制。READ 协议保存后可以试读，OBSERVE 协议提示启用采集并查看实时数据。试读不表示采集已启用。

`ComponentWizard`（新建时可新建/导入物模型，编辑时只改当前那一版）、`ComponentAssembly`、`ComponentLibraryToolbar`、`ComponentCatalogTable`、`ComponentInstances`、`LegacyComponentsNotice` 负责组件库与勾选装配（`ProtocolSelect` 是唯一协议选择控件，`ComponentCatalogTable` 是唯一勾选入口）；改造前建立的组件没有组件库 id，由 `LegacyComponentsNotice` 单独列出，不会从界面上凭空消失。`ConnectionWizard` 负责步骤展示，`useConnectionSetup` 管理草稿和请求。`AssemblyProtocolConfiguration` 随本体或组件库条目保存（`AssemblyConfiguration.protocol` 为设备/产品的本体协议），但它只表达**协议种类**（`driverId` / `protocolCode`）；寄存器地址、倍率与偏移是设备侧的 plc4x 上下文绑定，只在「接入」页按实例落 `iot_interaction_binding`。组件目录读侧仍能识别改造前的模板地址（用于迁移与审计），装配写侧在回填与落库时一律归一成空数组。试读接口 `component=` 接受空串/`core`（只读本体）或 `组件键.实例键`。

旧产品由 `LegacyProductSetup` 显式转换：归属和协议唯一的基础属性映射可以保留；高级换算、动作、事件或歧义映射计入确认框的重配数量，禁止静默猜测。转换只修改草稿，顶部保存才落库；已有设备及历史不受影响。未转换的旧产品不能继续复制现场连接。

验证入口：`bun run --cwd studio/packages/biz/iot/iot-device test`（纯逻辑：`instanceScope` / `connectionValidation` / `productTemplate` / `assemblyCopy` / `i18nKeys` / `protocolCascader`）、`node ui/scripts/iot-assembly-copy/verify.mjs`（浏览器：真实 `CopyFromDevice.vue` 与页面入口）、`node ui/scripts/iot-assembly-list/verify.mjs`（浏览器：成套清单四条增删入口、确认判据与产品页差异，14 条断言）、`node ui/scripts/iot-component-wizard/verify.mjs`（浏览器：真实 `ComponentWizard.vue`；新建第一步走完整的「选厂家 → 选协议」，并断言同族两条都在；S7 合并后该族只有一条，Modbus 用它守分组）。浏览器用例使用真实组件和隔离 API 替身；后端集成测试实际执行迁移和保存，不等于真实设备通信验收。

### 协议选择的形态

`ProtocolSelect` 是**厂家目录 → 中文协议名**两级级联，只有末级（具体协议变体）可选中，
第一级点开不写值。族表不在本包：`@zjarlin/plc4x-ts/shared` 的 `PLC_PROTOCOL_FAMILIES`
（西门子 / 三菱电机 / 欧姆龙 / 通用电气 / 松下 / 梅特勒-托利多 / 罗克韦尔 / 发那科，以及
Modbus / BACnet / DL/T 645 / CJ/T 188 等标准目录，外加未登记协议的「其他协议」）。
`authoring/protocolCascader.ts` 只把驱动目录投影成选项树并汇总搜索文本（厂家名中英两套 / 中文协议名 /
库内系列名 / 驱动 id / 传输 / 能力词与其中文译名，所以按 `s7-200smart`、`plc4x:siemens-s7-200smart`、`松下`、`订阅` 都搜得到）。
末级显示中文协议名与档位，例如「西门子 / S7 协议（S7-200 SMART / 1200 / 1500）」「松下 /
MEWTOCOL-COM 协议（TCP）」；传输与「读取 / 写入 / 订阅」能力词仍只进搜索文本、不上屏。
族与族内成员的先后都由族表决定，页面不排序：驱动目录是 `code` 字母序的，照搬会把 `ASCII`
排到 `TCP` 前面。选中值仍是 `driverId`，与旧下拉逐字一致：落库字段、`protocolCode` 派生、
`driverId` 比对都不用改。存量装配里留着当前目录没有的协议时（且目录已到），控件退化成只读
输入并注明「当前目录没有这个协议」—— 不编假节点，否则会让人以为这条连接用的是目录里的某一个。

## 从别的设备拷贝（点位表相同的情形）

组件库回答「这种表有哪些属性」，现场回答「这台表在第几号寄存器」。同一个网关下几台同型表
地址表完全一样时，手抄几十行寄存器既慢又容易抄错 —— 「组件」页与「接入」页头部各有一个
**从别的设备拷贝**入口（`components/CopyFromDevice.vue`）。

判据如下（前三条是主干，其余是「不能让保存整体回滚」的连带约束）：

- **只拷到草稿**：结果走顶部「保存配置」那条原有路径（乐观锁按本设备比、整图重建、接入页校验
  都是同一份），不另开后端端点。`expectedRevision` 仍是本设备的。
- **连接不按来源直接引用**：连接是租户级共享的节点，直接引用会把两台设备合成一条（改端点
  同时影响它们）。默认映射是「端点完全相同 → 复用」「只有一条同协议连接 → 复用并明确提示
  端点不同」「其余 → 在草稿里新建副本（`draft:copy:n`）」，表格里可逐条改。
- **撞键分两种，不静默**：组件实例键在同一组件键下唯一。
  - 目标那一台是**空实例**（产品模板套出来的清单：在、但没有任何点位/动作/事件引用，
    连接未绑或正好是映射给出的那条）→ **沿用**它的键，把来源的连接与点位填进去，
    并在摘要里写清沿用了哪几个（`reused`）。再建一份重编号的副本会得到两台「同一台表」，
    只有一台有点位。
  - 其余情况（已有点位/动作/事件，或接的线映射解析出来是另一条）→ 取最小空闲序号
    （`meter.instance1` → `instance2`），该实例的点位/动作/事件键与动作步骤、事件条件里的
    属性引用一起改前缀；本设备已有的同键绑定保留不覆盖（`duplicates`）。连接不一致时
    宁可换序号也不静默改掉现场接线。
- **模型版本不同要跳过**：沿用本设备实例时，若来源的某个属性/动作/事件在那个实例的
  物模型版本里不存在（组件后来发过新版本、设备仍指向旧版本 id），挂上去既不会在接入页
  显示、又会让保存以「属性不存在」整体回滚 —— 这类项跳过并计入 `missing`，界面逐条列出
  键名并提示「先把这个实例切到与来源相同的模型版本」。
- **保存期会拦的引用，拷贝期先拦**：动作步骤与事件条件引用的属性没能落地（模型版本缺项
  或连接缺失）时，该动作/事件一并跳过 —— 否则保存期以「动作引用的属性尚未绑定」
  「条件引用的属性不可读」回滚整次保存。跳过原因跟着那个属性走：记进 `missing` 还是
  `dropped` 决定界面给的是「切模型版本」还是「补连接」。
- **副本不悄悄变复用**：用户把映射改成「新建副本」就照办。若该端点本设备已经有了，
  只在摘要里提示 `duplicateCopies`（采集会把同一批寄存器读两遍），不改他的选择 ——
  在副本上改端点不会影响别的设备，在被复用的共享连接上改会。
- **副本连接落地即停用**：端点是**另一个现场**的事实，没人核对过。照抄来源的
  `enabled: true` 会让本设备在保存那一刻拿别人的 IP 开始轮询（同一个 PLC 被两处读）。
  表格的「落地后状态」列写「停用，核对后启用」；复用的连接不动，照实报告它原来开没开。

存量装配的旧版本体（本体模型 / 本体协议 / 私有能力 / 本体连接）与本设备已有本体同处一个
无前缀命名空间。分三档处置（`summary.core`）：

- `copied`：本设备还是空白 —— 来源整段搬，本体连接一起。来源的模型就是它的模型，绑定无须过滤。
- `merged`：本设备**已经定了自己的本体能力**（自己选的模型 / 产品模板套出来的）—— 模型 / 协议 /
  私有能力保持本设备的，来源的无前缀属性/动作/事件按 `coreIdentifiers`（由
  `context.affordances` 提供）逐条并入；本设备这份模型里没有那个键时跳过并计入 `missing`
  （挂上去既看不见、又会让保存期以「属性不存在」整体回滚）。本设备的本体连接还空着时，
  把来源那条**映射后**的连接填上，否则刚拷进来的点位没有落点、保存期报「请先为本体绑定现场连接」。
- `skipped`：本设备已有本体、但调用方没给能力清单 —— 无从判断哪些键能安放，整段跳过并明确提示。
  宁可少拷，也不造一份保存期必然回滚的配置。

判据里**不能**出现「无前缀点位」或「本体连接」：那两个是**绑定**，不是能力。把它们算进
「本设备已有本体」，会把最典型的那一对（同型号两台表、都套过产品模板、点位空着）判成
「已有本体」，来源的地址表整段丢掉 —— 而点位空着正是**要拷**的理由。
（发布到 2026-12 的版本曾经就是这么写的，`assemblyCopy.test.mjs` 的「两台同型号设备」一条钉住它。）

纯逻辑在 `components/assemblyCopy.mjs`（`defaultConnectionMapping` / `planAssemblyCopy`），
与 Vue 无关，判据由 `tests/assemblyCopy.test.mjs` 钉住（42 条）：连接映射三档、用户选副本不被
改写、来源自带同端点连接时的 `duplicateCopies`、去 id、前缀重写与两次追加不相撞、现场参数保留、
空实例沿用（含已接线但连接一致的情形）与连接不一致时换序号、**来源自己有两台同型号表时第二台
不被并进刚拷进来的那一台**、模型版本缺项跳过、悬空连接跳过、覆盖模式不删共享连接、
本体 copied / merged / skipped 三档、同型号设备照抄无前缀点位、点位草稿标识 `draft:copy:point:<n>`
（保存期要求每条点位 `id` 非空且唯一，来源的 `id` 是另一台设备的图节点号）。

## 标识：由标题/名称派生，落库只读

物模型标识（库里的 `model_key`）、属性/动作/事件标识，全部由对应的**名称/标题**派生
（中文转拼音 + camelCase：`设备模型` → `sheBeiMoXing`、`温度` → `wenDu`），不接受手输：

存量能力迁移（`LegacyCapabilitiesMigration.vue`）把本体模型 / 本体协议 / 私有能力转成一个组件时，
无前缀的点位、动作、事件整体搬到 `组件键.实例键.` 前缀下；动作步骤与事件条件里的 `propertyKey`
是**另一条**指向属性的引用，`capabilityMigration.ts` 的 `rekeyCoreBindings()` 会一并改写。
只改表项的键不改这两处，保存期会以「动作引用的属性尚未绑定」或「条件引用的属性不可读」回滚。
判据用调用方传入的 `protectedPrefixes`（已有组件实例 + 新实例前缀），所以已有实例的绑定不受影响，
迁移重复执行也不会叠出第二层前缀。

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
| `assembly/components/CopyFromDevice.vue` | `GET /iot/device/page?deviceName=`（来源设备，服务端过滤）、`GET /iot/device/assembly?id=`（**不新增端点**：复用既有装配视图读取来源） |
| `ingestion/useIngestionConfiguration.ts` | 读 `GET /iot/driver/capabilities`、`GET /iot/thing-model/page`、`GET /iot/driver-binding/page`、`GET /iot/thing-binding/page`、`GET /iot/ingestion/connection-schema`、`GET /iot/ingestion/binding-schema`、`POST /iot/ingestion/decode-preview` 与 `POST /iot/ingestion/encode-preview`（报文预览，不发送真实控制命令）；写 `/iot/driver-binding/{create,update,delete}` 与 `/iot/thing-binding/{create,update,delete}` |

- 保存时的删除顺序是**先删映射再删连接**：连接被映射引用时后端会拒删，反过来会留下悬空映射。
- 协议/驱动目录一律来自运行时 `/capabilities` 与 `/iot/driver/capabilities`，不读协议数据库字典，
  也不在包内维护第二份驱动清单。
- 设备侧控制走 `/write`、`/invoke`（在装配视图的协议侧），网络错误后保留操作请求标识，
  不自动重发为新请求。
