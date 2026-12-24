# Page Agent 使用与维护

职责：通用页面对话 UI、服务端 OpenAI 兼容会话 SSE 和页面能力生命周期。业务上下文、工具实现、授权与参数校验均由消费方负责。

**归属**：本组件原先是 `common/components/page-agent`（包名 `@zjarlin/page-agent`），现已并入本包。它是平台内置的 AI 能力，本来就该在 `system`；当初放进 `common` 只是为了避免 `common → system` 的反向依赖。搬到 system 后这份别扭消失：壳（`common` 的 `@zjarlin/layout`）只声明顶栏槽位抽象类 `LayoutHeaderAgentContribution`，由本包 `./layout-plugin` 往里 `contribute()`，**壳绝不 import 本包**。

**与同包 `ai-agent-chat` 的关系**：两个组件、各自消息协议与状态，**没有融合** —— 合并只是搬家，融合是行为改动，必须单独评估。改一边不要顺手改另一边。

设置只走 `/agent/settings` 运行时加密存储，Base URL/API Key 必填；禁止显示 Pi/协议选项，禁止代码默认或 `PI_*` .env/配置中心副本。

真实公共入口 `index.ts`：`PageAgent`、`providePageAgent()`、`usePageAgent(options)`、`PageAgentTool`、`PageAgentOptions`、`JSONSchema`。最小示例与配置参见 README。源码依赖 Vue 3 与 Deep Chat 2.5.1；不安装第二套 Vue。

**注册表走容器，不走「祖先 provider」**：`PAGE_AGENT_REGISTRY`（`Symbol.for('zjarlin.page-agent.registry')`）由 `./layout-plugin` 的 `ctx.di.bindInstance` 绑进唯一容器，`usePageAgent` / `injectPageAgent` 用可选取法读。所以页面深处的 `usePageAgent` 也能注册工具，不再要求祖先恰好是壳组件。`providePageAgent(existing)` 可把 Cordis 服务已经创建的同一个注册表绑进 Vue 作用域；无 Cordis 的夹具可无参调用自建。**不要**在宿主里无参另建再与 `std:page-agent` 分离 —— 两个注册表会让顶层页面注册的工具在面板里看不见。`injectPageAgent()` 做兜底：容器里没有时返回空注册表，面板退化成「能聊但没有页面工具」，绝不抛错白屏。

props 为 scopeKey、identityKey?、pageTitle、title?、placeholder?、context?、prompt?、locale?、placement?（`bottom` 默认 / `header` 顶栏纯图标按钮，宽高与壳 `.icon-button` 同源，细节见 README）、panelPosition?、icon?。identityKey 必须随用户/租户变化，scopeKey 随页面变化（identityKey 缺省回退 scopeKey）；context 不可带认证凭据；配置/密钥/消息禁止持久化。库用 h 创建 deep-chat，不要求宿主 isCustomElement 编译规则。

面板视觉参考 OpenSky 的紧凑指令条：上方只在有会话时展示 deep-chat 历史与流式气泡，下方是可见的 `.page-agent-command-input`、设置/停止/语音/发送按钮和模型状态行。
回车与主色发送按钮（`type="submit"` 走 `@submit.prevent="submitDraft()"`）等价，空输入且无附件时置灰。回复中发送入队并按序续发；`Ctrl/⌘+Enter`/闪电按钮打断并立即发送，队列项可打断/移除；细则见 README。deep-chat `requestInProgress` 会丢弃 `submitUserMessage`，派发须等上一轮 `onClose` 后下一 tick；队列只走 `submitUserMessage({ text })`，不得另写请求状态。思考/工具过程在输入条上方按行折叠（不进 `Chat` 渲染），运行中旋转/计时/摘要持续变化；SSE 事件 `thinking`/`tool_started`/`tool_finished`，`tool_call` 仍只做浏览器回传。视觉参考本身不代表具备系统能力；桌面截屏与鼠标键盘控制只由下述桌面壳桥提供。

