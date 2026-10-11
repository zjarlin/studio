package site.addzero.iot.bacnet

import com.serotonin.bacnet4j.LocalDevice
import com.serotonin.bacnet4j.ResponseConsumer
import com.serotonin.bacnet4j.apdu.AckAPDU
import com.serotonin.bacnet4j.exception.BACnetException
import com.serotonin.bacnet4j.exception.BACnetTimeoutException
import com.serotonin.bacnet4j.npdu.ip.IpNetworkBuilder
import com.serotonin.bacnet4j.npdu.ip.IpNetworkUtils
import com.serotonin.bacnet4j.service.acknowledgement.AcknowledgementService
import com.serotonin.bacnet4j.service.acknowledgement.ReadPropertyAck
import com.serotonin.bacnet4j.service.confirmed.ReadPropertyRequest
import com.serotonin.bacnet4j.transport.DefaultTransport
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import site.addzero.iot.device.*
import java.net.DatagramSocket
import java.net.InetAddress
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

internal class BacnetDeviceSession(private val settings: BacnetSettings) : DeviceSession {
    private val closed = AtomicBoolean(false)
    private val pending = ConcurrentHashMap.newKeySet<(Throwable) -> Unit>()
    private val readLock = Mutex()
    private lateinit var local: LocalDevice
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    suspend fun initialize() = withContext(Dispatchers.IO) {
        val port = if (settings.localPort == 0) {
            // SDK 把绑定端口也用于初始化广播，不能直接传 0；竞争占用时显式报告绑定失败。
            DatagramSocket(0, InetAddress.getByName(settings.localAddress)).use { it.localPort }
        } else {
            settings.localPort
        }
        val network = IpNetworkBuilder().withLocalBindAddress(settings.localAddress).withPort(port)
            .withBroadcast("255.255.255.255", 0).build()
        val transport = DefaultTransport(network)
        transport.timeout = settings.timeoutMillis.toInt()
        transport.retries = 0
        local = LocalDevice(settings.localDeviceId, transport)
        local.initialize()
        currentCoroutineContext().ensureActive()
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        validateAddresses(addresses)
        return withTimeoutOrNull(settings.timeoutMillis) {
            readLock.withLock {
                check(!closed.get()) { "设备会话已关闭" }
                addresses.map { address -> readPoint(address) }
            }
        } ?: throw TimeoutException("BACnet 设备读取超时")
    }

    private suspend fun readPoint(address: DeviceAddress): DeviceReading {
        val binding = BacnetAddress.parse(address.address)
        val response = try {
            request(binding)
        } catch (error: BacnetPointException) {
            return DeviceReading(address.key, null, "BACNET_ERROR", error = error.message)
        }
        return try {
            require(response.eventObjectIdentifier == binding.objectId && response.propertyIdentifier == binding.propertyId &&
                response.propertyArrayIndex == binding.arrayIndex) { "BACnet 响应与请求点位不匹配" }
            val value = response.getValue<com.serotonin.bacnet4j.type.Encodable>().toDeviceValue()
            DeviceReading(address.key, value, "OK")
        } catch (error: IllegalArgumentException) {
            DeviceReading(address.key, null, "INVALID_DATA", error = error.message)
        }
    }

    private suspend fun request(binding: BacnetAddress): ReadPropertyAck {
        val remote = withContext(Dispatchers.IO) { IpNetworkUtils.toAddress(settings.host, settings.port) }
        var onClose: ((Throwable) -> Unit)? = null
        try {
            return suspendCancellableCoroutine { continuation ->
                val completed = AtomicBoolean(false)
                fun complete(result: Result<ReadPropertyAck>) {
                    if (completed.compareAndSet(false, true)) {
                        continuation.resumeWith(result)
                    }
                }
                val fail: (Throwable) -> Unit = { complete(Result.failure(it)) }
                onClose = fail
                pending.add(fail)
                continuation.invokeOnCancellation { completed.set(true) }
                if (closed.get()) {
                    fail(IllegalStateException("设备会话已关闭"))
                }
                if (continuation.isActive) {
                    val request = ReadPropertyRequest(binding.objectId, binding.propertyId, binding.arrayIndex)
                    try {
                        local.send(remote, request, object : ResponseConsumer {
                            override fun success(ack: AcknowledgementService) {
                                val result = if (ack is ReadPropertyAck) Result.success(ack) else
                                    Result.failure(IllegalStateException("BACnet 返回非读取响应"))
                                complete(result)
                            }
                            override fun fail(ack: AckAPDU) {
                                fail(BacnetPointException("BACnet 设备拒绝读取：$ack"))
                            }
                            override fun ex(error: BACnetException) {
                                val cause = if (error is BACnetTimeoutException) {
                                    TimeoutException("BACnet 设备未响应").apply { initCause(error) }
                                } else IOException("BACnet 通信失败：${error.message}", error)
                                fail(cause)
                            }
                        })
                    } catch (error: Exception) {
                        fail(error)
                    }
                }
            }
        } finally {
            onClose?.let { pending.remove(it) }
        }
    }

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis in 100..86_400_000) { "观察周期不合法" }
        var previous = emptyMap<String, DeviceReading>()
        var initial = true
        while (currentCoroutineContext().isActive) {
            val values = read(addresses)
            for (value in values) {
                if (previous[value.key]?.let { it.value == value.value && it.quality == value.quality } != true) {
                    emit(DeviceObservation(value.key, value.value, value.quality, ObservationSource.POLLING, initial = initial))
                }
            }
            previous = values.associateBy { it.key }
            initial = false
            delay(intervalMillis)
        }
    }

    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> =
        throw UnsupportedOperationException("BACnet 适配器当前只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("BACnet 适配器不提供方法调用")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("BACnet 适配器不提供原生事件或 COV")

    override suspend fun close() {
        if (!closed.compareAndSet(false, true)) {
            return
        }
        pending.forEach { it(IllegalStateException("设备会话已关闭")) }
        if (::local.isInitialized) {
            withContext(NonCancellable + Dispatchers.IO) { local.terminate(2, TimeUnit.SECONDS) }
        }
    }
}

private class BacnetPointException(message: String) : Exception(message)
