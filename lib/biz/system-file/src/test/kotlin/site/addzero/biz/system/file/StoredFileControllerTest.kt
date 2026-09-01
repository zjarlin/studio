package site.addzero.biz.system.file

import site.addzero.biz.system.file.generated.dto.FileUploadInput
import site.addzero.biz.system.file.generated.dto.FileUploadProgressOutput
import site.addzero.biz.system.file.generated.service.FileApplicationService
import site.addzero.biz.system.file.generated.service.FileUploadProgressService
import site.addzero.biz.system.file.generated.service.requireContentAccess

import site.addzero.biz.system.file.generated.constants.FileConstants.STATUS_COMPLETED
import site.addzero.biz.system.file.generated.constants.FileConstants.STATUS_FAILED
import site.addzero.biz.system.file.generated.constants.FileConstants.STATUS_UPLOADING

import site.addzero.biz.system.file.generated.entity.*
import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.head
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.request.url
import io.ktor.client.request.forms.MultiPartFormDataContent
import io.ktor.client.request.forms.formData
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.Headers
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary
import java.time.LocalDateTime
import java.io.OutputStream
import java.util.concurrent.atomic.AtomicLong

class StoredFileControllerTest {
    @Test
    fun `uploads multipart files without authentication or part order dependency`() = testApplication {
        val service = RecordingFileApplicationService()
        val tokenService = tokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, RecordingFileUploadProgressService()).install(this)
                }
            }
        }
        val token = tokenService.testToken()

        val publicResponse = client.post("/infra/file/upload") {
            setBody(
                multipart(
                    filePart("file", "photo.png", "image/png", "image-content"),
                    "directory" to "application",
                    "keepOriginalName" to "true",
                ),
            )
        }
        val identifiedResponse = client.post("/infra/file/upload-with-id") {
            setBody(
                multipart(
                    filePart("file", "manual.txt", "text/plain", "manual-content"),
                    "directory" to "documents",
                    "keepOriginalName" to "false",
                ),
            )
        }
        val pageResponse = client.get("/infra/file/page?pageNo=1&pageSize=10") {
            bearerAuth(token)
        }
        val mapper = jacksonObjectMapper()
        val publicBody = mapper.readTree(publicResponse.body<String>())
        val identifiedBody = mapper.readTree(identifiedResponse.body<String>())
        val publicData = publicBody["data"]
        val identifiedData = identifiedBody["data"]

        assertEquals(publicBody.propertyNames().asSequence().toSet(), identifiedBody.propertyNames().asSequence().toSet())
        assertEquals(0, publicBody["code"].asInt())
        assertEquals(0, identifiedBody["code"].asInt())
        assertEquals("/infra/file/content/1", publicData.asString())
        assertEquals(setOf("id", "url"), identifiedData.propertyNames().asSequence().toSet())
        assertEquals("2", identifiedData["id"].asString())
        assertEquals("/infra/file/content/2", identifiedData["url"].asString())
        assertEquals(0, mapper.readTree(pageResponse.body<String>())["code"].asInt())
        assertEquals("application", service.requests[0].directory)
        assertEquals("documents", service.requests[1].directory)
        assertEquals("image-content", service.contents[0].decodeToString())
        assertEquals("d2dfc251c1a7245d4eb7d95e5f815472c6dbcf7ee6690bbd7c1912f477b6c22a", service.requests[0].contentSha256)
        assertEquals("2b1a39fb1f8507692ce94c1f3f74be2627e046eae54b3ae5c8ebcc7b84025b44", service.requests[1].contentSha256)
        assertTrue(service.requests[0].keepOriginalName)
    }

    @Test
    fun `rejects malformed unauthenticated uploads while content remains public`() = testApplication {
        val service = RecordingFileApplicationService()
        service.contents += "public-content".encodeToByteArray()
        val tokenService = tokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, RecordingFileUploadProgressService()).install(this)
                }
            }
        }

        val upload = client.post("/infra/file/upload")
        val identifiedUpload = client.post("/infra/file/upload-with-id")
        val content = client.get("/infra/file/content/1")
        val mapper = jacksonObjectMapper()

        assertEquals(400, mapper.readTree(upload.body<String>())["code"].asInt())
        assertEquals(400, mapper.readTree(identifiedUpload.body<String>())["code"].asInt())
        assertEquals(HttpStatusCode.OK, content.status)
        assertEquals("public-content", content.bodyAsText())
        assertTrue(service.requests.isEmpty())
    }

    @Test
    fun `rejects a second multipart file before service upload`() = testApplication {
        val service = RecordingFileApplicationService()
        val tokenService = tokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, RecordingFileUploadProgressService()).install(this)
                }
            }
        }

        val response = client.post("/infra/file/upload") {
            bearerAuth(tokenService.testToken())
            setBody(
                multipart(
                    filePart("file", "first.txt", "text/plain", "first"),
                    filePart("file", "second.txt", "text/plain", "second"),
                ),
            )
        }
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(400, body["code"].asInt())
        assertEquals("文件附件不能为空且只能上传一个文件", body["msg"].asString())
        assertTrue(service.requests.isEmpty())
    }

    @Test
    fun `uploads folders and preserves each relative path`() = testApplication {
        val service = RecordingFileApplicationService()
        val tokenService = tokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, RecordingFileUploadProgressService()).install(this)
                }
            }
        }

        val response = client.post("/infra/file/upload-folder") {
            setBody(
                multipart(
                    filePart("files", "ignored-a.txt", "text/plain", "a"),
                    "relativePaths" to "manual/chapter-a.txt",
                    filePart("files", "ignored-b.txt", "text/plain", "b"),
                    "relativePaths" to "manual/images/b.txt",
                    "directory" to "docs",
                    "keepOriginalName" to "true",
                ),
            )
        }
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(0, body["code"].asInt())
        assertEquals(2, body["data"].size())
        assertEquals(listOf("chapter-a.txt", "b.txt"), service.requests.map(FileUploadInput::name))
        assertEquals(listOf("docs/manual", "docs/manual/images"), service.requests.map(FileUploadInput::directory))
    }

    @Test
    fun `streams file content and exposes terminal progress through query and SSE`() = testApplication {
        val service = RecordingFileApplicationService()
        val progressService = RecordingFileUploadProgressService()
        val tokenService = tokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, progressService).install(this)
                }
            }
        }
        val token = tokenService.testToken()
        val bytes = "stream-content".encodeToByteArray()

        val upload = client.post("/infra/file/upload-stream-with-id") {
            url {
                parameters.append("uploadId", "upload-1")
                parameters.append("name", "stream.txt")
                parameters.append("size", bytes.size.toString())
                parameters.append("type", "text/plain")
            }
            contentType(ContentType.Application.OctetStream)
            setBody(bytes)
        }
        val progress = client.get("/infra/file/upload-progress?uploadId=upload-1") {
            bearerAuth(token)
        }
        val stream = client.get("/infra/file/upload-progress/stream?uploadId=upload-1") {
            bearerAuth(token)
        }
        val content = client.get("/infra/file/content/1")
        val mapper = jacksonObjectMapper()
        val uploadBody = mapper.readTree(upload.body<String>())
        val uploadData = uploadBody["data"]

        assertEquals(0, uploadBody["code"].asInt())
        assertEquals(setOf("id", "url"), uploadData.propertyNames().asSequence().toSet())
        assertEquals("1", uploadData["id"].asString())
        assertEquals("/infra/file/content/1", uploadData["url"].asString())
        assertEquals("COMPLETED", mapper.readTree(progress.body<String>())["data"]["status"].asString())
        assertTrue(stream.body<String>().contains("event: progress"))
        assertTrue(stream.body<String>().contains("\"status\":\"COMPLETED\""))
        assertEquals(bytes.decodeToString(), content.body<String>())
        assertEquals(true, service.lastPublicOnly)
        assertEquals(bytes.decodeToString(), service.contents.single().decodeToString())
        assertEquals("7fc61b14e1ddf99c4b5faa183f39a6e3f6726bea948d0652c58571c7edbcd9e6", service.requests.single().contentSha256)
    }

    @Test
    fun `rejects oversized stream declaration before staging`() = testApplication {
        val service = RecordingFileApplicationService()
        val tokenService = tokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, RecordingFileUploadProgressService()).install(this)
                }
            }
        }

        val response = client.post("/infra/file/upload-stream-with-id") {
            url {
                parameters.append("uploadId", "oversized-stream")
                parameters.append("name", "oversized.bin")
                parameters.append("size", (MAX_FILE_SIZE_BYTES + 1).toString())
            }
            contentType(ContentType.Application.OctetStream)
            setBody(byteArrayOf(1))
        }
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(400, body["code"].asInt())
        assertEquals("文件大小不能超过 $MAX_FILE_SIZE_BYTES 字节", body["msg"].asString())
        assertTrue(service.requests.isEmpty())
    }

    @Test
    fun `supports range head and conditional requests for file content`() = testApplication {
        val service = RecordingFileApplicationService()
        service.storedContentType = "text/html"
        service.storedFileName = "stored.html"
        val tokenService = tokenService()
        val bytes = "0123456789".encodeToByteArray()
        service.contents += bytes
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, RecordingFileUploadProgressService()).install(this)
                }
            }
        }

        val full = client.get("/infra/file/content/1")
        val entityTag = checkNotNull(full.headers[HttpHeaders.ETag])
        val lastModified = checkNotNull(full.headers[HttpHeaders.LastModified])

        assertEquals(HttpStatusCode.OK, full.status)
        assertEquals(bytes.decodeToString(), full.bodyAsText())
        assertEquals("bytes", full.headers[HttpHeaders.AcceptRanges])
        assertContentSecurityHeaders(full.headers, "attachment")
        assertEquals(1, service.fullContentWriteCount)

        val partial = client.get("/infra/file/content/1") {
            header(HttpHeaders.Range, "bytes=2-5")
        }

        assertEquals(HttpStatusCode.PartialContent, partial.status)
        assertEquals("2345", partial.bodyAsText())
        assertEquals("bytes 2-5/${bytes.size}", partial.headers[HttpHeaders.ContentRange])
        assertEquals("bytes", partial.headers[HttpHeaders.AcceptRanges])
        assertContentSecurityHeaders(partial.headers, "attachment")
        assertEquals(listOf(2L..5L), service.requestedRanges)
        assertEquals(1, service.fullContentWriteCount)

        val unsatisfiable = client.get("/infra/file/content/1") {
            header(HttpHeaders.Range, "bytes=20-")
        }

        assertEquals(HttpStatusCode.RequestedRangeNotSatisfiable, unsatisfiable.status)
        assertEquals("bytes */${bytes.size}", unsatisfiable.headers[HttpHeaders.ContentRange])
        assertContentSecurityHeaders(unsatisfiable.headers, "attachment")
        assertEquals("", unsatisfiable.bodyAsText())
        assertEquals(listOf(2L..5L), service.requestedRanges)
        assertEquals(1, service.fullContentWriteCount)

        val resumed = client.get("/infra/file/content/1") {
            header(HttpHeaders.Range, "bytes=6-")
            header(HttpHeaders.IfRange, entityTag)
        }
        val staleResume = client.get("/infra/file/content/1") {
            header(HttpHeaders.Range, "bytes=6-")
            header(HttpHeaders.IfRange, "\"stale-version\"")
        }

        assertEquals(HttpStatusCode.PartialContent, resumed.status, "If-Range ETag: $entityTag")
        assertContentSecurityHeaders(resumed.headers, "attachment")
        assertEquals("6789", resumed.bodyAsText())
        assertEquals(HttpStatusCode.OK, staleResume.status)
        assertContentSecurityHeaders(staleResume.headers, "attachment")
        assertEquals(bytes.decodeToString(), staleResume.bodyAsText())
        assertEquals(listOf(2L..5L, 6L..9L), service.requestedRanges)
        assertEquals(2, service.fullContentWriteCount)

        val writesBeforeConditionalRequest = service.fullContentWriteCount
        val rangeReadsBeforeConditionalRequest = service.requestedRanges.size
        val notModifiedByTag = client.get("/infra/file/content/1") {
            header(HttpHeaders.IfNoneMatch, entityTag)
        }
        val notModifiedByDate = client.get("/infra/file/content/1") {
            header(HttpHeaders.IfModifiedSince, lastModified)
        }

        assertEquals(HttpStatusCode.NotModified, notModifiedByTag.status)
        assertContentSecurityHeaders(notModifiedByTag.headers, "attachment")
        assertEquals("", notModifiedByTag.bodyAsText())
        assertEquals(HttpStatusCode.NotModified, notModifiedByDate.status)
        assertContentSecurityHeaders(notModifiedByDate.headers, "attachment")
        assertEquals("", notModifiedByDate.bodyAsText())
        assertEquals(writesBeforeConditionalRequest, service.fullContentWriteCount)
        assertEquals(rangeReadsBeforeConditionalRequest, service.requestedRanges.size)

        val head = client.head("/infra/file/content/1")

        assertEquals(HttpStatusCode.OK, head.status)
        assertEquals(bytes.size.toString(), head.headers[HttpHeaders.ContentLength])
        assertEquals(entityTag, head.headers[HttpHeaders.ETag])
        assertContentSecurityHeaders(head.headers, "attachment")
        assertEquals("", head.bodyAsText())
        assertEquals(writesBeforeConditionalRequest, service.fullContentWriteCount)
        assertEquals(rangeReadsBeforeConditionalRequest, service.requestedRanges.size)

        service.contentPublicAccess = false
        val privateHead = client.head("/infra/file/content/1")

        assertEquals(HttpStatusCode.OK, privateHead.status)
        assertNull(privateHead.headers[HttpHeaders.ETag])
        assertNull(privateHead.headers[HttpHeaders.LastModified])
        assertEquals("", privateHead.bodyAsText())
        assertEquals(writesBeforeConditionalRequest, service.fullContentWriteCount)
    }

    @Test
    fun `only serves passive media inline and prevents mime sniffing`() = testApplication {
        val service = RecordingFileApplicationService()
        service.contents += byteArrayOf(1, 2, 3)
        val tokenService = tokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, RecordingFileUploadProgressService()).install(this)
                }
            }
        }

        service.storedFileName = "preview.png"
        service.storedContentType = "image/png"
        val png = client.get("/infra/file/content/1")

        service.storedFileName = "active.html"
        service.storedContentType = "text/html; charset=utf-8"
        val html = client.get("/infra/file/content/1")

        service.storedFileName = "active.svg"
        service.storedContentType = "image/svg+xml"
        val svg = client.get("/infra/file/content/1")

        service.storedFileName = "unknown.bin"
        service.storedContentType = "application/x-unknown"
        val unknown = client.get("/infra/file/content/1")

        assertContentSecurityHeaders(png.headers, "inline")
        assertContentSecurityHeaders(html.headers, "attachment")
        assertContentSecurityHeaders(svg.headers, "attachment")
        assertContentSecurityHeaders(unknown.headers, "attachment")
    }

    @Test
    fun `requires delete permission and delegates file deletion`() = testApplication {
        val service = RecordingFileApplicationService()
        val tokenService = tokenService()
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    testStoredFileController(service, RecordingFileUploadProgressService()).install(this)
                }
            }
        }

        val response = client.delete("/infra/file/delete?id=42") {
            bearerAuth(tokenService.testToken())
        }

        assertEquals(0, jacksonObjectMapper().readTree(response.body<String>())["code"].asInt())
        assertEquals(42L, service.deletedId)
    }
}

