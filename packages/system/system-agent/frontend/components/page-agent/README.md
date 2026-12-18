# Page Agent（页面代理）

可复用页面助手。仓库源入口 `index.ts`，按 `@zjarlin/system-agent-ui/components/page-agent` 引用，无独立构建步骤。

> 本组件原先独立成 `common/components/page-agent`（包名 `@zjarlin/page-agent`），已并入 `system-agent`：
> 平台里的 AI 能力（通用页面助手 + 系统域聊天面板 + 两套 OpenAI 协议）只保留这一处维护入口。
> **协议实现没有融合** —— 两个组件的 `.mjs` 仍是各自独立的两份，合并只是搬家。

## 是什么 / 解决什么问题

给任意页面挂一个「能看见当前页面、能调页面能力」的对话助手，而不必让每个页面自己写一套
聊天 UI + OpenAI 协议 + 工具循环。

它负责三件事：

1. **通用页面对话 UI**（底部胶囊 / 顶栏按钮 + 紧凑指令条面板，非模态，不遮断页面操作）；
2. **OpenAI 两种协议的 SSE 流式与工具续轮**（Chat Completions / Responses）；
3. **页面能力的注册与生命周期**（进入页面注册、离开页面撤销、目标切换即中断清空）。

它**不**负责：业务上下文怎么筛选、工具怎么实现、谁能用哪个工具 —— 这些一律由宿主决定。

**放在 `system` 是对的**：它和同包的 `ai-agent-chat` 都是「平台内置的 AI 能力」，不是与领域无关的
技术件。此前它住在 `common` 只是为了躲开 `common → system` 的反向依赖 —— 而它本来就属于 system，
搬到 system 既没有制造反向依赖，也省掉了那份别扭：壳（`common` 的 `@zjarlin/layout`）现在只声明一个
「顶栏助手槽」`LayoutHeaderAgentContribution`，由本包的 `./layout-plugin` 往里贡献，壳不认识本包。

两种落位由 `placement` 选择：`bottom`（默认）是页面底部居中的悬浮胶囊，避开底部 48px 的
DevTools；`header` 把入口排进宿主顶栏（管理后台壳里紧贴头像左侧），面板统一从视口底部居中呼出
（底部抽屉形态，不再贴着被点击的图标展开）。两者共用同一面板，非模态、不遮断页面操作；Deep Chat
仅在首次展开时懒加载。面板采用 OpenSky 风格的紧凑指令条视觉；普通 Web 壳没有系统控制权限，
只有 `std-plugin-desktop-installer` 生成的 Electron 壳通过显式同意的本地桥接入 `@zjarlin/opensky` 的 MIT 桌面内核，
提供实时主屏画面、鼠标键盘控制与虚拟指针。支持 Chat Completions / Responses、
当前页面提示词、最新上下文与白名单工具多轮调用（最多 8 轮）。

## 公开入口（导出清单）

`index.ts` 实际只导出下面这些，多一个都没有：

| 导出                    | 类型 | 说明                                                    |
| ----------------------- | ---- | ------------------------------------------------------- |
| `PageAgent`             | 组件 | 对话胶囊 + 面板本体（`frontend/PageAgent.vue`）              |
| `providePageAgent()`    | 函数 | 无 Cordis 的夹具 / 探针用：在局部作用域覆盖注册表（正常宿主不需要调） |
| `createPageAgentService(registry)` | 函数 | 非 Inversify 宿主把注册表接到 `std:page-agent` 服务：`ctx.provide('std:page-agent', createPageAgentService(providePageAgent()))` |
| `usePageAgent(options)` | 函数 | 页面/画布组件 setup 里注册能力                          |
| `PageAgentTool`         | 类型 | `{ name, description, parameters, execute }`            |
| `PageAgentOptions`      | 类型 | `{ id, prompt, getContext, tools, enabled?, panelTarget? }` |
| `JSONSchema`            | 类型 | `Record<string, unknown>`，工具参数 JSON Schema         |

