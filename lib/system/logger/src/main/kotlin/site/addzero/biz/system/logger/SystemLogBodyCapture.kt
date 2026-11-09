package site.addzero.biz.system.logger

import io.ktor.utils.io.ByteReadChannel
import io.ktor.utils.io.InternalAPI
import kotlinx.io.Buffer
import kotlinx.io.Source
import kotlinx.io.readByteArray
import java.io.ByteArrayOutputStream

/**
 * 在请求体流经 Ktor 时按需捕获字节，用于登录接口解析用户名（请求体在 [onCallRespond] 时已被消费，
 * 因此必须在 [io.ktor.server.application.hooks.ReceiveRequestBytes] 钩子里用包装 Channel 边读边记）。
 *
 * 实现镜像自平台 [site.addzero.starter.curllog] 中的 RequestBodyCapture / CapturingByteReadChannel，
 * 因原类为 internal 无法跨模块引用，故在 logger 模块内复制一份等价实现。
 */
internal class SystemLogRequestBodyCapture(
    private val maxBytes: Int,
) {
    private val output = ByteArrayOutputStream(minOf(maxBytes, DEFAULT_INITIAL_CAPACITY))

    var truncated: Boolean = false
        private set

    fun append(bytes: ByteArray) {
        val remaining = maxBytes - output.size()
        if (remaining > 0) {
            output.write(bytes, 0, minOf(remaining, bytes.size))
        }
        if (bytes.size > remaining) {
            truncated = true
        }
    }

    fun markTruncated() {
        truncated = true
    }

    fun bytes(): ByteArray = output.toByteArray()

    private companion object {
        const val DEFAULT_INITIAL_CAPACITY = 8 * 1024
    }
}

@OptIn(InternalAPI::class)
internal class SystemLogCapturingByteReadChannel(
    private val delegate: ByteReadChannel,
    private val capture: SystemLogRequestBodyCapture,
) : ByteReadChannel {
    private val buffer = Buffer()

    override val closedCause: Throwable?
        get() = delegate.closedCause

    override val isClosedForRead: Boolean
        get() = buffer.exhausted() && delegate.isClosedForRead

    override val readBuffer: Source
        get() {
            transferFromDelegate()
            return buffer
        }

    override suspend fun awaitContent(min: Int): Boolean {
        if (buffer.size >= min) {
            return true
        }
        val available = delegate.awaitContent(min)
        transferFromDelegate()
        return available || buffer.size >= min
    }

    override fun cancel(cause: Throwable?) {
        delegate.cancel(cause)
        buffer.close()
    }

    private fun transferFromDelegate() {
        val source = delegate.readBuffer
        if (source.exhausted()) {
            return
        }
        val bytes = source.readByteArray()
        capture.append(bytes)
        buffer.write(bytes)
    }
}