private class RecordingFileApplicationService : FileApplicationService {
    val requests = mutableListOf<FileUploadInput>()
    val contents = mutableListOf<ByteArray>()
    var deletedId: Long? = null
    var lastPublicOnly: Boolean? = null
    var fullContentWriteCount: Int = 0
    val requestedRanges = mutableListOf<LongRange>()
    var contentPublicAccess: Boolean = true
    var storedFileName: String = "stored.txt"
    var storedContentType: String = "text/plain"
    private val idSequence = AtomicLong()

    override suspend fun upload(request: FileUploadInput): StoredFile {
        val content = request.openStream().use { stream -> stream.readBytes() }
        request.onProgress(content.size.toLong())
        requests += request
        contents += content
        val id = idSequence.incrementAndGet()
        return StoredFile {
            this.id = id
            name = request.name
            path = "${request.directory.orEmpty()}/${request.name}".trimStart('/')
            type = request.contentType
            size = content.size
            publicAccess = request.publicAccess
            creatorId = 1
            createTime = LocalDateTime.of(2026, 7, 30, 12, 0)
            updaterId = null
            updateTime = null
        }
    }

    override suspend fun find(id: Long): StoredFile = StoredFile {
        this.id = id
        name = storedFileName
        path = "stored.txt"
        type = storedContentType
        size = contents.firstOrNull()?.size ?: 0
        publicAccess = contentPublicAccess
        creatorId = 1
        createTime = LocalDateTime.of(2026, 7, 30, 12, 0)
        updaterId = null
        updateTime = null
    }

