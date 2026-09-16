"""One uniform lifecycle above existing server SDKs."""


class Simulator:
    def __init__(self, config):
        self.config = config
        self.identifiers = {point["identifier"] for point in config["points"]}
        protocol = config["protocol"]
        if protocol.startswith("modbus-"):
            from .modbus import ModbusDevice
            self.device = ModbusDevice(config)
        elif protocol == "s7":
            from .s7 import S7Device
            self.device = S7Device(config)
        elif protocol == "opcua":
            from .opcua import OpcDevice
            self.device = OpcDevice(config)
        else:
            raise ValueError("不支持的模拟协议")

    async def start(self):
        port = await self.device.start()
        host = "127.0.0.1" if self.config["host"] == "0.0.0.0" else self.config["host"]
        protocol = self.config["protocol"]
        options = f'?default-unit-identifier={self.config["unitId"]}' if protocol.startswith("modbus-") else "?remote-rack=0&remote-slot=1&controller-type=S7_1200" if protocol == "s7" else "/simulator?discovery=false&security-policy=NONE&message-security=NONE&tls.verify=false"
        transport = "cotp" if protocol == "s7" else "tcp"
        return {"connectionString": f"{protocol}:{transport}://{host}:{port}{options}", "port": port}

    async def update(self, values):
        if not values or not set(values).issubset(self.identifiers):
            raise ValueError("只能更新已配置的模拟点位")
        await self.device.update(values)

    async def stop(self):
        await self.device.stop()

    async def emit(self, identifier, fields):
        if self.config["protocol"] != "opcua":
            raise ValueError("当前协议不提供原生事件，请通过点位变化触发配置的条件事件")
        await self.device.emit(identifier, fields)
