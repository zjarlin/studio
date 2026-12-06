import { describe, expect, test } from "bun:test"

import { allDrivers } from "../backend/catalog/driver-catalog.ts"

/**
 * 装配页用 `operations.includes('EVENTS')` 筛选可建原生事件订阅的连接。
 *
 * 后端 `MqttSession` 已实现 `DeviceEventSource`，目录若不声明 EVENTS，已保存的
 * MQTT 事件绑定仍能工作，但新建时界面上选不到这条连接 —— 这是产品能力与目录
 * 声明漂移的典型症状，必须有一条用例钉住。
 */
describe("驱动目录的事件能力", () => {
  test("MQTT 声明 EVENTS，与 mqtt-ts 的事件订阅实现一致", () => {
    const mqtt = allDrivers().find((driver) => driver.driverId === "mqtt")
    expect(mqtt).toBeDefined()
    expect(mqtt?.operations).toContain("EVENTS")
    // 事件能力不替代原有的读写与监控声明。
    expect(mqtt?.operations).toEqual(expect.arrayContaining(["READ", "WRITE", "OBSERVE"]))
    expect(mqtt?.subscriptionBased).toBe(true)
  })

  test("OPC UA 仍声明 EVENTS；不支持结构化事件的驱动不得声明", () => {
    const drivers = allDrivers()
    expect(drivers.find((driver) => driver.driverId === "opcua")?.operations).toContain("EVENTS")
    // plc4x 那批没有原生结构化事件通道，声明 EVENTS 会给出「能选但用不了」的连接。
    for (const driver of drivers) {
      if (driver.driverId.startsWith("plc4x:") || ["fins", "mtsics", "custom-tcp"].includes(driver.driverId)) {
        expect(driver.operations).not.toContain("EVENTS")
      }
    }
  })
})
