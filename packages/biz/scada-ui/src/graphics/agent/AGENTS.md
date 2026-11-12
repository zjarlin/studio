# 维护边界

公共入口是 `CanvasAgentTools.vue`；宿主使用 `IndustrialLibrary`，不要复制对话框或 3D 编译器。阅读 [README](README.md) 了解 CAD 来源与持久化边界。

本组件只在编辑态挂载，通过 PageAgent 的注册栈提供工具；没有 provider 时注册是 no-op。所有输入先过现有图纸/工业 DSL 校验，写画布只调用 `applyDocument`（一次撤销），不能用 `resetScene`。禁止 AI 工具写事件、API 绑定、脚本或任意执行代码。

异步读取有文件代次校验；工具执行检查 AbortSignal 与画布版本；KeepAlive 停用时收起预览并取消待处理文件读取。切换文档/身份由宿主组件 key 负责。不要把原始 CAD 元数据塞入会被服务端剥离的 2D 文档。

验证：宿主 `ui` 中由 182 TeamCity 执行 `npm run build` 与 `npm run test:canvas-agent:browser`；纯导入、转换及协议测试见相邻模块。浏览器要走输入框、按钮、文件选择和真实撤销，不通过直接调用工具来冒充交互成功。
