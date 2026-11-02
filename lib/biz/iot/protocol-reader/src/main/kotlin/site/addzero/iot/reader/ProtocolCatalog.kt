package site.addzero.iot.reader

import org.apache.plc4x.java.api.PlcDriver
import org.apache.plc4x.java.api.metadata.OptionMetadata
import site.addzero.iot.device.DeviceOperation
import site.addzero.iot.device.DeviceOption
import site.addzero.iot.device.DeviceProtocol

internal fun PlcDriver.descriptor(): DeviceProtocol {
    val info = metadata
    val examples = protocolExamples[protocolCode]
    val nativeSubscription = protocolCode == "iec-60870-5-104"
    return DeviceProtocol(
        protocolCode, protocolName, "plc4x:$protocolCode",
        operations = buildSet {
            if (nativeSubscription) add(DeviceOperation.OBSERVE)
            // 示例只说明地址方言；握手打不通的驱动即便有示例也不能承诺读写。
            else if (protocolCode in protocolExamples && protocolCode !in unreadableProtocols) {
                addAll(setOf(DeviceOperation.READ, DeviceOperation.WRITE, DeviceOperation.OBSERVE))
            }
            if (info.isDiscoverySupported) add(DeviceOperation.DISCOVER)
        },
        transports = info.supportedTransportCodes.sorted(),
        defaultTransport = info.defaultTransportCode.orElse(null),
        options = info.protocolConfigurationOptionMetadata.orElse(null).options(null) +
            info.supportedTransportCodes.flatMap { transport -> info.getTransportConfigurationOptionMetadata(transport).orElse(null).options(transport) },
        connectionExample = examples?.first,
        addressExample = examples?.second,
        subscriptionBased = nativeSubscription,
    )
}

private fun OptionMetadata?.options(transport: String?): List<DeviceOption> = this?.options.orEmpty().map { option ->
    // SDK 的传输元数据使用局部键；连接 URL 必须带传输命名空间。
    val key = if (transport != null && !option.key.startsWith("$transport.")) "$transport.${option.key}" else option.key
    DeviceOption(key, option.type.name, option.isRequired, option.defaultValue.orElse(null)?.toString(),
        option.description, transport, option.isSecret)
}

/** Examples supplement SDK metadata; they never determine which drivers are installed. */
internal val protocolExamples = mapOf(
    "modbus-tcp" to ("modbus-tcp:tcp://127.0.0.1:502?default-unit-identifier=1" to "holding-register:1:INT"),
    "modbus-rtu" to ("modbus-rtu:serial:///dev/ttyUSB0?default-unit-identifier=1" to "holding-register:1:INT"),
    "modbus-ascii" to ("modbus-ascii:serial:///dev/ttyUSB0?default-unit-identifier=1" to "holding-register:1:INT"),
    "s7" to ("s7:cotp://127.0.0.1:102?cotp.remote-rack=0&cotp.remote-slot=1" to "%DB1.DBW0:INT"),
    "opcua" to ("opcua:tcp://127.0.0.1:4840" to "ns=2;s=Temperature"),
    "iec-60870-5-104" to ("iec-60870-5-104:tcp://127.0.0.1:2404" to "1/4001"),
    // 三菱 MC 协议（SLMP 3E 帧）：只支持字设备 D/W/R，位设备 X/Y/M 该版本不实现。
    "slmp" to ("slmp:tcp://127.0.0.1:5000" to "D0:INT"),
    // Allen-Bradley：ab-eth 走 DF1 风格的 N 文件，EtherNet/IP 走标签名；
    // logix 必须关闭「连接式」操作，ProtoForge 只接受未连接式请求。
    "ab-eth" to ("ab-eth://127.0.0.1:44818" to "N7:0:WORD"),
    "eip" to ("eip://127.0.0.1:44818" to "Tag1"),
    "logix" to ("logix://127.0.0.1:44818?force-unconnected-operation=true" to "Tag1"),
)

/**
 * 地址能解析、但连不上（或连上读不到）的驱动。
 *
 * 这些条目仍然保留示例，界面上能填、能离线校验；只是不声明 READ/WRITE，
 * 避免用户配完之后试读永远失败还不知道原因。
 *
 * * `ab-eth` / `eip`：ProtoForge 的 EIP `ListServices` 回包 item 体只有 4 字节，
 *   PLC4X 1.0.0 按 ≥11 字节读取，握手直接失败（属模拟器侧缺陷，见
 *   `docs/iot-refactor/protocol-coverage.md`）。
 */
internal val unreadableProtocols = setOf("ab-eth", "eip")
