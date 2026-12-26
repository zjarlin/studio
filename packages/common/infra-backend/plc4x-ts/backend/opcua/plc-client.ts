import { pushPlcClient, pushReading, registerPlcClient } from "../index.ts"
import type { PushReading } from "../index.ts"

import { opcUaCertificateStore } from "./opcua-client.ts"
import { OpcUaSession } from "./opcua-session.ts"

const timeoutMs = 3_000

registerPlcClient(
  (uri) => /^opc\.tcp:\/\//i.test(uri) || /^opcua:tcp:\/\//i.test(uri),
  async (uri) => {
    const session = new OpcUaSession({
      name: uri,
      driverId: "opcua",
      protocolCode: "opcua",
      connectionString: uri,
      timeoutMillis: timeoutMs,
    }, timeoutMs, opcUaCertificateStore())
    await session.connect()
    return pushPlcClient({
      id: uri,
      protocol: "opcua",
      uri,
      async read(address) {
        const readings = await session.read([address])
        return pushReading(address, readings[0])
      },
      async write(address, value) {
        await session.write(address, value)
      },
      async *watch(addresses): AsyncGenerator<PushReading> {
        for await (const event of session.values(addresses)) {
          yield pushReading(event.address, event.reading)
        }
      },
      close: () => session.close(),
    })
  },
)
