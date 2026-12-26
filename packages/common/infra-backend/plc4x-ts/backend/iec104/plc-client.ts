import { pushPlcClient, pushReading, registerPlcClient } from "../index.ts"
import type { PushReading } from "../index.ts"

import { parseIec104Connection } from "../../shared/iec104/settings.ts"
import { Iec104Session } from "./session.ts"

registerPlcClient(
  (uri) => /^(?:iec-?60870-5-104|iec-?104|iec_60870_5_104)(?::tcp)?:\/\//i.test(uri),
  async (uri) => {
    const session = new Iec104Session(parseIec104Connection(uri, 3_000))
    await session.connect()
    return pushPlcClient({
      id: uri,
      protocol: "iec104",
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
