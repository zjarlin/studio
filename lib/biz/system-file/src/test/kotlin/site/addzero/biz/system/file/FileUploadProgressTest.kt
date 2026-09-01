package site.addzero.biz.system.file

import site.addzero.biz.system.file.generated.constants.FileConstants.STATUS_COMPLETED
import tools.jackson.module.kotlin.jacksonObjectMapper
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.cache.KeyValueCacheStore

class FileUploadProgressTest {
    @Test
    fun `shares upload progress through cache store`() = runBlocking {
        val cacheStore = RecordingKeyValueCacheStore()
        val writer = PostgresFileUploadProgressService(cacheStore, jacksonObjectMapper())
        val reader = PostgresFileUploadProgressService(cacheStore, jacksonObjectMapper())

        writer.start("upload-1", 100)
        writer.report("upload-1", 100, 40)

        assertEquals(40, reader.get("upload-1").percent)

        writer.complete("upload-1", 100, 9)
        val completed = reader.observe("upload-1").first()
        assertEquals(STATUS_COMPLETED, completed.status)
        assertEquals("9", completed.fileId)
    }
}

private class RecordingKeyValueCacheStore : KeyValueCacheStore {
    private val values = mutableMapOf<Pair<String, String>, String>()

    override fun set(namespace: String, key: String, value: String, expiresInSeconds: Long) {
        values[namespace to key] = value
    }

    override fun get(namespace: String, key: String): String? = values[namespace to key]

    override fun exists(namespace: String, key: String): Boolean = namespace to key in values

    override fun delete(namespace: String, key: String) {
        values.remove(namespace to key)
    }

    override fun increment(namespace: String, key: String, amount: Long): Long {
        val value = (get(namespace, key)?.toLongOrNull() ?: 0) + amount
        set(namespace, key, value.toString(), 0)
        return value
    }

    override fun expire(namespace: String, key: String, expiresInSeconds: Long) = Unit

    override fun deleteExpired(): Int = 0
}
