/**
 * 手写表单白名单 —— **唯一允许出现 `<el-form>` 的地方**（第十九条门禁）。
 *
 * ## 为什么要这条门禁
 *
 * 一个「字段录入」表单，字段表早就在 `lowcode_runtime_contract` 里：标签、顺序、控件、
 * 必填、字典码都是契约的事实。每个页面再抄一遍 `el-form-item`，等于把契约复制到前端 ——
 * 契约改了（加字段、改必填、改长度）页面不会跟着变，症状是「表单项少了 / 还能提交空值」，
 * 没有任何报错。所以凡是**能被 `MetadataForm` 渲染**的表单，一律不许手写。
 *
 * ## 白名单里为什么还有东西
 *
 * 三类表单**表达不了**（不是「暂时没做」）：
 *
 * | 类别 | 判据 | 例子 |
 * | --- | --- | --- |
 * | 自定义控件 | 控件不是「一个字段一个控件」，而是复合交互 | 设备向导、Modbus 地址、SSH 隧道、规则条件/动作编辑器 |
 * | 非实体表单 | 没有对应的契约模型 | 登录、个人中心、密码重置、Axios 配置 |
 * | 搜索栏 | `:inline="true"` 的查询条件，不是录入表单 | 各列表页顶部的筛选行 |
 *
 * 每条都要写清「为什么不能用 `MetadataForm`」，否则下一个人只会看到「它在白名单里」，
 * 然后照着加第四条。**白名单只减不增**：新加的页面必须用 `MetadataForm`，除非它能
 * 被归进上表某一类，并且理由写在这份文件里。
 */