    override suspend fun findContent(id: Long, publicOnly: Boolean): StoredFile =
        find(id).also { file -> file.requireContentAccess(publicOnly) }

    override suspend fun writeContent(id: Long, outputStream: OutputStream, publicOnly: Boolean) {
        lastPublicOnly = publicOnly
        fullContentWriteCount++
        outputStream.write(contents.firstOrNull() ?: byteArrayOf())
    }

    override suspend fun writeContentRange(
        id: Long,
        range: LongRange,
        outputStream: OutputStream,
        publicOnly: Boolean,
    ) {
        lastPublicOnly = publicOnly
        requestedRanges += range
        val content = contents.firstOrNull() ?: byteArrayOf()
        outputStream.write(content, Math.toIntExact(range.first), Math.toIntExact(range.last - range.first + 1))
    }

    override suspend fun delete(id: Long): Boolean {
        deletedId = id
        return true
    }
}

private fun assertContentSecurityHeaders(headers: Headers, disposition: String) {
    assertEquals(NO_SNIFF_HEADER_VALUE, headers[X_CONTENT_TYPE_OPTIONS_HEADER])
    assertTrue(headers[HttpHeaders.ContentDisposition]?.startsWith(disposition) == true)
}

private class RecordingFileUploadProgressService : FileUploadProgressService {
    private val entries = mutableMapOf<String, FileUploadProgressOutput>()