桌面实时操控只在预加载了 `window.stdDesktopControl` 的桌面 Electron 壳中出现。系统截屏、输入驱动、动作校验与取消必须复用 `@zjarlin/opensky` 包内的 OpenSky MIT 运行期，不在浏览器、本组件或桌面安装器里另写 OS 控制逻辑。UI 默认关闭 AI 操控与自动确认，开启会话必须显式同意；`effect` 非 `none` 的动作每次都必须由用户确认。截图只存在内存，通过 `__pageAgentContent` 信封送回 Pi 工具链，必须经后端校验内容块和 Base64 后才进入模型。虚拟鼠标必须由桥接层的真实动作事件驱动，不能伪造；关面板、切页、切身份、窗口销毁或卸载时都要停止会话并取消当前批次。

Browser Use 同样只在桌面壳预加载 `window.stdBrowserControl` 后出现，使用独立隔离浏览器窗口和 `@zjarlin/opensky` 的 CDP 控制器。`browser_observe` 返回截图与临时 DOM ref，`browser_act` 一次只执行一个白名单动作且必须复用最近观察的 ref，只允许 http/https 地址；禁止把任意脚本、系统鼠标或第二套正则匹配逻辑塞进页面层。预览虚拟鼠标只显示真实元素/点击坐标，不移动系统鼠标。浏览器动作默认逐次确认、AI 与自动确认默认关闭，`effect` 非 `none` 仍必须确认；会话关闭、切页、切身份、窗口销毁或卸载都要停止并取消当前操作。

页面 setup 调用 usePageAgent；id getter 必须反映当前编辑实体标识。工具参数为未知值，执行函数必须验证参数、业务权限与 AbortSignal。不得提供 eval、任意脚本执行或泄漏认证 store 的工具。工具失败返回模型可见错误；网络/协议/轮次上限错误显示到页面。

注册使用真实栈，不允许 previous 快照回退；更改 runtime.mjs 同步 runtime.d.mts。onActivated / onDeactivated / onScopeDispose 与 id watcher 不可省略。切页/目标变化时取消并清空，迟到网络结果不得再触发工具。

附件：`attachments.ts` 处理选择/粘贴/拖放与单帧截图；细节见 README。禁止内联任意二进制，丢弃取消/切页后的迟到结果；失败保留待发附件。

语音输入：内部模块 `voice.ts` 封装 Web Speech API，**不从 `index.ts` 导出**；不启用 deep-chat 内置 `speechToText`。语音工具条在 `Chat` 之外（不读进渲染函数），识别完成后用 `submitUserMessage({ text })` 复用发送链。能力检测需安全上下文 + `SpeechRecognition` + `navigator.mediaDevices.getUserMedia`；明文/缺能力禁用，原因只放 `title`/`aria-label`。语音内容与配置**禁止持久化**；换页、目标/身份切换、取消、清空、卸载停止并丢弃迟到结果。错误映射、中文拼接与去重见 README；改动 `voice.ts` 同步单测。

在仓库根目录执行 `node --test studio/packages/system/system-agent/tests/page-agent-{runtime,voice,pi-transport}.test.mjs`（覆盖 Pi 请求、工具回传与可选页面提示词；浏览器验收、真实工具交互与麦克风权限由消费宿主负责，不伪造通过结果）。`node --test` 单文件汇总显示 `# tests 1` 是把整个文件算一个子测试，真实条数直接 `node <file>` 看。

3D 高斯溅射：`splat/` 下的查看器使用 `@sparkjsdev/spark`（MIT），单图生成使用
`frontend/public/models/depth-anything-v2-small-q4f16.onnx`（Apache-2.0）+ ONNX Runtime Web；
模型与 `frontend/public/ort/` 的 wasm 必须同源静态提供，不能改成第三方无 CORS 推理地址。
生成结果必须明确标为「单图 2.5D 深度反投影」，不得声称是多视角 3DGS 训练或真实环绕重建。
PLY/SPLAT 二进制只能作为附件引用或本地 Blob，不得塞进模型 prompt；工具只返回统计信息。
`splat/gaussian.ts` 保持无 DOM 依赖，便于 `node --test tests/page-agent-splat.test.mjs`；
Worker 推理改动要同步 `tests/page-agent-splat.test.mjs`，并用真实图片跑一次浏览器生成与
`splat-transform --stats` 校验，不能只测纯函数。
