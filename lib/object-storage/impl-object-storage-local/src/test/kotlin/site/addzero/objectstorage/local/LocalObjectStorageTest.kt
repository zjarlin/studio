package site.addzero.objectstorage.local

import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class LocalObjectStorageTest {
    @Test
    fun `对象可以覆盖删除并在重建实例后读取`(@TempDir directory: Path) {
        val storage = LocalObjectStorage(directory)
        assertFalse(storage.exists("photo"))
        assertFalse(storage.writeTo("photo", ByteArrayOutputStream()))
        assertFalse(storage.delete("photo"))
        storage.put("photo", 3, byteArrayOf(0, 1, -1).inputStream())
        assertTrue(storage.exists("photo"))
        assertArrayEquals(byteArrayOf(0, 1, -1), read(LocalObjectStorage(directory), "photo"))
        storage.put("photo", 1, byteArrayOf(2).inputStream())
        assertArrayEquals(byteArrayOf(2), read(storage, "photo"))
        assertTrue(storage.delete("photo"))
        assertFalse(storage.exists("photo"))
    }

    @Test
    fun `范围读取首尾包含且截到文件结尾`(@TempDir directory: Path) {
        val storage = LocalObjectStorage(directory)
        storage.put("data", 6, "abcdef".byteInputStream())
        assertEquals("bcd", readRange(storage, 1L..3L))
        assertEquals("ef", readRange(storage, 4L..Long.MAX_VALUE))
        assertEquals("", readRange(storage, Long.MAX_VALUE..Long.MAX_VALUE))
        assertEquals("abcdef", readRange(storage, 0L..Long.MAX_VALUE))
        assertThrows(IllegalArgumentException::class.java) {
            storage.writeRangeTo("data", -1L..2L, ByteArrayOutputStream())
        }
        assertThrows(IllegalArgumentException::class.java) {
            storage.writeRangeTo("data", 2L..1L, ByteArrayOutputStream())
        }
        storage.put("data", 0, ByteArrayInputStream(byteArrayOf()))
        assertEquals("", readRange(storage, 0L..Long.MAX_VALUE))
    }

    @Test
    fun `异常上传保留旧对象并清理临时文件`(@TempDir directory: Path) {
        val storage = LocalObjectStorage(directory)
        storage.put("data", 3, "old".byteInputStream())
        assertThrows(IOException::class.java) { storage.put("data", 5, "short".take(2).byteInputStream()) }
        assertThrows(IOException::class.java) { storage.put("data", 1, "long".byteInputStream()) }
        assertThrows(IllegalArgumentException::class.java) { storage.put("data", -1, "".byteInputStream()) }
        assertEquals("old", read(storage, "data").decodeToString())
        Files.list(directory).use { files -> assertEquals(1, files.count()) }
    }

    @Test
    fun `不会关闭调用方的输入输出流`(@TempDir directory: Path) {
        var inputClosed = false
        var outputClosed = false
        val input = object : ByteArrayInputStream(byteArrayOf(1)) {
            override fun close() { inputClosed = true }
        }
        val output = object : ByteArrayOutputStream() {
            override fun close() { outputClosed = true }
        }
        val storage = LocalObjectStorage(directory)
        storage.put("data", 1, input)
        assertTrue(storage.writeTo("data", output))
        assertFalse(inputClosed)
        assertFalse(outputClosed)
    }

    @Test
    fun `对象键中的路径字符不会逃逸目录或互相覆盖`(@TempDir directory: Path) {
        val root = directory.resolve("objects")
        val storage = LocalObjectStorage(root)
        val keys = listOf("../outside", "a/../b", "b", "C:\\outside", "/tmp/outside", "中文附件")
        keys.forEachIndexed { index, key ->
            storage.put(key, 1, byteArrayOf(index.toByte()).inputStream())
        }
        keys.forEachIndexed { index, key ->
            assertArrayEquals(byteArrayOf(index.toByte()), read(storage, key))
        }
        Files.list(directory).use { files -> assertEquals(listOf(root), files.toList()) }
        assertThrows(IllegalArgumentException::class.java) { storage.exists(" ") }
        assertThrows(IllegalArgumentException::class.java) { LocalObjectStorage(Path.of("relative")) }
    }

    @Test
    fun `读取损坏的符号链接对象不会泄漏外部文件`(@TempDir directory: Path) {
        assumeTrue(directory.fileSystem.supportedFileAttributeViews().contains("posix"))
        val root = directory.resolve("objects")
        val storage = LocalObjectStorage(root)
        storage.put("data", 3, "old".byteInputStream())
        val file = Files.list(root).use { it.findFirst().orElseThrow() }
        val outside = directory.resolve("outside")
        Files.writeString(outside, "private")
        Files.delete(file)
        Files.createSymbolicLink(file, outside)
        assertThrows(IOException::class.java) { storage.writeTo("data", ByteArrayOutputStream()) }
        assertEquals("private", Files.readString(outside))
    }

    @Test
    fun `并发覆盖期间读者只看到完整对象`(@TempDir directory: Path) {
        val storage = LocalObjectStorage(directory)
        val first = ByteArray(64 * 1024) { 1 }
        val second = ByteArray(first.size) { 2 }
        storage.put("data", first.size.toLong(), first.inputStream())
        val executor = Executors.newFixedThreadPool(3)
        try {
            val tasks = listOf(
                Callable {
                    repeat(30) { index ->
                        val bytes = if (index % 2 == 0) first else second
                        storage.put("data", bytes.size.toLong(), bytes.inputStream())
                    }
                },
                Callable {
                    repeat(100) {
                        val bytes = read(storage, "data")
                        assertTrue(bytes.contentEquals(first) || bytes.contentEquals(second))
                    }
                },
            )
            executor.invokeAll(tasks, 10, TimeUnit.SECONDS).forEach { future -> future.get() }
        } finally {
            executor.shutdownNow()
        }
    }

    private fun read(storage: LocalObjectStorage, key: String): ByteArray {
        val output = ByteArrayOutputStream()
        assertTrue(storage.writeTo(key, output))
        return output.toByteArray()
    }

    private fun readRange(storage: LocalObjectStorage, range: LongRange): String {
        val output = ByteArrayOutputStream()
        assertTrue(storage.writeRangeTo("data", range, output))
        return output.toString(Charsets.UTF_8)
    }
}