    override fun start(uploadId: String, totalBytes: Long) {
        entries[uploadId] = progress(uploadId, STATUS_UPLOADING, totalBytes, 0, null, null)
    }

    override fun report(uploadId: String, totalBytes: Long, uploadedBytes: Long) {
        entries[uploadId] = progress(uploadId, STATUS_UPLOADING, totalBytes, uploadedBytes, null, null)
    }

    override fun complete(uploadId: String, totalBytes: Long, fileId: Long) {
        entries[uploadId] = progress(uploadId, STATUS_COMPLETED, totalBytes, totalBytes, fileId, null)
    }

    override fun fail(uploadId: String, totalBytes: Long, uploadedBytes: Long, errorMessage: String?) {
        entries[uploadId] = progress(uploadId, STATUS_FAILED, totalBytes, uploadedBytes, null, errorMessage)
    }

    override fun get(uploadId: String): FileUploadProgressOutput = checkNotNull(entries[uploadId])

    override fun observe(uploadId: String): Flow<FileUploadProgressOutput> = flowOf(get(uploadId))

    private fun progress(
        uploadId: String,
        status: String,
        totalBytes: Long,
        uploadedBytes: Long,
        fileId: Long?,
        errorMessage: String?,
    ): FileUploadProgressOutput = FileUploadProgressOutput(
        uploadId = uploadId,
        status = status,
        totalBytes = totalBytes,
        uploadedBytes = uploadedBytes,
        percent = if (totalBytes == 0L) 0 else ((uploadedBytes * 100) / totalBytes).toInt(),
        fileId = fileId?.toString(),
        errorMessage = errorMessage,
        updateTime = 0,
    )
}

private fun tokenService(): JwtTokenService =
    JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))

private fun JwtTokenService.testToken(): String = issue(
    LoginPrincipal(
        userId = 1,
        userType = 1,
        tenantId = 1,
        permissions = setOf("GET:/infra/file/**", "POST:/infra/file/**", "DELETE:/infra/file/**"),
        roles = emptySet(),
    ),
).accessToken

private fun filePart(
    name: String,
    fileName: String,
    contentType: String,
    content: String,
): Pair<String, Any> = name to FormFile(
    fileName = fileName,
    contentType = contentType,
    content = content.encodeToByteArray(),
)

private data class FormFile(
    val fileName: String,
    val contentType: String,
    val content: ByteArray,
)

private fun multipart(vararg parts: Pair<String, Any>): MultiPartFormDataContent =
    MultiPartFormDataContent(
        formData {
            parts.forEach { (name, value) ->
                when (value) {
                    is FormFile -> append(
                        name,
                        value.content,
                        Headers.build {
                            append(HttpHeaders.ContentType, value.contentType)
                            append(HttpHeaders.ContentDisposition, "filename=\"${value.fileName}\"")
                        },
                    )
                    else -> append(name, value.toString())
                }
            }
        },
    )
