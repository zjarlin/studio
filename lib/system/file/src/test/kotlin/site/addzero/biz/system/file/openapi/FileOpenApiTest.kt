package site.addzero.biz.system.file


import site.addzero.biz.system.file.generated.entity.*
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.file.generated.dto.FileUploadInput
import site.addzero.biz.system.file.generated.dto.FileUploadProgressOutput
import site.addzero.biz.system.file.generated.service.FileApplicationService
import site.addzero.biz.system.file.generated.service.FileUploadProgressService
import site.addzero.biz.system.file.generated.entity.StoredFile
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.starter.openapi.installOpenApiController
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.io.OutputStream

class FileOpenApiTest {
    @Test
    fun `documents file routes and model KDoc without Schema annotations`() = testApplication {
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val controller = testStoredFileController(OpenApiFileService, OpenApiFileProgressService)
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    controller.install(this)
                    installOpenApiController(listOf(controller.contract))
                }
            }
        }

        val response = client.get("/v3/api-docs")
        val responseBody = response.body<String>()
        val document = jacksonObjectMapper().readTree(responseBody)
        assertTrue(document.has("paths"), responseBody)
        val paths = document["paths"]
        val storedFileSchema = document["components"]["schemas"].properties()
            .asSequence()
            .firstOrNull { (name, _) -> name.endsWith("StoredFile") }
            ?.value
        assertNotNull(storedFileSchema)

        assertNotNull(paths["/infra/file/page"]["get"])
        assertNotNull(paths["/infra/file/upload"]["post"])
        assertNotNull(paths["/infra/file/upload-with-id"]["post"])
        assertNotNull(paths["/infra/file/upload-stream-with-id"]["post"])
        assertNotNull(paths["/infra/file/upload-progress"]["get"])
        assertNotNull(paths["/infra/file/upload-progress/stream"]["get"])
        assertNotNull(paths["/infra/file/upload-folder"]["post"])
        assertNotNull(paths["/infra/file/delete"]["delete"])
        assertNull(paths["/app/infra/file/upload"])
        assertFalse(paths["/infra/file/upload"]["post"].has("security"))
        assertFalse(paths["/infra/file/upload-with-id"]["post"].has("security"))
        assertFalse(paths["/infra/file/upload-stream-with-id"]["post"].has("security"))
        assertFalse(paths["/infra/file/content/{id}"]["get"].has("security"))
        assertFalse(paths["/infra/file/upload-folder"]["post"].has("security"))
        assertFalse(paths["/infra/file/upload"]["post"].has("x-permission"))
        assertFalse(paths["/infra/file/upload-with-id"]["post"].has("x-permission"))
        assertFalse(paths["/infra/file/upload-stream-with-id"]["post"].has("x-permission"))
        assertFalse(paths["/infra/file/content/{id}"]["get"].has("x-permission"))
        assertFalse(paths["/infra/file/upload-folder"]["post"].has("x-permission"))
        assertEquals(
            "GET:/infra/file/page",
            paths["/infra/file/page"]["get"]["x-permission"].asString(),
        )
        assertEquals(
            "GET:/infra/file/upload-progress",
            paths["/infra/file/upload-progress"]["get"]["x-permission"].asString(),
        )
        assertEquals(
            "GET:/infra/file/upload-progress/stream",
            paths["/infra/file/upload-progress/stream"]["get"]["x-permission"].asString(),
        )
        assertEquals(
            "DELETE:/infra/file/delete",
            paths["/infra/file/delete"]["delete"]["x-permission"].asString(),
        )
        val uploadOperation = paths["/infra/file/upload"]["post"]
        val uploadSchema = uploadOperation["requestBody"]["content"]["multipart/form-data"]["schema"]
        assertEquals(
            listOf("file"),
            uploadSchema["required"].values().asSequence().map { node -> node.asString() }.toList(),
        )
        assertEquals("binary", uploadSchema["properties"]["file"]["format"].asString())
        assertEquals("string", uploadSchema["properties"]["directory"]["type"].asString())
        assertEquals("boolean", uploadSchema["properties"]["keepOriginalName"]["type"].asString())
        val uploadResponse = uploadOperation["responses"]["200"]
        val uploadResponseSchema = uploadResponse["content"]["application/json"]["schema"]
        val uploadDataSchema = uploadResponseSchema["allOf"][1]["properties"]["data"]
        assertTrue(uploadOperation["description"].asString().contains("Yudao"))
        assertTrue(uploadOperation["description"].asString().contains("/infra/file/content/{id}"))
        assertEquals("string", uploadDataSchema["type"].asString())
        val uploadOutputSchema = document["components"]["schemas"]["fileUploadOutput"]
        assertEquals(setOf("id", "url"), uploadOutputSchema["properties"].propertyNames().asSequence().toSet())
        assertEquals(
            setOf("id", "url"),
            uploadOutputSchema["required"].values().asSequence().map { node -> node.asString() }.toSet(),
        )
        assertEquals("string", uploadOutputSchema["properties"]["id"]["type"].asString())
        assertEquals("string", uploadOutputSchema["properties"]["url"]["type"].asString())
        val identifiedOperation = paths["/infra/file/upload-with-id"]["post"]
        val identifiedResponseSchema = identifiedOperation["responses"]["200"]["content"]["application/json"]["schema"]
        val identifiedDataSchema = identifiedResponseSchema["allOf"][1]["properties"]["data"]
        assertEquals("#/components/schemas/fileUploadOutput", identifiedDataSchema["\$ref"].asString())
        val streamOperation = paths["/infra/file/upload-stream-with-id"]["post"]
        val streamResponseSchema = streamOperation["responses"]["200"]["content"]["application/json"]["schema"]
        val streamDataSchema = streamResponseSchema["allOf"][1]["properties"]["data"]
        assertEquals(identifiedDataSchema, streamDataSchema)

        val folderOperation = paths["/infra/file/upload-folder"]["post"]
        val folderSchema = folderOperation["requestBody"]["content"]["multipart/form-data"]["schema"]
        assertEquals("array", folderSchema["properties"]["files"]["type"].asString())
        assertEquals("binary", folderSchema["properties"]["files"]["items"]["format"].asString())
        assertTrue(storedFileSchema!!["description"].asString().startsWith("系统文件。"))
        assertEquals("string", storedFileSchema["properties"]["id"]["type"].asString())
        assertFalse(storedFileSchema["properties"]["id"].has("format"))
        assertTrue(storedFileSchema["properties"]["url"]["description"].asString().contains("相对路径"))
    }

    @Test
    fun `documents resumable file downloads`() = testApplication {
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val controller = testStoredFileController(OpenApiFileService, OpenApiFileProgressService)
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    controller.install(this)
                    installOpenApiController(listOf(controller.contract))
                }
            }
        }

        val response = client.get("/v3/api-docs")
        val responseBody = response.body<String>()
        val document = jacksonObjectMapper().readTree(responseBody)
        assertTrue(document.has("paths"), responseBody)
        val contentOperation = document["paths"]["/infra/file/content/{id}"]["get"]
        val contentParameters = contentOperation["parameters"].values()
            .asSequence()
            .associateBy { parameter -> "${parameter["in"].asString()}:${parameter["name"].asString()}" }
        val contentResponses = contentOperation["responses"]

        assertEquals(
            "site_addzero_biz_system_file_generated_entity_StoredFile_getFileContent",
            contentOperation["operationId"].asString(),
        )
        assertEquals("读取文件内容", contentOperation["summary"].asString())
        assertEquals(
            listOf("系统文件"),
            contentOperation["tags"].values().asSequence().map { tag -> tag.asString() }.toList(),
        )
        assertTrue(contentOperation["description"].asString().contains("Range: bytes=N-"))
        assertTrue(contentOperation["description"].asString().contains("统一静态资源访问接口"))
        assertTrue(contentOperation["description"].asString().contains("FileUploadOutput.url"))
        assertTrue(contentOperation["description"].asString().contains("不使用 CommonResult 包装"))
        assertTrue(contentOperation["description"].asString().contains("安全媒体预览和其他文件下载"))
        assertFalse(contentOperation["description"].asString().contains("文档预览"))
        assertTrue(contentOperation["description"].asString().contains("不按文件记录的 uploadType 动态切换"))
        assertTrue(contentOperation["description"].asString().contains("独立 s3 与 local provider 尚未实现"))
        assertTrue(contentParameters.keys.containsAll(listOf(
            "path:id",
            "header:Range",
            "header:If-Range",
            "header:If-None-Match",
            "header:If-Modified-Since",
        )))
        val contentId = contentParameters.getValue("path:id")
        assertEquals("string", contentId["schema"]["type"].asString())
        assertFalse(contentId["schema"].has("format"))
        assertEquals("binary", contentResponses["200"]["content"]["application/octet-stream"]["schema"]["format"].asString())
        assertEquals("binary", contentResponses["206"]["content"]["application/octet-stream"]["schema"]["format"].asString())
        listOf("200", "206").forEach { status ->
            val contentLength = contentResponses[status]["headers"]["Content-Length"]
            assertEquals("string", contentLength["schema"]["type"].asString())
            assertFalse(contentLength["schema"].has("format"))
            assertEquals("7340032", contentLength["example"].asString())
            assertTrue(contentLength["example"].isString)
        }
        assertNotNull(contentResponses["200"]["headers"]["ETag"])
        assertNotNull(contentResponses["200"]["headers"][X_CONTENT_TYPE_OPTIONS_HEADER])
        assertNotNull(contentResponses["206"]["headers"]["Content-Range"])
        assertNotNull(contentResponses["206"]["headers"][X_CONTENT_TYPE_OPTIONS_HEADER])
        assertNotNull(contentResponses["304"])
        assertNotNull(contentResponses["304"]["headers"][X_CONTENT_TYPE_OPTIONS_HEADER])
        assertNotNull(contentResponses["416"]["headers"]["Content-Range"])
        assertNotNull(contentResponses["416"]["headers"][X_CONTENT_TYPE_OPTIONS_HEADER])
    }
}

