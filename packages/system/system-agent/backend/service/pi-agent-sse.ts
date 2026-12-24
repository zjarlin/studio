/**
 * 把 Pi 页面助手会话编成 SSE 响应。和 `PiAgentChatEngine` 分开，方便脱离 HTTP 框架单测；
 * 连接断开时取消对应的 Pi 会话，不让模型继续跑在后台。
 */
import type { PiChatRequest, PiChatSink } from './pi-agent-chat-engine.ts'
import type { AgentToolContext } from './agent-tool-registry.ts'

export interface PiChatStarter {
  start(key: string, request: PiChatRequest, sink: PiChatSink, signal?: AbortSignal, toolContext?: Omit<AgentToolContext, 'signal'>): Promise<void>
  cancel(key: string, runId: string): void
}

export function piChatSseResponse(
  chat: PiChatStarter,
  key: string,
  request: PiChatRequest,
  signal: AbortSignal,
  toolContext?: Omit<AgentToolContext, 'signal'>,
): Response {
  const encoder = new TextEncoder()
  let closed = false
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown): void => {
        if (closed) return
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }
      const finish = (): void => {
        if (closed) return
        closed = true
        try { controller.close() } catch { /* 已取消 */ }
      }
      const abort = (): void => { chat.cancel(key, request.runId); finish() }
      signal.addEventListener('abort', abort, { once: true })
      void chat.start(key, request, {
        text: (delta) => send('text', { text: delta }),
        toolCall: (call) => send('tool_call', call),
        thinking: (delta) => send('thinking', { text: delta }),
        toolStarted: (activity) => send('tool_started', activity),
        toolFinished: (activity) => send('tool_finished', activity),
        done: (text) => { send('done', { text }); finish() },
        error: (message) => { send('error', { message }); finish() },
      }, signal, toolContext).catch((error: unknown) => {
        if (closed) return
        send('error', { message: error instanceof Error ? error.message : String(error) })
        finish()
      })
    },
    cancel() {
      closed = true
      chat.cancel(key, request.runId)
    },
  })
  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
}
