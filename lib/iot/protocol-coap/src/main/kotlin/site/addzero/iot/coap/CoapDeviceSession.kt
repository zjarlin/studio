package site.addzero.iot.coap

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import org.eclipse.californium.core.CoapClient
import org.eclipse.californium.core.CoapHandler
import org.eclipse.californium.core.CoapResponse
import org.eclipse.californium.core.coap.Request
import org.eclipse.californium.core.config.CoapConfig
import org.eclipse.californium.core.network.CoapEndpoint
import org.eclipse.californium.elements.config.Configuration
import org.eclipse.californium.elements.config.UdpConfig
import site.addzero.iot.device.*
import tools.jackson.databind.ObjectMapper
import java.net.InetSocketAddress
import java.net.URI
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

internal class CoapDeviceSession(private val settings: CoapSettings) : DeviceSession {
    private val endpoint = CoapEndpoint.Builder().setConfiguration(configuration())
        .setInetSocketAddress(InetSocketAddress(0)).build().apply { start() }
    private val mapper = ObjectMapper()
    private val pending = ConcurrentHashMap.newKeySet<Request>()
    @Volatile private var closed = false
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> = withTimeoutOrNull(settings.timeoutMillis) {
        check(!closed) { "设备会话已关闭" }
        require(addresses.size <= 500 && addresses.map { it.key }.distinct().size == addresses.size) { "点位最多 500 个且属性标识不能重复" }
        val bindings = addresses.map { it to ResourceAddress.parse(it.address, settings) }
        val readings = mutableMapOf<String, DeviceReading>()
        for ((resource, group) in bindings.groupBy { it.second.resource }) {
            val response = request(resource)
            val document = runCatching {
                require(response.payload.size <= 1_048_576) { "CoAP 文档超过 1 MiB" }
                requireNotNull(mapper.readTree(response.payload)) { "设备返回空文档" }
            }
            for ((address, binding) in group) {
                val reading = if (!response.isSuccess) {
                    DeviceReading(address.key, null, "COAP_ERROR", error = "设备 CoAP 状态 ${response.code}")
                } else {
                    try {
                        val node = document.getOrThrow().at(binding.pointer)
                        require(!node.isMissingNode && !node.isNull) { "响应缺少配置字段" }
                        val value = mapper.convertValue(node, Any::class.java)
                        require(value !is Double || value.isFinite()) { "设备返回非有限数值" }
                        DeviceReading(address.key, value, "OK")
                    } catch (error: Exception) {
                        DeviceReading(address.key, null, "INVALID_DATA", error = "CoAP 文档或点位值不合法：${error.javaClass.simpleName}")
                    }
                }
                readings[address.key] = reading
            }
        }
        addresses.map { readings.getValue(it.key) }
    } ?: throw TimeoutException("CoAP 设备读取超时")

    private suspend fun request(resource: URI): CoapResponse {
        val request = Request.newGet()
        val client = CoapClient(resource).setEndpoint(endpoint).setTimeout(settings.timeoutMillis)
        pending.add(request)
        try {
            return suspendCancellableCoroutine { continuation ->
                val completed = AtomicBoolean(false)
                continuation.invokeOnCancellation {
                    completed.set(true)
                    request.cancel()
                }
                client.advanced(object : CoapHandler {
                    override fun onLoad(response: CoapResponse) {
                        if (completed.compareAndSet(false, true)) {
                            continuation.resumeWith(Result.success(response))
                        }
                    }
                    override fun onError() {
                        val cause = request.sendError ?: request.onResponseError ?: IllegalStateException("CoAP 请求未完成，请重新采集")
                        if (completed.compareAndSet(false, true)) {
                            continuation.resumeWith(Result.failure(cause))
                        }
                    }
                }, request)
                if (closed) {
                    request.cancel()
                }
            }
        } finally {
            pending.remove(request)
            client.shutdown()
        }
    }

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis in 100..86_400_000) { "观察周期不合法" }
        var previous = emptyMap<String, DeviceReading>()
        var initial = true
        while (currentCoroutineContext().isActive) {
            val values = read(addresses)
            values.filter { previous[it.key]?.let { old -> old.value == it.value && old.quality == it.quality } != true }
                .forEach { emit(DeviceObservation(it.key, it.value, it.quality, ObservationSource.POLLING, it.sourceTimeMillis, initial)) }
            previous = values.associateBy { it.key }
            initial = false
            delay(intervalMillis)
        }
    }

    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> =
        throw UnsupportedOperationException("CoAP JSON 采集只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("CoAP JSON 采集不提供原生方法")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("CoAP JSON 采集不提供原生事件")

    override suspend fun close() {
        closed = true
        pending.forEach { it.cancel() }
        endpoint.destroy()
    }
}

private fun configuration(): Configuration {
    CoapConfig.register()
    UdpConfig.register()
    return Configuration().set(CoapConfig.MAX_RESOURCE_BODY_SIZE, 1_048_576)
        .set(CoapConfig.PROTOCOL_STAGE_THREAD_COUNT, 1)
        .set(UdpConfig.UDP_RECEIVER_THREAD_COUNT, 1).set(UdpConfig.UDP_SENDER_THREAD_COUNT, 1)
}