`frontend/registry.ts` 里还有 `injectPageAgent()`、`createPageAgentRegistry()` 与 `PAGE_AGENT_REGISTRY`，
**都不从 `./components/page-agent` 导出**：前两个是包内部使用（`PageAgent.vue` 靠它拿注册表），
`PAGE_AGENT_REGISTRY` 是给本包 `./layout-plugin` 用的容器 token。别在宿主里 import 它们。

### 注册表怎么进容器（宿主必读）

通用包可用 `@zjarlin/ui-ports/shared/page-agent.ts` 的 `HOST_PAGE_AGENT` 可选读取同一注册表的
`usePageAgent`。`enabled()` 控制是否注册；当前目标可从返回的计算属性取得顶栏面板的打开函数。
`panelTarget()` 可返回编辑弹窗内的挂载元素，顶栏面板随之移动到弹窗焦点范围内，沿用本次会话和模型配置。
不要另建面板。弹窗关闭时切换目标 id 可使旧请求和历史失效。

注册表是**容器里的单值端口**，由本包的布局插件绑定：

```ts
// system-agent/frontend/layout/page-agent-contribution.ts（本包已提供，宿主不用照抄）
ctx.di.bindInstance(PAGE_AGENT_REGISTRY, createPageAgentRegistry())
ctx.di.contribute(LayoutHeaderAgentContribution, new PageAgentHeaderContribution())
```

于是：

- **页面深层的 `usePageAgent` 也能注册工具** —— 它按容器读，不再要求「祖先组件恰好是壳」；
- 想关掉顶栏入口，就去插件市场卸载 `system-agent/layout` 这条；
- 只装了包、没装布局插件时，面板打开是一个**能聊但没有页面工具**的助手，不会白屏（`injectPageAgent()`
  可选取法 + 空注册表兜底）。

`PageAgent` 的 props：

| prop                    | 必填 | 说明                                                                        |
| ----------------------- | ---- | --------------------------------------------------------------------------- |
| `scopeKey`              | 是   | 随页面变化；变化即中止请求并清空会话与页面额外提示词                        |
| `identityKey`           | 否   | 必须随用户、租户变化；不传时回退 `scopeKey`；变化额外清除配置、密钥和提示词 |
| `pageTitle`             | 是   | 面板标题里的页面名                                                          |
| `title` / `placeholder` | 否   | 覆盖默认文案                                                                |
| `context`               | 否   | 当前页面上下文，宿主明确筛选后传入                                          |
| `prompt`                | 否   | 页面级默认提示词                                                            |
| `agentCode`             | 否   | Pi 模式下复用的智能体定义 code（读取其模型与 instructions）                  |
| `apiBase`               | 否   | 宿主 API 前缀；省略时读配置中心的 `apiBase`                                  |
| `requestHeaders`        | 否   | 返回附加请求头的函数；提供后不再读取平台认证端口，Cookie 宿主可返回空对象   |
| `defaultProtocol`       | 否   | `responses`（默认）或 `pi`；身份变化时恢复此值                              |
| `modelOptional`         | 否   | Pi 模式后端已有默认模型时允许页面模型留空                                   |
| `locale`                | 否   | `zh`（默认）/ `en`                                                          |
| `placement`             | 否   | `bottom`（默认）/ `header`                                                  |
| `panelPosition`         | 否   | 顶栏形态面板位置：`top`（默认）/ `bottom`；设置中心可按用户偏好切换          |
| `icon`                  | 否   | 顶栏形态的图标组件，由宿主注入；不传回退 ✦ 字形（本包不带图标库依赖）       |

依赖由宿主提供：Vue 3、`deep-chat@2.5.1`。不安装第二套 Vue。使用与维护约束见 [AGENTS.md](./AGENTS.md)。

## 用法

