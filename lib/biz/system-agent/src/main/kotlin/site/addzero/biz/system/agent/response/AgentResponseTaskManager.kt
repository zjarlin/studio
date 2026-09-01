/*
 * 后台 Response 与协程任务的一对一生命周期和取消管理。
 */
package site.addzero.biz.system.agent.response

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.koin.core.annotation.Single
import java.util.concurrent.ConcurrentHashMap

/** 管理后台 Response 的协程生命周期和取消关联。 */
@Single
class AgentResponseTaskManager : AutoCloseable {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val jobs = ConcurrentHashMap<String, Job>()

    fun launch(responseId: String, block: suspend () -> Unit) {
        val job = scope.launch(start = CoroutineStart.LAZY) {
            try {
                block()
            } finally {
                jobs.remove(responseId)
            }
        }
        val previous = jobs.putIfAbsent(responseId, job)
        if (previous != null) {
            job.cancel()
            throw IllegalStateException("Response $responseId 已存在后台任务")
        }
        job.start()
    }

    fun cancel(responseId: String): Boolean {
        val job = jobs[responseId]?.takeIf(Job::isActive) ?: return false
        job.cancel()
        return true
    }

    override fun close() {
        scope.cancel()
        jobs.clear()
    }
}
