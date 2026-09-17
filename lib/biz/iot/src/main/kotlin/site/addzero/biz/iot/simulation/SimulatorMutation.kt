package site.addzero.biz.iot.simulation

import org.koin.core.annotation.Single
import site.addzero.biz.iot.simulation.generated.entity.*
import site.addzero.iot.simulation.DeviceSimulator
import site.addzero.platform.persistence.loaded
import site.addzero.platform.crud.entity.service.CrudMutationSpi

/** 运行中的服务必须显式停止，才能删除配置。 */
@Single
class SimulatorMutation(private val store: SimulatorStore, private val engine: DeviceSimulator) : CrudMutationSpi<IotSimulator> {
    override val entityClass = IotSimulator::class
    override fun prepareCreate(entity: IotSimulator) = IotSimulator(entity) { name = "设备模拟器" }
    override fun prepareUpdate(entity: IotSimulator): IotSimulator {
        val id = requireNotNull(entity.loaded("id") { id })
        val code = store.configuration(id).configuration?.protocol
        val protocol = engine.protocols().find { it.code == code }
        return IotSimulator(entity) { name = protocol?.let { it.name + " 模拟器" } ?: "设备模拟器" }
    }
    override fun prepareUpsert(entity: IotSimulator) = if (entity.loaded("id") { id } == null) prepareCreate(entity) else prepareUpdate(entity)
    override fun beforeDelete(ids: List<Long>) = store.requireStopped(ids)
}
