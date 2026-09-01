package site.addzero.biz.system.agent.response.execution

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * 将运行阶段的状态转换收敛为稳定轨迹项，同时保留并行工具调用。
 */
class AgentRunTrace(
    private val idPrefix: String,
    private val observer: suspend (AgentRunTraceItem) -> Unit = {},
) {
    private val mutex = Mutex()
    private val activeItems = mutableMapOf<AgentRunIdentity, String>()
    private val items = linkedMapOf<String, AgentRunTraceItem>()
    private var nextItemIndex = 0

    suspend fun record(event: AgentRunEvent) {
        mutex.withLock {
            val identity = AgentRunIdentity(event.phase, event.key)
            val itemId = when (event.state) {
                AgentRunState.RUNNING -> activeItems.getOrPut(identity, ::nextItemId)
                else -> activeItems.remove(identity) ?: nextItemId()
            }
            val item = AgentRunTraceItem(
                id = itemId,
                phase = event.phase,
                state = event.state,
                label = event.label,
                key = event.key,
            )
            items[itemId] = item
            observer(item)
        }
    }

    suspend fun snapshot(): List<AgentRunTraceItem> = mutex.withLock {
        items.values.toList()
    }

    private fun nextItemId(): String {
        val index = nextItemIndex++
        return "run_${idPrefix.removePrefix("resp_")}_$index"
    }
}

private data class AgentRunIdentity(
    val phase: AgentRunPhase,
    val key: String?,
)
