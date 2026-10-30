# 产品与设备工作台

通过 `register.ts` 注册 `iot.assembly.*`，由元数据生成详情页加载。`useAssembly.ts` 管理共享草稿和修订；模型、装配、连接、点位、动作、事件、实时数据和采集历史分别由单一职责面板维护；设备模拟不在应用内，统一使用独立部署的 ProtoForge。所有根对象 ID 用字符串传输。

菜单实际入口为 `generated/IotDevice` 和 `generated/IotProduct`；不可手改生成页。新面板复用 `/iot/{device|product}/assembly` 聚合接口，协议与驱动来自 `/capabilities`，不使用协议数据库字典。

设备详情默认进入实时采集页，列表只展示常用识别字段与产品归属；列可见性、筛选顺序和默认页签由 PG 元数据维护。实时页显示连接状态、点位标题/单位、采集质量与本地时间，可暂停自动刷新或手动读取。刷新失败保留最后成功数据并显示错误、暂停轮询；离开页面后不再调度刷新。只读设备不展示空的写入控制区，操作请求标识继续按原规则复用。

Modbus RTU/ASCII 串口连接在连接面板直接编辑串口、波特率、数据位、停止位、校验位和从站地址。连接地址是唯一配置源，表单即时读写其串口参数并保留其他选项；RTU over TCP 不显示串口表单。

连接参数按实际驱动元数据与当前传输方式编辑。点位的地址设置按连接协议区分 Modbus、S7、OPC UA 与 MQTT；连接与标签的上下文分别维护，读写地址继续是唯一持久化字段，不引入重复配置状态。MQTT 地址使用具体主题与可选 RFC 6901 JSON Pointer。复杂地址保留原始模式。规范依据和验证边界见仓库 `docs/iot-refactor/plc4x-address-editor.md`。

“连接”和“点位”分别承载接入配置与物模型地址映射：PLC4X/MQTT 的点位采集继续使用连接地址与读写地址；通用 JSON、MQTT、HTTP 及四信/讯饶等专有驱动使用 `iot_driver_binding` 和 `iot_thing_binding` 配置连接及物模型映射。连接页负责传输、驱动和连接参数；点位页负责属性地址、读写方向、标定和映射关系。连接草稿保存时会先落库，再把真实连接 ID 回填给物模型映射。

标准物模型用主工作区渲染与编辑：`AssemblyModels.vue` 的编辑状态直接占据页内主要空间，紧凑元数据栏承载模型键，AG Grid（`ag-grid-vue3`，quartz 主题）占据主要编辑区域，另提供 JSON 源码视图。表格按属性、动作、事件分行编辑平台实际消费的字段（类型、单位、只读/只写、枚举、默认值、范围、动作输入/输出、事件数据）。`thingModelDocument.ts` 负责 Thing Model 文档与表格行的双向映射，未建模字段保留在 extra 中无损回写，发布前用 `validateThingModelRows` 做本地校验；纯逻辑由 `scripts/thing-model-document.test.mjs` 覆盖。

AG Grid 集成注意：网格直接改写传入的原始行对象，`发布预览` 等派生展示必须在 `commit()` 里显式刷新，不能依赖 computed；`rowData` 按引用比较，增删与上移/下移必须整体替换数组；替换 `rowData` 会清空选中，需在 `@row-data-updated` 时按行对象恢复选择；不要设置 `getRowId`（配合 `resetRowDataOnUpdate` 会清空选中，单独使用则重排不生效）。



设备控制使用 `/write`、`/invoke`。网络错误后保留操作请求标识，禁止自动重发为新请求。模型按 WoT TM 导入、发布新版本和导出。

产品/设备的子页结构由低代码元数据生成，分别注册 `iot.assembly.models`、`components`、`connections`、`points`、`actions`、`events`、`observations`、`history`。`AssemblyWorkspace` 按注册时传入的 section 展示对应面板；离开未保存配置时提示。设备采集历史由元数据注册 `iot.assembly.history` 面板，仍使用 `/history-page` 服务端分页。`AssemblySamples` 统一实时与历史的模型标题、单位、质量和本地时间，找不到当前模型的旧属性保留原标识。历史默认最近 24 小时；同一轮翻页固定时间上界，刷新重置到最新第一页。请求失败保留已有数据和页码，旧请求与离开后的响应不覆盖当前视图。模型页只负责模型版本与发布；装配页只负责组件实例；连接页只负责协议连接；点位页只负责属性地址；动作页只负责服务调用；事件页只负责事件配置与触发。