装了这个包（并让它进 `ui/package.json` 的直接依赖）就自动有顶栏入口，**宿主 layout 不需要调
`providePageAgent()`**，也不再需要把 `<PageAgent>` 塞进壳里 —— 顶栏槽位由本包布局插件贡献。
下面这段是「宿主自己捧一个独立实例」的写法（多例、自定义落位时用）：

```vue
<script setup lang="ts">
import { PageAgent, providePageAgent } from '@zjarlin/system-agent-ui/components/page-agent'
// 只有「宿主自己捧实例」才需要这一句：正常挂载由本包 ./layout-plugin 完成。
providePageAgent()
// identityKey 包含当前用户和租户；scopeKey 使用页面路由，均不能包含 token。
</script>
<template>
  <RouterView />
  <PageAgent
    :identity-key="identityKey"
    :scope-key="scopeKey"
    :page-title="pageTitle"
    :context="safeContext"
  />
  <!-- 管理后台壳：放进顶栏、紧贴头像左侧 -->
  <!-- <PageAgent placement="header" … /> -->
</template>
```

页面或画布组件在 setup 注册能力：

```ts
import { usePageAgent } from '@zjarlin/system-agent-ui/components/page-agent'
usePageAgent({
  id: () => canvasId.value,
  prompt: () => '先读取画布，再按用户要求编辑。',
  getContext: () => ({ selectedIds: selection.value }),
  tools: [
    {
      name: 'inspect_selection',
      description: 'Read currently selected nodes',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      execute: (_args, signal) => {
        signal.throwIfAborted()
        return readSelectedNodes()
      }
    }
  ]
})
```

`usePageAgent` 自动注册、KeepAlive 激活/停用与销毁退订；`options.id` 变化（`flush: 'sync'`）会重注册。
注册使用真实栈，不允许 previous 快照回退。共享页面未安装 provider 时，`usePageAgent` 安全跳过注册。

设置包含 base URL、API key、model、protocol（Responses / Chat Completions / `Pi Agent（底座）`）和页面额外 prompt。Pi 模式不需要浏览器填 Key/Base URL：打开面板时读取该页 `scopeKey` 的后台提示词，设置区可编辑并「保存页面提示词」（`/agent/page-prompt`）；模型可留空走 `agentCode` 定义。**面板打开/切页/切身份时设置区一律收起**，
只留指令输入条；改配置点指令条里的设置按钮。发送时缺字段只报缺的那几项（如「请先填写 模型」），
错误行同时给出「去设置」按钮 —— 笼统列出全部字段会让「只差模型」的用户以为已经填全（实测报障）。

## 工具白名单

模型不能执行任意 JavaScript，只能调用宿主用 `usePageAgent` 注册过的工具。

- **当前激活栈最上层拥有工具**：虚拟滚动、嵌套画布这类场景按栈顺序生效，不会出现两页工具串味。
- 注册目标（`id`）变更立即中断请求并清空会话，迟到的网络结果不再触发工具。
- 参数验证与业务授权由工具实现负责；`execute(args, signal)` 的 `args` 是 `unknown`，必须自己验。
- 工具必须检查 `AbortSignal`，异步操作提交前再次检查 —— 浏览器取消无法回滚已经提交的远程副作用。
- 工具失败返回**模型可见错误**；网络/协议/轮次上限错误显示到面板。错误在面板可见，取消按钮可中止当前请求。
- 不得提供 eval、任意脚本执行或泄漏认证 store 的工具。

## 上下文与身份键

- 页面上下文由宿主明确筛选后经 `context` 传入，**不得**传 token、用户凭据或整份 store。
- `scopeKey` 用页面路由，随页面变化；`identityKey` 包含当前用户和租户，**两者都不能包含 token**。
- `identityKey` 不传时回退 `scopeKey`（单租户宿主够用）。
- scopeKey 变化中止请求并清除会话及当前页面额外提示词；identityKey 变化额外清除配置、密钥和提示词。
- 密钥与聊天会话只保存在组件内存，**不使用 localStorage/sessionStorage**；页面提示词在 Pi 模式下按 `scopeKey` 持久化到后台（`/agent/page-prompt`）。宿主必须在退出登录时卸载 layout 或改变 identityKey。

