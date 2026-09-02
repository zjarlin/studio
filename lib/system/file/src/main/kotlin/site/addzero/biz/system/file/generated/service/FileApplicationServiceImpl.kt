package site.addzero.biz.system.file.generated.service

import site.addzero.biz.system.file.*

import site.addzero.biz.system.file.generated.constants.FileConstants.FILE_NOT_EXISTS
import site.addzero.biz.system.file.generated.constants.FileConstants.FILE_PATH_EXISTS

import site.addzero.biz.system.file.generated.entity.*
import site.addzero.biz.system.file.generated.dto.FileUploadInput
import site.addzero.biz.system.file.generated.service.FileApplicationService
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.objectstorage.ObjectStorage
import site.addzero.platform.persistence.Transaction
import java.io.FilterInputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.URLConnection
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.sql.SQLException
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.HexFormat
import java.util.UUID

/** 基于 Jimmer 元数据和统一对象存储的文件业务实现。 */
@Single
class FileApplicationServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val objectStorage: ObjectStorage,
    private val dispatcher: CoroutineDispatcher = Dispatchers.IO,
) : FileApplicationService {
    override suspend fun upload(request: FileUploadInput): StoredFile = withContext(dispatcher) {
        validateFileContentLength(request.contentLength)
        validateContentSha256(request.contentSha256)
        val contentType = resolveContentType(request.contentType, request.name)
        val fileName = completeFileName(normalizeFileName(request.name), contentType)
        val path = generatePath(fileName, request.directory, request.keepOriginalName)

        findFileByContent(request.contentSha256, request.publicAccess)?.let { existing ->
            return@withContext existing
        }
        if (request.keepOriginalName) {
            findFileByPath(path)?.let { existing ->
                return@withContext resolvePathReplay(existing, request.contentSha256, request.publicAccess)
            }
        }

        try {
            transaction {
                val inserted = insertMetadata(
                    fileName = fileName,
                    path = path,
                    contentType = contentType,
                    contentLength = request.contentLength,
                    contentSha256 = request.contentSha256,
                    publicAccess = request.publicAccess,
                )
                request.openStream().use { source ->
                    val progressStream = ProgressInputStream(source, request.onProgress)
                    objectStorage.put(inserted.path, request.contentLength, progressStream)
                    if (progressStream.read() >= 0 || progressStream.bytesRead != request.contentLength) {
                        throw ValidationException("文件大小与实际内容不一致")
                    }
                    progressStream.reportFinal()
                }
                inserted
            }
        } catch (exception: RuntimeException) {
            if (!exception.isUniqueViolation()) {
                throw exception
            }
            resolveConcurrentReplay(path, request.contentSha256, request.publicAccess, request.keepOriginalName)
                ?: throw exception
        }
    }

    override suspend fun find(id: Long): StoredFile = withContext(dispatcher) {
        findFile(id) ?: throw BusinessException(FILE_NOT_EXISTS, "文件不存在")
    }

    override suspend fun findContent(id: Long, publicOnly: Boolean): StoredFile =
        find(id).also { file -> file.requireContentAccess(publicOnly) }

    override suspend fun writeContent(id: Long, outputStream: OutputStream, publicOnly: Boolean) = withContext(dispatcher) {
        val file = findFile(id) ?: throw BusinessException(FILE_NOT_EXISTS, "文件不存在")
        file.requireContentAccess(publicOnly)
        if (!objectStorage.writeTo(file.path, outputStream)) {
            throw BusinessException(FILE_NOT_EXISTS, "文件内容不存在")
        }
    }

    override suspend fun writeContentRange(
        id: Long,
        range: LongRange,
        outputStream: OutputStream,
        publicOnly: Boolean,
    ) = withContext(dispatcher) {
        val file = findFile(id) ?: throw BusinessException(FILE_NOT_EXISTS, "文件不存在")
        file.requireContentAccess(publicOnly)
        if (!objectStorage.writeRangeTo(file.path, range, outputStream)) {
            throw BusinessException(FILE_NOT_EXISTS, "文件内容不存在")
        }
    }

    override suspend fun delete(id: Long): Boolean = withContext(dispatcher) {
        val file = findFile(id) ?: throw BusinessException(FILE_NOT_EXISTS, "文件不存在")
        transaction {
            objectStorage.delete(file.path)
            sqlClient.deleteById(StoredFile::class, id).totalAffectedRowCount > 0
        }
    }

    private fun insertMetadata(
        fileName: String,
        path: String,
        contentType: String,
        contentLength: Long,
        contentSha256: String,
        publicAccess: Boolean,
    ): StoredFile = sqlClient.save(
        StoredFile {
            name = fileName
            this.path = path
            type = contentType
            size = contentLength.toInt()
            this.contentSha256 = contentSha256
            this.publicAccess = publicAccess
        },
    ) {
        setMode(SaveMode.INSERT_ONLY)
    }.modifiedEntity

    private fun updateContentSha256(file: StoredFile, contentSha256: String): StoredFile = sqlClient.save(
        StoredFile {
            id = file.id
            name = file.name
            path = file.path
            type = file.type
            size = file.size
            this.contentSha256 = contentSha256
            publicAccess = file.publicAccess
        },
    ) {
        setMode(SaveMode.UPDATE_ONLY)
    }.modifiedEntity

    private fun resolvePathReplay(file: StoredFile, contentSha256: String, publicAccess: Boolean): StoredFile {
        if (file.publicAccess != publicAccess) {
            throw BusinessException(FILE_PATH_EXISTS, "文件路径已存在")
        }
        val storedSha256 = file.contentSha256 ?: calculateStoredContentSha256(file.path)
        if (storedSha256 != contentSha256) {
            throw BusinessException(FILE_PATH_EXISTS, "文件路径已存在")
        }
        if (file.contentSha256 != null) {
            return file
        }
        return try {
            updateContentSha256(file, contentSha256)
        } catch (exception: RuntimeException) {
            if (!exception.isUniqueViolation()) {
                throw exception
            }
            findFileByContent(contentSha256, publicAccess) ?: throw exception
        }
    }

    private fun resolveConcurrentReplay(
        path: String,
        contentSha256: String,
        publicAccess: Boolean,
        keepOriginalName: Boolean,
    ): StoredFile? {
        findFileByContent(contentSha256, publicAccess)?.let { file -> return file }
        if (!keepOriginalName) {
            return null
        }
        val file = findFileByPath(path) ?: return null
        return resolvePathReplay(file, contentSha256, publicAccess)
    }

    private fun calculateStoredContentSha256(path: String): String {
        val digest = MessageDigest.getInstance(SHA_256_ALGORITHM)
        val exists = DigestOutputStream(OutputStream.nullOutputStream(), digest).use { output ->
            objectStorage.writeTo(path, output)
        }
        if (!exists) {
            throw BusinessException(FILE_NOT_EXISTS, "文件内容不存在")
        }
        return HexFormat.of().formatHex(digest.digest())
    }

    private fun findFileByContent(contentSha256: String, publicAccess: Boolean): StoredFile? =
        sqlClient.createQuery(StoredFile::class) {
            where(table.contentSha256 eq contentSha256)
            where(table.publicAccess eq publicAccess)
            select(table)
        }.execute().firstOrNull()

    private fun findFileByPath(path: String): StoredFile? = sqlClient.createQuery(StoredFile::class) {
        where(table.path eq path)
        select(table)
    }.execute().firstOrNull()

    private fun findFile(id: Long): StoredFile? = sqlClient.createQuery(StoredFile::class) {
        where(table.id eq id)
        select(table)
    }.execute().firstOrNull()
}

