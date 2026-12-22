# Page Agent 使用与维护

职责：通用页面对话 UI、服务端 OpenAI 兼容会话 SSE 和页面能力生命周期。业务上下文、工具实现、授权与参数校验均由消费方负责。

**归属**：本组件原先是 `common/components/page-agent`（包名 `@zjarlin/page-agent`），现已并入本包。它是平台内置的 AI 能力，本来就该在 `system`；当初放进 `common` 只是为了避免 `common → system` 的反向依赖。搬到 system 后这份别扭消失：壳（`common` 的 `@zjarlin/layout`）只声明顶栏槽位抽象类 `LayoutHeaderAgentContribution`，由本包 `./layout-plugin` 往里 `contribute()`，**壳绝不 import 本包**。

**与同包 `ai-agent-chat` 的关系**：两个组件、各自消息协议与状态，**没有融合** —— 合并只是搬家，融合是行为改动，必须单独评估。改一边不要顺手改另一边。

设置只走 `/agent/settings` 运行时加密存储，Base URL/API Key 必填；禁止显示 Pi/协议选项，禁止代码默认或 `PI_*` .env/配置中心副本。

**不要把它搬回 `common`**：那会让 `common` 需要 import `system` 才能渲染顶栏助手，或者又要在壳里实现一份 AI 能力。

真实公共入口 `index.ts`：`PageAgent`、`providePageAgent()`、`usePageAgent(options)`、`PageAgentTool`、`PageAgentOptions`、`JSONSchema`。最小示例与配置参见 README。源码依赖 Vue 3 与 Deep Chat 2.5.1；不安装第二套 Vue。

**注册表走容器，不走「祖先 provider」**：`PAGE_AGENT_REGISTRY`（`Symbol.for('zjarlin.page-agent.registry')`）由 `./layout-plugin` 的 `ctx.di.bindInstance` 绑进唯一容器，`usePageAgent` / `injectPageAgent` 用可选取法读。所以页面深处的 `usePageAgent` 也能注册工具，不再要求祖先恰好是壳组件。`providePageAgent(existing)` 可把 Cordis 服务已经创建的同一个注册表绑进 Vue 作用域；无 Cordis 的夹具可无参调用自建。**不要**在宿主里无参另建再与 `std:page-agent` 分离 —— 两个注册表会让顶层页面注册的工具在面板里看不见。`injectPageAgent()` 做兜底：容器里没有时返回空注册表，面板退化成「能聊但没有页面工具」，绝不抛错白屏。

props 为 scopeKey、identityKey?、pageTitle、title?、placeholder?、context?、prompt?、locale?（zh/en）、placement?（`bottom` 默认 / `header` 内联进宿主顶栏，须排在头像左侧）、panelPosition?（顶栏面板 `top` 默认 / `bottom`，宿主设置可切换；顶栏形态可注入 `--page-agent-panel-top` 避开宿主 chrome）、icon?（顶栏形态的图标组件，由使用方注入，本组件不引图标库；不传回退 ✦）。`placement="header"` 是纯图标按钮：宽度取 `tokens.css` 的 `--top-icon-button-width`（与 `.icon-button` 同源），与壳里主题/全屏/设置同尺寸，文字只进 aria-label 与 title，顶栏不出现可见文案。identityKey 必须随用户、租户变化；scopeKey 随页面变化（identityKey 不传时回退 scopeKey）；context 不可带认证凭据。配置/密钥/消息禁止持久化。库使用 h 创建 deep-chat，不要求宿主 isCustomElement 编译规则。

面板视觉参考 OpenSky 的紧凑指令条：上方只在有会话时展示 deep-chat 历史与流式气泡，下方是可见的 `.page-agent-command-input`、设置/停止/语音/发送按钮和模型状态行。
回车与右侧主色发送按钮（`type="submit"` 走同一个 `@submit.prevent="submitDraft"`）等价，空输入且无附件时发送按钮置灰。视觉参考本身不代表具备系统能力；桌面截屏与鼠标键盘控制只由下述桌面壳桥提供。deep-chat 的原生输入区必须保持隐藏，可见输入统一通过 `submitUserMessage({ text })` 进入原有协议与工具续轮；不得另写第二套请求或消息状态实现。

桌面实时操控只在预加载了 `window.stdDesktopControl` 的桌面 Electron 壳中出现。系统截屏、输入驱动、动作校验与取消必须复用 `@zjarlin/opensky` 包内的 OpenSky MIT 运行期，不在浏览器、本组件或桌面安装器里另写 OS 控制逻辑。UI 默认关闭 AI 操控与自动确认，开启会话必须显式同意；`effect` 非 `none` 的动作每次都必须由用户确认。截图只存在内存，通过 `__pageAgentContent` 信封送回 Pi 工具链，必须经后端校验内容块和 Base64 后才进入模型。虚拟鼠标必须由桥接层的真实动作事件驱动，不能伪造；关面板、切页、切身份、窗口销毁或卸载时都要停止会话并取消当前批次。