## 协议、上限与面板约束

请求通过 Deep Chat custom connection 流式发送，两协议 SSE 增量展示文本，完整收齐工具参数与完成事件后
才执行工具；兼容返回 JSON 的网关。Responses 无状态 `store:false`，工具续轮携带完整 output
（包括推理 opaque 字段），不依赖服务端会话。刷新上下文发生在每次模型请求前。

安全边界：协议只接受 `responses` / `chat-completions`；单次运行最多执行 32 个工具调用，
单个工具参数与返回值的 UTF-8 编码上限各为 256 KiB，流式响应累计上限 4 MiB。
不完整的流或 `length` / `content_filter` 终止不会执行工具。

落位（`placement`）：

- `bottom`（默认）：`position: fixed` + `left: 50%/translateX(-50%)`，胶囊在面板下方，适合组态/画布这类独占视口、没有常驻顶栏的页面。
- `header`：入口是**纯图标按钮**（`--top-icon-button-width × --top-tool-height`，与 `.icon-button`
  同源；无边框/阴影/圆角，只保留 hover 底色），
  与壳里相邻的主题、全屏、设置按钮同尺寸；返回文档流（`position: relative`），不做底部悬浮。
  图标由使用方用 `icon` prop 注入（管理后台壳的顶栏入口由本包 `./layout-plugin` 传 Element Plus 的
  `ChatDotRound` 对话气泡 —— 图标归「往槽里放什么」的那一侧，壳不引图标库），本组件本身不依赖任何图标库，
  不传时回退到内置的 ✦ 字形；可读名称只走 `aria-label` + `title` 提示，顶栏里不出现文字。
  面板 `position: fixed`、`left: 50%/translateX(-50%)`，默认 `panelPosition="top"` 从视口顶部居中呼出；
  宿主可用 `--page-agent-panel-top` 避开自己的顶栏和页签，切换 `bottom` 时仍从底部呼出。进入动画随位置
  从上方或下方滑入（`prefers-reduced-motion` 下关闭）。
  - **顶栏不放文字**：同一排全是图标位，混进一个带文字按钮会让工具条高度与左缘参差；
    窄视口因此不需要「收起文字」，只靠定宽保持几何恒定。
  - 面板**不能**贴着入口按钮展开：入口在右上角，以它为锚就是「从光标位置呼出」；
    以按钮为锚 `absolute` 还会在窄视口下把左缘算成负值，面板被裁掉一半。
  - 面板以视口为参照 `fixed`，顶栏是 `sticky`、页面滚动都不影响抽屉位置。

面板布局有四条硬约束（都踩过坑，改动前先读）：

1. **`.page-agent` 必须自带宽度**。胶囊是 `position:fixed` + `left:50%/translateX(-50%)`；不写 `width` 时宽度按 shrink-to-fit 算，flex 子项 `min-width:auto` 取 min-content，deep-chat 的 `:host{width:320px}` 会把面板顶到比视口更宽，「API 密钥」和「收起」被裁掉。现为 `width: min(520px, calc(100vw - 24px))`，面板自己 `width:100%`。
2. **deep-chat 只负责历史与流式气泡，原生输入区隐藏**。`inputAreaStyle: { display: 'none' }` 与 `textInput: { disabled: true }` 收起 shadow root 自带的输入框；可见输入由 `Chat` 之外的 `.page-agent-command-input` 提供，提交时仍调用 `submitUserMessage({ text })` 复用原发送链路。scoped CSS 仍必须覆盖 `display`/`flex`/`height`，否则 `:host{width:320px}` 会把历史区挤窄。
3. **设置区默认收起（`settings = ref(false)`），身份切换也不再自动展开**。打开面板先看到的是指令输入条，不是一整屏配置；需要配置时由指令条旁的设置按钮或错误行的「去设置」进入。
4. **`Chat` 渲染函数里不许读响应式布局状态**。`history` 是普通数组、每次渲染都新建，一旦渲染函数依赖 `started`/`settings` 之类的 ref，状态一变就 re-render 并把新数组重新赋给 deep-chat，正在流式的消息被清空（实测气泡永远不出现）。高度切换改用根节点 class：`.is-started`（有过对话）+ `.is-settings`（设置区展开），由 CSS 决定历史区高度；没有对话时只保留设置、指令条与状态行，不渲染空白的 deep-chat 区域。

