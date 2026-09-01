@file:OptIn(io.ktor.utils.io.ExperimentalKtorApi::class)

package site.addzero.biz.system.file

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.content.PartData
import io.ktor.http.content.forEachPart
import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.contentLength
import io.ktor.server.request.contentType
import io.ktor.server.request.receiveChannel
import io.ktor.server.request.receiveMultipart
import io.ktor.server.util.getValue
import io.ktor.utils.io.jvm.javaio.toInputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import site.addzero.biz.system.file.generated.dto.FileUploadInput
import site.addzero.biz.system.file.generated.dto.StagedFile
import site.addzero.biz.system.file.generated.dto.StagedFolderUpload
import site.addzero.biz.system.file.generated.dto.StagedSingleUpload
import site.addzero.biz.system.file.generated.entity.StoredFile
import site.addzero.biz.system.file.generated.service.FileApplicationService
import site.addzero.biz.system.file.generated.service.FileUploadProgressService
import site.addzero.biz.system.file.generated.service.ProgressInputStream
import site.addzero.biz.system.file.generated.service.SHA_256_ALGORITHM
import site.addzero.platform.core.ValidationException
import java.io.InputStream
import java.io.OutputStream
import java.nio.file.Files
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.util.HexFormat
import java.util.concurrent.atomic.AtomicLong

internal const val MAX_FILE_SIZE_BYTES = 2_147_483_647L

internal fun validateFileContentLength(
    contentLength: Long,
    maxBytes: Long = MAX_FILE_SIZE_BYTES,
) {
    if (contentLength <= 0) {
        throw ValidationException("文件内容不能为空")
    }
    if (contentLength > maxBytes) {
        throw ValidationException("文件大小不能超过 $maxBytes 字节")
    }
}

internal fun addStagedFileBytes(
    stagedBytes: Long,
    fileBytes: Long,
    maxBytes: Long = MAX_FILE_SIZE_BYTES,
): Long {
    require(stagedBytes >= 0) { "已暂存文件大小不能为负数" }
    require(fileBytes >= 0) { "文件大小不能为负数" }
    require(maxBytes >= 0) { "文件大小上限不能为负数" }
    if (fileBytes > maxBytes || stagedBytes > maxBytes - fileBytes) {
        throw ValidationException("上传文件总大小不能超过 $maxBytes 字节")
    }
    return stagedBytes + fileBytes
}

/** 接收原始请求体并记录流式上传进度。 */
internal suspend fun ApplicationCall.receiveStreamUpload(
    service: FileApplicationService,
    progressService: FileUploadProgressService,
): StoredFile {
    val uploadId: String by request.queryParameters
    val name: String by request.queryParameters
    val size: Long by request.queryParameters
    val type: String? by request.queryParameters
    val directory: String? by request.queryParameters
    val keepOriginalName: Boolean? by request.queryParameters
    validateFileContentLength(size)
    val requestLength = request.contentLength()
    if (requestLength != null && requestLength > 0 && requestLength != size) {
        throw ValidationException("文件大小与请求体长度不一致")
    }
    val channel = receiveChannel()
    val uploadedBytes = AtomicLong()
    progressService.start(uploadId, size)
    return try {
        val staged = stageFile(
            originalFileName = name,
            contentType = type,
            openStream = { channel.toInputStream() },
            onProgress = { bytes ->
                uploadedBytes.set(bytes)
                progressService.report(uploadId, size, bytes)
            },
        )
        staged.use {
            if (staged.contentLength != size) {
                throw ValidationException("文件大小与实际内容不一致")
            }
            val request = staged.toRequest(
                name = name,
                directory = directory,
                keepOriginalName = keepOriginalName ?: false,
            )
            val file = service.upload(request)
            progressService.complete(uploadId, size, file.id)
            file
        }
    } catch (exception: Exception) {
        progressService.fail(uploadId, size, uploadedBytes.get(), exception.message)
        throw exception
    }
}

/** 接收一个 multipart 文件，并在处理结束后删除临时文件。 */
internal suspend fun <T> ApplicationCall.withSingleFileUpload(
    defaultDirectory: String? = null,
    block: suspend (FileUploadInput) -> T,
): T {
    val upload = receiveSingleUpload(defaultDirectory)
    return upload.use { block(upload.toRequest()) }
}

