import { describe, expect, test } from "bun:test"
import {
  DESKTOP_TOOL_DEFINITION,
  OpenAICompatGateway,
  SseParser,
  buildChatCompletionsUrl,
  buildOpenAIRequest,
  collectGatewayEvents,
  type FrameSnapshot,
  type GatewayFetch,
} from "../shared/gateway/openai-compat.ts"

function response(body: string, contentType = "text/event-stream"): Response {
  return new Response(body, { status: 200, headers: { "content-type": contentType } })
}

function sse(...events: unknown[]): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n"
}

const frame = (value: string): FrameSnapshot => ({ image: value, width: 100, height: 80, mimeType: "image/png" })

describe("OpenAI compatible URL and request", () => {
  test("builds the endpoint without duplicating version paths", () => {
    expect(buildChatCompletionsUrl("https://example.test/v1")).toBe("https://example.test/v1/chat/completions")
    expect(buildChatCompletionsUrl("https://example.test/v1/")).toBe("https://example.test/v1/chat/completions")
    expect(buildChatCompletionsUrl("https://example.test/v1beta")).toBe("https://example.test/v1beta/chat/completions")
    expect(buildChatCompletionsUrl("https://example.test/api/v1")).toBe("https://example.test/api/v1/chat/completions")
    expect(buildChatCompletionsUrl("https://example.test/v1/chat/completions/")).toBe("https://example.test/v1/chat/completions")
    expect(buildChatCompletionsUrl("https://example.test")).toBe("https://example.test/v1/chat/completions")
  })

  test("includes the desktop function tool and does not put the key in JSON", () => {
    const request = buildOpenAIRequest({
      baseUrl: "https://example.test/v1",
      model: "vision-model",
      apiKey: "secret",
      messages: [{ role: "user", content: "look" }],
    })
    expect(request.url).toBe("https://example.test/v1/chat/completions")
    expect(request.init.headers).toEqual({
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
      Authorization: "Bearer secret",
    })
    expect(request.payload.model).toBe("vision-model")
    expect(request.payload.tool_choice).toEqual({ type: "function", function: { name: "desktop" } })
    expect((request.payload.tools as unknown[])[0]).toEqual(DESKTOP_TOOL_DEFINITION)
    expect((DESKTOP_TOOL_DEFINITION.function.parameters.properties.steps as { minItems: number; maxItems: number }).minItems).toBe(1)
    expect((DESKTOP_TOOL_DEFINITION.function.parameters.properties.steps as { minItems: number; maxItems: number }).maxItems).toBe(8)
  })
})

describe("SSE", () => {
  test("handles CRLF, comments, multi-line data, and split UTF-8 bytes", () => {
    const parser = new SseParser()
    const bytes = new TextEncoder().encode(": comment\r\ndata: {\"text\":\"你\r\ndata: 好\"}\r\n\r\ndata: [DONE]\r\n\r\n")
    const first = parser.feed(bytes.subarray(0, 18))
    const second = parser.feed(bytes.subarray(18))
    expect([...first, ...second, ...parser.finish()]).toEqual(['{"text":"你\n好"}', "[DONE]"])
  })

  test("flushes an event without a final newline", () => {
    const parser = new SseParser()
    expect(parser.feed("data: one\n\ndata: two")).toEqual(["one"])
    expect(parser.finish()).toEqual(["two"])
  })
})

