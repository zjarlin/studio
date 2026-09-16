"""PyModbus owns TCP/RTU/ASCII framing, function codes and the server lifecycle."""

import re
from pymodbus import FramerType
from pymodbus.constants import ExcCodes
from pymodbus.client.mixin import ModbusClientMixin
from pymodbus.server import ModbusTcpServer
from pymodbus.simulator import DataType, SimData, SimDevice
from .values import elements, numeric

TYPES = {"INT": "INT16", "UINT": "UINT16", "WORD": "UINT16", "DINT": "INT32",
         "UDINT": "UINT32", "DWORD": "UINT32", "LINT": "INT64", "ULINT": "UINT64",
         "LWORD": "UINT64", "REAL": "FLOAT32", "LREAL": "FLOAT64", "BOOL": "BITS"}
AREAS = {"coil": (0, 1), "discrete-input": (1, 2), "holding-register": (2, 3), "input-register": (3, 4)}
FRAMERS = {"modbus-tcp": FramerType.SOCKET, "modbus-rtu": FramerType.RTU, "modbus-ascii": FramerType.ASCII}


class ModbusDevice:
    def __init__(self, config):
        self.config, self.points, self.server = config, {}, None
        occupied = set()
        self.writable = set()
        for point in config["points"]:
            match = re.fullmatch(r"(coil|discrete-input|holding-register|input-register):(\d+):(\w+)(?:\[(\d+)\])?", point["address"])
            if not match or match[3] not in TYPES:
                raise ValueError("不支持的模拟地址，请使用 coil:1:BOOL 或 holding-register:1:INT 等类型化地址")
            area, function = AREAS[match[1]]
            address, kind, count = int(match[2]) - 1, match[3], int(match[4] or 1)
            if address < 0 or (area < 2) != (kind == "BOOL"):
                raise ValueError("Modbus 地址从 1 开始，线圈/离散输入使用 BOOL")
            spec = (area, function, address, kind, count)
            data = self.encode(spec, point["value"])
            if address + len(data) > 65536:
                raise ValueError("点位超出 Modbus 地址范围")
            positions = {(area, index) for index in range(address, address + len(data))}
            if occupied & positions:
                raise ValueError("模拟点位占用的寄存器或线圈重叠")
            occupied |= positions
            if point.get("writable", True) and area in (0, 2):
                self.writable |= positions
            self.points[point["identifier"]] = spec

    def encode(self, spec, value):
        kind, count = spec[3:]
        values = [numeric(item, kind) for item in elements(value, count)]
        if kind == "BOOL":
            return values
        return ModbusClientMixin.convert_to_registers(values, getattr(ModbusClientMixin.DATATYPE, TYPES[kind]))

    async def start(self):
        # Allocate only configured ranges; unconfigured addresses produce protocol errors.
        blocks = [[], [], [], []]
        for point in self.config["points"]:
            spec = self.points[point["identifier"]]
            data = self.encode(spec, point["value"])
            blocks[spec[0]].append(SimData(spec[2], values=data, datatype=DataType.BITS if spec[0] < 2 else DataType.REGISTERS))
        for index, block in enumerate(blocks):
            if not block:
                block.append(SimData(65535, values=False, datatype=DataType.BITS) if index < 2 else SimData(0, datatype=DataType.INVALID))
        device = SimDevice(self.config["unitId"], tuple(blocks), action=self.authorize)
        self.server = ModbusTcpServer(device, framer=FRAMERS[self.config["protocol"]], address=(self.config["host"], self.config["port"]))
        await self.server.serve_forever(background=True)
        return self.server.transport.sockets[0].getsockname()[1]

    async def update(self, values):
        prepared = [(self.points[key], self.encode(self.points[key], value)) for key, value in values.items()]
        for spec, data in prepared:
            error = await self.server.context.async_setValues(self.config["unitId"], spec[1], spec[2], data)
            if error is not None:
                raise ValueError(f"更新模拟点位失败：{error}")

    async def authorize(self, function, start, address, count, registers, values):
        # SDK 的服务端更新使用读取功能号；网络客户端写入使用写功能号。
        if values is None or function in (1, 2, 3, 4):
            return None
        area = {5: 0, 15: 0, 6: 2, 16: 2, 22: 2, 23: 2}.get(function)
        requested = {(area, index) for index in range(address, address + len(values))}
        if not requested.issubset(self.writable):
            return ExcCodes.ILLEGAL_ADDRESS
        return None

    async def snapshot(self):
        result = {}
        for identifier, spec in self.points.items():
            area, function, address, kind, count = spec
            length = count if kind == "BOOL" else count * ModbusClientMixin.DATATYPE[TYPES[kind]].value[1]
            data = await self.server.context.async_getValues(self.config["unitId"], function, address, length)
            if not isinstance(data, list):
                raise ValueError(f"读取模拟存储失败：{data}")
            value = data if kind == "BOOL" else ModbusClientMixin.convert_from_registers(data, ModbusClientMixin.DATATYPE[TYPES[kind]])
            result[identifier] = value[0] if count == 1 and isinstance(value, list) else value
        return result

    async def stop(self):
        if self.server:
            await self.server.shutdown()
