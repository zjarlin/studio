package site.addzero.biz.system.file


import site.addzero.biz.system.file.generated.entity.*
import site.addzero.biz.system.file.generated.service.FileApplicationService
import io.ktor.http.BadContentTypeFormatException
import io.ktor.http.ContentDisposition
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.content.EntityTagVersion
import io.ktor.http.content.LastModifiedVersion
import io.ktor.http.content.OutgoingContent
import io.ktor.http.content.versions
import io.ktor.server.application.ApplicationCall
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.utils.io.ByteReadChannel
import io.ktor.utils.io.jvm.javaio.toOutputStream
import io.ktor.utils.io.writer
import kotlinx.coroutines.Dispatchers
import site.addzero.biz.system.file.generated.service.requireContentAccess
import java.time.ZoneId
import java.util.Date

/**
 * 响应支持范围读取和条件缓存的存储文件。
 */
suspend fun ApplicationCall.respondStoredFile(
    service: FileApplicationService,
    file: StoredFile,
    publicOnly: Boolean = false,
) {
    file.requireContentAccess(publicOnly)
    val contentType = file.type.toStoredFileContentType()
    val disposition = contentType.contentDisposition()
    val fileName = file.name ?: "file-${file.id}"
    response.header(X_CONTENT_TYPE_OPTIONS_HEADER, NO_SNIFF_HEADER_VALUE)
    response.header(
        HttpHeaders.ContentDisposition,
        disposition.withParameter(ContentDisposition.Parameters.FileName, fileName).toString(),
    )
    val response: OutgoingContent = StoredFileContent(this, service, file, contentType, publicOnly)
    respond(response)
}

/**
 * 只允许浏览器使用被动媒体解码器内联预览，其他类型默认下载。
 */
private fun ContentType.contentDisposition(): ContentDisposition {
    val mediaType = "${contentType.lowercase()}/${contentSubtype.lowercase()}"
    return if (mediaType in SAFE_INLINE_MEDIA_TYPES) {
        ContentDisposition.Inline
    } else {
        ContentDisposition.Attachment
    }
}

/** 无效或未声明的 MIME 类型按通用二进制文件处理。 */
private fun String?.toStoredFileContentType(): ContentType {
    if (isNullOrBlank()) {
        return ContentType.Application.OctetStream
    }
    return try {
        ContentType.parse(this)
    } catch (_: BadContentTypeFormatException) {
        ContentType.Application.OctetStream
    }
}

internal class StoredFileContent(
    private val call: ApplicationCall,
    private val service: FileApplicationService,
    private val file: StoredFile,
    override val contentType: ContentType,
    private val publicOnly: Boolean,
) : OutgoingContent.ReadChannelContent() {
    override val contentLength: Long = file.size.toLong()

    init {
        val modifiedAt = file.updateTime ?: file.createTime
        val lastModified = Date.from(modifiedAt.atZone(ZoneId.systemDefault()).toInstant())
        versions = listOf(
            EntityTagVersion(file.entityTag()),
            LastModifiedVersion(lastModified),
        )
    }

    override fun readFrom(): ByteReadChannel {
        if (call.request.local.method == HttpMethod.Head) {
            return ByteReadChannel.Empty
        }
        return call.writer(Dispatchers.IO, autoFlush = true) {
            val output = channel.toOutputStream()
            service.writeContent(file.id, output, publicOnly)
            output.flush()
        }.channel
    }

    override fun readFrom(range: LongRange): ByteReadChannel = call.writer(Dispatchers.IO, autoFlush = true) {
        val output = channel.toOutputStream()
        service.writeContentRange(file.id, range, output, publicOnly)
        output.flush()
    }.channel
}

private fun StoredFile.entityTag(): String {
    val modifiedAtMillis = (updateTime ?: createTime)
        .atZone(ZoneId.systemDefault())
        .toInstant()
        .toEpochMilli()
    return "file-$id-$size-$modifiedAtMillis"
}

internal const val X_CONTENT_TYPE_OPTIONS_HEADER = "X-Content-Type-Options"
internal const val NO_SNIFF_HEADER_VALUE = "nosniff"

private val SAFE_INLINE_MEDIA_TYPES = setOf(
    "audio/aac",
    "audio/flac",
    "audio/mp4",
    "audio/mpeg",
    "audio/ogg",
    "audio/wav",
    "audio/webm",
    "audio/x-wav",
    "image/avif",
    "image/bmp",
    "image/gif",
    "image/jpeg",
    "image/png",
    "image/vnd.microsoft.icon",
    "image/webp",
    "image/x-icon",
    "video/mp4",
    "video/mpeg",
    "video/ogg",
    "video/quicktime",
    "video/webm",
)