面板运行期硬约束（同样踩过，接在第 4 条后）：

5. **没有任何文本送达前失败，绝不能调用 `onResponse({error})`**。deep-chat 的 `streamError` 会先 `finaliseStreamedMessage()`，shadow root 里没有可定稿的流式气泡时它直接抛 `No valid stream events were sent.`（`deep-chat@2.5.1` 常量 `Wo`）。这个异常从 `connect.handler` 的 Promise 冒出去就是 **Uncaught (in promise)**，而且它抛在 `addNewErrorMessage()` 之前 —— 加载气泡（三个点）永远不消失、面板也不显示错误。所以 `submit` 用 `streamed` 记「是否已送过非空文本」：没送过就只 `error.value = message` + `signals.onClose()` 收尾（`report()`），送过才把 error 交给 deep-chat 画错误气泡。回归断言见 `ui/scripts/verify-web.mjs` 的 `failure before any streamed text reports in panel instead of throwing`。
6. **取消（AbortError）走同一条零文本通道，但必须留一句提示**：`abort.signal.aborted` 且仍停在当前页时写 `error.value = t.cancelled`（不送给 deep-chat），否则用户点了「取消请求」什么反馈都没有。断言：`verify-web.mjs` 的 `cancel reports in panel without a stuck loading bubble`。

Deep Chat 2.5.1 的 npm tarball 类型已静态核对：handler 的 `onResponse` 返回 `Promise<void>`，消息按序等待；`stopClicked.listener` 接取消；`stream: true` 有效。shadow DOM 内通过 `chatStyle`、`inputAreaStyle`、`textInput` 和 `messageStyles` 引用宿主 Element Plus 主题变量。库用 `h` 创建 deep-chat，不要求宿主配 `isCustomElement` 编译规则。

## 语音输入

面板在自定义指令条右侧提供一枚独立的语音输入按钮（Deep Chat 自带输入区已隐藏），
**不启用** deep-chat 内置的 `speechToText`（它会接管输入框并另发请求）。识别层是浏览器原生
Web Speech API 的薄封装（`SpeechRecognition` / `webkitSpeechRecognition`），见内部模块 `voice.ts`：

- `voice.ts` 只做「浏览器能力检测 + 识别会话状态机 + 文本聚合」，**不从 `index.ts` 公共门面导出**，
  宿主不要直接 import；面板是唯一调用方。
- 状态机：`idle | listening | stopping | error | unsupported`。`start()` 配置 `lang`（由 `locale` 映射
  `zh-CN` / `en-US`）、`continuous` 与 `interimResults`；识别中的 interim 与 final 按 `resultIndex` 聚合，
  中文不加分隔符、英文补空格；`stop()` 先在 `stopping` 等 `onend` 再交 `onFinish`（只触发一次），
  `abort()` 静默回 `idle` 并清空文本。
- **环境前提**：能力检测同时要求安全上下文、`SpeechRecognition` 和 `navigator.mediaDevices.getUserMedia`。
  仅暴露识别构造器的明文 HTTP 页面不得显示为可点击，而是禁用；原因放在麦克风按钮的 `title` / `aria-label`，
  不再在指令条下方常驻说明小字。用户点击后先由
  `getUserMedia` 触发浏览器麦克风授权并立即释放音轨，再启动识别；权限被拒、无语音、麦克风不可用、
  网络错误分别映射为可读错误行。
