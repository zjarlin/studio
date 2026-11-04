package site.addzero.platform.core

/** 由应用生命周期托管的周期任务。 */
interface ScheduledJob {
    /** Krontab 调度表达式。 */
    val schedule: String

    /** 执行一次任务。 */
    suspend fun execute()
}
