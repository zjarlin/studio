import { expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { ACQUISITION, type PlcSample } from "../../shared/index.ts"
import { acquisitionProvider } from "../provider.ts"
import { grpcAcquisition, httpAcquisition } from "../remote.ts"
import { localAcquisition } from "../local.ts"

const point = { deviceId: 'demo', tagId: 'level' }
const sample: PlcSample = { tagId: 'level', address: 'holding:0', dataType: 'uint16', value: 0,
  quality: 'good', timestamp: '2025-01-01T00:00:00.000Z' }

test('两个作用域可以用不同协议；服务只通过 shared 契约访问', async () => {
  const root = new Context()
  const a = root.isolate(ACQUISITION)
  const b = root.isolate(ACQUISITION)
  const http = await a.plugin(httpAcquisition, {
    endpoint: "/read",
    fetch: async (url, init) => {
      expect(url).toBe("/read")
      expect(init.method).toBe("POST")
      expect(JSON.parse(String(init.body))).toEqual(point)
      return Response.json({ level: 0 })
    },
    decode(body) { expect(body).toEqual({ level: 0 }); return sample },
  })
  const rpc = await b.plugin(grpcAcquisition, {
    call: async (ref) => {
      expect(ref).toEqual(point)
      return { reading: 12 }
    },
    decode: (reply: { reading: number }) => ({ ...sample, value: reply.reading }),
  })
  const reader = a.get(ACQUISITION)
  try {
    expect(await reader!.readPoint(point)).toEqual(sample)
    expect((await b.get(ACQUISITION)!.readPoint(point)).value).toBe(12)
    await http.dispose()
    expect((await b.get(ACQUISITION)!.readPoint(point)).value).toBe(12)
  } finally {
    await http.dispose()
    await rpc.dispose()
  }
})

test('HTTP 失败不被翻译为零值或成功样本', async () => {
  const ctx = new Context()
  const fiber = await ctx.plugin(httpAcquisition, { endpoint: "/read",
    fetch: async () => new Response(null, { status: 503 }), decode: () => sample })
  try { await expect(ctx.get(ACQUISITION)!.readPoint(point)).rejects.toThrow("503") }
  finally { await fiber.dispose() }
})

test('本地实现不启动 HTTP 或占用宿主的 plc 服务', async () => {
  const ctx = new Context()
  const fiber = await ctx.plugin(localAcquisition, { devices: {} })
  try {
    expect(ctx.get('plc')).toBeUndefined()
    await expect(ctx.get(ACQUISITION)!.readPoint(point)).rejects.toThrow("未配置")
  } finally { await fiber.dispose() }
})

test('宿主自定义实现也通过函数插件注册', async () => {
  const ctx = new Context()
  const service = { readPoint: async () => sample }
  const fiber = await ctx.plugin(acquisitionProvider, service)
  try {
    expect(await ctx.get(ACQUISITION)!.readPoint(point)).toBe(sample)
  } finally { await fiber.dispose() }
})
