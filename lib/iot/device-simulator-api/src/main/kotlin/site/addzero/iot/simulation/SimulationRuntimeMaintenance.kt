package site.addzero.iot.simulation

/** 宿主业务层提供模拟器实例维护，协议引擎和生命周期启动器不依赖具体业务模型。 */
interface SimulationRuntimeMaintenance {
    /** 回收无效实例并维护状态，返回本轮标记过期的实例数。 */
    suspend fun reap(): Int

    /** 停止当前宿主持有的实例并释放资源；重复调用应保持幂等。 */
    suspend fun shutdown()
}
