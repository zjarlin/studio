package site.addzero.starter.curllog

import io.ktor.util.cio.ChannelReadException
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.BusinessException
import java.io.IOException

class CurlLogExceptionFilterTest {
    @Test
    fun `忽略配置中的业务错误码`() {
        val filter = DefaultCurlLogExceptionFilter(
            TestCurlLogConfig(ignoredErrorCodes = setOf(401)),
        )

        assertFalse(filter.shouldReport(BusinessException(401, "未登录")))
        assertTrue(filter.shouldReport(BusinessException(5001, "业务失败")))
    }

    @Test
    fun `检查原因链和异常父类型`() {
        val filter = DefaultCurlLogExceptionFilter(
            TestCurlLogConfig(ignoredExceptionClassNames = setOf(TestBaseException::class.java.name)),
        )
        val exception = IllegalStateException("wrapped", TestChildException())

        assertFalse(filter.shouldReport(exception))
    }

    @Test
    fun `默认忽略 Ktor 客户端断开异常`() {
        val filter = DefaultCurlLogExceptionFilter(TestCurlLogConfig())
        val exception = ChannelReadException(exception = IOException("connection reset"))

        assertFalse(filter.shouldReport(exception))
    }

    private open class TestBaseException : RuntimeException()

    private class TestChildException : TestBaseException()
}