private class FileRangeOutputStream(
    private val delegate: OutputStream,
    private val range: LongRange,
) : OutputStream() {
    private var position = 0L

    init {
        require(!range.isEmpty() && range.first >= 0) { "文件字节区间必须为非负非空区间" }
    }

    override fun write(value: Int) {
        if (position > range.last) {
            throw FileRangeCompleteException
        }
        if (position >= range.first) {
            delegate.write(value)
        }
        position++
        if (position > range.last) {
            throw FileRangeCompleteException
        }
    }

    override fun write(bytes: ByteArray, offset: Int, length: Int) {
        if (length == 0) {
            return
        }
        if (position > range.last) {
            throw FileRangeCompleteException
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
            throw FileRangeCompleteException
        }
    }
}

private object FileRangeCompleteException : RuntimeException(null, null, false, false)

internal fun StoredFile.requireContentAccess(publicOnly: Boolean) {
    if (publicOnly && !publicAccess) {
        throw BusinessException(FILE_NOT_EXISTS, "文件不存在")
    }
}

internal class ProgressInputStream(
    inputStream: InputStream,
    private val onProgress: (Long) -> Unit,
) : FilterInputStream(inputStream) {
    var bytesRead: Long = 0
        private set
    private var lastReportedBytes: Long = 0

    override fun read(): Int {
        val value = super.read()
        if (value >= 0) {
            advance(1)
        }
        return value
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        val count = super.read(buffer, offset, length)
        if (count > 0) {
            advance(count.toLong())
        }
        return count
    }

    fun reportFinal() {
        if (bytesRead != lastReportedBytes) {
            lastReportedBytes = bytesRead
            onProgress(bytesRead)
        }
    }

    private fun advance(count: Long) {
        bytesRead += count
        if (bytesRead - lastReportedBytes >= PROGRESS_REPORT_BYTES) {
            lastReportedBytes = bytesRead
            onProgress(bytesRead)
        }
    }
}

