import { describe, expect, test } from "bun:test"
import { Context } from "@deepseek-ai/cordis"
import fc from "fast-check"

import { PlcConnectionImpl } from "../backend/connection.ts"
import { Plc4x, pushPlcClient, pushReading, registerPlcClient } from "../backend/index.ts"
import type { PlcClient, PushReading } from "../backend/index.ts"
import { PlcError } from "../shared/errors.ts"
import type { PlcSample } from "../shared/quality.ts"
import type { PlcDataType, PlcScalar } from "../shared/types.ts"
import { FakeTransport } from "./fake-transport.ts"
import { createStubDriver } from "./stub-driver.ts"

const QUALITY_CODE = {
  TIMEOUT: "TIMEOUT",
  TIMED_OUT: "TIMEOUT",
  NOT_FOUND: "NOT_FOUND",
  NO_DATA: "NOT_FOUND",
  INVALID_VALUE: "INVALID_VALUE",
  INVALID_ADDRESS: "INVALID_ADDRESS",
  CONNECTION_LOST: "CONNECTION_LOST",
  CONNECT_FAILED: "CONNECT_FAILED",
  CLOSED: "CLOSED",
} as const

type Payload =
  | { kind: "number", value: number }
  | { kind: "bool", value: boolean }
  | { kind: "text", value: string }
  | { kind: "int", value: bigint }
  | { kind: "bytes", value: Uint8Array }
  | { kind: "nums", value: number[] }
  | { kind: "empty" }
  | { kind: "object", value: Record<string, number> }
  | { kind: "mixed", value: unknown[] }
  | { kind: "null" }
  | { kind: "infinite", value: number }

const payload = fc.oneof(
  fc.double({ noNaN: true, noDefaultInfinity: true, min: -1e6, max: 1e6 }).map((value) => ({ kind: "number" as const, value })),
  fc.boolean().map((value) => ({ kind: "bool" as const, value })),
  fc.string({ maxLength: 24 }).map((value) => ({ kind: "text" as const, value })),
  fc.bigInt({ min: -1_000n, max: 1_000n }).map((value) => ({ kind: "int" as const, value })),
  fc.uint8Array({ maxLength: 8 }).map((value) => ({ kind: "bytes" as const, value })),
  fc.array(fc.integer({ min: -500, max: 500 }), { maxLength: 6 }).map((value) => ({ kind: "nums" as const, value })),
  fc.constant({ kind: "empty" as const }),
  fc.dictionary(fc.string({ minLength: 1, maxLength: 6 }), fc.integer({ min: -20, max: 20 }), { maxKeys: 4 }).map((value) => ({ kind: "object" as const, value })),
  fc.tuple(fc.integer(), fc.string({ maxLength: 8 })).map(([left, right]) => ({ kind: "mixed" as const, value: [left, { right }] })),
  fc.constant({ kind: "null" as const }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY).map((value) => ({ kind: "infinite" as const, value })),
)

function rawOf(item: Payload): unknown {
  switch (item.kind) {
    case "empty":
      return []
    case "null":
      return null
    default:
      return item.value
  }
}

function writeValue(item: Payload): PlcScalar | readonly PlcScalar[] {
  switch (item.kind) {
    case "object":
    case "mixed":
      return JSON.stringify(item.value)
    case "null":
    case "infinite":
      return Number.NaN
    case "empty":
      return []
    default:
      return item.value
  }
}

function wantedValue(item: Payload): {
  dataType: PlcDataType
  value: string | number | bigint | boolean | readonly number[] | null
} {
  switch (item.kind) {
    case "number":
      return { dataType: "double", value: item.value }
    case "bool":
      return { dataType: "bool", value: item.value }
    case "text":
      return { dataType: "string", value: item.value }
    case "int":
      return { dataType: "int64", value: item.value }
    case "bytes":
      return { dataType: "bytes", value: Array.from(item.value) }
    case "nums":
      return { dataType: "double", value: item.value }
    case "empty":
      return { dataType: "double", value: [] }
    case "object":
      return { dataType: "string", value: JSON.stringify(item.value) }
    case "mixed":
      return { dataType: "string", value: JSON.stringify(item.value) }
    case "null":
    case "infinite":
      return { dataType: "double", value: null }
  }
}

