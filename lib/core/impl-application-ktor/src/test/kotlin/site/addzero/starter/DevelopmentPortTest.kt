package site.addzero.starter

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DevelopmentPortTest {
    @Test
    fun `生产环境不执行端口接管`() {
        prepareDevelopmentPort("prod", 0, enabled = true)
    }

    @Test
    fun `开发环境显式关闭时不执行端口接管`() {
        prepareDevelopmentPort("dev", 0, enabled = false)
    }

    @Test
    fun `开发环境默认接管端口并只接受布尔型开关`() {
        assertFalse(developmentPortTakeoverEnabled("prod", "yes"))
        assertTrue(developmentPortTakeoverEnabled("dev", null))
        assertTrue(developmentPortTakeoverEnabled("dev", "  "))
        assertFalse(developmentPortTakeoverEnabled("dev", "false"))
        assertTrue(developmentPortTakeoverEnabled("dev", " true "))
        assertFailsWith<IllegalArgumentException> {
            developmentPortTakeoverEnabled("dev", "yes")
        }
    }

    @Test
    fun `Unix 端口查询输出去重并忽略无效行`() {
        val processIds = unixListeningProcessIds("123\n456\n123\ninvalid\n")

        assertEquals(setOf(123L, 456L), processIds)
    }

    @Test
    fun `Windows 端口查询只保留指定端口的监听进程`() {
        val output = """
            TCP    0.0.0.0:48080       0.0.0.0:0       LISTENING       123
            TCP    [::]:48080          [::]:0          LISTENING       123
            TCP    127.0.0.1:48081     0.0.0.0:0       LISTENING       456
            TCP    127.0.0.1:48080     127.0.0.1:9000  ESTABLISHED     789
        """.trimIndent()

        assertEquals(setOf(123L), windowsListeningProcessIds(output, 48080))
    }
}
