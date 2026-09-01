package site.addzero.objectstorage

import java.io.InputStream
import java.io.OutputStream

/**
 * Stores binary objects behind a backend-neutral contract.
 *
 * An object key is assigned by the caller and must be stable within the storage instance.
 */
interface ObjectStorage {
    /** Creates or replaces the object identified by [key]. The caller owns [inputStream]. */
    fun put(key: String, contentLength: Long, inputStream: InputStream)

    /** Writes an object to [outputStream] without closing it, returning false when the key does not exist. */
    fun writeTo(key: String, outputStream: OutputStream): Boolean

    /**
     * 将对象的指定字节区间写入 [outputStream]，区间首尾均包含。
     *
     * 默认实现兼容已有 provider；原生支持范围读取的 provider 应覆盖此方法，避免读取无关字节。
     */
    fun writeRangeTo(key: String, range: LongRange, outputStream: OutputStream): Boolean {
        requireValidRange(range)
        val rangeOutput = RangeOutputStream(outputStream, range)
        return try {
            writeTo(key, rangeOutput)
        } catch (_: RangeCompleteException) {
            true
        }
    }

    /** Deletes an object, returning whether an object was removed. */
    fun delete(key: String): Boolean

    /** Returns whether an object exists for [key]. */
    fun exists(key: String): Boolean
}

private class RangeOutputStream(
    private val delegate: OutputStream,
    private val range: LongRange,
) : OutputStream() {
    private var position = 0L

    override fun write(value: Int) {
        if (position > range.last) {
            throw RangeCompleteException
        }
        if (position >= range.first) {
            delegate.write(value)
        }
        position++
        if (position > range.last) {
            throw RangeCompleteException
        }
    }

    override fun write(bytes: ByteArray, offset: Int, length: Int) {
        if (length == 0) {
            return
        }
        if (position > range.last) {
            throw RangeCompleteException
        }
        val chunkEnd = Math.addExact(position, length.toLong() - 1)
        val writeStart = maxOf(position, range.first)
        val writeEnd = minOf(chunkEnd, range.last)
        if (writeStart <= writeEnd) {
            val writeOffset = Math.addExact(offset, Math.toIntExact(writeStart - position))
            val writeLength = Math.toIntExact(writeEnd - writeStart + 1)
            delegate.write(bytes, writeOffset, writeLength)
        }
        position = Math.addExact(position, length.toLong())
        if (position > range.last) {
            throw RangeCompleteException
        }
    }
}

private object RangeCompleteException : RuntimeException(null, null, false, false)

private fun requireValidRange(range: LongRange) {
    require(!range.isEmpty() && range.first >= 0) { "对象字节区间必须为非负非空区间" }
}