/** 表单文件（相对仓库根的 POSIX 路径）→ 为什么不能用 `MetadataForm`。 */
const CORE_WHITELIST = Object.freeze({
  // ── 非实体表单：没有契约模型 ────────────────────────────────────────────────
  'studio/packages/biz/login-ui/frontend/account/LoginForm.vue':
    '登录表单：没有契约模型，且有「记住我 / 租户切换 / 验证码」这类会话状态。',
  'studio/packages/biz/login-ui/frontend/mobile/MobileLoginForm.vue':
    '移动端登录：同上，且是单字段 + 大按钮的移动端版式。',
  'studio/packages/common/infra-ui/ui-data-view/frontend/table/src/TableSelectForm.vue':
    '表格选择器弹窗内的查询条，不是实体录入表单。',
  'studio/packages/common/components/ui-map-picker/frontend/map/Map.vue':
    '地图组件内部的容器 form，不是录入表单。',
  'studio/packages/common/infra-ui/http/frontend/AxiosConfigPanel.vue':
    'HTTP 客户端配置（baseURL / 超时 / 拦截器），不是业务实体。',
  'studio/packages/system/system-user/frontend/views/profile/PersonalCenter.vue':
    '个人中心：读的是登录用户自己的资料，走的是 profile 端点而不是实体 CRUD。',
  'studio/packages/system/system-user/frontend/views/profile/components/ResetPwd.vue':
    '修改密码：两次输入一致性与旧密码校验是页面语义，契约表达不了。',
  'studio/packages/system/system-agent/frontend/components/ai-agent-chat/ChatSettingsDialog.vue':
    'AI 会话设置：本地偏好（模型 / 温度），不落业务表。',
  'studio/packages/common/infra/runtime-crud/frontend/MetadataEditor.vue':
    '元数据编辑器：它编辑的就是 Avue option 本身，不能用 option 渲染它自己。',
  'studio/packages/system/system-llm/frontend/views/system/llm/config/index.vue':
    'LLM 供应商配置：字段集合随供应商类型变化（每家 key 不同），契约里是一张动态表。',

  // ── 自定义控件：不是「一字段一控件」 ───────────────────────────────────────
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/authoring/ComponentWizard.vue':
    '组态组件创作向导：多步、每步字段集合不同，且要实时预览。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/components/CopyFromDevice.vue':
    '从设备复制：选择源设备 + 勾选要复制的属性，是两个列表之间的映射。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/connection/ConnectionEditor.vue':
    '连接编辑器：随协议类型替换整组字段（Modbus / S7 / MQTT …），契约里是一张私有模型表。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/connection/ConnectionEndpointFields.vue':
    '连接端点字段：IP / 端口 / 串口参数这类按协议分叉的子表单。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/connection/ConnectionOptions.vue':
    '连接选项：键值对集合，不是固定字段表。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/connection/ConnectionWizard.vue':
    '连接向导：多步 + 上一步结果决定下一步字段。',
  // 不会「跟着契约变」的那一半是公式：字段是固定的（名称/键/类型/单位/精度/窗口），
  // 但核心录入是一棵可嵌套的表达式树（测点引用 + 四则 + 函数），一个字段一个控件的
  // MetadataForm 表达不了「左子表达式 / 右子表达式」这种递归结构。等低代码契约长出
  // 「树形字段」再回收这条。另外它也没有实体契约：定义存在 `iot_computed_point`，
  // 不是元数据驱动的业务实体。
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/computed/ComputedPoints.vue':
    '计算点位：核心录入是可嵌套的表达式树（递归组件 ExpressionEditor），MetadataForm 无法表达树形字段。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/connection/ProtocolParameterPanel.vue':
    '协议参数面板：字段由协议能力描述符驱动，运行期才知道有哪些。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/connection/SshTunnelPanel.vue':
    'SSH 隧道：认证方式切换（密码 / 私钥）会整组替换字段。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/control/AssemblyActions.vue':
    '组态动作编辑器：动作类型决定参数表，是树上的增删改而不是一次表单提交。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/control/AssemblyEvents.vue':
    '组态事件编辑器：同上的树形编辑。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/modbus/ProtocolAddressFields.vue':
    'Modbus 地址字段：地址方言（PDU 偏移 / 4xxxx 引用）需要专门解析与联动。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assembly/modbus/ProtocolAddressInput.vue':
    'Modbus 地址输入：同上，输入即解析。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/ingestion/ProtocolIngestionPanel.vue':
    '协议接入面板：报文预览 + 字段映射，不是字段录入。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/ingestion/ProtocolPreview.vue':
    '报文预览：只读展示解析结果。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/ingestion/SchemaFields.vue':
    '字段映射表：一对多的行编辑。',
  'studio/packages/biz/iot/iot-alert/frontend/views/iot/rule/engine/RuleActionsEditor.vue':
    '规则动作编辑器：动作列表的增删改，每条动作的字段随类型变化。',
  'studio/packages/biz/iot/iot-alert/frontend/views/iot/rule/engine/RuleConditionEditor.vue':
    '规则条件编辑器：条件树的递归编辑。',
  'studio/packages/biz/iot/iot-alert/frontend/views/iot/rule/engine/RuleEngineForm.vue':
    '规则引擎主表单：条件树 + 动作树 + 调度，三个子编辑器组合。',
  'studio/packages/biz/iot/iot-alert/frontend/views/iot/rule/engine/TemplateField.vue':
    '规则模板字段：插入模板变量的内联控件。',
  'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/config/AlertReceiveTypes.vue':
    '接收方式：勾选渠道后按渠道展开各自的配置块。',
  'studio/packages/system/system-file/frontend/views/infra/file-config/FileConfigForm.vue':
    '文件存储配置：按存储类型（本地 / S3 / OSS …）整组替换字段。',
})

/**
 * 搜索栏（`:inline="true"` 的 `<el-form>`）不在此表登记：它们不是录入表单，
 * 判据由门禁自己识别（见 `checkManualForms()` 的 `inline` 分支）。
 */

/**
 * **待迁移**：契约已经就绪（`formVisible` 有值），只是页面还没换。
 *
 * 与 {@link MANUAL_FORM_WHITELIST} 分开，是因为两者的「下一步」完全不同：
 * 永久白名单里的是**不该**换，这里的是**还没**换。混在一起会让「还有多少活」
 * 从这份文件里消失。门禁对两者都放行，但输出会单列待迁移数量 —— 它只会减少。
 */
