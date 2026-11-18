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

设备详情默认进入实时采集页，列表只展示常用识别字段与产品归属；列可见性、筛选顺序和默认页签由 PG 元数据维护。实时页显示连接状态、点位标题/单位、采集质量与本地时间，可暂停自动刷新或手动读取。刷新失败保留最后成功数据并显示错误、暂停轮询；离开页面后不再调度刷新。只读设备不展示空的写入控制区，操作请求标识继续按原规则复用。

Modbus RTU/ASCII 串口连接在接入页当前实例的连接卡里直接编辑串口、波特率、数据位、停止位、校验位和从站地址。连接地址是唯一配置源，表单即时读写其串口参数并保留其他选项；RTU over TCP 不显示串口表单。

连接参数按实际驱动元数据与当前传输方式编辑，点位地址紧挨在同一个实例的连接下方。点位的地址设置按连接协议区分 Modbus、S7、OPC UA 与 MQTT；连接与标签的上下文分别维护，读写地址继续是唯一持久化字段，不引入重复配置状态。MQTT 地址使用具体主题与可选 RFC 6901 JSON Pointer。复杂地址保留原始模式。规范依据和验证边界见仓库 `docs/iot-refactor/plc4x-address-editor.md`。

“接入”是连接与点位的唯一页签，按「本体 + 各组件实例」分组：每个实例一行，行内既有该实例的连接卡，也有该实例点位表（属性地址、读写方向、标定和映射关系）。连接与点位本是一体（点位每行都要落到一条连接），所以不按工序拆成两个页签；组件从 1 个增加到 10 个只是多一行实例，不会多一个页签。PLC4X/MQTT 的点位采集继续使用连接地址与读写地址；通用 JSON、MQTT、HTTP 及四信/讯饶等专有驱动使用 `iot_driver_binding` 和 `iot_thing_binding` 配置连接及物模型映射。连接草稿保存时会先落库，再把真实连接 ID 回填给物模型映射。

标准物模型用主工作区渲染与管理。模型库默认只列每个模型键的最新版本，可按需显示旧版本，支持按名称或标识搜索；每行常驻“编辑 / 删除”，并显示被产品、设备或组件引用的次数。行首单选按钮是唯一的选用入口：点选未选中的行即选用，再次点击已选用的行即解除选用。最后一条未引用版本删除后归档，不物理清除版本历史，后续发布仍分配递增版本号；后端与装配保存共用锁，并在删除时再次检查引用，已引用版本必须先从产品、设备或组件解除引用并保存。当前装配草稿仍在选用的版本不会被清理。

## 组件 / 成套清单 / 装配（三元语义）

- **组件 = 一种协议 + 一个物模型**（如「Modbus 电表」「Modbus 三色灯」）。组件属于租户组件库（`/iot/component`），不绑定现场连接、不挂在某个产品下，可被任意产品与设备复用。维护入口在产品栏上方的「组件库」图标（`ComponentLibraryDrawer`），产品和设备只勾选，不再提供第二份新建/编辑入口。
- **产品物模型 = 组件物模型并集**：产品不保存第二份字段，`GET /iot/{product|device}/assembly/effective-model` 按本体 + 各组件实例前缀导出，例如钢化炉的三色灯心跳是 `light.instance1.heartbeat`；`EffectiveModelPanel` 只预览与导出。
- **成套清单（BOM）= 产品（机型）** 由哪些组件构成，各几个：钢化炉、均质炉、高压釜都可以是「本体 + 三色灯×1 + 电表×N」。产品只描述「这种型号」，不含现场地址与凭据。
- **装配 = 设备** 实际装了哪几个组件、每个接哪条连接。装配是实例化概念，只放设备。

创建组件是三步向导（选协议 → 物模型 → 填模板点位）：物模型这一步默认「新建 / 导入」，可直接定义或导入 `.json` / `.tm.json`，也可切到「选择已有」复用租户模型库版本；点「下一步」时先把草稿发布为模型版本（同内容不重复发布），再填模板点位。物模型库与向导共用 `ThingModelDraft` 的表格/JSON 编辑和导入导出。服务端派生出组件标识（`协议-物模型` 小写化）与标题，用户不需要起名，也没有单独填标题的输入框。

装配交互就是**在组件库表格里打钩**：勾上即装 1 台，数量列改成几就是几台，数量归零等同于取消勾选。产品页是「成套清单」，设备页是「装配」；设备另外用 `ComponentInstances` 只读列出实例与绑定结果（绑定与点位地址都在「接入」页，那里不设第二份实例表），并可用上方「机型与成套清单」把某机型的清单整份套过来。实例键在同一组件键下自动取最小空闲序号（`instance1`、`instance2`），完整点位键仍是 `组件键.实例键.属性键`；增减数量保留前 N 个实例的标识与历史。前端只负责实例序号分配（`componentKeys.mjs`），单测为 `componentKeys.test.mjs`。

单体资产（没有子设备）不需要组件：本体协议与点位直接写在「模型」页的「本体协议」，点位键不带前缀。

