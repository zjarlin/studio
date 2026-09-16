"""Private line-delimited JSON control channel; stdout contains responses only."""

import asyncio
import json
import logging
import sys
from .engine import Simulator


def reply(**data):
    print(json.dumps(data, allow_nan=False), flush=True)


async def main():
    simulator = None
    try:
        line = await asyncio.to_thread(sys.stdin.readline)
        simulator = Simulator(json.loads(line))
        endpoint = await simulator.start()
        reply(ok=True, **endpoint)
        while line := await asyncio.to_thread(sys.stdin.readline):
            try:
                message = json.loads(line)
                if message["operation"] == "snapshot":
                    reply(ok=True, values=await simulator.device.snapshot())
                    continue
                if message["operation"] == "stop":
                    break
                if message["operation"] == "update":
                    await simulator.update(message["values"])
                elif message["operation"] == "event":
                    await simulator.emit(message["identifier"], message["fields"])
                else:
                    raise ValueError("不支持的模拟操作")
                reply(ok=True)
            except Exception as error:
                reply(ok=False, error=str(error)[:1000])
    except Exception as error:
        reply(ok=False, error=str(error)[:1000])
    finally:
        if simulator:
            await simulator.stop()


logging.basicConfig(stream=sys.stderr, level=logging.WARNING)
asyncio.run(main())
