# AI 助手聊天组件

可复用的 Vue 3 + Element Plus AI 助手：顶部入口按钮（悬浮球或顶栏图标）+ 居中对话面板，包含会话历史、流式消息、附件、模型选择、知识库检索、工具调用与写操作确认。

默认 **浏览器直连 OpenAI Responses**：面板右上角 ⚙ 里填 Base URL / API Key / 模型即可对话，不需要任何后台接口。需要走宿主 `/ai/agent` 契约时传 `transport="backend"`。

组件从既有业务对话实现迁移而来，已去掉厂区、设备与品牌硬编码：助手名称、头像、场景、页面上下文、接口前缀和上传地址都由消费宿主注入。

## 最小用法（直连 Responses，无后台）

```vue
<script setup lang="ts">
import { AiAgentChatLauncher } from '@zjarlin/system-agent-ui/components/ai-agent-chat'
</script>

<template>
  <AiAgentChatLauncher assistant-name="AI 助手" appearance="admin" />
</template>
```

打开面板且尚未配置时，会自动弹出设置框；也可随时点右上角 ⚙ 修改。配置只写入当前浏览器 `localStorage`，请求由浏览器直接发往 `${baseUrl}/responses`。

```vue
<!-- 也可以给默认值，用户仍可在设置框里覆盖 -->
<AiAgentChatLauncher
  base-url="https://api.openai.com/v1"
  default-model="gpt-5"
/>
```

走宿主后台契约时：

```vue
<AiAgentChatLauncher transport="backend" base-path="/ai/agent" />
```

悬浮在页面右下角：

```vue
<AiAgentChatLauncher floating assistant-name="AI 助手" />
```

只使用面板（自己控制入口）：

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { AiAgentChatPanel } from '@zjarlin/system-agent-ui/components/ai-agent-chat'

const open = ref(false)
</script>

<template>
  <el-button @click="open = true">打开助手</el-button>
  <AiAgentChatPanel v-model:open="open" assistant-name="AI 助手" />
</template>
```

## Props

| Prop | 默认值 | 说明 |
| --- | --- | --- |
| `assistantName` | `AI 助手` | 面板标题、消息署名和入口文案 |
| `assistantAvatar` | 内置机器人头像 | 头像 URL；宿主可换成自己的品牌形象 |
| `userAvatar` | 无 | 用户消息头像；不传时显示“你” |
| `appearance` | `admin` | `admin` 为顶栏图标，`screen` 为深色胶囊入口 |
| `color` | `#fff` | 入口图标颜色，跟随宿主顶栏主题 |
| `floating` | `false` | 是否固定在页面右下角 |
| `scene` | `global.ai-agent` | 请求里的业务场景标识 |
| `pageContext` | 无 | 随请求发送的页面上下文对象 |
| `transport` | `responses` | `responses` 浏览器直连；`backend` 走宿主的 `/ai/agent` 契约 |
| `baseUrl` | `https://api.openai.com/v1` | 直连模式的 Responses Base URL（含 `/v1`） |
| `apiKey` | 无 | 直连模式的初始 API Key，用户可在 ⚙ 中覆盖 |
| `defaultModel` | 无 | 直连模式的初始模型名 |
| `storageKey` | `ai-agent-chat` | 设置、会话历史在 localStorage 中的命名空间 |
| `basePath` | `/ai/agent` | 仅 `transport=backend` 使用的智能体接口前缀 |
| `uploadUrl` | `/infra/file/upload` | 仅 `transport=backend` 使用的附件上传地址 |
| `maxAttachmentCount` | `5` | 单次附件数量上限 |
| `maxAttachmentSize` | `10MB` | 单个附件大小上限 |
| `maxAttachmentTotalSize` | `20MB` | 单次附件总大小上限 |

## 直连 Responses 契约

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `POST` | `{baseUrl}/responses` | `stream: true`，`Authorization: Bearer {apiKey}` |
| `GET` | `{baseUrl}/models` | 设置框“测试连接”只读检查，不发送对话内容 |

- 每次请求发送完整本地历史（`input` 数组），不依赖 `previous_response_id`，因此不要求后端保存会话。
- 问候语标记 `localOnly`，不会进入模型上下文。
- 思考强度只把 `low` / `medium` / `high` 映射为 `reasoning.effort`；`off` 与 `auto` 不下发该字段，避免非推理模型报 400。
- 附件：文本 / CSV / JSON / Markdown 内联为 `input_text`（单文件上限 20 万字符），图片内联为 `input_image` data URL；PDF、Office 文档在直连模式下不接收。
- 会话历史、标题和配置存在浏览器 `localStorage`；换 Base URL 会切换到另一份历史。
- API Key 只保存在本机浏览器，组件不经任何后台中转；请使用受限 Key，不要在共享设备上保存生产密钥。

## 后台契约（transport=backend）

组件依赖以下接口（相对 `basePath`）：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `POST` | `/chat-stream` | SSE 流式对话，`data` 为 JSON 帧 |
| `POST` | `/chat-stream/cancel` | 按 `runId` 取消生成 |
| `GET` | `/conversations/page` | 会话分页 |
| `POST` | `/memory/list-by-condition` | 读取某个会话的历史消息 |
| `DELETE` | `/conversations/{conversationId}` | 删除会话 |
| `GET` | `/models` | 可用模型列表 |
| `GET` | `/options` | 思考强度等可选项 |
| `POST` | `/write-operations/execute` | 确认执行结构化写操作 |

流式帧至少支持 `message`、`done`、`error`、`tool_started`、`tool_result`、`tool_error`、`input_required`、`structured_output`，以及 `payloadType: 'knowledge_context'` 的知识库引用。结构化写操作使用 `payloadType: 'write_operation_review'`，表格列支持 `text`、`textarea`、`number`、`boolean`、`select`，并通过 `editable` / `required` 控制编辑与必填。

如果宿主的智能体走 OpenAI Responses（`/v1/responses`）而不是上述协议，应在宿主侧提供一层适配器，不要在组件里再写第二套状态机。

## 宿主依赖

- `vue`、`element-plus`
- `@microsoft/fetch-event-source`（SSE）
- `markdown-it`（助手消息渲染）
- 直连模式不需要 `@ui-kit/http` / `@ui-kit/host`
- 后台模式需要宿主注入 `@ui-kit/http`，并由 `@ui-kit/host` 提供登录态与租户

## 约束

- 组件不读取应用壳的 store、router 或 `@/` 路径；所有宿主差异通过 props 与 `@ui-kit/host` 端口传入。
- 业务专属写操作表单（例如设备建档）不要复制进本组件；宿主可通过结构化输出的通用表格完成，或在自己的业务包里提供专用确认界面。
- 协议纯函数在 [protocol.mjs](protocol.mjs) 与 [responses.mjs](responses.mjs)。
- 单测：`node --test studio/packages/system/system-agent/frontend/components/ai-agent-chat/protocol.test.mjs studio/packages/system/system-agent/frontend/components/ai-agent-chat/responses.test.mjs`。