private object OpenApiFileService : FileApplicationService {
    override suspend fun upload(request: FileUploadInput): StoredFile = error("OpenAPI 测试不执行文件上传")

    override suspend fun find(id: Long): StoredFile = error("OpenAPI 测试不查询文件")

    override suspend fun findContent(id: Long, publicOnly: Boolean): StoredFile = error("OpenAPI 测试不查询文件")

    override suspend fun writeContent(id: Long, outputStream: OutputStream, publicOnly: Boolean) {
        error("OpenAPI 测试不读取文件内容")
    }

    override suspend fun writeContentRange(
        id: Long,
        range: LongRange,
        outputStream: OutputStream,
        publicOnly: Boolean,
    ) {
        error("OpenAPI 测试不读取文件内容")
    }

    override suspend fun delete(id: Long): Boolean = error("OpenAPI 测试不删除文件")
}

private object OpenApiFileProgressService : FileUploadProgressService {
    override fun start(uploadId: String, totalBytes: Long) = Unit

    override fun report(uploadId: String, totalBytes: Long, uploadedBytes: Long) = Unit

    override fun complete(uploadId: String, totalBytes: Long, fileId: Long) = Unit

    override fun fail(uploadId: String, totalBytes: Long, uploadedBytes: Long, errorMessage: String?) = Unit

    override fun get(uploadId: String): FileUploadProgressOutput = error("OpenAPI 测试不查询上传进度")

    override fun observe(uploadId: String): Flow<FileUploadProgressOutput> = emptyFlow()
}
