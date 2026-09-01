package site.addzero.platform.core

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow

interface EventBus<T : Any> {
    val events: Flow<T>

    suspend fun publish(event: T)
}

class SharedFlowEventBus<T : Any>(
    extraBufferCapacity: Int = DEFAULT_BUFFER_CAPACITY,
) : EventBus<T> {
    private val mutableEvents = MutableSharedFlow<T>(extraBufferCapacity = extraBufferCapacity)

    override val events: Flow<T> = mutableEvents.asSharedFlow()

    override suspend fun publish(event: T) {
        mutableEvents.emit(event)
    }

    companion object {
        private const val DEFAULT_BUFFER_CAPACITY = 64
    }
}