Browser Use 同样只在桌面壳预加载 `window.stdBrowserControl` 后出现，使用独立隔离浏览器窗口和 `@zjarlin/opensky` 的 CDP 控制器。`browser_observe` 返回截图与临时 DOM ref，`browser_act` 一次只执行一个白名单动作且必须复用最近观察的 ref，只允许 http/https 地址；禁止把任意脚本、系统鼠标或第二套正则匹配逻辑塞进页面层。预览虚拟鼠标只显示真实元素/点击坐标，不移动系统鼠标。浏览器动作默认逐次确认、AI 与自动确认默认关闭，`effect` 非 `none` 仍必须确认；会话关闭、切页、切身份、窗口销毁或卸载都要停止并取消当前操作。

页面 setup 调用 usePageAgent；id getter 必须反映当前编辑实体标识。工具参数为未知值，执行函数必须验证参数、业务权限与 AbortSignal。不得提供 eval、任意脚本执行或泄漏认证 store 的工具。工具失败返回模型可见错误；网络/协议/轮次上限错误显示到页面。

注册使用真实栈，不允许 previous 快照回退；更改 runtime.mjs 同步 runtime.d.mts。onActivated / onDeactivated / onScopeDispose 与 id watcher 不可省略。切页/目标变化时取消并清空，迟到网络结果不得再触发工具。

附件：`attachments.ts` 处理选择/粘贴/拖放与单帧截图；细节见 README。禁止内联任意二进制，丢弃取消/切页后的迟到结果；失败保留待发附件。

语音输入：新增内部模块 `voice.ts`（浏览器 Web Speech API 的 `SpeechRecognition` / `webkitSpeechRecognition` 薄封装，状态机 `idle | listening | stopping | error | unsupported`），**不从 `index.ts` 导出**，宿主不要 import；**不启用** deep-chat 内置 `speechToText`。独立语音工具条放在 `Chat` 之外（不得在 `Chat` 渲染函数里读取语音状态，见面板约束第 4 条），识别完成后用 deep-chat `submitUserMessage({ text })` 复用现有发送/工具续轮路径。能力检测必须同时满足安全上下文、`SpeechRecognition` 与 `navigator.mediaDevices.getUserMedia`；明文页面与仅暴露构造器的情况必须禁用，原因只放在麦克风按钮的 `title` / `aria-label` 中，不常驻渲染说明小字。用户点击后先由 `getUserMedia` 申请权限并立即停止音轨，再启动识别；权限拒绝/无语音/麦克风不可用/网络错误分别映射到可读错误行。语音内容、中间结果与配置**禁止持久化**。`scopeKey` / `revision` / `generation` / `voiceSubmitVersion` 守卫必须保留：换页、目标/身份切换、取消、清空、卸载时停止并丢弃迟到结果。改动 `voice.ts` 同步单测。

在仓库根目录执行 `node --test studio/packages/system/system-agent/tests/page-agent-runtime.test.mjs`、`node --test studio/packages/system/system-agent/tests/page-agent-voice.test.mjs`与 `node --test studio/packages/system/system-agent/tests/page-agent-pi-transport.test.mjs`（覆盖 Pi 请求、工具回传与可选页面提示词）。浏览器验收由消费宿主负责，真实工具交互与麦克风权限均需证据。测试入口 `tests/page-agent-runtime.test.mjs`、`tests/page-agent-voice.test.mjs`、`tests/page-agent-pi-transport.test.mjs`，不伪造通过结果。

注意 `node --test` 对单文件的汇总行会显示 `# tests 1`（把整个文件算一个子测试），真实条数以直接 `node <file>` 列出的子测试为准。别把 `1` 当成「只剩一条测试」。

3D 高斯溅射：`splat/` 下的查看器使用 `@sparkjsdev/spark`（MIT），单图生成使用
`frontend/public/models/depth-anything-v2-small-q4f16.onnx`（Apache-2.0）+ ONNX Runtime Web；
模型与 `frontend/public/ort/` 的 wasm 必须同源静态提供，不能改成第三方无 CORS 推理地址。
生成结果必须明确标为「单图 2.5D 深度反投影」，不得声称是多视角 3DGS 训练或真实环绕重建。
PLY/SPLAT 二进制只能作为附件引用或本地 Blob，不得塞进模型 prompt；工具只返回统计信息。
`splat/gaussian.ts` 保持无 DOM 依赖，便于 `node --test tests/page-agent-splat.test.mjs`；
Worker 推理改动要同步 `tests/page-agent-splat.test.mjs`，并用真实图片跑一次浏览器生成与
`splat-transform --stats` 校验，不能只测纯函数。
