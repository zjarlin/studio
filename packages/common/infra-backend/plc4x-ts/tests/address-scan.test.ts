import { describe, expect, test } from "bun:test"

import { runAddressScan, type AddressCandidate, type AddressScanSource } from "../backend/drivers/address-scan.ts"
import { PlcError } from "../shared/errors.ts"

const candidate = (address: string, group: string): AddressCandidate => ({
  address,
  label: address,
  bytes: 2,
  bit: false,
  group,
})

describe("runAddressScan", () => {
  test("批量非法功能码跳过该组剩余地址，并继续扫描下一组", async () => {
    const candidates = [
      ...Array.from({ length: 65 }, (_, index) => candidate(`coil:${index}`, "coil")),
      candidate("holding:0", "holding"),
      candidate("holding:1", "holding"),
    ]
    const readManyCalls: string[][] = []
    let readCalls = 0
    const invalidFunction = new PlcError({
      code: "DEVICE_ERROR",
      message: "Modbus 异常响应 1（非法功能码）",
      detail: { functionCode: 1, exception: 1 },
    })
    const source: AddressScanSource = {
      protocol: "modbus-tcp",
      enumerable: true,
      exhaustive: true,
      candidates: () => candidates,
      async read() {
        readCalls += 1
        return new Uint8Array([1])
      },
      async readMany(batch) {
        readManyCalls.push(batch.map((item) => item.address))
        if (batch[0]?.group === "coil") throw invalidFunction
        return batch.map(() => new Uint8Array([1, 2]))
      },
      classify(error) {
        return error instanceof PlcError && error.code === "DEVICE_ERROR" && (error.detail as { exception?: number })?.exception === 1
          ? "error"
          : "unknown"
      },
      shouldSkipGroupOnBatchError(error) {
        return error === invalidFunction
      },
    }

    const result = await runAddressScan(source)

    expect(result.complete).toBe(true)
    expect(result.found).toBe(2)
    expect(result.tested).toBe(66)
    expect(readManyCalls).toEqual([
      Array.from({ length: 64 }, (_, index) => `coil:${index}`),
      ["holding:0", "holding:1"],
    ])
    expect(readCalls).toBe(0)
    expect(result.entries.filter((entry) => entry.status === "error")).toHaveLength(64)
  })

  test("超时等不确定错误不跳过整组，继续逐点重试", async () => {
    const candidates = [candidate("coil:0", "coil"), candidate("coil:1", "coil")]
    const timeout = new PlcError({ code: "TIMEOUT", message: "响应超时" })
    let readCalls = 0
    const source: AddressScanSource = {
      protocol: "modbus-tcp",
      enumerable: true,
      exhaustive: true,
      candidates: () => candidates,
      async read() {
        readCalls += 1
        throw timeout
      },
      async readMany() {
        throw timeout
      },
      classify() {
        return "unknown"
      },
      shouldSkipGroupOnBatchError() {
        return false
      },
    }

    const result = await runAddressScan(source)

    expect(result.complete).toBe(true)
    expect(result.found).toBe(0)
    expect(result.tested).toBe(2)
    expect(readCalls).toBe(2)
    expect(result.entries.map((entry) => entry.status)).toEqual(["unknown", "unknown"])
  })
})
