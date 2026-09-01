package site.addzero.starter.curllog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.charset.StandardCharsets

class Utf8TextTest {
    @Test
    fun `按 UTF8 字节分片后可完整还原`() {
        val content = "ab设备🙂cd".repeat(20)

        val chunks = Utf8Text.split(content, 11)

        assertTrue(chunks.size > 1)
        assertTrue(chunks.all { chunk -> chunk.toByteArray(StandardCharsets.UTF_8).size <= 11 })
        assertEquals(content, chunks.joinToString(separator = ""))
    }
}
