package site.addzero.biz.iot.assembly

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.runtime.DeviceConnections
import site.addzero.iot.runtime.DeviceExecutions

@Single
class DeviceOperations(private val database: AssemblyDatabase, private val reader: AssemblyReader,
    private val store: OperationStore, private val client: DeviceClient) {
    suspend fun preview(owner: AssemblyOwner, keys: Set<String>? = null) = withContext(Dispatchers.IO) {
        require(owner.kind == AssemblyKind.DEVICE) { "真实试读仅适用于设备，产品模板请使用离线校验" }
        val view = reader.get(owner)
        val connections = DeviceConnections(client)
        try { DeviceExecutions(reader.plan(view), connections).read(keys) }
        finally { connections.close() }
    }

    suspend fun execute(owner: AssemblyOwner, kind: String, input: DeviceOperationInput): DeviceOperationRecord = withContext(Dispatchers.IO) {
        require(owner.kind == AssemblyKind.DEVICE && kind in setOf("WRITE", "INVOKE")) { "只有设备支持执行操作" }
        val view = reader.get(owner)
        // A replay returns its original record even after configuration changed.
        val claimed = store.claim(view, kind, input)
        if (!claimed.created) return@withContext claimed.record
        if (!view.configuration.enabled || view.revision != input.expectedRevision) return@withContext store.fail(claimed.record.id, "REJECTED", "设备未启用或配置已修改")
        val connections = DeviceConnections(client)
        try {
            database.operationTransaction { connection ->
                if (!connection.isCurrent(view)) return@operationTransaction store.complete(connection, claimed.record.id, "REJECTED", "设备已停用或配置已修改")
                val execution = DeviceExecutions(reader.plan(view), connections)
                if (kind == "WRITE") {
                    val result = execution.write(input.key, requireNotNull(input.value) { "写入值不能为空" })
                    store.complete(connection, claimed.record.id, result.state, result)
                } else {
                    val result = execution.invoke(input.key, input.value)
                    store.complete(connection, claimed.record.id, result.state, result)
                }
            }
        } catch (error: CancellationException) {
            withContext(NonCancellable) { store.fail(claimed.record.id, "UNKNOWN", "操作被中断，设备是否执行需人工确认；不会自动重试") }
            throw error
        } catch (error: Exception) {
            store.fail(claimed.record.id, "UNKNOWN", "操作结果未确认（${error.javaClass.simpleName}）；不会自动重试")
        } finally { connections.close() }
    }
}
