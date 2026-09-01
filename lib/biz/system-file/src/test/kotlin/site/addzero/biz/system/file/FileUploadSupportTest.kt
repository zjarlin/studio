package site.addzero.biz.system.file

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream

class FileUploadSupportTest {
    @Test
    fun `bounded copy accepts the exact byte limit`() {
        val output = ByteArrayOutputStream()
        val content = byteArrayOf(1, 2, 3)

        val copiedBytes = ByteArrayInputStream(content).copyToWithLimit(output, content.size.toLong())

        assertEquals(content.size.toLong(), copiedBytes)
        assertArrayEquals(content, output.toByteArray())
    }

    @Test
    fun `bounded copy rejects a chunk before writing beyond the limit`() {
        val output = ByteArrayOutputStream()
        val exception = assertThrows(ValidationException::class.java) {
            ByteArrayInputStream(byteArrayOf(1, 2, 3, 4)).copyToWithLimit(output, 3)
        }

        assertEquals("文件大小不能超过 3 字节", exception.message)
        assertEquals(0, output.size())
    }

    @Test
    fun `staging rejects actual content beyond its byte limit`() {
        val exception = assertThrows(ValidationException::class.java) {
            runBlocking {
                stageFile(
                    originalFileName = "oversized.bin",
                    contentType = "application/octet-stream",
                    openStream = { ByteArrayInputStream(byteArrayOf(1, 2, 3, 4)) },
                    maxBytes = 3,
                )
            }
        }

        assertEquals("文件大小不能超过 3 字节", exception.message)
    }

    @Test
    fun `staging rejects empty content`() {
        val exception = assertThrows(ValidationException::class.java) {
            runBlocking {
                stageFile(
                    originalFileName = "empty.bin",
                    contentType = "application/octet-stream",
                    openStream = { ByteArrayInputStream(byteArrayOf()) },
                    maxBytes = 3,
                )
            }
        }

        assertEquals("文件内容不能为空", exception.message)
    }

    @Test
    fun `folder staging total cannot exceed the shared limit`() {
        val exception = assertThrows(ValidationException::class.java) {
            val firstFileTotal = addStagedFileBytes(stagedBytes = 0, fileBytes = 2, maxBytes = 3)
            addStagedFileBytes(stagedBytes = firstFileTotal, fileBytes = 2, maxBytes = 3)
        }

        assertEquals("上传文件总大小不能超过 3 字节", exception.message)
    }
}
