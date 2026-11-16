package site.addzero.iot.opcua

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import org.eclipse.milo.opcua.sdk.client.OpcUaClient
import org.eclipse.milo.opcua.sdk.client.SessionActivityListener
import org.eclipse.milo.opcua.sdk.client.UaSession
import org.eclipse.milo.opcua.stack.core.types.builtin.DataValue
import org.eclipse.milo.opcua.stack.core.types.builtin.NodeId
import org.eclipse.milo.opcua.stack.core.types.builtin.Variant
import org.eclipse.milo.opcua.stack.core.types.enumerated.TimestampsToReturn
import org.eclipse.milo.opcua.stack.core.types.structured.CallMethodRequest
import site.addzero.iot.device.*
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

internal class NodeDeviceSession(
    internal val client: OpcUaClient,
    private val timeoutMillis: Long,
) : DeviceSession {
    private val closed = AtomicBoolean(false)
    private val closing = ConcurrentHashMap<Any, () -> Unit>()

    /**
     * 会话是否处于激活状态。
     *
     * Milo 的订阅在断线后可能既不报错也不推送，观察流会静默挂住，宿主以为设备还在线。
     * 用 SDK 的会话活动事件跟踪状态，订阅流按 250ms 监视它，一旦失活就终止 Flow，
     * 让 DeviceConnections 失效并由后续采集周期重新建会话（与 PLC4X 侧 isConnected 监视一致）。
     */
    internal val sessionActive = AtomicBoolean(true)

    private val activityListener = object : SessionActivityListener {
        override fun onSessionActive(session: UaSession) {
            sessionActive.set(true)
        }

        override fun onSessionInactive(session: UaSession) {
            sessionActive.set(false)
        }
    }

    init {
        // connect() 成功后才构造本会话，初始 active=true；后续重连/失活由监听器更新。
        client.addSessionActivityListener(activityListener)
    }

    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.WRITE, DeviceOperation.INVOKE, DeviceOperation.OBSERVE, DeviceOperation.EVENTS)

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        checkOpen()
        val nodes = addresses.map { NodeId.parse(it.address) }
        val response = await(client.readValuesAsync(0.0, TimestampsToReturn.Both, nodes))
        return addresses.zip(response).map { (address, value) ->
            DeviceReading(address.key, value.value.value.neutral(), value.statusCode.quality(), value.sourceTime?.javaInstant?.toEpochMilli())
        }
    }

    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> {
        checkOpen()
        val nodes = values.map { NodeId.parse(it.address) }
        val existing = await(client.readValuesAsync(0.0, TimestampsToReturn.Neither, nodes))
        val data = values.zip(existing).map { (value, previous) -> DataValue(Variant(value.value.asNative(previous.value.value))) }
        return values.zip(await(client.writeValuesAsync(nodes, data))).map { (value, code) -> DeviceWriteResult(value.key, code.quality()) }
    }

    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult {
        checkOpen()
        val request = CallMethodRequest(NodeId.parse(action.objectAddress), NodeId.parse(action.methodAddress),
            action.arguments.map { Variant(it) }.toTypedArray())
        val response = requireNotNull(await(client.callAsync(listOf(request))).results).single()
        return DeviceInvocationResult(response.statusCode.quality(), response.outputArguments.orEmpty().map { it.value.neutral() })
    }

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long) = observeNodes(addresses, intervalMillis)
    override fun events(subscription: DeviceEventSubscription) = observeEvents(subscription)

    override suspend fun close() = withContext(NonCancellable + Dispatchers.IO) {
        if (closed.compareAndSet(false, true)) {
            runCatching { client.removeSessionActivityListener(activityListener) }
            closing.values.forEach { it() }
            closing.clear()
            runInterruptible { client.disconnect() }
        }
        Unit
    }

    internal fun checkOpen() { check(!closed.get()) { "设备会话已关闭" } }
    internal fun onClose(callback: () -> Unit): () -> Unit {
        val key = Any()
        closing[key] = callback
        if (closed.get()) { closing.remove(key); callback() }
        return { closing.remove(key) }
    }

    private suspend fun <T> await(pending: CompletableFuture<T>): T {
        return try {
            runInterruptible(Dispatchers.IO) { pending.get(timeoutMillis, TimeUnit.MILLISECONDS) }
        } finally {
            if (!pending.isDone) pending.cancel(true)
        }
    }
}