`AssemblyModels.vue` 只负责检索、选用、删除和发布编排，`ModelLibraryTable.vue` 负责列表，`ModelDocumentEditor.vue` 负责编辑状态。

编辑状态直接占据页内主要空间，紧凑元数据栏承载模型键，AG Grid（`ag-grid-vue3`，quartz 主题）占据主要编辑区域，另提供 JSON 源码视图。表格按属性、动作、事件分行编辑平台实际消费的字段（类型、单位、只读/只写、枚举、默认值、范围、动作输入/输出、事件数据）。`thingModelDocument.ts` 负责 Thing Model 文档与表格行的双向映射，未建模字段保留在 extra 中无损回写，发布前用 `validateThingModelRows` 做本地校验；纯逻辑由 `scripts/thing-model-document.test.mjs` 覆盖。

AG Grid 高度注意：`.ag-root-wrapper` 自带 `height:100%`，宿主 `.thing-model-grid` 必须是**可解析的确定高度**。
在「弹窗 → 页签 → 网格」的嵌套 flex 里，若宿主高度只由 flex 分配，百分比会退化为 auto，wrapper 塌缩到 2px（只剩边框），
表现为「属性 (8) 计数正常但表格空白」。因此 `ThingModelGrid` 把宿主做成 flex 纵向容器、wrapper 用 `flex:1 1 auto;height:auto` 撑开，
并保留 320px 最小可用高度；页签内容区空间不足时滚动（`overflow:auto`），不再裁掉表格。回归用例：`node ui/scripts/thing-model-grid.e2e.mjs`。

AG Grid 集成注意：网格直接改写传入的原始行对象，`发布预览` 等派生展示必须在 `commit()` 里显式刷新，不能依赖 computed；`rowData` 按引用比较，增删与上移/下移必须整体替换数组；替换 `rowData` 会清空选中，需在 `@row-data-updated` 时按行对象恢复选择；不要设置 `getRowId`（配合 `resetRowDataOnUpdate` 会清空选中，单独使用则重排不生效）。



设备控制使用 `/write`、`/invoke`。网络错误后保留操作请求标识，禁止自动重发为新请求。模型按 WoT TM 导入、发布新版本和导出。

产品/设备的子页结构由低代码元数据生成，分别注册 `iot.assembly.models`、`components`、`access`、`actions`、`events`、`observations`、`history`。`AssemblyWorkspace` 按注册时传入的 section 展示对应面板；离开未保存配置时提示。设备采集历史由元数据注册 `iot.assembly.history` 面板，仍使用 `/history-page` 服务端分页。`AssemblySamples` 统一实时与历史的模型标题、单位、质量和本地时间，找不到当前模型的旧属性保留原标识。历史默认最近 24 小时；同一轮翻页固定时间上界，刷新重置到最新第一页。请求失败保留已有数据和页码，旧请求与离开后的响应不覆盖当前视图。模型页负责模型版本与发布，并承载本体协议模板（`CoreProtocolPanel`）；「成套清单 / 装配」页只负责勾选组件与实例数量；「接入」页（`AssemblyAccess` + `useAccessInstances`）按实例承载现场连接与属性地址：左列是本体与组件实例导航，右侧是当前实例的连接卡与点位表，未绑定连接的实例只有一个「绑定已有连接」下拉；对不上任何实例的遗留点位由 `AccessOrphanPoints` 折叠收纳；动作页只负责服务调用；事件页只负责事件配置与触发。

## 为什么不是一工序一页签

设备的每个子页签都必须对应用户脑子里的一件事，而不是实现里的一道工序。原先「连接」和「点位」分成两个页签，等于把「把这个实例接进来」拆成两半：点位每行都要落到某条连接，来回跳页签才能确认自己配的是同一台表。现在两者合成「接入」，用**实例**做分组轴：

- 分组轴是「本体 + 各组件实例」，不是「配置步骤」。组件从 1 个到 10 个，页签数不变，只多一行实例；每个实例内部的连接卡与点位表紧挨着，天然回答「这条连接接的是哪几个点」。
- 页签按**对象**命名（模型 / 装配 / 接入 / 动作 / 事件 / 实时数据 / 采集历史），不按动作命名（填连接 / 填点位）。新增能力先问「它属于哪个对象的哪个面」，答不上来就不该新开页签。
- 同一个动作只有一个可见入口：「添加连接」只在接入页头部；实例未绑定时只有一个「绑定已有连接」下拉，不再给行内、右键、「⋯」各来一份。
- 实例归属由点位键前缀决定（`instanceScope.mjs`：本体要排除所有组件前缀，`组件键.实例键.属性键` 归该实例），导航与过滤共用同一份纯函数，避免「列表里有一个实例、点位却挂到别处」。

再往下若还要收敛，方向是「模型 + 组件 → 装配」「动作 + 事件 → 控制」，把实时数据与采集历史移出配置工作台；不新增页签来承载同一对象的另一道工序。


## Modbus 配置顺序

