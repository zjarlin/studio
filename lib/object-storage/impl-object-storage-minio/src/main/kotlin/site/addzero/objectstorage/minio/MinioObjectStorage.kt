package site.addzero.objectstorage.minio

import io.minio.GetObjectArgs
import io.minio.MinioClient
import io.minio.PutObjectArgs
import io.minio.RemoveObjectArgs
import io.minio.StatObjectArgs
import io.minio.errors.ErrorResponseException
import site.addzero.objectstorage.ObjectStorage
import java.io.InputStream
import java.io.OutputStream

/** 基于 MinIO SDK 的对象存储实现。 */
class MinioObjectStorage(
    private val client: MinioClient,
    private val bucket: String,
) : ObjectStorage {
    override fun put(key: String, contentLength: Long, inputStream: InputStream) {
        requireValidKey(key)
        require(contentLength >= 0) { "对象内容长度不能为负数" }
        client.putObject(
            PutObjectArgs.builder().bucket(bucket).`object`(key)
                .stream(inputStream, contentLength, MIN_PART_SIZE).build(),
        )
    }

    override fun writeTo(key: String, outputStream: OutputStream): Boolean {
        requireValidKey(key)
        return try {
            client.getObject(GetObjectArgs.builder().bucket(bucket).`object`(key).build()).use { input ->
                input.copyTo(outputStream)
            }
            true
        } catch (error: ErrorResponseException) {
            if (error.errorResponse().code() == NO_SUCH_KEY) false else throw error
        }
    }

    override fun writeRangeTo(key: String, range: LongRange, outputStream: OutputStream): Boolean {
        requireValidKey(key)
        require(!range.isEmpty() && range.first >= 0) { "对象字节区间必须为非负非空区间" }
        return try {
            val length = Math.addExact(Math.subtractExact(range.last, range.first), 1)
            val request = GetObjectArgs.builder().bucket(bucket).`object`(key)
                .offset(range.first).length(length).build()
            client.getObject(request).use { input -> input.copyTo(outputStream) }
            true
        } catch (error: ErrorResponseException) {
            if (error.errorResponse().code() == NO_SUCH_KEY) false else throw error
        }
    }

    override fun delete(key: String): Boolean {
        requireValidKey(key)
        if (!exists(key)) return false
        client.removeObject(RemoveObjectArgs.builder().bucket(bucket).`object`(key).build())
        return true
    }

    override fun exists(key: String): Boolean {
        requireValidKey(key)
        return try {
            client.statObject(StatObjectArgs.builder().bucket(bucket).`object`(key).build())
            true
        } catch (error: ErrorResponseException) {
            if (error.errorResponse().code() == NO_SUCH_KEY) false else throw error
        }
    }

    private fun requireValidKey(key: String) {
        require(key.isNotBlank()) { "对象键不能为空" }
    }
}

private const val MIN_PART_SIZE = 5L * 1024L * 1024L
private const val NO_SUCH_KEY = "NoSuchKey"

