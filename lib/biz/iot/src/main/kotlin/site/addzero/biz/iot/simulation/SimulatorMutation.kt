package site.addzero.biz.iot.simulation

import org.koin.core.annotation.Single
import site.addzero.biz.iot.simulation.generated.entity.IotSimulator
import site.addzero.platform.crud.entity.service.CrudMutationSpi

/** 运行中的服务必须显式停止，才能删除配置。 */
@Single
class SimulatorMutation(private val store: SimulatorStore) : CrudMutationSpi<IotSimulator> {
    override val entityClass = IotSimulator::class
    override fun beforeDelete(ids: List<Long>) = store.requireStopped(ids)
}
