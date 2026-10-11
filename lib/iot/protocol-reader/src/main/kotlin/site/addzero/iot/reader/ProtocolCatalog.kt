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
            else if (protocolCode in protocolExamples) addAll(setOf(DeviceOperation.READ, DeviceOperation.WRITE, DeviceOperation.OBSERVE))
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
)
