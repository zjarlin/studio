import { pushPlcClient, pushReading, registerPlcClient } from "../index.ts"
import type { PushReading } from "../index.ts"

import { parseBrokerSettings } from "../../shared/mqtt/broker-settings.ts"
import { readingOf } from "../../shared/mqtt/message-inbox.ts"
import { parseTopicAddress } from "../../shared/mqtt/topic-address.ts"
import { MqttSession } from "./mqtt-session.ts"

registerPlcClient(
  (uri) => /^mqtt:(tcp|ssl):\/\//i.test(uri) || /^mqtts?:\/\//i.test(uri),
  async (uri) => {
    const connectionString = /^mqtt:\/\//i.test(uri)
      ? `mqtt:tcp://${uri.slice(uri.indexOf("://") + 3)}`
      : /^mqtts:\/\//i.test(uri)
        ? `mqtt:ssl://${uri.slice(uri.indexOf("://") + 3)}`
        : uri
    const settings = parseBrokerSettings({
      name: connectionString,
      driverId: "mqtt",
      protocolCode: "mqtt",
      connectionString,
      timeoutMillis: 3_000,
    })
    const session = new MqttSession(settings)
    await session.connect()
    return pushPlcClient({
      id: settings.broker,
      protocol: "mqtt",
      uri: connectionString,
      async read(address) {
        const readings = await session.read([address])
        return pushReading(address, readings[0])
      },
      async write(address, value) {
        await session.write(address, value)
      },
      async *watch(addresses): AsyncGenerator<PushReading> {
        const parsed = []
        const topics: string[] = []
        for (const address of addresses) {
          const topicAddress = parseTopicAddress(address)
          parsed.push(topicAddress)
          if (!topics.includes(topicAddress.topic)) topics.push(topicAddress.topic)
        }
        if (topics.length === 0) return
        try {
          for await (const frame of session.frames(topics)) {
            for (const address of parsed) {
              if (address.topic !== frame.channel) continue
              const receivedAt = Number(frame.attributes.receivedAt)
              yield pushReading(address.raw, readingOf(address, {
                topic: frame.channel,
                payload: frame.payload,
                receivedAt: Number.isFinite(receivedAt) ? receivedAt : Date.now(),
                retained: frame.attributes.retained === "true",
              }, settings.maxAgeMillis))
            }
          }
        } catch (error) {
          if (error instanceof Error && error.message === "MQTT 会话已关闭") return
          throw error
        }
      },
      close: () => session.close(),
    })
  },
)