describe("streaming gateway", () => {
  test("passes AbortSignal and parses tool-call argument deltas", async () => {
    const controller = new AbortController()
    let receivedSignal: AbortSignal | undefined
    const fetcher: GatewayFetch = async (_url, init) => {
      receivedSignal = init?.signal as AbortSignal
      return response(sse(
        { choices: [{ delta: { tool_calls: [{
          index: 0,
          id: "call-1",
          type: "function",
          function: { name: "desktop", arguments: '{"steps":[{"type":"click","x":10,' },
        }] } }] },
        { choices: [{ delta: { tool_calls: [{
          index: 0,
          function: { arguments: '"y":20},{"type":"done","text":"Saved"}]}' },
        }] } }] },
      ))
    }
    const gateway = new OpenAICompatGateway({ baseUrl: "https://example.test/v1", model: "v", fetch: fetcher })
    const events = await collectGatewayEvents(gateway, { task: "save", signal: controller.signal })
    expect(receivedSignal).toBe(controller.signal)
    expect(events.some((event) => event.type === "action" && event.actions[0]?.type === "click")).toBe(true)
    expect(events.some((event) => event.type === "done" && event.action?.type === "done")).toBe(true)
  })

  test("parses incremental JSON content and stops after a terminal action", async () => {
    const fetcher: GatewayFetch = async () => response(sse(
      { choices: [{ delta: { content: '{"thought":"ready","steps":[{"type":"done","text":"ok"}]}' } }] },
      { choices: [{ delta: { content: '{"steps":[{"type":"click","x":1,"y":2}]}' } }] },
    ))
    const gateway = new OpenAICompatGateway({ baseUrl: "https://example.test", model: "v", fetch: fetcher })
    const events = await collectGatewayEvents(gateway, { task: "finish" })
    expect(events.some((event) => event.type === "thought" && event.text === "ready")).toBe(true)
    expect(events.some((event) => event.type === "done" && event.action?.type === "done")).toBe(true)
    expect(events.some((event) => event.type === "action" && event.actions[0]?.type === "click")).toBe(false)
  })

  test("parses complete compact lines and terminal commands", async () => {
    const fetcher: GatewayFetch = async () => response(sse(
      { choices: [{ delta: { content: "click 10 20 Save\n" } }] },
      { choices: [{ delta: { content: "done Saved\n" } }] },
    ))
    const gateway = new OpenAICompatGateway({ baseUrl: "https://example.test", model: "v", format: "compact", fetch: fetcher })
    const events = await collectGatewayEvents(gateway, { task: "save" })
    expect(events.some((event) => event.type === "action" && event.actions[0]?.type === "click")).toBe(true)
    expect(events.some((event) => event.type === "done" && event.action?.type === "done")).toBe(true)
  })

  test("supports JSON responses and provider errors", async () => {
    const fetcher: GatewayFetch = async () => response(JSON.stringify({ choices: [{ message: { content: "finished" } }] }), "application/json")
    const gateway = new OpenAICompatGateway({ baseUrl: "https://example.test", model: "v", fetch: fetcher })
    const events = await collectGatewayEvents(gateway, { task: "x" })
    expect(events.some((event) => event.type === "message" && event.text === "finished")).toBe(true)

    const errorGateway = new OpenAICompatGateway({
      baseUrl: "https://example.test", model: "v", fetch: async () => response(sse({ error: { message: "bad model" } })),
    })
    await expect(collectGatewayEvents(errorGateway, { task: "x" })).rejects.toThrow("bad model")
  })
})

describe("stateful history and latest frame", () => {
  test("reuses history, reset clears it, and latest-frame wins", async () => {
    const bodies: JsonRecord[] = []
    const fetcher: GatewayFetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as JsonRecord)
      return response(sse({ choices: [{ delta: { content: "{\"steps\":[{\"type\":\"click\",\"x\":1,\"y\":2}]}" } }] }))
    }
    const gateway = new OpenAICompatGateway({ baseUrl: "https://example.test", model: "v", latestFrame: true, fetch: fetcher })
    await collectGatewayEvents(gateway, { task: "first", frame: frame("old") })
    gateway.setLatestFrame(frame("new"))
    await collectGatewayEvents(gateway, { task: "second" })
    const firstMessages = bodies[0]?.messages as unknown[]
    const secondMessages = bodies[1]?.messages as unknown[]
    expect(firstMessages.length).toBe(1)
    expect(secondMessages.length).toBeGreaterThan(firstMessages.length)
    expect(JSON.stringify(secondMessages)).toContain("new")
    expect(JSON.stringify(secondMessages)).not.toContain("old")
    gateway.reset()
    await collectGatewayEvents(gateway, { task: "after reset" })
    expect((bodies[2]?.messages as unknown[]).length).toBe(1)
  })
})

type JsonRecord = Record<string, unknown>
