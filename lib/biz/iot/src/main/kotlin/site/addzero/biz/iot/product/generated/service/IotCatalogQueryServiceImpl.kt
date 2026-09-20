package site.addzero.biz.iot.product.generated.service
import site.addzero.iot.driver.*

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.isNotNull
import org.babyfish.jimmer.sql.kt.ast.expression.max
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.koin.core.annotation.Single
import site.addzero.biz.iot.device.PowerTopologyCategoryType
import site.addzero.biz.iot.device.generated.dto.DeviceNodeTypeTreeOutput
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.device.generated.entity.address
import site.addzero.biz.iot.device.generated.entity.createTime
import site.addzero.biz.iot.device.generated.entity.updateTime

@Single
class IotCatalogQueryServiceImpl(
    private val sqlClient: KSqlClient,
) : IotCatalogQueryService {
    override suspend fun findPowerTopologyCategoryTypeTree(): List<DeviceNodeTypeTreeOutput> =
        buildPowerTopologyCategoryTypeTree()

    override suspend fun findRecentDeviceAddresses(): List<String> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(IotDevice::class) {
            where(table.address.isNotNull())
            where(table.address ne "")
            groupBy(table.address)
            orderBy(max(table.updateTime).desc(), max(table.createTime).desc())
            select(table.address)
        }.limit(RECENT_ADDRESS_LIMIT).execute().filterNotNull()
    }
}

internal fun buildPowerTopologyCategoryTypeTree(): List<DeviceNodeTypeTreeOutput> {
    val nodesByType = PowerTopologyCategoryType.entries.associateWith { categoryType ->
        DeviceNodeTypeTreeOutput(
            code = categoryType.code,
            desc = categoryType.desc,
        )
    }
    val lowVoltageNode = nodesByType.getValue(PowerTopologyCategoryType.LOW_VOLTAGE).copy(
        children = listOf(
            nodesByType.getValue(PowerTopologyCategoryType.SWITCH),
            nodesByType.getValue(PowerTopologyCategoryType.CABLE),
            nodesByType.getValue(PowerTopologyCategoryType.CABINET),
        ),
    )
    return listOf(
        nodesByType.getValue(PowerTopologyCategoryType.SUBSTATION).copy(
            children = listOf(lowVoltageNode),
        ),
    )
}

private const val RECENT_ADDRESS_LIMIT = 10
