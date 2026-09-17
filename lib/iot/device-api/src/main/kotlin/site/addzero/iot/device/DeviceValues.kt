package site.addzero.iot.device

data class DeviceAddress(val key: String, val address: String) {
    init {
        require(key.isNotBlank() && key.length <= 255) { "属性标识不合法" }
        require(address.isNotBlank() && address.length <= 2048) { "协议地址不合法" }
    }
}

data class DeviceReading(
    val key: String,
    val value: Any?,
    val quality: String,
    val sourceTimeMillis: Long? = null,
    val error: String? = null,
)

data class DeviceWrite(val key: String, val address: String, val value: Any)
enum class WriteAcknowledgement { DEVICE, BROKER, TRANSPORT }
data class DeviceWriteResult(
    val key: String,
    val quality: String,
    val error: String? = null,
    val acknowledgement: WriteAcknowledgement = WriteAcknowledgement.DEVICE,
) {
    val state: String get() = when {
        quality == "UNKNOWN" -> "UNKNOWN"
        quality != "OK" -> "FAILED"
        acknowledgement == WriteAcknowledgement.DEVICE -> "SUCCEEDED"
        else -> "PUBLISHED"
    }
}
data class DeviceInvocation(val objectAddress: String, val methodAddress: String, val arguments: List<Any?> = emptyList())
data class DeviceInvocationResult(val quality: String, val outputs: List<Any?> = emptyList(), val error: String? = null)
data class DeviceEventSubscription(val address: String, val fields: List<String> = emptyList())
data class DeviceObservation(
    val key: String,
    val value: Any?,
    val quality: String,
    val source: ObservationSource,
    val sourceTimeMillis: Long? = null,
    val initial: Boolean = false,
)

enum class ObservationSource { NATIVE_CHANGE, NATIVE_EVENT, POLLING }
