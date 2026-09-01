package site.addzero.biz.iot
import site.addzero.iot.driver.*

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.alarm.generated.entity.IotFaultAlarm
import site.addzero.biz.iot.command.generated.entity.IotDeviceCommandLog
import site.addzero.biz.iot.event.generated.entity.IotDeviceEvent
import site.addzero.biz.iot.inspection.plan.generated.entity.IotPatrolPlan
import site.addzero.biz.iot.inspection.point.generated.entity.IotPatrolPoint
import site.addzero.biz.iot.inspection.route.generated.entity.IotPatrolRoute
import site.addzero.biz.iot.maintenance.generated.entity.IotMaintenancePlan
import site.addzero.biz.iot.prediction.generated.entity.PowerFaultPrediction
import site.addzero.biz.iot.protocol.generated.entity.IotProtocol
import site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord
import site.addzero.biz.iot.rule.generated.entity.IotRule
import site.addzero.biz.iot.thing.generated.entity.IotThingModel
import site.addzero.biz.iot.threshold.generated.entity.IotThresholdConfig
import site.addzero.platform.persistence.model.BaseDeleted

class LowcodeLogicalDeletionGenerationTest {
    @Test
    fun `IoT 实体继承逻辑删除能力`() {
        val entityTypes = listOf(
            IotDeviceCommandLog::class.java,
            IotDeviceEvent::class.java,
            IotFaultAlarm::class.java,
            IotMaintenancePlan::class.java,
            IotPatrolPlan::class.java,
            IotPatrolPoint::class.java,
            IotPatrolRoute::class.java,
            IotProtocol::class.java,
            IotRepairTaskRecord::class.java,
            IotRule::class.java,
            IotThingModel::class.java,
            IotThresholdConfig::class.java,
            PowerFaultPrediction::class.java,
        )

        assertTrue(entityTypes.all(BaseDeleted::class.java::isAssignableFrom))
        assertFalse(entityTypes.any { type -> type.declaredMethods.any { method -> method.name == "getDeleted" } })
    }
}
