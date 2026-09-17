package site.addzero.iot.simulation

internal fun prepareSimulation(configuration: SimulationConfiguration, protocol: SimulationProtocol): SimulationConfiguration {
    val transport = configuration.transport ?: protocol.transports.first()
    require(transport in protocol.transports) { "当前模拟服务不支持传输方式：$transport" }
    if (transport == "serial" && protocol.code == "modbus-rtu") {
        require(configuration.serial.dataBits == 8) { "Modbus RTU 使用 8 个数据位" }
    }
    val points = configuration.points.map { point ->
        val type = point.dataType?.takeIf { it.isNotBlank() }
        require(type == null || type in protocol.dataTypes) { "不支持的数据类型：$type" }
        val source = point.address.trim()
        val address = when {
            protocol.code == "s7" -> {
                val upper = source.uppercase().removePrefix("%")
                val inferred = if (upper.matches(Regex("(?:[MIQ]X?|DB\\d+\\.DBX)\\d+\\.[0-7]"))) "BOOL" else type
                require(':' in upper || inferred != null) { "请为 S7 地址选择数据类型" }
                "%" + if (':' in upper) upper else "$upper:$inferred"
            }
            protocol.code.startsWith("modbus-") && source.count { it == ':' } == 1 -> {
                require(type != null) { "请为 Modbus 地址选择数据类型" }
                "$source:$type"
            }
            else -> source
        }
        if (protocol.code !in setOf("opcua", "mqtt") && type != null) {
            require(address.substringAfterLast(':').substringBefore('[') == type) { "地址中的类型与所选类型不一致" }
        }
        val writable = point.writable && !address.startsWith("discrete-input:") && !address.startsWith("input-register:")
        val writeAddress = if (protocol.code == "mqtt" && writable) point.writeAddress?.takeIf { it.isNotBlank() }
            ?: (address.substringBefore('#') + "/set" + if ('#' in address) "#" + address.substringAfter('#') else "") else point.writeAddress
        point.copy(address = address, writable = writable, dataType = type, writeAddress = writeAddress)
    }
    return configuration.copy(points = points, transport = transport)
}
