package site.addzero.starter.curllog

import io.ktor.utils.io.ByteReadChannel
import io.ktor.utils.io.InternalAPI
import kotlinx.io.Buffer
import kotlinx.io.Source
import kotlinx.io.readByteArray
import java.io.ByteArrayOutputStream

internal class RequestBodyCapture(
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

internal class CapturingByteReadChannel(
    private val delegate: ByteReadChannel,
    private val capture: RequestBodyCapture,
) : ByteReadChannel {
    private val buffer = Buffer()

    override val closedCause: Throwable?
        get() = delegate.closedCause

    override val isClosedForRead: Boolean
        get() = buffer.exhausted() && delegate.isClosedForRead

    @InternalAPI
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

    @OptIn(InternalAPI::class)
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