function view(sample: PlcSample) {
  return {
    address: sample.address,
    quality: sample.quality,
    dataType: sample.dataType,
    value: sample.value instanceof Uint8Array ? Array.from(sample.value) : sample.value ?? null,
    code: sample.error?.code ?? null,
    message: sample.error?.message ?? null,
    detail: sample.error?.detail ?? null,
    sourceTimestamp: sample.sourceTimestamp ?? null,
  }
}

function facts(sample: PlcSample) {
  const seen = view(sample)
  return {
    address: seen.address,
    quality: seen.quality,
    dataType: seen.dataType,
    value: seen.value,
    code: seen.code,
    message: seen.message,
    detail: seen.detail,
  }
}

function clientOf(hooks: {
  id?: string
  uri?: string
  read?: (address: string) => Promise<PushReading>
  write?: (address: string, value: unknown) => Promise<void>
  watch?: (addresses: readonly string[]) => AsyncIterable<PushReading>
  close?: () => Promise<void>
}): PlcClient {
  return pushPlcClient({
    id: hooks.id ?? "push",
    protocol: "push",
    uri: hooks.uri ?? "push://device",
    read: hooks.read ?? (async (address) => {
      throw new Error(`未实现读 ${address}`)
    }),
    write: hooks.write ?? (async () => {
      throw new Error("未实现写")
    }),
    watch: hooks.watch ?? (async function* () {}),
    close: hooks.close ?? (async () => undefined),
  })
}

async function openPlc(): Promise<Plc4x> {
  const ctx = new Context()
  await ctx.plugin(Plc4x, { enabled: [], timeoutMs: 3_000 })
  const plc = ctx.get("plc")
  if (!(plc instanceof Plc4x)) throw new Error("PLC 服务未就绪")
  return plc
}

