package site.addzero.iot.reader

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.apache.plc4x.java.api.PlcConnection
import org.apache.plc4x.java.api.model.PlcConsumerRegistration
import org.apache.plc4x.java.api.model.PlcSubscriptionHandle
import org.apache.plc4x.java.api.types.PlcResponseCode
import site.addzero.iot.device.*
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.ExecutionException

internal class IndustrialDeviceSession(
    private val connection: PlcConnection,
    private val timeoutMillis: Long,
) : DeviceSession {
    private val mutex = Mutex()
    private val observers = ConcurrentHashMap<Any, () -> Unit>()
    @Volatile private var closed = false
    override val capabilities: Set<DeviceOperation> = buildSet {
        if (connection.metadata.isReadSupported) addAll(setOf(DeviceOperation.READ, DeviceOperation.OBSERVE))
        if (connection.metadata.isWriteSupported) add(DeviceOperation.WRITE)
        if (connection.metadata.isSubscribeSupported) add(DeviceOperation.OBSERVE)
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> = locked(DeviceOperation.READ) {
        require(addresses.isNotEmpty() && addresses.size <= 500) { "读取点位须为 1 至 500 个" }
        require(addresses.map { it.key }.distinct().size == addresses.size) { "属性标识不能重复" }
        // 寄存器取位（DI 网关常见形态）：PLC4X 不接受 `<区>:<地址>.<位>`，这里改为读整寄存器再取位。
        val bits = addresses.associateWith { RegisterBitAddress.parse(it.address) }
        val builder = connection.readRequestBuilder()
        addresses.forEach { address ->
            val bit = bits.getValue(address)
            builder.addTagAddress(address.key, bit?.registerAddress ?: address.address)
        }
        val response = await(builder.build().execute())
        addresses.map { address ->
            val quality = response.getResponseCode(address.key)
            if (quality != PlcResponseCode.OK) {
                return@map DeviceReading(address.key, null, quality.name, error = "设备返回 ${quality.name}")
            }
            val raw = response.getPlcValue(address.key)?.neutralValue()
            val bit = bits.getValue(address)
            if (bit == null) {
                return@map DeviceReading(address.key, raw, quality.name)
            }
            // 取位失败要显式报错，不能悄悄返回一个假布尔值。
            runCatching { bitOf(raw, bit.bit, address.address) }
                .fold(
                    onSuccess = { DeviceReading(address.key, it, quality.name) },
                    onFailure = { DeviceReading(address.key, null, "INVALID_VALUE", sourceTimeMillis = null, error = it.message) },
                )
        }
    }

    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> = locked(DeviceOperation.WRITE) {
        require(values.isNotEmpty() && values.size <= 500) { "写入点位须为 1 至 500 个" }
        require(values.map { it.key }.distinct().size == values.size) { "属性标识不能重复" }
        // 取位写入单独处理（read-modify-write），其余走普通整值写入。
        val bitWrites = values.map { it to RegisterBitAddress.parse(it.address) }
        val plain = bitWrites.filter { it.second == null }.map { it.first }
        val bits = bitWrites.mapNotNull { (v, b) -> b?.let { v to it } }
        val results = mutableMapOf<String, DeviceWriteResult>()
        bits.forEach { (value, bit) ->
            results[value.key] = writeBit(bit, value.address, value.key, value.value)
        }
        if (plain.isEmpty()) {
            return@locked values.map { requireNotNull(results[it.key]) { "缺少写入结果：${it.key}" } }
        }
        val builder = connection.writeRequestBuilder()
        plain.forEach { value ->
            val raw = value.value
            val items = if (raw is List<*>) raw.toTypedArray() else arrayOf(raw)
            builder.addTagAddress(value.key, value.address, *items)
        }
        val response = try {
            await(builder.build().execute())
        } catch (error: TimeoutException) {
            plain.forEach { results[it.key] = DeviceWriteResult(it.key, "UNKNOWN", "写入响应超时，结果不确定，请回读确认；禁止自动重试") }
            return@locked values.map { results.getValue(it.key) }
        } catch (error: ExecutionException) {
            if (generateSequence<Throwable>(error) { it.cause }.none { it is TimeoutException }) throw error
            plain.forEach { results[it.key] = DeviceWriteResult(it.key, "UNKNOWN", "驱动未收到写入确认，请回读确认；禁止自动重试") }
            return@locked values.map { results.getValue(it.key) }
        }
        plain.forEach { value ->
            val quality = response.getResponseCode(value.key)
            results[value.key] = DeviceWriteResult(value.key, quality.name, if (quality == PlcResponseCode.OK) null else "设备返回 ${quality.name}")
        }
        values.map { results.getValue(it.key) }
    }

    /**
     * 取位写入：单个寄存器打包多路 DI 时，直接写整寄存器会覆盖同寄存器其它位。
     * 必须先读回当前值，只翻转目标位，再整写回去（read-modify-write）。
     *
     * 与 [read]/[write] 不同，这里在**同一把锁内**完成读与写：`mutex` 不可重入，
     * 复用 [read] 会死锁；而且分成两次加锁会让其它协程插入到读写之间，破坏原子性。
     */
    private suspend fun writeBit(bit: RegisterBitAddress, address: String, key: String, value: Any): DeviceWriteResult {
        val desired = value as? Boolean
            ?: when (value) {
                is Number -> value.toLong() != 0L
                is String -> when (value.trim().lowercase()) {
                    "true", "1", "on" -> true
                    "false", "0", "off" -> false
                    else -> null
                }
                else -> null
            }
            ?: return DeviceWriteResult(key, "INVALID_VALUE", "取位写入只接受布尔值：$value", WriteAcknowledgement.DEVICE)

        // 1) 读回整寄存器
        val readBuilder = connection.readRequestBuilder()
        readBuilder.addTagAddress(key, bit.registerAddress)
        val current = try {
            await(readBuilder.build().execute())
        } catch (error: TimeoutException) {
            return DeviceWriteResult(key, "UNKNOWN", "回读寄存器超时，未做任何写入；请重试", WriteAcknowledgement.DEVICE)
        }
        val readQuality = current.getResponseCode(key)
        if (readQuality != PlcResponseCode.OK) {
            return DeviceWriteResult(key, readQuality.name, "回读寄存器失败（${readQuality.name}），未做任何写入", WriteAcknowledgement.DEVICE)
        }
        val merged = try {
            mergedRegisterValue(current.getPlcValue(key)?.neutralValue(), bit.bit, desired, address)
        } catch (error: IllegalArgumentException) {
            return DeviceWriteResult(key, "INVALID_VALUE", "${error.message}（未做任何写入）", WriteAcknowledgement.DEVICE)
        }

        // 2) 只把目标位改掉后整写回去
        val writeBuilder = connection.writeRequestBuilder()
        writeBuilder.addTagAddress(key, bit.registerAddress, merged)
        val response = try {
            await(writeBuilder.build().execute())
        } catch (error: TimeoutException) {
            return DeviceWriteResult(key, "UNKNOWN", "写入响应超时，结果不确定，请回读确认；禁止自动重试", WriteAcknowledgement.DEVICE)
        } catch (error: ExecutionException) {
            if (generateSequence<Throwable>(error) { it.cause }.none { it is TimeoutException }) throw error
            return DeviceWriteResult(key, "UNKNOWN", "驱动未收到写入确认，请回读确认；禁止自动重试", WriteAcknowledgement.DEVICE)
        }
        val quality = response.getResponseCode(key)
        return if (quality == PlcResponseCode.OK) {
            DeviceWriteResult(key, "OK", null, WriteAcknowledgement.DEVICE)
        } else {
            DeviceWriteResult(key, quality.name, "设备返回 ${quality.name}", WriteAcknowledgement.DEVICE)
        }
    }

    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("此驱动不提供原生方法调用，可配置显式写入动作")

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> =
        if (!connection.metadata.isReadSupported && connection.metadata.isSubscribeSupported) observeNative(addresses)
        else observePolling(addresses, intervalMillis)

    private fun observePolling(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis in 100..86_400_000) { "观察周期不合法" }
        var previous = emptyMap<String, DeviceReading>()
        var initial = true
        while (currentCoroutineContext().isActive && !closed) {
            val values = read(addresses)
            values.filter { previous[it.key]?.let { old -> old.value == it.value && old.quality == it.quality } != true }
                .forEach { emit(DeviceObservation(it.key, it.value, it.quality, ObservationSource.POLLING, it.sourceTimeMillis, initial)) }
            previous = values.associateBy { it.key }
            initial = false
            delay(intervalMillis)
        }
    }

    // 订阅型驱动直接消费 SDK 回调；IEC104 的事件键是协议地址，不能当成平台属性键。
    private fun observeNative(addresses: List<DeviceAddress>): Flow<DeviceObservation> = callbackFlow {
        require(addresses.isNotEmpty() && addresses.size <= 500) { "观察点位须为 1 至 500 个" }
        require(addresses.map { it.key }.distinct().size == addresses.size) { "属性标识不能重复" }
        val observer = Any()
        val registrations = mutableListOf<PlcConsumerRegistration>()
        val handles = mutableListOf<PlcSubscriptionHandle>()
        val initial = ConcurrentHashMap.newKeySet<String>()
        var monitor: kotlinx.coroutines.Job? = null
        try {
            locked(DeviceOperation.OBSERVE) {
                observers[observer] = { close(IllegalStateException("设备会话已关闭")) }
                val builder = connection.subscriptionRequestBuilder()
                addresses.forEach { builder.addChangeOfStateTagAddress(it.key, it.address) }
                val response = await(builder.build().execute())
                addresses.forEach { address ->
                    val quality = response.getResponseCode(address.key)
                    require(quality == PlcResponseCode.OK) { "点位 ${address.key} 订阅失败：$quality" }
                    val handle = requireNotNull(response.getSubscriptionHandle(address.key)) { "驱动未返回订阅句柄" }
                    handles.add(handle)
                    registrations.add(handle.register { event ->
                        try {
                            event.tagNames.forEach { tag ->
                                val code = event.getResponseCode(tag)
                                val native = if (code == PlcResponseCode.OK) event.getPlcValue(tag) else null
                                val quality = if (code == PlcResponseCode.OK) native?.subscriptionQuality() ?: "INVALID_DATA" else code.name
                                val value = if (quality == "OK") native?.neutralValue() else null
                                val observation = DeviceObservation(address.key, value, quality, ObservationSource.NATIVE_CHANGE,
                                    event.timestamp.toEpochMilli(), initial.add(address.key))
                                val sent = trySend(observation)
                                if (sent.isFailure && !sent.isClosed) close(IllegalStateException("设备订阅缓冲已满，请重新连接以恢复采集"))
                            }
                        } catch (error: Exception) { close(error) }
                    })
                }
            }
            monitor = launch {
                while (isActive) {
                    delay(250)
                    if (!connection.isConnected) {
                        close(IllegalStateException("设备连接已断开，请重新建立会话"))
                        break
                    }
                }
            }
            awaitClose { }
        } finally {
            observers.remove(observer)
            monitor?.cancel()
            withContext(NonCancellable + Dispatchers.IO) {
                mutex.withLock {
                    registrations.forEach { it.unregister() }
                    if (!closed && connection.isConnected && handles.isNotEmpty()) {
                        await(connection.unsubscriptionRequestBuilder().addHandles(handles).build().execute())
                    }
                }
            }
        }
    }

    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("此驱动不提供原生事件订阅")

    override suspend fun close() = withContext(NonCancellable + Dispatchers.IO) {
        mutex.withLock {
            if (!closed) {
                closed = true
                observers.values.forEach { it() }
                observers.clear()
                connection.close()
            }
        }
    }

    private suspend fun <T> locked(operation: DeviceOperation, block: suspend () -> T): T = withContext(Dispatchers.IO) {
        mutex.withLock {
            check(!closed) { "设备会话已关闭" }
            check(connection.isConnected) { "设备连接已断开，请重新建立会话" }
            require(operation in capabilities) { "设备连接不支持 $operation" }
            block()
        }
    }

    private suspend fun <T> await(future: CompletableFuture<out T>): T = try {
        runInterruptible { future.get(timeoutMillis, TimeUnit.MILLISECONDS) }
    } finally {
        if (!future.isDone) future.cancel(true)
    }
}
