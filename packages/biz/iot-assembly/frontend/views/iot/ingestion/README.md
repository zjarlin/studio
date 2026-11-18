# 协议接入字段编辑

设备连接页内的上报接入配置。`ProtocolIngestionPanel` 只编排协议上下文、连接字段、物模型映射和报文预览；协议参数来自运行时 `/iot/driver/capabilities` 及通用 Schema，不维护第二份驱动目录。

## 单一 Schema 来源

- 字段标题、说明、分组、选项和样例都由后端 Schema 提供：`DriverCapabilityDescriptor.configSchema / bindingSchema` 与各驱动的 `src/main/resources/*-schema.json`；通用映射由 `ThingModelIngestionRuntime` 的 `CONNECTION_SCHEMA / BINDING_SCHEMA` 提供。前端不再维护第二份字段名字典。
- Schema 扩展键：`x-group`（`connection` / `decode` / `mapping` / `advanced` / `command`）、`x-transports`（仅列出的传输方式显示）、`x-editor`（`path-picker` / `range-map`）、`x-path-base`（路径下拉相对样例的哪一层，缺省为根）、`x-mapping-modes`（Schema 根部声明该能力支持的映射模式，缺省 `["single"]`）、`x-mode`（字段仅在这些映射模式出现）、`x-hidden`（程序生成、界面不展示）、`x-sample` / `x-sample-config` / `x-sample-encoding`。
- `schemaForContext` 按能力、传输方式与映射模式裁剪 Schema，渲染与校验使用同一份结果；没有 ENCODE 能力时命令字段整体隐藏，也不会因必填项阻断保存。

## 表单组织

- `SchemaFields` 按 `x-group` 分成「连接参数 / 上报解析 / 字段映射规则 / 高级（编号规则） / 命令下发（高级）」，高级与命令组折叠。递归组件只负责当前分组的字段，并向上汇总校验与草稿状态。
- `schema.ts` 负责显式默认值、字段路径及嵌套校验。未声明默认值的数字保持未填写，不能当成零；旧驱动有数组样本但无 items 时，仅推导展示形状，不改变协议配置。
- `SamplePathPicker` 从 `x-sample` 生成可点选的 JSON 路径，用于通用映射的路径字段。`recordsPath` / `timestampPath` 相对报文根；`sourcePath` / `valuePath` 由 `x-path-base: records.0` 相对样例的第一条记录生成，避免把 `records.0.source` 这类根路径写进运行时配置。`RangeMappingEditor` 只在批量模式出现，把 `mappings[]` 画成编号区间表与数轴，标出重叠、空洞和非法区间。
- `ProtocolPreview` 的「填充样例报文」使用同一份样例；请求中的 `config` / `context` 与运行时 `selectDecodeConfiguration` 同构：专有能力用连接配置 + 点位上下文，通用映射只用点位配置。预览不发送真实控制命令。

## 映射与协议切换

- 模式存在配置的 `mappingMode`（缺省 `single`），可用范围由 bindingSchema 的 `x-mapping-modes` 决定。后端 `DriverConfigValidator` 按同一份 Schema 裁剪必填，前端隐藏的字段不会阻断保存。
  - **单属性 `single`**：一张卡片对应一个物模型属性。「选择属性」作为精确标识写入合成后的 `mappings[].identifier`；通用映射只填来源编号、取值路径，编号区间/前缀/位数不出现。后端 `JsonTelemetryMapper` 优先读 `identifier`，旧配置无该字段时仍走前缀+补零逻辑。专有能力则按 `thingIdentifier` 过滤事件。
  - **批量编号 `batch`**：仅通用映射支持。保留「一包多设备」能力，隐藏属性下拉，显示 `mappings[]` 区间编辑器。
  - **按设备 `device`**：自描述网关（讯饶 / 四信 / S7）支持。只按 `sourceNodeKey` 放行该子设备的全部属性，不绑定单个属性，属性标识直接取报文自带的值。
  - **整包透传 `passthrough`**：自描述网关支持。`sourceNodeKey` 与 `thingIdentifier` 都清空，不做精确过滤，只由物模型白名单决定哪些属性入库；一条映射卡覆盖整包多设备多属性。
- 载入旧配置时通用映射从 `mappings[0]` 反推单属性字段；模式切换会清理当前模式不使用的过滤字段，避免残留标识继续拦截事件。
- 轮询型协议（Modbus TCP / S7 现场连接）的 `DriverCapabilityDescriptor.pushIngestion = false`，不出现在上报接入下拉；存量绑定仍可解码，下拉里以只读项回显，避免同一台 PLC 在「现场连接 + 点位地址」和此处重复配置。
- 连接与点位都声明的字段可开启「继承连接参数」：点位不再重复填写，运行时由驱动回退到连接上的同名参数；相关必填项同时从点位校验中移除。
- 单属性模式提供「载入样例映射」，用 `x-sample-config` 快速填入一组可预览的示例字段。
- 切换协议时连接参数按新 Schema 与默认配置重置；已有映射保留并按新能力重新绑定，清除新 Schema 不认识的字段，保留物模型标识与来源设备键，并提示用户核对。

## 上报落库归属

`InboundThingModelIngestionService.persist` 按事件的 `sourceNodeKey` 查 `iot_device`（device_key 或数字 id），命中则把遥测的 `device_id` / `tenant_id` 写到该子设备，未命中才回退到映射卡所属 owner 并告警。同一批事件按来源键缓存解析结果；`binding_id` 仍是连接绑定 id，保持连接维度不变。物模型白名单仍按映射卡 owner 取（旧 `thing_model_id > 0` 用它指向的模型，否则用 owner 的 WoT 属性）。

连接与映射共用 `AssemblyWorkspace` 顶部保存/重新加载。错误 JSON 不覆盖已解析值，但会阻止保存并保留离开保护；重新加载确认后丢弃草稿。删除在保存时提交，先映射后连接。当前后端仍为逐条 CRUD：统一按钮不等于原子事务，中途失败保留草稿、已创建记录 ID 和未完成删除队列，明确提示未全部保存。

## 验证

本机只做代码编辑与只读静态核对：JSON / 内置 Schema 解析、`node docs/tools/check-feature-docs.mjs`、`node studio/scripts/feature-package-check/cli.mjs`。构建、应用测试与浏览器验收在 182 隔离目录执行；本轮未部署、未做物理设备实测。