describe("connect 客户端", () => {
  test("标量、数组和无法原样保存的值都收成同一种样本", async () => {
    await fc.assert(fc.asyncProperty(payload, async (item) => {
      const raw = rawOf(item)
      const client = clientOf({
        async read() {
          return { address: "p", value: raw, quality: "OK" }
        },
        async write() {},
      })
      const value = wantedValue(item)
      const want = {
        address: "p",
        quality: "good" as const,
        dataType: value.dataType,
        value: value.value,
        code: null,
        message: null,
        detail: null,
      }
      const seen = [facts(await client.read("p")), facts(await client.write("p", writeValue(item)))]
      expect(seen).toEqual([want, want])
    }))
  })

  test("只有 OK 和 good 留值，其余质量丢掉值并带上错误码", async () => {
    const named = Object.keys(QUALITY_CODE)
    await fc.assert(fc.asyncProperty(
      fc.oneof(
        fc.constantFrom("OK", "good", ...named),
        fc.string({ minLength: 1, maxLength: 16 }).filter((quality) => quality !== "OK" && quality !== "good" && !(quality in QUALITY_CODE)),
      ),
      fc.option(fc.string({ minLength: 1, maxLength: 24 }), { nil: undefined }),
      fc.integer({ min: -100, max: 100 }),
      fc.integer({ min: 0, max: 1_700_000_000_000 }),
      async (quality, errorText, value, millis) => {
        const client = clientOf({
          async read() {
            return pushReading("p", {
              value,
              quality,
              sourceTimeMillis: millis,
              ...(errorText === undefined ? {} : { error: errorText }),
            })
          },
        })
        const good = quality === "OK" || quality === "good"
        const code = good ? null : (QUALITY_CODE[quality as keyof typeof QUALITY_CODE] ?? "PROTOCOL_ERROR")
        const seen = view(await client.read("p"))
        expect({
          address: seen.address,
          quality: seen.quality,
          dataType: seen.dataType,
          value: seen.value,
          code: seen.code,
          message: seen.message,
          detail: seen.detail,
          sourceTimestamp: seen.sourceTimestamp,
        }).toEqual({
          address: "p",
          quality: good ? "good" : "bad",
          dataType: "double",
          value: good ? value : null,
          code,
          message: good ? null : (errorText ?? quality),
          detail: good ? null : { quality },
          sourceTimestamp: new Date(millis).toISOString(),
        })
      },
    ))
  })

  test("没有读数、订阅中断、读写抛错都失败，不把缺值写成 0", async () => {
    await fc.assert(fc.asyncProperty(
      fc.string({ minLength: 1, maxLength: 32 }),
      fc.string({ minLength: 1, maxLength: 16 }),
      async (message, address) => {
        const broken = clientOf({
          async read() {
            throw new Error(message)
          },
          async write() {
            throw new Error(message)
          },
          async *watch() {
            throw new Error(message)
          },
        })
        const missing = clientOf({
          async read(target) {
            return pushReading(target, undefined)
          },
        })
        const consume = async () => {
          const seen: string[] = []
          for await (const sample of broken.subscribe([address])) seen.push(sample.address)
          return seen
        }
        const settled = await Promise.allSettled([
          broken.read(address),
          broken.write(address, 1),
          consume(),
        ])
        expect(settled.map((item) => item.status === "rejected" && item.reason instanceof Error ? item.reason.message : item.status)).toEqual([
          message,
          message,
          message,
        ])
        expect(facts(await missing.read(address))).toEqual({
          address,
          quality: "bad",
          dataType: "double",
          value: null,
          code: "NOT_FOUND",
          message: "无读数",
          detail: { quality: "NO_DATA" },
        })
      },
    ), { numRuns: 20 })
  })

  test("订阅按到达顺序吐样本，close 之后迭代结束", async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.record({
        value: fc.double({ noNaN: true, noDefaultInfinity: true, min: -1e6, max: 1e6 }),
        quality: fc.constantFrom("OK", "good", "STALE", "BAD", "NO_DATA", "TIMEOUT", "NOT_FOUND"),
      }), { maxLength: 12 }),
      async (rows) => {
        let closed = false
        const client = clientOf({
          async *watch() {
            for (const row of rows) {
              yield { address: "a", value: row.value, quality: row.quality, error: "过期" }
            }
            if (closed) return
            const gate = Promise.withResolvers<void>()
            await gate.promise
          },
          async close() {
            closed = true
          },
        })
        const iterator = client.subscribe(["a"])[Symbol.asyncIterator]()
        const got = []
        for (const _row of rows) {
          const step = await iterator.next()
          if (step.done === true || step.value === undefined) throw new Error("样本在 close 之前结束")
          got.push(facts(step.value))
        }
        await client.close()
        const stopped = await iterator.next()
        expect({
          done: stopped.done,
          samples: got.map((sample) => ({
            quality: sample.quality,
            value: sample.value,
            code: sample.code,
          })),
        }).toEqual({
          done: true,
          samples: rows.map((row) => {
            const good = row.quality === "OK" || row.quality === "good"
            return {
              quality: good ? "good" : "bad",
              value: good ? row.value : null,
              code: good ? null : (QUALITY_CODE[row.quality as keyof typeof QUALITY_CODE] ?? "PROTOCOL_ERROR"),
            }
          }),
        })
      },
    ))
  })

  test("未知协议拒绝建连，登记失败不会留下池内连接，注销后回到未注册", async () => {
    const plc = await openPlc()
    const names = new Set(plc.protocols())
    await fc.assert(fc.asyncProperty(
      fc.stringMatching(/^[a-z][a-z0-9-]{0,10}$/).filter((scheme) => !names.has(scheme) && scheme !== "push" && scheme !== "boom"),
      async (scheme) => {
        await expect(plc.connect(`${scheme}://127.0.0.1:9`)).rejects.toThrow(/未注册的 PLC 协议/)
        expect(plc.list()).toEqual([])
      },
    ), { numRuns: 15 })

    const removeBoom = registerPlcClient(
      (uri) => uri.startsWith("boom://"),
      async () => {
        throw new Error("建链失败")
      },
    )
    try {
      await expect(plc.connect("boom://device")).rejects.toThrow("建链失败")
      await expect(plc.connect("boom://other")).rejects.toThrow("建链失败")
      expect(plc.list()).toEqual([])
    } finally {
      removeBoom()
    }
    await expect(plc.connect("boom://device")).rejects.toThrow(/未注册的 PLC 协议/)

    let closed = false
    const removePush = registerPlcClient(
      (uri) => uri.startsWith("push://"),
      async (uri) => clientOf({
        id: uri,
        uri,
        async read(address) {
          return { address, value: 4, quality: "OK" }
        },
        async write() {},
        async *watch() {
          yield { address: "a", value: 4, quality: "OK" }
          if (closed) return
          const gate = Promise.withResolvers<void>()
          await gate.promise
        },
        async close() {
          closed = true
        },
      }),
    )
    try {
      const client = await plc.connect("push://device")
      const read = facts(await client.read("a"))
      const iterator = client.subscribe(["a"])[Symbol.asyncIterator]()
      const streamedStep = await iterator.next()
      await client.close()
      const stopped = await iterator.next()
      const streamed = streamedStep.value === undefined ? null : facts(streamedStep.value)
      expect({
        id: client.id,
        protocol: client.protocol,
        read,
        streamed,
        done: stopped.done,
        pooled: plc.list(),
      }).toEqual({
        id: "push://device",
        protocol: "push",
        read: {
          address: "a",
          quality: "good",
          dataType: "double",
          value: 4,
          code: null,
          message: null,
          detail: null,
        },
        streamed: {
          address: "a",
          quality: "good",
          dataType: "double",
          value: 4,
          code: null,
          message: null,
          detail: null,
        },
        done: true,
        pooled: [],
      })
    } finally {
      removePush()
    }
    await expect(plc.connect("push://device")).rejects.toThrow(/未注册的 PLC 协议/)
  })

  test("寄存器订阅遇到坏读数后能被 close 停住，空目标和已关闭连接不再发请求", async () => {
    const goodStub = createStubDriver()
    goodStub.behavior.respond = () => Uint8Array.of(0x00, 0x07)
    const good = new PlcConnectionImpl({
      id: "good",
      driver: goodStub.driver,
      transport: new FakeTransport(() => undefined),
      tags: [{ id: "d0", address: "D0", dataType: "uint16" }],
    })
    const goodIterator = good.subscribe(["d0"])[Symbol.asyncIterator]()
    const goodSample = await goodIterator.next()
    await good.close()
    const goodStopped = await goodIterator.next()

    const badStub = createStubDriver()
    badStub.behavior.failNextRead = new PlcError({ code: "CONNECTION_LOST", message: "对端 RST" })
    const bad = new PlcConnectionImpl({
      id: "bad",
      driver: badStub.driver,
      transport: new FakeTransport(() => undefined),
      tags: [{ id: "d0", address: "D0", dataType: "uint16" }],
    })
    const badIterator = bad.subscribe(["d0"])[Symbol.asyncIterator]()
    const badSample = await badIterator.next()
    await bad.close()
    const badStopped = await badIterator.next()

    const idleStub = createStubDriver()
    idleStub.behavior.respond = () => {
      throw new Error("空订阅不应读寄存器")
    }
    const idle = new PlcConnectionImpl({
      id: "idle",
      driver: idleStub.driver,
      transport: new FakeTransport(() => undefined),
      tags: [{ id: "d0", address: "D0", dataType: "uint16" }],
    })
    const empty = await idle.subscribe([])[Symbol.asyncIterator]().next()
    await idle.close()
    const afterClose = await idle.subscribe(["d0"])[Symbol.asyncIterator]().next()
    const closedIdle = await idle.read("d0")
    const closedGood = await good.read("d0")

    expect({
      good: {
        done: goodSample.done,
        quality: goodSample.value?.quality ?? null,
        value: goodSample.value?.value ?? null,
        stopped: goodStopped.done,
      },
      bad: {
        done: badSample.done,
        quality: badSample.value?.quality ?? null,
        value: badSample.value?.value ?? null,
        code: badSample.value?.error?.code ?? null,
        message: badSample.value?.error?.message ?? null,
        stopped: badStopped.done,
      },
      empty: empty.done,
      afterClose: afterClose.done,
      closed: {
        idle: { quality: closedIdle.quality, code: closedIdle.error?.code ?? null },
        good: { quality: closedGood.quality, code: closedGood.error?.code ?? null },
      },
    }).toEqual({
      good: { done: false, quality: "good", value: 7, stopped: true },
      bad: { done: false, quality: "bad", value: null, code: "CONNECTION_LOST", message: "对端 RST", stopped: true },
      empty: true,
      afterClose: true,
      closed: {
        idle: { quality: "bad", code: "CLOSED" },
        good: { quality: "bad", code: "CLOSED" },
      },
    })
  })
})
