package site.addzero.iot.http

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import site.addzero.iot.device.*
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.HttpTimeoutException
import java.nio.ByteBuffer
import java.time.Duration
import java.util.concurrent.CompletionStage
import java.util.concurrent.ConcurrentHashMap

internal class HttpDeviceSession(private val settings: HttpSettings) : DeviceSession {
    private val client = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(settings.timeoutMillis))
        .followRedirects(HttpClient.Redirect.NEVER).build()
    private val pending = ConcurrentHashMap.newKeySet<java.util.concurrent.CompletableFuture<HttpResponse<ByteArray>>>()
    @Volatile private var closed = false
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> = withTimeoutOrNull(settings.timeoutMillis) {
        check(!closed) { "设备会话已关闭" }
        require(addresses.size <= 500 && addresses.map { it.key }.distinct().size == addresses.size) { "点位最多 500 个且属性标识不能重复" }
        val bindings = addresses.map { it to DocumentAddress.parse(it.address, settings) }
        val readings = mutableMapOf<String, DeviceReading>()
        // 同一资源的点位只请求一次，所有值均来自本轮响应，不保存跨轮响应缓存。
        for ((resource, group) in bindings.groupBy { it.second.resource }) {
            val accept = if (settings.mtconnect) { "application/xml" } else { "application/json" }
            val request = HttpRequest.newBuilder(resource).timeout(Duration.ofMillis(settings.timeoutMillis))
                .header("Accept", accept).GET().build()
            val future = client.sendAsync(request) { LimitedBody() }
            pending.add(future)
            val response = try {
                suspendCancellableCoroutine<HttpResponse<ByteArray>> { continuation ->
                    continuation.invokeOnCancellation { future.cancel(true) }
                    future.whenComplete { value, error ->
                        if (error == null) {
                            continuation.resumeWith(Result.success(value))
                        } else {
                            continuation.resumeWith(Result.failure(error.cause ?: error))
                        }
                    }
                    if (closed) {
                        future.cancel(true)
                    }
                }
            } finally { pending.remove(future) }
            val receivedAt = System.currentTimeMillis()
            val document = DeviceDocument(response.body(), settings.mtconnect)
            group.forEach { (address, binding) ->
                val reading = if (response.statusCode() in 200..299) {
                    document.read(address.key, binding.selector, receivedAt)
                } else {
                    DeviceReading(address.key, null, "HTTP_ERROR", receivedAt, "设备 HTTP 状态 ${response.statusCode()}")
                }
                readings[address.key] = reading
            }
        }
        addresses.map { readings.getValue(it.key) }
    } ?: throw HttpTimeoutException("HTTP 设备读取超时")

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
        throw UnsupportedOperationException("HTTP 文档采集只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("HTTP 文档采集不提供原生方法")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("HTTP 文档采集不提供原生事件")

    override suspend fun close() {
        closed = true
        pending.forEach { it.cancel(true) }
        client.shutdownNow()
    }
}

// 由 JDK 处理 HTTP 传输，限制响应体大小，避免不受控设备响应占满采集宿主内存。
private class LimitedBody : HttpResponse.BodySubscriber<ByteArray> {
    private val delegate = HttpResponse.BodySubscribers.ofByteArray()
    private lateinit var subscription: java.util.concurrent.Flow.Subscription
    private var size = 0L
    override fun getBody(): CompletionStage<ByteArray> = delegate.body
    override fun onSubscribe(value: java.util.concurrent.Flow.Subscription) {
        subscription = value
        delegate.onSubscribe(value)
    }
    override fun onNext(values: List<ByteBuffer>) {
        size += values.sumOf { it.remaining().toLong() }
        if (size > 1_048_576) {
            subscription.cancel()
            delegate.onError(IllegalArgumentException("设备文档超过 1 MiB"))
        } else {
            delegate.onNext(values)
        }
    }
    override fun onError(error: Throwable) = delegate.onError(error)
    override fun onComplete() = delegate.onComplete()
}
