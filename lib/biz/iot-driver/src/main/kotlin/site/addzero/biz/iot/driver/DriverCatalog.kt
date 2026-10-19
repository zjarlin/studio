package site.addzero.biz.iot.driver
import site.addzero.iot.driver.*

import org.koin.core.annotation.Single
import site.addzero.biz.iot.ingestion.ThingModelIngestionRuntime

@Single
class DriverCatalog(
    codecs: List<IotCodecSpi>,
    healthContributors: List<DriverHealthContributorSpi>,
    private val ingestionRuntime: ThingModelIngestionRuntime,
) {
    private val codecs = codecs.filter(IotCodecSpi::enabled)
    private val healthContributors = healthContributors.filter(DriverHealthContributorSpi::enabled)
    private val capabilities = codecs
        .flatMap { codec -> codec.capabilities.map { capability -> CapabilityBinding(codec, capability) } }
        .also(::requireUniqueCapabilities)
        .associateBy { binding -> binding.capability.capabilityKey }

    fun listCapabilities(): List<DriverCapabilityDescriptor> = capabilities.values
        .map(CapabilityBinding::capability)
        .sortedWith(compareBy(DriverCapabilityDescriptor::vendor, DriverCapabilityDescriptor::displayName))

    fun requireCapability(capabilityKey: String): DriverCapabilityDescriptor =
        requireBinding(capabilityKey).capability

    fun resolveTransport(capabilityKey: String?, config: tools.jackson.databind.JsonNode): DriverTransport {
        val normalizedKey = capabilityKey?.takeIf(String::isNotBlank)
        if (normalizedKey != null) {
            return requireCapability(normalizedKey).transport
        }
        val transport = config["transport"]?.stringValue()
            ?: throw IllegalArgumentException("通用连接配置缺少 transport")
        return runCatching { DriverTransport.valueOf(transport.uppercase()) }
            .getOrElse { throw IllegalArgumentException("不支持的传输类型: $transport") }
    }

    suspend fun decode(request: DriverDecodeRequest): List<IotEventEnvelope> {
        val capabilityKey = request.capabilityKey?.takeIf(String::isNotBlank)
        val frame = InboundFrame(
            capabilityKey = capabilityKey,
            channel = request.channel,
            payload = request.payload.decode(request.payloadEncoding),
            attributes = request.attributes,
            context = request.context,
        )
        if (capabilityKey == null) {
            return ingestionRuntime.decode(frame, request.config)
        }
        val binding = requireBinding(capabilityKey)
        require(DriverOperation.DECODE in binding.capability.operations) {
            "专有编解码能力不支持解码: $capabilityKey"
        }
        return binding.codec.decode(frame, request.config)
    }

    suspend fun encode(request: DriverEncodeRequest): OutboundFrame {
        val capabilityKey = request.capabilityKey?.takeIf(String::isNotBlank)
        val command = ThingServiceCommand(
            capabilityKey = capabilityKey,
            sourceNodeKey = request.sourceNodeKey,
            thingIdentifier = request.thingIdentifier,
            parameters = request.parameters,
            attributes = request.attributes,
        )
        if (capabilityKey == null) {
            return ingestionRuntime.encode(command, request.config)
        }
        val binding = requireBinding(capabilityKey)
        require(DriverOperation.ENCODE in binding.capability.operations) {
            "专有编解码能力不支持编码: $capabilityKey"
        }
        return binding.codec.encode(command, request.config)
    }

    suspend fun health(request: DriverHealthCheckRequest): DriverHealth {
        requireBinding(request.capabilityKey)
        val contributor = healthContributors.firstOrNull { request.capabilityKey in it.capabilityKeys }
            ?: return DriverHealth("AVAILABLE", "驱动能力已注册，未配置外部健康检查")
        return contributor.check(request.capabilityKey, request.config)
    }

    private fun requireBinding(capabilityKey: String): CapabilityBinding = capabilities[capabilityKey]
        ?: throw IllegalArgumentException("专有编解码能力不存在: $capabilityKey")
}

private fun String.decode(encoding: PayloadEncoding): ByteArray = when (encoding) {
    PayloadEncoding.TEXT -> encodeToByteArray()
    PayloadEncoding.HEX -> decodeHex()
    PayloadEncoding.BASE64 -> java.util.Base64.getDecoder().decode(this)
}

private fun String.decodeHex(): ByteArray {
    val normalized = filterNot(Char::isWhitespace)
    require(normalized.length % 2 == 0) { "HEX 报文长度必须为偶数" }
    require(normalized.all(Char::isHexDigit)) { "HEX 报文包含非法字符" }
    return normalized.chunked(2)
        .map { part -> part.toInt(16).toByte() }
        .toByteArray()
}

private fun Char.isHexDigit(): Boolean = this in '0'..'9' || this in 'a'..'f' || this in 'A'..'F'

private data class CapabilityBinding(
    val codec: IotCodecSpi,
    val capability: DriverCapabilityDescriptor,
)

private fun requireUniqueCapabilities(bindings: List<CapabilityBinding>) {
    val duplicates = bindings.groupingBy { it.capability.capabilityKey }
        .eachCount()
        .filterValues { count -> count > 1 }
        .keys
        .sorted()
    require(duplicates.isEmpty()) { "专有编解码能力编码重复: ${duplicates.joinToString()}" }
}
