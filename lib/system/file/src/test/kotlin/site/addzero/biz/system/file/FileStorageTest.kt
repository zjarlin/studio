package site.addzero.biz.system.file

import site.addzero.biz.system.file.generated.service.isUniqueViolation
import java.sql.SQLException
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class FileStorageTest {
    @Test
    fun `recognizes wrapped unique violations only`() {
        val uniqueViolation = IllegalStateException(
            "保存文件失败",
            SQLException("内容哈希重复", "23505"),
        )
        val connectionFailure = SQLException("连接失败", "08006")

        assertTrue(uniqueViolation.isUniqueViolation())
        assertFalse(connectionFailure.isUniqueViolation())
    }
}
