package site.addzero.biz.system.file

import site.addzero.biz.system.file.generated.constants.FileConstants.STATUS_COMPLETED
import site.addzero.biz.system.file.generated.constants.FileConstants.STATUS_FAILED
import site.addzero.biz.system.file.generated.constants.FileConstants.STATUS_UPLOADING
import site.addzero.biz.system.file.generated.constants.FileConstants.STATUS_WAITING
import tools.jackson.databind.ObjectMapper
import site.addzero.biz.system.file.generated.dto.FileUploadProgressOutput
import site.addzero.biz.system.file.generated.service.FileUploadProgressService
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import org.koin.core.annotation.Single
import site.addzero.platform.cache.KeyValueCacheStore
import site.addzero.platform.core.ValidationException
import java.time.Instant

/** 使用 PostgreSQL 缓存上传进度快照。 */
@Single
class PostgresFileUploadProgressService(
    private val cacheStore: KeyValueCacheStore,
    private val objectMapper: ObjectMapper,
) : FileUploadProgressService {
    override fun start(uploadId: String, totalBytes: Long) {
        val normalizedId = uploadId.requiredUploadId()
        if (totalBytes <= 0) {
            throw ValidationException("文件大小必须大于 0")
        }
        update(normalizedId, STATUS_UPLOADING, totalBytes, 0, null, null)
    }

    override fun report(uploadId: String, totalBytes: Long, uploadedBytes: Long) {
        update(
            uploadId.requiredUploadId(),
            STATUS_UPLOADING,
            totalBytes,
            uploadedBytes.coerceIn(0, totalBytes),
            null,
            null,
        )
    }

    override fun complete(uploadId: String, totalBytes: Long, fileId: Long) {
        update(uploadId.requiredUploadId(), STATUS_COMPLETED, totalBytes, totalBytes, fileId, null)
    }

    override fun fail(uploadId: String, totalBytes: Long, uploadedBytes: Long, errorMessage: String?) {
        update(
            uploadId.requiredUploadId(),
            STATUS_FAILED,
            totalBytes,
            uploadedBytes.coerceIn(0, totalBytes),
            null,
            errorMessage ?: "文件上传失败",
        )
    }

    override fun get(uploadId: String): FileUploadProgressOutput {
        val normalizedId = uploadId.requiredUploadId()
        val json = cacheStore.get(PROGRESS_CACHE_NAMESPACE, normalizedId) ?: return waitingProgress(normalizedId)
        return objectMapper.readValue(json, FileUploadProgressOutput::class.java)
    }

    override fun observe(uploadId: String): Flow<FileUploadProgressOutput> {
        val normalizedId = uploadId.requiredUploadId()
        return flow {
            var previous: FileUploadProgressOutput? = null
            while (currentCoroutineContext().isActive) {
                val current = get(normalizedId)
                if (current != previous) {
                    emit(current)
                    previous = current
                }
                if (current.isTerminal()) {
                    return@flow
                }
                delay(PROGRESS_POLL_INTERVAL_MILLIS)
            }
        }
    }

    private fun update(
        uploadId: String,
        status: String,
        totalBytes: Long,
        uploadedBytes: Long,
        fileId: Long?,
        errorMessage: String?,
    ) {
        val percent = if (totalBytes <= 0) {
            0
        } else {
            ((uploadedBytes * 100) / totalBytes).toInt().coerceIn(0, 100)
        }
        val progress = FileUploadProgressOutput(
            uploadId = uploadId,
            status = status,
            totalBytes = totalBytes,
            uploadedBytes = uploadedBytes,
            percent = percent,
            fileId = fileId?.toString(),
            errorMessage = errorMessage,
            updateTime = Instant.now().toEpochMilli(),
        )
        val json = objectMapper.writeValueAsString(progress)
        cacheStore.set(PROGRESS_CACHE_NAMESPACE, uploadId, json, PROGRESS_TTL_SECONDS)
    }
}

internal fun FileUploadProgressOutput.isTerminal(): Boolean = status == STATUS_COMPLETED || status == STATUS_FAILED

private fun waitingProgress(uploadId: String): FileUploadProgressOutput = FileUploadProgressOutput(
    uploadId = uploadId,
    status = STATUS_WAITING,
    totalBytes = 0,
    uploadedBytes = 0,
    percent = 0,
    fileId = null,
    errorMessage = null,
    updateTime = Instant.now().toEpochMilli(),
)

private fun String.requiredUploadId(): String =
    trim().takeIf(String::isNotEmpty) ?: throw ValidationException("uploadId 不能为空")

private const val PROGRESS_CACHE_NAMESPACE = "file-upload-progress"
private const val PROGRESS_TTL_SECONDS = 60 * 60L
private const val PROGRESS_POLL_INTERVAL_MILLIS = 250L