export const PENDING_MIGRATION = Object.freeze({
    })

/**
 * 非实体表单 / 关联写操作（第一次跑门禁时抓出来的）。
 *
 * 与上面的 `CORE_WHITELIST` 同类，分开只是为了把「本次门禁首次运行发现」的
 * 上下文留住；稳定之后可以并回去。
 */
const ASSOCIATION_FORMS = Object.freeze({
  'studio/packages/common/infra/runtime-crud/frontend/RuntimeCrud.vue':
    '运行时资源页的「测试发送」小表单（收件人 + 内容），是资源页自己的调试面板，不是实体录入。',
  'studio/packages/common/infra/runtime-crud/frontend/views/registration/index.vue':
    '运行时资源登记表单：它写的是 `runtime_resource.definition`（Avue option 原文），' +
    '不是业务实体 —— 用 `MetadataForm` 渲染它等于让 option 描述它自己。',
  'studio/packages/system/system-area/frontend/views/system/area/AreaForm.vue':
    'IP 归属地查询工具：输入一个 IP、只读展示结果，不落任何业务表（`/system/area` 的 `enabledOperations` 为空）。',
  'studio/packages/system/system-message/frontend/views/system/notify/template/NotifyTemplateSendForm.vue':
    '发送站内信：单收件人 + 模板参数，是「发一次消息」的动作，不是实体 CRUD。',
  'studio/packages/system/system-sms/frontend/views/system/sms/template/SmsTemplateSendForm.vue':
    '发送短信：单手机号 + 模板参数，同上。',
  'studio/packages/system/system-user/frontend/views/system/role/RoleAssignMenuForm.vue':
    '分配角色菜单：菜单树的勾选结果直接写 `role_menu_mapping`，没有「字段表」可言。',
  'studio/packages/system/system-user/frontend/views/system/role/RoleDataPermissionForm.vue':
    '分配数据权限：数据范围枚举 + 部门树的组合，是关联写操作。',
  'studio/packages/system/system-user/frontend/views/system/user/UserAssignRoleForm.vue':
    '分配用户角色：角色多选的关联写操作，没有实体字段。',
  'studio/packages/biz/iot/iot-alert/frontend/views/iot/alert/config/AlertConfigForm.vue':
    '告警配置：`receiveTypes` 勾选的渠道会决定提交时保留哪几个模板编码（不勾就丢键），' +
    '`pushRecipients` / `pushRecipientIds` 是同一关系的两种形状，另有「规则远程搜索 + 历史规则回退到旧场景联动表」。' +
    '这些是提交语义与跨接口编排，不是字段表；字段仍按契约渲染（contract 已补 `sceneRuleIds` / `pushRecipientIds`）。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assets/product/ProductForm.vue':
    '产品表单是**内嵌工作区版式**（`el-descriptions` + 左侧图片 + 顶部动作条 + 只读/可编辑双态），' +
    '且 `productKey` 由名称派生并只读。版式与派生规则都不在契约里；字段表已由契约提供。',
  'studio/packages/biz/iot/iot-device/frontend/views/iot/assets/device/DeviceForm.vue':
    '设备表单同上：内嵌工作区版式 + `deviceKey` 由名称派生只读 + 图片上传 + 地图坐标。',
})

/**
 * 门禁实际查的表 = 上面两组 + 待迁移。
 *
 * 三组分开是为了让「还有多少活」可见：`PENDING_MIGRATION` 只会减少，
 * 另外两组是**不该**换的。门禁对三者都放行，但输出里分别报数量。
 */
export const MANUAL_FORM_WHITELIST = Object.freeze({
  ...CORE_WHITELIST,
  ...ASSOCIATION_FORMS,
  ...PENDING_MIGRATION,
})