private fun validateContentSha256(contentSha256: String) {
    if (!CONTENT_SHA256_PATTERN.matches(contentSha256)) {
        throw ValidationException("文件内容 SHA-256 不合法")
    }
}

internal fun Throwable.isUniqueViolation(): Boolean {
    var current: Throwable? = this
    while (current != null) {
        if (current is SQLException && current.sqlState == UNIQUE_VIOLATION_SQL_STATE) {
            return true
        }
        current = current.cause
    }
    return false
}

private fun generatePath(name: String, directory: String?, keepOriginalName: Boolean): String {
    val normalizedDirectory = normalizeDirectory(directory)
    val storedName = if (keepOriginalName) {
        name
    } else {
        val extension = name.substringAfterLast('.', missingDelimiterValue = "").takeIf(String::isNotBlank)
        val id = UUID.randomUUID().toString().replace("-", "")
        if (extension == null) id else "$id.$extension"
    }
    val date = LocalDate.now().format(DATE_PATH_FORMATTER)
    return listOfNotNull(normalizedDirectory, date, storedName).joinToString("/")
}

private fun normalizeDirectory(directory: String?): String? {
    val segments = directory?.trim()
        ?.replace('\\', '/')
        ?.split('/')
        .orEmpty()
        .filter { segment -> segment.isNotBlank() && segment != "." }
    if (segments.any { segment -> segment == ".." }) {
        throw ValidationException("文件目录不能包含上级路径")
    }
    return segments.joinToString("/").takeIf(String::isNotBlank)
}

private fun normalizeFileName(name: String?): String {
    val normalized = name?.trim()
        ?.substringAfterLast('/')
        ?.substringAfterLast('\\')
        ?.takeIf(String::isNotBlank)
    return normalized ?: UUID.randomUUID().toString().replace("-", "")
}

private fun completeFileName(name: String, contentType: String): String {
    if (name.substringAfterLast('.', missingDelimiterValue = "").isNotBlank()) {
        return name
    }
    return MIME_EXTENSIONS[contentType]?.let { extension -> "$name$extension" } ?: name
}

private fun resolveContentType(type: String?, name: String?): String =
    type?.trim()?.takeIf(String::isNotBlank)
        ?: URLConnection.guessContentTypeFromName(name.orEmpty())
        ?: DEFAULT_CONTENT_TYPE

private val MIME_EXTENSIONS = mapOf(
    "image/jpeg" to ".jpg",
    "image/png" to ".png",
    "image/gif" to ".gif",
    "image/webp" to ".webp",
    "text/plain" to ".txt",
    "application/pdf" to ".pdf",
    "application/json" to ".json",
)
private val DATE_PATH_FORMATTER = DateTimeFormatter.ofPattern("yyyy/MM/dd")
private const val DEFAULT_CONTENT_TYPE = "application/octet-stream"
internal const val SHA_256_ALGORITHM = "SHA-256"
private const val UNIQUE_VIOLATION_SQL_STATE = "23505"
private val CONTENT_SHA256_PATTERN = Regex("[0-9a-f]{64}")
private const val PROGRESS_REPORT_BYTES = 256 * 1024L
