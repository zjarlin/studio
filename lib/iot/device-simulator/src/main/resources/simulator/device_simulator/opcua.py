"""FreeOpcUa asyncua owns the OPC UA address space, sessions and wire protocol."""

from asyncua import Server, ua, uamethod
from asyncua.crypto.cert_gen import setup_self_signed_certificate
from cryptography.x509.oid import ExtendedKeyUsageOID
from pathlib import Path
from tempfile import TemporaryDirectory
from .values import scalar


INTEGER_TYPES = {getattr(ua.VariantType, name): bounds for name, bounds in {
    "SByte": (-128, 127), "Byte": (0, 255), "Int16": (-2**15, 2**15-1), "UInt16": (0, 2**16-1),
    "Int32": (-2**31, 2**31-1), "UInt32": (0, 2**32-1), "Int64": (-2**63, 2**63-1), "UInt64": (0, 2**64-1),
}.items()}


class OpcDevice:
    def __init__(self, config):
        self.config, self.nodes = config, {}
        self.server = Server()
        self.certificates = TemporaryDirectory(prefix="device-simulator-cert-")
        self.types = {}
        self.events = {}
        for point in config["points"]:
            node = ua.NodeId.from_string(point["address"])
            if node.NamespaceIndex < 2 or node.NamespaceIndex > 32:
                raise ValueError("模拟 OPC UA 节点使用 ns=2 至 ns=32")
            value = point["value"]
            entries = value if isinstance(value, list) else [value]
            if not entries or len(entries) > 500:
                raise ValueError("模拟数组须含 1 至 500 个值")
            for item in entries:
                scalar(item)
            kind = ua.VariantType[point["dataType"]] if point.get("dataType") else ua.Variant(entries[0]).VariantType
            self.types[point["identifier"]] = (kind, isinstance(value, list), len(entries))
            self.variant(point["identifier"], value)

    def variant(self, identifier, value):
        kind, array, count = self.types[identifier]
        if isinstance(value, list) != array or (array and len(value) != count):
            raise ValueError("更新值须保持节点原有数组形状")
        normalized = []
        for item in value if array else [value]:
            scalar(item)
            # JSON has one number category; UI serializers need not retain a trailing .0.
            if kind in (ua.VariantType.Float, ua.VariantType.Double) and isinstance(item, (int, float)) and not isinstance(item, bool):
                item = float(item)
            elif kind in INTEGER_TYPES and isinstance(item, float) and item.is_integer():
                item = int(item)
            if kind in INTEGER_TYPES:
                low, high = INTEGER_TYPES[kind]
                if isinstance(item, bool) or not isinstance(item, int) or not low <= item <= high:
                    raise ValueError(f"更新值超出 {kind.name} 范围或类型不符")
            elif kind in (ua.VariantType.Float, ua.VariantType.Double):
                if not isinstance(item, float):
                    raise ValueError("更新值须为浮点数")
            elif ua.Variant(item).VariantType != kind:
                raise ValueError("更新值须保持节点原有数据类型")
            normalized.append(item)
        return ua.Variant(normalized if array else normalized[0], kind)

    async def start(self):
        await self.server.init()
        certificate = Path(self.certificates.name) / "server.der"
        key = Path(self.certificates.name) / "server.pem"
        app_uri = "urn:device-simulator"
        await setup_self_signed_certificate(key, certificate, app_uri, self.config["host"],
                                           [ExtendedKeyUsageOID.SERVER_AUTH], {"commonName": "Device Simulator"})
        await self.server.set_application_uri(app_uri)
        await self.server.load_certificate(certificate)
        await self.server.load_private_key(key)
        self.server.set_endpoint(f'opc.tcp://{self.config["host"]}:{self.config["port"]}/simulator')
        self.server.set_security_policy([ua.SecurityPolicyType.NoSecurity])
        self.server.set_server_name("Device Simulator")
        maximum = max(ua.NodeId.from_string(point["address"]).NamespaceIndex for point in self.config["points"])
        for namespace in range(2, maximum + 1):
            await self.server.register_namespace(f"urn:device-simulator:{namespace}")
        for point in self.config["points"]:
            node_id = ua.NodeId.from_string(point["address"])
            node = await self.server.nodes.objects.add_variable(node_id, point["identifier"], self.variant(point["identifier"], point["value"]))
            await node.write_attribute(ua.AttributeIds.DisplayName, ua.DataValue(ua.Variant(ua.LocalizedText(point.get("name") or point["identifier"]), ua.VariantType.LocalizedText)))
            await node.write_attribute(ua.AttributeIds.Description, ua.DataValue(ua.Variant(ua.LocalizedText(point.get("description", "")), ua.VariantType.LocalizedText)))
            if point.get("writable", True):
                await node.set_writable()
            self.nodes[point["identifier"]] = node
        for action in self.config.get("actions", []):
            if not set(action.get("updates", {})).issubset(self.nodes):
                raise ValueError("动作只能更新已配置点位")
            parent_id = ua.NodeId.from_string(action["objectAddress"])
            parent = self.server.get_node(parent_id)
            try:
                await parent.read_node_class()
            except ua.UaStatusCodeError:
                parent = await self.server.nodes.objects.add_object(parent_id, action["identifier"])
            await parent.add_method(ua.NodeId.from_string(action["methodAddress"]), action["identifier"],
                                    self.method(action),
                                    [ua.VariantType[value] for value in action.get("inputTypes", [])],
                                    [ua.Variant(value).VariantType for value in action.get("outputValues", [])])
        for event in self.config.get("events", []):
            source = ua.NodeId.from_string(event["sourceAddress"])
            self.events[event["identifier"]] = await self.server.get_event_generator(emitting_node=source)
        await self.server.start()
        return self.server.bserver.port

    async def update(self, values):
        prepared = {key: self.variant(key, value) for key, value in values.items()}
        for key, variant in prepared.items():
            await self.nodes[key].write_value(variant)

    async def stop(self):
        await self.server.stop()
        self.certificates.cleanup()

    async def snapshot(self):
        return {key: await node.read_value() for key, node in self.nodes.items()}

    def method(self, action):
        @uamethod
        async def invoke(parent, *arguments):
            if action.get("updates"):
                await self.update(action["updates"])
            return tuple(action.get("outputValues", []))
        return invoke

    async def emit(self, identifier, fields):
        if identifier not in self.events:
            raise ValueError("只能发送已声明的原生事件")
        if set(fields) - {"Message", "Severity", "SourceName"}:
            raise ValueError("原生模拟事件支持 Message、Severity 和 SourceName 字段")
        if "Severity" in fields and (not isinstance(fields["Severity"], int) or not 0 <= fields["Severity"] <= 1000):
            raise ValueError("事件严重程度须为 0 至 1000")
        generator = self.events[identifier]
        for name, value in fields.items():
            setattr(generator.event, name, ua.LocalizedText(value) if name == "Message" else value)
        await generator.trigger()
