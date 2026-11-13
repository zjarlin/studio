# Page Agent

可复用页面底部助手。底部 48px 避让 DevTools，非模态面板不遮断页面操作；Deep Chat 仅在首次展开时懒加载。支持 Chat Completions / Responses、当前页面提示词、最新上下文与白名单工具多轮调用（最多 8 轮）。

依赖由宿主提供：Vue 3、`deep-chat@2.5.1`。仓库源入口 `index.ts`，包名 `@zjarlin/page-agent`，无独立构建步骤。使用与维护约束见 [AGENTS.md](./AGENTS.md)。

```vue
<script setup lang="ts">
import { PageAgent, providePageAgent } from '@zjarlin/page-agent'
providePageAgent()
// identityKey 包含当前用户和租户；scopeKey 使用页面路由，均不能包含 token。
</script>
<template>
  <RouterView />
  <PageAgent :identity-key="identityKey" :scope-key="scopeKey" :page-title="pageTitle" :context="safeContext" />
</template>
```

页面或画布组件在 setup 注册能力：

```ts
import { usePageAgent } from '@zjarlin/page-agent'
usePageAgent({
  id: () => canvasId.value,
  prompt: () => '先读取画布，再按用户要求编辑。',
  getContext: () => ({ selectedIds: selection.value }),
  tools: [{
    name: 'inspect_selection',
    description: 'Read currently selected nodes',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    execute: (_args, signal) => {
      signal.throwIfAborted()
      return readSelectedNodes()
    },
  }],
})
```

`usePageAgent` 自动注册、KeepAlive 激活/停用与销毁退订。当前激活栈最上层拥有工具；注册目标变更立即中断请求并清空会话。参数验证与业务授权由工具实现负责，工具必须检查 AbortSignal，异步操作提交前再次检查。浏览器取消无法回滚已经提交的远程副作用。

设置包含 base URL、API key、model、protocol 和页面额外 prompt。**面板打开/切页/切身份时设置区一律收起**，只留聊天输入框；改配置点标题栏「设置」。发送时缺字段只报缺的那几项（如「请先填写 模型」），错误行同时给出「去设置」按钮 —— 笼统列出全部字段会让「只差模型」的用户以为已经填全（实测报障）。全部仅保存在组件内存；scopeKey 变化中止请求并清除会话及当前页面额外提示词；identityKey 变化额外清除配置、密钥和提示词；不使用 localStorage/sessionStorage。宿主必须在退出登录时卸载 layout 或改变 identityKey。页面上下文由宿主明确筛选，不得传 token、用户凭据或整份 store。用户填写 API 必须允许浏览器 CORS；本包不提供后端代理。

请求通过 Deep Chat custom connection 流式发送，两协议 SSE 增量展示文本，完整收齐工具参数与完成事件后才执行工具；兼容返回 JSON 的网关。Responses 无状态 `store:false`，工具续轮携带完整 output（包括推理 opaque 字段），不依赖服务端会话。刷新上下文发生在每次模型请求前。模型不能执行任意 JavaScript，只能调用已注册工具。错误在面板可见，取消按钮可中止当前请求。

验收由 182 / TeamCity 执行（仓库根目录）：

```sh
node --test studio/packages/common/page-agent/src/*.test.mjs
```

另需宿主类型检查、构建及真实浏览器验证胶囊展开、两协议问答、工具效果、取消、切页/KeepAlive 和用户租户隔离；不能用纯协议测试替代。


安全边界：协议只接受 `responses` / `chat-completions`；单次运行最多执行 32 个工具调用，单个工具参数与返回值的 UTF-8 编码上限各为 256 KiB，流式响应累计上限 4 MiB。不完整的流或 `length` / `content_filter` 终止不会执行工具。共享页面未安装 provider 时，`usePageAgent` 安全跳过注册。

面板布局有四条硬约束（都踩过坑，改动前先读）：

1. **`.page-agent` 必须自带宽度**。胶囊是 `position:fixed` + `left:50%/translateX(-50%)`；不写 `width` 时宽度按 shrink-to-fit 算，flex 子项 `min-width:auto` 取 min-content，deep-chat 的 `:host{width:320px}` 会把面板顶到比视口更宽，「API 密钥」和「收起」被裁掉。现为 `width: min(560px, calc(100vw - 24px))`，面板自己 `width:100%`。
2. **deep-chat 只能由 scoped CSS 覆盖 `display`/`flex`/`height`**。它的 shadow root 自带 `:host{all:initial;display:table-cell;width:320px}`，不改成 `display:block` 就按 min-content 收缩成约 295px（输入框被压成两行）；`:host{overflow:hidden}` 又让它被 flex 压到自动最小尺寸 0，设置区一展开输入框就超出面板底边。
3. **设置区默认收起（`settings = ref(false)`），身份切换也不再自动展开**。打开面板先看到的是输入框，不是一整屏配置；需要配置时由标题栏或错误行的「去设置」进入。
4. **`Chat` 渲染函数里不许读响应式布局状态**。`history` 是普通数组、每次渲染都新建，一旦渲染函数依赖 `started`/`settings` 之类的 ref，状态一变就 re-render 并把新数组重新赋给 deep-chat，正在流式的消息被清空（实测气泡永远不出现）。高度切换改用根节点 class：`.is-started`（有过对话）+ `.is-settings`（设置区展开），由 CSS 决定 `height: auto | min(26vh,200px) | min(44vh,360px)`；没有对话时 `auto` 只留输入框，消掉空 messages 区域的白块。

面板运行期硬约束（同样踩过，接在第 4 条后）：

5. **没有任何文本送达前失败，绝不能调用 `onResponse({error})`**。deep-chat 的 `streamError` 会先 `finaliseStreamedMessage()`，shadow root 里没有可定稿的流式气泡时它直接抛 `No valid stream events were sent.`（`deep-chat@2.5.1` 常量 `Wo`）。这个异常从 `connect.handler` 的 Promise 冒出去就是 **Uncaught (in promise)**，而且它抛在 `addNewErrorMessage()` 之前 —— 加载气泡（三个点）永远不消失、面板也不显示错误。所以 `submit` 用 `streamed` 记「是否已送过非空文本」：没送过就只 `error.value = message` + `signals.onClose()` 收尾（`report()`），送过才把 error 交给 deep-chat 画错误气泡。回归断言见 `ui/scripts/verify-web.mjs` 的 `failure before any streamed text reports in panel instead of throwing`。
6. **取消（AbortError）走同一条零文本通道，但必须留一句提示**：`abort.signal.aborted` 且仍停在当前页时写 `error.value = t.cancelled`（不送给 deep-chat），否则用户点了「取消请求」什么反馈都没有。断言：`verify-web.mjs` 的 `cancel reports in panel without a stuck loading bubble`。

Deep Chat 2.5.1 的 npm tarball 类型已静态核对：handler 的 `onResponse` 返回 `Promise<void>`，消息按序等待；`stopClicked.listener` 接取消；`stream: true` 有效。shadow DOM 内通过 `chatStyle`、`inputAreaStyle`、`textInput.styles` 和 `messageStyles` 引用宿主 Element Plus 主题变量。
