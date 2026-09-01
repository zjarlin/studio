package site.addzero.iot.driver

import site.addzero.platform.plugin.Plugin
import tools.jackson.databind.JsonNode

interface IotCodecSpi : Plugin {
    val capabilities: List<DriverCapabilityDescriptor>

    suspend fun decode(frame: InboundFrame, config: JsonNode): List<IotEventEnvelope>

    suspend fun encode(command: ThingServiceCommand, config: JsonNode): OutboundFrame
}
