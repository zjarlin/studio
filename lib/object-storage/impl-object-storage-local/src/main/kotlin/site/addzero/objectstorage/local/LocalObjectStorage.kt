package site.addzero.objectstorage.local

import site.addzero.objectstorage.ObjectStorage
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.LinkOption.NOFOLLOW_LINKS
import java.nio.file.NoSuchFileException
import java.nio.file.Path
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardCopyOption.REPLACE_EXISTING
import java.nio.file.StandardOpenOption.READ
import java.nio.file.attribute.BasicFileAttributes
import java.security.MessageDigest
import java.util.HexFormat

/** 本地文件对象存储；对象键是业务标识，不能作为文件系统路径解释。 */
class LocalObjectStorage(directory: Path) : ObjectStorage {
    private val root: Path

    init {
        require(directory.isAbsolute) { "本地对象存储目录必须是绝对路径" }
        Files.createDirectories(directory)
        root = directory.toRealPath()
    }

    override fun put(key: String, contentLength: Long, inputStream: InputStream) {
        val destination = objectPath(key)
        require(contentLength >= 0) { "对象内容长度不能为负数" }
        val temporary = Files.createTempFile(root, "upload-", ".pending")
        try {
            Files.newOutputStream(temporary).use { output ->
                copyDeclaredContent(inputStream, output, contentLength)
            }
            // 同目录原子替换使读者只看到旧版或新版；失败时不能先删旧对象。
            Files.move(temporary, destination, ATOMIC_MOVE, REPLACE_EXISTING)
        } finally {
            Files.deleteIfExists(temporary)
        }
    }

    override fun writeTo(key: String, outputStream: OutputStream): Boolean =
        writeRangeTo(key, 0L..Long.MAX_VALUE, outputStream)

    override fun writeRangeTo(key: String, range: LongRange, outputStream: OutputStream): Boolean {
        val file = objectPath(key)
        require(!range.isEmpty() && range.first >= 0) { "对象字节区间必须为非负非空区间" }
        val channel = try {
            FileChannel.open(file, READ, NOFOLLOW_LINKS)
        } catch (_: NoSuchFileException) {
            return false
        }
        channel.use {
            val end = minOf(range.last, channel.size() - 1)
            if (range.first <= end) {
                channel.position(range.first)
                copyRange(channel, outputStream, end - range.first + 1)
            }
        }
        return true
    }

    override fun delete(key: String): Boolean = Files.deleteIfExists(objectPath(key))

    override fun exists(key: String): Boolean {
        val file = objectPath(key)
        val attributes = try {
            Files.readAttributes(file, BasicFileAttributes::class.java, NOFOLLOW_LINKS)
        } catch (_: NoSuchFileException) {
            return false
        }
        check(attributes.isRegularFile) { "本地对象不是普通文件: $file" }
        return true
    }

    private fun objectPath(key: String): Path {
        require(key.isNotBlank()) { "对象键不能为空" }
        val digest = MessageDigest.getInstance("SHA-256").digest(key.toByteArray(Charsets.UTF_8))
        val filename = HexFormat.of().formatHex(digest) + ".object"
        return root.resolve(filename)
    }
}

private fun copyDeclaredContent(input: InputStream, output: OutputStream, contentLength: Long) {
    val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
    var remaining = contentLength
    while (remaining > 0) {
        val size = minOf(buffer.size.toLong(), remaining).toInt()
        val count = input.readNBytes(buffer, 0, size)
        if (count == 0) {
            throw EOFException("对象内容短于声明的 contentLength")
        }
        output.write(buffer, 0, count)
        remaining -= count
    }
    if (input.read() != -1) {
        throw IOException("对象内容长于声明的 contentLength")
    }
}

private fun copyRange(channel: FileChannel, output: OutputStream, length: Long) {
    val buffer = ByteBuffer.allocate(DEFAULT_BUFFER_SIZE)
    var remaining = length
    while (remaining > 0) {
        buffer.clear()
        buffer.limit(minOf(buffer.capacity().toLong(), remaining).toInt())
        val count = channel.read(buffer)
        if (count < 0) {
            throw EOFException("读取期间对象内容被截断")
        }
        output.write(buffer.array(), 0, count)
        remaining -= count
    }
}
