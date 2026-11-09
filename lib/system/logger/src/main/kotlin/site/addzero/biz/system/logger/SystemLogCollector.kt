package site.addzero.biz.system.logger

import kotlinx.coroutines.CoroutineName
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.koin.core.annotation.Single
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * 四张日志表的统一写入通道。
 *
 * - 入口 [emit] 非阻塞、非 suspend，`ResponseSent` 等非 suspend 钩子可直接调用；
 * - 单条后台协程攒批后逐条落库，任一坏数据只丢自己，不影响整批与业务响应；
 * - 队列满时丢弃当前事件并计数（不阻塞请求线程）；写库异常绝不回抛到请求链路；
 * - [closeAndFlush] 挂在 `ApplicationStopping`，早于 `DatabaseStarter` 在 `ApplicationStopped` 关闭数据源。
 */
@Single
class SystemLogCollector(
    private val settings: SystemLogSettings,
    private val recorder: SystemLogRecorder,
) {
    private val channel = Channel<SystemLogEvent>(
        capacity = settings.queueCapacity,
        onBufferOverflow = BufferOverflow.SUSPEND,
    )
    private val scope = CoroutineScope(
        SupervisorJob() + Dispatchers.IO + CoroutineName("system-log-writer"),
    )
    private val closed = AtomicBoolean(false)
    private val dropped = AtomicLong(0)
    private val failed = AtomicLong(0)
    private val writerJob: Job = scope.launch { consume() }

    /** 由插件注入宿主 logger，避免本模块直接依赖日志门面。 */
    @Volatile
    var warnSink: ((String) -> Unit)? = null

    /** 非阻塞投递；队列满或已关闭时只丢弃并计数。 */
    fun emit(event: SystemLogEvent) {
        if (closed.get()) return
        if (!channel.trySend(event).isSuccess) {
            val count = dropped.incrementAndGet()
            if (count == 1L || count % 100L == 0L) {
                warn("系统日志队列已满，累计丢弃 $count 条")
            }
        }
    }

    /** 停机时关闭通道并等待剩余批次写完，超时即放弃。 */
    fun closeAndFlush(timeoutMs: Long) {
        if (!closed.compareAndSet(false, true)) return
        channel.close()
        if (timeoutMs > 0) {
            runBlocking {
                withTimeoutOrNull(timeoutMs) { writerJob.join() } ?: warn("系统日志停机 flush 超时，剩余事件已丢弃")
            }
        }
        scope.cancel()
    }

    fun summary(): String = "丢弃 ${dropped.get()} 条，写库失败 ${failed.get()} 条"

    private suspend fun consume() {
        val batch = ArrayList<SystemLogEvent>(settings.batchSize)
        while (true) {
            batch.clear()
            val first = channel.receiveCatching().getOrNull() ?: break
            batch.add(first)
            withTimeoutOrNull(settings.flushIntervalMs) {
                while (batch.size < settings.batchSize) {
                    val next = channel.receiveCatching().getOrNull() ?: break
                    batch.add(next)
                }
            }
            writeBatch(batch)
        }
    }

    private suspend fun writeBatch(batch: List<SystemLogEvent>) {
        batch.forEach { event ->
            runCatching { recorder.write(event) }.onFailure { cause ->
                val count = failed.incrementAndGet()
                if (count == 1L || count % 100L == 0L) {
                    warn("系统日志写入失败累计 $count 条（${event::class.simpleName}）：${cause.message}")
                }
            }
        }
    }

    private fun warn(message: String) {
        val sink = warnSink ?: return
        runCatching { sink(message) }
    }
}