/** 接收一个文件夹 multipart，并在处理结束后删除全部临时文件。 */
internal suspend fun <T> ApplicationCall.withFolderUpload(
    block: suspend (StagedFolderUpload) -> T,
): T {
    val upload = receiveFolderUpload()
    return upload.use { staged -> block(staged) }
}

/** 保存文件夹上传中的全部文件并返回逻辑路径。 */
internal suspend fun StagedFolderUpload.uploadFiles(service: FileApplicationService): List<String> {
    val paths = ArrayList<String>(files.size)
    files.zip(relativePaths).forEach { (file, relativePath) ->
        val normalizedPath = normalizeRelativePath(relativePath)
        val relativeDirectory = normalizedPath.substringBeforeLast('/', "")
        val directory = joinDirectory(this.directory, relativeDirectory)
        val request = file.toRequest(
            name = normalizedPath.substringAfterLast('/'),
            directory = directory,
            keepOriginalName = keepOriginalName,
        )
        val storedFile = service.upload(request)
        paths += storedFile.path
    }
    return paths
}

private suspend fun ApplicationCall.receiveSingleUpload(defaultDirectory: String? = null): StagedSingleUpload {
    requireMultipart()
    var file: StagedFile? = null
    var directory: String? = null
    var keepOriginalName = false
    try {
        receiveMultipart().forEachPart { part ->
            try {
                when {
                    part is PartData.FileItem && part.name == "file" -> {
                        if (file != null) {
                            throw ValidationException("文件附件不能为空且只能上传一个文件")
                        }
                        file = part.stage()
                    }
                    part is PartData.FormItem && part.name != null -> {
                        val name = checkNotNull(part.name)
                        when (name) {
                            "directory" -> directory = part.value
                            "keepOriginalName" -> {
                                keepOriginalName = part.value.strictBoolean("keepOriginalName", false)
                            }
                            else -> Unit
                        }
                    }
                }
            } finally {
                part.release()
            }
        }
        val stagedFile = file ?: throw ValidationException("文件附件不能为空且只能上传一个文件")
        return StagedSingleUpload(
            file = stagedFile,
            directory = directory?.trim()?.takeIf(String::isNotEmpty) ?: defaultDirectory,
            keepOriginalName = keepOriginalName,
        )
    } catch (exception: Exception) {
        file?.close()
        throw exception
    }
}

private suspend fun ApplicationCall.receiveFolderUpload(): StagedFolderUpload {
    requireMultipart()
    val files = mutableListOf<StagedFile>()
    val relativePaths = mutableListOf<String>()
    var directory: String? = null
    var keepOriginalName = false
    var stagedBytes = 0L
    try {
        receiveMultipart().forEachPart { part ->
            try {
                when {
                    part is PartData.FileItem && part.name == "files" -> {
                        val file = part.stage()
                        try {
                            stagedBytes = addStagedFileBytes(stagedBytes, file.contentLength)
                            files += file
                        } catch (exception: Exception) {
                            file.close()
                            throw exception
                        }
                    }
                    part is PartData.FormItem && part.name == "relativePaths" -> relativePaths += part.value
                    part is PartData.FormItem && part.name == "directory" -> directory = part.value
                    part is PartData.FormItem && part.name == "keepOriginalName" -> {
                        keepOriginalName = part.value.strictBoolean("keepOriginalName", false)
                    }
                }
            } finally {
                part.release()
            }
        }
        if (files.isEmpty()) {
            throw ValidationException("files 不能为空")
        }
        if (files.size != relativePaths.size) {
            throw ValidationException("files 与 relativePaths 数量不一致")
        }
        return StagedFolderUpload(files, relativePaths, directory, keepOriginalName)
    } catch (exception: Exception) {
        files.forEach { file -> file.close() }
        throw exception
    }
}

private suspend fun PartData.FileItem.stage(): StagedFile {
    headers[HttpHeaders.ContentLength]?.toLongOrNull()?.let(::validateFileContentLength)
    return stageFile(
        originalFileName = originalFileName,
        contentType = contentType?.toString(),
        openStream = { provider().toInputStream() },
    )
}

