package site.addzero.iot.reader

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * PLC4X 会**静默忽略**不认识的连接参数。若超时参数名写错，平台配置的超时形同虚设，
 * 现场表现是连接一直按驱动默认值死等，退避与采集间隔全部失真。
 */
class TimeoutOptionsTest {
    @Test
    fun `S7 只下发 COTP 认可的连接超时参数`() {
        val url = "s7:cotp://192.168.31.191:102?controller-type=S7_200&remote-rack=0".withTimeoutOptions(8000)
        assertTrue(url.contains("cotp.connect-timeout-ms=8000"), url)
        // 这两个是通用 TCP 传输的参数名，S7 收到只会打 "unknown parameter" 警告并忽略。
        assertFalse(url.contains("request-timeout-ms"), url)
        assertFalse(url.contains("tcp.connect-timeout-ms"), url)
        assertTrue(url.contains("controller-type=S7_200"), "原有参数必须保留：$url")
    }

    @Test
    fun `其他协议继续使用 TCP 与请求级超时`() {
        val url = "plc4x:modbus-tcp://127.0.0.1:502?unit-identifier=1".withTimeoutOptions(3000)
        assertTrue(url.contains("request-timeout-ms=3000"), url)
        assertTrue(url.contains("tcp.connect-timeout-ms=3000"), url)
        assertFalse(url.contains("cotp."), url)
    }

    @Test
    fun `带 plc4x 前缀的 S7 地址同样识别`() {
        val url = "plc4x:s7:cotp://127.0.0.1:102".withTimeoutOptions(5000)
        assertTrue(url.contains("cotp.connect-timeout-ms=5000"), url)
        assertFalse(url.contains("tcp.connect-timeout-ms"), url)
    }
}
