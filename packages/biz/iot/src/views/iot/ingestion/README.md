# 协议接入字段编辑

设备连接页内的上报接入配置。`ProtocolIngestionPanel` 只编排协议上下文、连接字段、物模型映射和报文预览；协议参数来自运行时 `/iot/driver/capabilities` 及通用 Schema，不维护第二份驱动目录。

- `SchemaFields` / `SchemaInput` 按 Schema 编辑标量、嵌套对象与数组行。订阅主题和有结构的映射无需手写 JSON；缺少结构描述的自定义命令对象仍提供带错误保护的 JSON 输入。
- `schema.ts` 负责显式默认值、字段路径及嵌套校验。未声明默认值的数字保持未填写，不能当成零；旧驱动有数组样本但无 items 时，仅推导展示形状，不改变协议配置。
- `useIngestionConfiguration` 管理读取、协议切换、草稿、保存和删除。新映射继承所选连接能力，已有特殊编解码绑定保留；切换协议前确认，已有映射时先解除引用。
- `ProtocolPreview` 复用服务端预览接口，预览不发送真实控制命令；返回结果只显示在发起请求的配置上下文中。
- 连接与映射共用 `AssemblyWorkspace` 顶部保存/重新加载。错误 JSON 不覆盖已解析值，但会阻止保存并保留离开保护；重新加载确认后丢弃草稿。删除在保存时提交，先映射后连接。

当前后端仍为逐条 CRUD：统一按钮不等于原子事务。中途失败保留草稿、已创建记录 ID 和未完成删除队列，明确提示未全部保存。跨连接/映射的事务、统一修订、Component 协议持久化、产品连接退役及上传驱动退役仍按 feature 后续实施。

验证在宿主 `ui/`：

```sh
node --test scripts/ingestion-schema.test.mjs scripts/assembly-i18n.test.mjs
node scripts/ingestion-fields.e2e.mjs
```

浏览器测试挂载真实工作台、连接面板和字段组件，API 在测试边界替身中提供；覆盖单入口保存、协议字段切换、主题列表、凭据掩码、ID 精度、非法 JSON、新增连接时的草稿保护、取消及确认重载、保存失败重试、删除持久化和窄屏。它不代表真实网关或生产后端验证。可用 `IOT_FIELDS_SCREENSHOT=/绝对路径.png` 保存浏览器截图。

本轮验证：字段与装配文案单测共 10 项通过；接入组件 ESLint、定向 vue-tsc、Chromium 工作台交互回归通过；宿主完整 Vite production 构建退出码 0。浏览器覆盖 API 替身边界，本轮未部署或进行物理设备实测。
