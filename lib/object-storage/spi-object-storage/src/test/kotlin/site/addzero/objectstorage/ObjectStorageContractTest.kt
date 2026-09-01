package site.addzero.objectstorage

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream

class ObjectStorageContractTest {
    @Test
    fun `storage contract supports put read exists and delete`() {
        val storage = InMemoryObjectStorage()
        val content = "example".encodeToByteArray()

        storage.put("documents/example.txt", content.size.toLong(), ByteArrayInputStream(content))

        assertTrue(storage.exists("documents/example.txt"))
        val output = ByteArrayOutputStream()
        assertTrue(storage.writeTo("documents/example.txt", output))
        assertEquals("example", output.toString(Charsets.UTF_8))
        val rangeOutput = ByteArrayOutputStream()
        assertTrue(storage.writeRangeTo("documents/example.txt", 2L..4L, rangeOutput))
        assertEquals("amp", rangeOutput.toString(Charsets.UTF_8))
        assertTrue(storage.delete("documents/example.txt"))
        assertFalse(storage.exists("documents/example.txt"))
    }
}

private class InMemoryObjectStorage : ObjectStorage {
    private val objects = mutableMapOf<String, ByteArray>()

    override fun put(key: String, contentLength: Long, inputStream: java.io.InputStream) {
        objects[key] = inputStream.readNBytes(contentLength.toInt())
    }

    override fun writeTo(key: String, outputStream: java.io.OutputStream): Boolean {
        val content = objects[key] ?: return false
        outputStream.write(content)
        return true
    }

    override fun delete(key: String): Boolean = objects.remove(key) != null

    override fun exists(key: String): Boolean = key in objects
}
