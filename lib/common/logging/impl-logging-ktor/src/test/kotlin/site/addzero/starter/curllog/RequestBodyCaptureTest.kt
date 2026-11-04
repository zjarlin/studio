package site.addzero.starter.curllog

import io.ktor.utils.io.ByteReadChannel
import io.ktor.utils.io.readRemaining
import kotlinx.coroutines.runBlocking
import kotlinx.io.readByteArray
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class RequestBodyCaptureTest {
    @Test
    fun `超过 64 KiB 的请求体仍完整回放给下游`() = runBlocking {
        val content = "x".repeat(80 * 1024).toByteArray()
        val capture = RequestBodyCapture(128 * 1024)
        val channel = CapturingByteReadChannel(ByteReadChannel(content), capture)

        val downstream = channel.readRemaining().readByteArray()

        assertArrayEquals(content, downstream)
        assertArrayEquals(content, capture.bytes())
        assertFalse(capture.truncated)
    }

    @Test
    fun `超过捕获上限只影响日志副本不影响下游`() = runBlocking {
        val content = "y".repeat(1024).toByteArray()
        val capture = RequestBodyCapture(32)
        val channel = CapturingByteReadChannel(ByteReadChannel(content), capture)

        val downstream = channel.readRemaining().readByteArray()

        assertArrayEquals(content, downstream)
        assertTrue(capture.truncated)
        assertTrue(capture.bytes().size == 32)
    }
}
