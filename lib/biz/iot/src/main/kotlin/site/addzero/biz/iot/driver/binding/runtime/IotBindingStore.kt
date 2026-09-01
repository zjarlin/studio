package site.addzero.biz.iot.driver.binding.runtime

import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.koin.core.annotation.Single
import site.addzero.biz.iot.driver.binding.generated.entity.*
import site.addzero.platform.core.CallContextProvider

interface IotBindingStore {
    fun findConnections(ownerNodeIds: Set<Long>): List<IotConnectionBindingRecord>

    fun findThingBindings(ownerNodeIds: Set<Long>): List<IotThingBindingRecord>
}

@Single
class IotBindingStoreImpl(
    private val sqlClient: KSqlClient,
    private val callContextProvider: CallContextProvider,
) : IotBindingStore {
    override fun findConnections(ownerNodeIds: Set<Long>): List<IotConnectionBindingRecord> {
        if (ownerNodeIds.isEmpty()) {
            return emptyList()
        }
        return sqlClient.createQuery(IotDriverBinding::class) {
            where(table.ownerNodeId valueIn ownerNodeIds)
            where(table.deleted eq 0)
            where(table.status eq 1)
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table)
        }.execute().map { binding ->
            IotConnectionBindingRecord(
                id = binding.id,
                ownerNodeId = binding.ownerNodeId,
                revision = binding.updateTime?.toString() ?: binding.id.toString(),
                capabilityKey = binding.capabilityKey,
                capabilityVersion = binding.capabilityVersion,
                configuration = binding.configuration,
            )
        }
    }

    override fun findThingBindings(ownerNodeIds: Set<Long>): List<IotThingBindingRecord> {
        if (ownerNodeIds.isEmpty()) {
            return emptyList()
        }
        return sqlClient.createQuery(IotThingBinding::class) {
            where(table.ownerNodeId valueIn ownerNodeIds)
            where(table.deleted eq 0)
            where(table.status eq 1)
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table, table.thingModelId)
        }.execute().mapNotNull { row ->
            val binding = row._1
            val thingModelId = row._2 ?: return@mapNotNull null
            IotThingBindingRecord(
                id = binding.id,
                ownerNodeId = binding.ownerNodeId,
                thingModelId = thingModelId,
                connectionBindingId = binding.connectionBindingId,
                capabilityKey = binding.capabilityKey,
                capabilityVersion = binding.capabilityVersion,
                configuration = binding.configuration,
            )
        }
    }
}
