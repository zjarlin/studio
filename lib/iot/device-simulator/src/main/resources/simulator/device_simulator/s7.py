"""python-snap7 owns S7comm, COTP, TPKT, sessions and memory-area access."""

import asyncio
import re
import socket
from ctypes import c_char
from snap7.server import Server
from snap7.type import SrvArea
from snap7 import util
from .values import elements, numeric
from .s7_access import MemoryAccess

WIDTHS = {"BOOL": 1, "SINT": 1, "USINT": 1, "BYTE": 1, "CHAR": 1, "INT": 2, "UINT": 2,
          "WORD": 2, "DINT": 4, "UDINT": 4, "DWORD": 4, "REAL": 4, "LREAL": 8}


class S7Device:
    def __init__(self, config):
        self.config, self.points, self.areas = config, {}, {}
        self.server = Server(log=False)
        self.buffers = []
        occupied = set()
        writable = set()
        for point in config["points"]:
            match = re.fullmatch(r"%(?:DB(\d+)\.DB[XBWDL]?|([MIQ])[XBWDL]?)(\d+)(?:\.(\d))?:(\w+)(?:\[(\d+)\])?", point["address"])
            if not match or match[5] not in WIDTHS:
                raise ValueError("不支持的 S7 模拟地址，请使用 %DB1.DBW0:INT、%DB1.DBX2.0:BOOL 等数值地址")
            area = SrvArea.DB if match[1] else {"M": SrvArea.MK, "I": SrvArea.PE, "Q": SrvArea.PA}[match[2]]
            block, offset, bit, kind, count = int(match[1] or 0), int(match[3]), int(match[4] or 0), match[5], int(match[6] or 1)
            if bit > 7 or (kind != "BOOL" and bit):
                raise ValueError("S7 位偏移须为 0 至 7，且仅用于 BOOL")
            length = (bit + count + 7) // 8 if kind == "BOOL" else WIDTHS[kind] * count
            if offset + length > 65536:
                raise ValueError("模拟数据块不得超过 65536 字节")
            key = (area, block)
            positions = {(key, position) for position in range(offset * 8 + bit, offset * 8 + bit + count)} if kind == "BOOL" else {(key, position) for position in range(offset * 8, (offset + length) * 8)}
            if occupied & positions:
                raise ValueError("S7 模拟点位内存重叠")
            occupied |= positions
            if point.get("writable", True):
                writable |= positions
            memory = self.areas.setdefault(key, bytearray())
            memory.extend(b"\0" * max(0, offset + length - len(memory)))
            spec = (key, offset, bit, kind, count)
            self.points[point["identifier"]] = spec
            self.encode(spec, point["value"], memory)
        self.access = MemoryAccess(self.server, self.areas, occupied, writable)

    def encode(self, spec, value, memory):
        _, offset, bit, kind, count = spec
        for index, item in enumerate(elements(value, count)):
            item = numeric(item, kind)
            if kind == "BOOL":
                util.set_bool(memory, offset + (bit + index) // 8, (bit + index) % 8, item)
            else:
                setter = getattr(util, "set_" + kind.lower())
                setter(memory, offset + WIDTHS[kind] * index, item)

    async def start(self):
        for (area, block), memory in self.areas.items():
            buffer = (c_char * len(memory)).from_buffer(memory)
            self.buffers.append(buffer)
            self.server.register_area(area, block, buffer)
        port = self.config["port"]
        if port == 0:
            # Native Snap7 accepts a port but does not expose an OS-assigned port.
            with socket.socket() as reservation:
                reservation.bind((self.config["host"], 0))
                port = reservation.getsockname()[1]
        await asyncio.to_thread(self.server.start_to, self.config["host"], port)
        return port

    async def update(self, values):
        with self.access.lock:
            prepared = {key: bytearray(memory) for key, memory in self.areas.items()}
            for identifier, value in values.items():
                spec = self.points[identifier]
                self.encode(spec, value, prepared[spec[0]])
            for key, memory in self.areas.items():
                memory[:] = prepared[key]

    async def snapshot(self):
        result = {}
        with self.access.lock:
            for identifier, (key, offset, bit, kind, count) in self.points.items():
                memory = self.areas[key]
                values = [util.get_bool(memory, offset + (bit + i) // 8, (bit + i) % 8) if kind == "BOOL"
                          else getattr(util, "get_" + kind.lower())(memory, offset + WIDTHS[kind] * i)
                          for i in range(count)]
                result[identifier] = values[0] if count == 1 else values
        return result

    async def stop(self):
        await asyncio.to_thread(self.server.stop)
        self.server.destroy()