- **复用现有提交流程**：识别完成后调用 deep-chat 的 `submitUserMessage({ text })`，与手动输入走同一条
  发送/协议/工具续轮路径，不另开请求通道。
- **生命周期**：`scopeKey` / `revision` / `generation` / `voiceSubmitVersion` 共同守卫；换页、身份/目标切换、
  取消、清空、面板卸载时停止识别并丢弃迟到结果，不会把上一页的语音发到新页面。识别内容与中间结果
  **不持久化**，不写入任何存储。
- 约束：`Chat` 渲染函数里仍不得读取任何新增语音状态（延续第 4 条硬约束），语音 UI 放在 `Chat` 之外。

语音测试入口：

```sh
node --test studio/packages/system/system-agent/tests/page-agent-voice.test.mjs
```

共 16 条（2026-12-16 本地实测全绿）：locale 映射、能力检测优先级、`start()` 配置、
interim/final 聚合与中英文拼接、`stop()` 状态流转与 `onFinish` 去重、错误映射、`aborted` 静默回退、
不支持环境、异常保护，以及 `abort()`/`reset()` 丢弃迟到事件（session 隔离）。

## 桌面实时操控（桌面壳）

普通浏览器没有操作系统级截屏、鼠标和键盘权限，因此桌面能力只在由 `std-plugin-desktop-installer` 生成的
Electron 壳中出现。主进程预加载 `window.stdDesktopControl`，页面通过窄 IPC 调用；预加载不暴露原始
`ipcRenderer`，主进程只信任本地壳主帧。桌面内核来自 `@zjarlin/opensky` 包内固定的上游 OpenSky MIT 运行期：动作批量校验、
主屏截屏、输入执行、取消与指针事件都直接复用上游实现，页面层不另写一套控制驱动。

- **实时画面**：桌面壳通过 `getDisplayMedia` 选择唯一主屏，优先显示实时视频；不可用时回退到抓帧刷新。
  会话期间助手窗口开启内容保护，尽量从截屏中排除，避免递归画面。无法确认内容保护或输入穿透时面板直接告警。
- **虚拟鼠标**：桥接层在真实鼠标移动/点击时发出 0–1000 归一化指针事件，页面按同一坐标系叠加 OpenSky
  风格虚拟指针与点击脉冲。指针来自实际动作事件，不是模型自己描出来的动画。
- **手动接管**：点击、双击、右键、滚轮会映射成 OpenSky 动作并穿透助手窗口落到底层窗口；目标窗口获得
  焦点后可以直接键入。助手窗口仍持有键盘焦点时桥接层拒绝键盘注入，避免把按键打进页面助手自己。
- **AI 操控**：只有在 Pi Agent 协议且用户另外打开「允许 AI 操作桌面」后才注册 `desktop_observe` 与
  `desktop_act`。`desktop_observe` 通过受控内容信封把 JPEG/PNG 作为图片工具结果交给 Pi；后端
  `pi-agent-session` 校验 MIME、Base64 与大小后再转换为模型图片块。直接 OpenAI 协议不暴露桌面工具。
- **确认与停机**：默认每批动作都要在面板确认；用户可以显式打开「普通操作免逐批确认」，但 `effect` 为
  `pay` / `delete` / `run` / `send` / `move` / `agree` 的动作仍必须逐次确认。停止、关闭面板、切换路由/身份、
  退页面或窗口重载都会使会话立即失效并中止当前批次，动作不自动重试。
- **数据边界**：截图只保存在本次内存与桥接调用中，不写存储、不写日志；但截图会作为工具结果发给当前已选择的
  模型，因此开启前必须明确提示用户关闭敏感窗口。