设备「编辑 → 接入」默认落在第一个已接线的实例，直接填写 IP / 主机名、端口、从站地址、采集周期和超时。`ConnectionEditor` 负责单个连接，`ModbusTcpParameters` 只编辑 TCP 端点；连接 URI 仍是唯一持久化来源。高级参数保留重试、响应字节数规避及 SSH 隧道；上报接入折叠在后面，与轮询连接共用工作台唯一的保存入口。

当前实例的全 Modbus 连接场景下，点位表使用 `ModbusMappingTable`：物模型字段逐行落在该实例已绑定的连接上，直接编辑寄存器区、地址、协议类型、读写方向、数量及备注，实例视图隐藏连接列。`ModbusAddressColumns` 承载协议列，`useModbusMapping` 管理可校验草稿（已绑连接但尚无映射的新点位不要求先填地址，后端 `assemblyProtocols` 会按协议模板补齐；只有已有映射被清空才报错）；`PropertyConversionColumns` 与其他协议编辑器共享工程换算、历史精度和字典字段。混合或其他协议仍使用 `GenericPoints`，地址输入直接建立或删除映射，不再要求先选连接。

地址口径可切换 PDU 0 基、1 基编号、传统引用号。切换只重绘显示，不修改持久化的地址；传统引用号不推测厂商的六位扩展。严格校验驱动只允许单点 BOOL / INT / UINT 读取，从站地址只在连接中配置；不展示可写能力，不生成该驱动不支持的数组、浮点和点级字节序。复杂或独立读写地址保留原编辑器，已有自定义参数不会被表格编辑覆盖。

验证（仓库根）：`node --test ui/scripts/protocol-address.test.mjs ui/scripts/connection-parameters.test.mjs ui/scripts/modbus-mapping.test.mjs ui/scripts/assembly-i18n.test.mjs`、`node ui/scripts/modbus-configuration.e2e.mjs`、`node ui/scripts/ingestion-fields.e2e.mjs`。浏览器测试使用隔离接口数据，覆盖保存重载、参数保留、地址口径切换和清空后恢复原地址；真实设备试读需要单独通过宿主 API 验证，不能用浏览器样本冒充现场结果。


## 协议配置入口

协议目录不再作为独立菜单。产品「编辑 → 模型」选本体物模型与本体协议（内置驱动 + 型号点位映射）；多组件机型再到「成套清单」勾选组件并填数量，组件本身在向导里创建（选协议 → 选物模型 → 型号点位）。设备在「装配」页勾选实际组件并按实例绑定连接。产品详情由 PostgreSQL 元数据生成，仅保留基本信息、模型和成套清单。旧协议地址兼容进入产品与设备页。

设备套用模板后，在「编辑 → 接入 → 添加连接」按「本体 + 各组件实例」接入（`useConnectionSetup` 的 `slots` 统一表示本体与组件实例，本体 slot 为 `core`）：确认模板协议 → 填写现场参数或复用兼容连接 → 顶部保存配置 → 验证数据。已有连接仍直接编辑；向导不另设保存入口。现场端点、密码及 ClientId 不从协议示例或产品模板复制。READ 协议保存后可以试读，OBSERVE 协议提示启用采集并查看实时数据。试读不表示采集已启用。

`ComponentWizard`（新建组件时可新建/导入物模型）、`ComponentAssembly`、`ComponentLibraryToolbar`、`ComponentCatalogTable`、`ComponentInstances`、`LegacyComponentsNotice`、`ComponentPointTemplate` 负责组件库与勾选装配（`ProtocolSelect` 是唯一协议选择控件，`ComponentCatalogTable` 是唯一勾选入口）；改造前建立的组件没有组件库 id，由 `LegacyComponentsNotice` 单独列出，不会从界面上凭空消失。`ConnectionWizard` 负责步骤展示，`useConnectionSetup` 管理草稿和请求。`AssemblyProtocolConfiguration` 随本体或组件库条目保存（`AssemblyConfiguration.protocol` 为设备/产品的本体协议），设备绑定后将模板属性实例化到唯一运行时点位列表，重复保存保留设备覆盖与点位身份。试读接口 `component=` 接受空串/`core`（只读本体）或 `组件键.实例键`。

旧产品由 `LegacyProductSetup` 显式转换：归属和协议唯一的基础属性映射可以保留；高级换算、动作、事件或歧义映射计入确认框的重配数量，禁止静默猜测。转换只修改草稿，顶部保存才落库；已有设备及历史不受影响。未转换的旧产品不能继续复制现场连接。

验证入口：`node ui/scripts/access-instances.e2e.mjs`、`node ui/scripts/protocol-setup.e2e.mjs`、`node --test ui/scripts/connection-endpoint.test.mjs ui/scripts/product-template.test.mjs`、`node --test packages/biz/iot-assembly/frontend/views/iot/assembly/access/instanceScope.test.mjs packages/biz/iot-assembly/frontend/views/iot/assembly/connection/connectionValidation.test.mjs`、`./studio/kotlin test -m iot-assembly`。浏览器用例使用真实组件和隔离 API 替身；后端集成测试实际执行迁移和保存，不等于真实设备通信验收。
