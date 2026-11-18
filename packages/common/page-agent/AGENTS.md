# Page Agent 使用与维护

职责：通用页面对话 UI、OpenAI 两协议 SSE 和页面能力生命周期。业务上下文、工具实现、授权与参数校验均由宿主负责，不依赖 system/biz 包，不复制旧 system-agent 的 UI。旧 Responses 模块位于 system 层且只处理 SSE 文本，不支持完整 function 执行，故此处独立实现通用流式工具协议，避免 common 反向依赖 system。

真实公共入口 `index.ts`：`PageAgent`、`providePageAgent()`、`usePageAgent(options)`、`PageAgentTool`、`PageAgentOptions`、`JSONSchema`。最小示例与配置参见 README。源码依赖由宿主提供 Vue 3 与 Deep Chat 2.5.1；不安装第二套 Vue。

宿主 layout setup 调用 providePageAgent 一次；PageAgent 为其后代，props 为 scopeKey、identityKey?、pageTitle、title?、placeholder?、context?、prompt?、locale?（zh/en）、placement?（`bottom` 默认 / `header` 内联进宿主顶栏，须排在头像左侧）、icon?（顶栏形态的图标组件，由宿主注入，本包不引图标库；不传回退 ✦）。`placement="header"` 是纯图标按钮：宽度取 `tokens.css` 的 `--top-icon-button-width`（与 `.icon-button` 同源），与壳里主题/全屏/设置同尺寸，文字只进 aria-label 与 title，顶栏不出现可见文案。identityKey 必须随用户、租户变化；scopeKey 随页面变化（identityKey 不传时回退 scopeKey）；context 不可带认证凭据。配置/密钥/消息禁止持久化。库使用 h 创建 deep-chat，不要求宿主 isCustomElement 编译规则。

页面 setup 调用 usePageAgent；id getter 必须反映当前编辑实体标识。工具参数为未知值，执行函数必须验证参数、业务权限与 AbortSignal。不得提供 eval、任意脚本执行或泄漏认证 store 的工具。工具失败返回模型可见错误；网络/协议/轮次上限错误显示到页面。

注册使用真实栈，不允许 previous 快照回退；更改 runtime.mjs 同步 runtime.d.mts。onActivated / onDeactivated / onScopeDispose 与 id watcher 不可省略。切页/目标变化时取消并清空，迟到网络结果不得再触发工具。

在仓库根目录由 182 TeamCity 执行 `node --test studio/packages/common/page-agent/frontend/*.test.mjs`；本机不安装、构建或执行测试。浏览器验收由消费宿主负责，两种协议和真实工具交互均需证据。测试入口 `frontend/runtime.test.mjs`，不伪造通过结果。