需要把图片作为工具结果交给模型时，浏览器工具返回受控信封：
`{ __pageAgentContent: true, content: [{ type: 'text', text: '...' }, { type: 'image', data: '<base64>', mimeType: 'image/jpeg' }] }`。
普通工具仍返回任意 JSON，后端会序列化成文本；图片信封只接受 `image/jpeg`、`image/png`、`image/webp`，最多 4 张。

## 浏览器操控（Browser Use）

桌面壳还会预加载 `window.stdBrowserControl`，在独立隔离的 Electron 浏览器窗口中运行 Browser Use。
它和 Computer Use 并列，但不移动系统鼠标：

![Browser Use 预览层与虚拟指针（桌面桥 mock 验收）](./browser-control.png)

- `browser_observe` 通过 CDP 返回当前网页截图、URL、标题以及可见可交互元素的临时 `ref`；
- `browser_act` 一次执行一个 `navigate / click / type / press / scroll / back / forward / reload / wait`，
  `click` 与 `type` 必须使用最近一次观察的 `ref`，只允许 http/https 网址，不接受任意脚本执行；
- 预览里的虚拟鼠标由真实元素中心和点击事件驱动，只是页面预览层的可视化指示，不做系统鼠标注入；
- 默认逐次确认，AI 开关与自动确认默认关闭；高风险 `effect` 仍单独确认；关面板、切页、身份变化或窗口关闭会停止会话。

普通浏览器没有 `window.stdBrowserControl`，不会出现浏览器操控按钮。这条链路只负责浏览器内的 DOM 操作，
页面视觉和 DOM 文本仍会作为工具结果发送给当前模型，因此开启前必须提示用户不要在受控浏览器里登录敏感账号。

## 与宿主的关系 / 边界

| 归本包                                  | 归宿主                                                   |
| --------------------------------------- | -------------------------------------------------------- |
| 对话 UI、设置区、错误/取消呈现          | 谁可以用（角色门控）                                     |
| 顶栏入口（图标 `ChatDotRound`、槽位顺序） | 放在哪（自己捧实例时用 `placement`）                     |
| 两协议 SSE 与工具续轮                   | 工具实现、参数校验、业务授权                             |
| 注册表与生命周期（挂载/KeepAlive/销毁） | `context` 的内容筛选，禁止放凭据                         |
| 运行上限与流完整性判定                  | 用户填写 API 必须允许浏览器 CORS；本包**不提供后端代理** |

不依赖 Vue 之外的宿主代码，不写存储，不发第二次请求。

## 验证

验收由 182 / TeamCity 执行（仓库根目录）：

```sh
node --test studio/packages/system/system-agent/tests/page-agent-runtime.test.mjs
```

测试入口 `tests/page-agent-runtime.test.mjs`（2026-11-26 本地实测 17 条全绿）与
`tests/page-agent-voice.test.mjs`（2026-12-16 本地实测 16 条全绿，见「语音输入」）：
前者覆盖栈式注销不复活、
网关前缀与凭据拒绝、两协议工具往返、
迟到响应不执行工具、取消后不再产生副作用、未知工具报模型可见错误、截断/超大流不执行工具、
轮次与体积上限；后者覆盖语音状态机、文本聚合与生命周期隔离。不伪造通过结果。

另需宿主类型检查、构建及真实浏览器验证（`ui/scripts/verify-web.mjs` 已含胶囊展开、
两协议问答、工具效果、取消、切页/KeepAlive 和用户租户隔离），不能用纯协议测试替代。
桌面能力另需桌面安装器构建与真实桌面会话验收；浏览器可用 `stdDesktopControl` 假桥验证实时预览、工具图片
回传、手动点击与虚拟指针，但不能替代 Windows/macOS 的实际权限、输入穿透与截屏排除验证。
桌面桥状态与工具信封单测：`bun test studio/packages/system/system-agent/tests/page-agent-desktop.test.ts`。