internal suspend fun stageFile(
    originalFileName: String?,
    contentType: String?,
    openStream: () -> InputStream,
    onProgress: (Long) -> Unit = {},
    maxBytes: Long = MAX_FILE_SIZE_BYTES,
): StagedFile = withContext(Dispatchers.IO) {
    val target = Files.createTempFile("upload-", ".tmp")
    try {
        val digest = MessageDigest.getInstance(SHA_256_ALGORITHM)
        openStream().use { input ->
            val progressInput = ProgressInputStream(input, onProgress)
            Files.newOutputStream(target).use { output ->
                DigestOutputStream(output, digest).use { digestOutput ->
                    progressInput.copyToWithLimit(digestOutput, maxBytes)
                }
            }
            progressInput.reportFinal()
        }
        val contentLength = Files.size(target)
        validateFileContentLength(contentLength, maxBytes)
        StagedFile(
            path = target,
            originalFileName = originalFileName,
            contentType = contentType,
            contentLength = contentLength,
            contentSha256 = HexFormat.of().formatHex(digest.digest()),
        )
    } catch (exception: Exception) {
        Files.deleteIfExists(target)
        throw exception
    }
}

internal fun InputStream.copyToWithLimit(output: OutputStream, maxBytes: Long): Long {
    require(maxBytes >= 0) { "文件大小上限不能为负数" }
    val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
    var copiedBytes = 0L
    while (true) {
        val readBytes = read(buffer)
        if (readBytes < 0) {
            return copiedBytes
        }
        if (readBytes == 0) {
            continue
        }
        val nextCopiedBytes = copiedBytes + readBytes
        if (nextCopiedBytes > maxBytes) {
            throw ValidationException("文件大小不能超过 $maxBytes 字节")
        }
        output.write(buffer, 0, readBytes)
        copiedBytes = nextCopiedBytes
    }
}

private fun StagedFile.toRequest(
    name: String? = originalFileName,
    directory: String?,
    keepOriginalName: Boolean,
): FileUploadInput = FileUploadInput(
    name = name,
    directory = directory,
    contentType = contentType,
    contentLength = contentLength,
    contentSha256 = contentSha256,
    keepOriginalName = keepOriginalName,
    openStream = { Files.newInputStream(path) },
    onProgress = {},
)

private fun StagedFile.close() {
    Files.deleteIfExists(path)
}

private inline fun <T> StagedFile.use(block: (StagedFile) -> T): T =
    try {
        block(this)
    } finally {
        close()
    }

private fun ApplicationCall.requireMultipart() {
    if (!request.contentType().match(ContentType.MultiPart.FormData)) {
        throw ValidationException("请求必须使用 multipart/form-data")
    }
}

private fun String?.strictBoolean(name: String, defaultValue: Boolean): Boolean {
    val value = this?.trim()?.takeIf(String::isNotEmpty) ?: return defaultValue
    return value.toBooleanStrictOrNull() ?: throw ValidationException("请求参数 $name 必须是 true 或 false")
}

private fun normalizeRelativePath(relativePath: String): String {
    val normalized = relativePath.trim().replace('\\', '/').removePrefix("./").trimStart('/')
    val segments = normalized.split('/').filter(String::isNotBlank)
    if (segments.isEmpty() || segments.any { segment -> segment == "." || segment == ".." }) {
        throw ValidationException("文件相对路径不合法")
    }
    return segments.joinToString("/")
}

private fun joinDirectory(root: String?, relative: String?): String? =
    listOfNotNull(
        root?.trim()?.trim('/')?.takeIf(String::isNotEmpty),
        relative?.trim()?.trim('/')?.takeIf(String::isNotEmpty),
    ).joinToString("/").takeIf(String::isNotEmpty)

private fun StagedSingleUpload.toRequest(): FileUploadInput = file.toRequest(
    directory = directory,
    keepOriginalName = keepOriginalName,
)

private fun StagedSingleUpload.close() {
    file.close()
}

private inline fun <T> StagedSingleUpload.use(block: (StagedSingleUpload) -> T): T =
    try {
        block(this)
    } finally {
        close()
    }

private fun StagedFolderUpload.close() {
    files.forEach { file -> file.close() }
}

private inline fun <T> StagedFolderUpload.use(block: (StagedFolderUpload) -> T): T =
    try {
        block(this)
    } finally {
        close()
    }
