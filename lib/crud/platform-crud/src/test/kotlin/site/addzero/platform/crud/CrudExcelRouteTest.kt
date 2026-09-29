package site.addzero.platform.crud

import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.forms.formData
import io.ktor.client.request.forms.submitFormWithBinaryData
import io.ktor.client.request.get
import io.ktor.http.ContentDisposition
import io.ktor.http.ContentType
import io.ktor.http.Headers
import io.ktor.http.HttpHeaders
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.routing.controller.installCrud
import site.addzero.platform.crud.routing.model.CrudRouteSpec
import site.addzero.platform.crud.entity.service.CrudOperations
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.crud.excel.service.CrudExcelOperations
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class CrudExcelRouteTest {
    @Test
    fun `installs authenticated excel routes from crud metadata`() {
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf(
                    "GET:/system/post/export-excel",
                    "GET:/system/post/get-import-template",
                    "POST:/system/post/import",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        val excel = RecordingExcelOperations()

        testApplication {
            application {
                configurePlatformWeb()
                configureJwtAuthentication(tokenService)
                routing {
                    apiSecurityBoundary {
                        installCrud(
                            CrudRouteSpec(
                            path = "/system/post",
                            entityClass = ExcelRoutePayload::class,
                            operations = ExcelRouteOperations,
                            objectMapper = jacksonObjectMapper(),
                            enabledOperations = emptySet(),
                            excelOperations = excel,
                            ),
                        )
                    }
                }
            }

            val exported = client.get("/system/post/export-excel?status=1") { bearerAuth(token) }
            val template = client.get("/system/post/get-import-template") { bearerAuth(token) }
            val imported = client.submitFormWithBinaryData(
                url = "/system/post/import?updateSupport=true",
                formData = formData {
                    append(
                        "file",
                        byteArrayOf(4, 5, 6),
                        Headers.build {
                            append(HttpHeaders.ContentType, XLSX_CONTENT_TYPE)
                            append(HttpHeaders.ContentDisposition, ContentDisposition.File.withParameter("filename", "post.xlsx").toString())
                        },
                    )
                },
            ) {
                bearerAuth(token)
            }

            assertEquals(XLSX_CONTENT_TYPE, exported.headers[HttpHeaders.ContentType])
            assertTrue(exported.headers[HttpHeaders.ContentDisposition].orEmpty().contains("post.xlsx"))
            assertArrayEquals(byteArrayOf(1, 2, 3), exported.body())
            assertEquals(XLSX_CONTENT_TYPE, template.headers[HttpHeaders.ContentType])
            assertArrayEquals(byteArrayOf(9, 8, 7), template.body())
            assertEquals(3, jacksonObjectMapper().readTree(imported.body<String>())["data"].asInt())
            assertEquals(listOf("1"), excel.conditions["status"])
            assertArrayEquals(byteArrayOf(4, 5, 6), excel.importedBytes)
            assertTrue(excel.updateSupport)
        }
    }
}

private class RecordingExcelOperations : CrudExcelOperations {
    override val spec = CrudExcelSpec(
        importEnabled = true,
        exportEnabled = true,
        fileName = "post.xlsx",
        templateFileName = "post-template.xlsx",
        sheetName = "data",
        importColumns = listOf(CrudExcelColumn("nickname", "岗位名称", false, "string")),
        exportColumns = listOf(CrudExcelColumn("nickname", "岗位名称", false, "string")),
    )
    var conditions: Map<String, List<String>> = emptyMap()
    var importedBytes = byteArrayOf()
    var updateSupport = false

    override suspend fun importTemplate(): CrudExcelFile =
        CrudExcelFile("post-template.xlsx", byteArrayOf(9, 8, 7))

    override suspend fun export(
        conditions: Map<String, List<String>>,
    ): CrudExcelFile {
        this.conditions = conditions
        return CrudExcelFile("post.xlsx", byteArrayOf(1, 2, 3))
    }

    override suspend fun import(
        bytes: ByteArray,
        updateSupport: Boolean,
    ): Int {
        importedBytes = bytes
        this.updateSupport = updateSupport
        return 3
    }
}

private data class ExcelRoutePayload(val id: Long)

private object ExcelRouteOperations : CrudOperations<ExcelRoutePayload> {
    override suspend fun create(entity: ExcelRoutePayload): ExcelRoutePayload = entity
    override suspend fun upsert(entity: ExcelRoutePayload): ExcelRoutePayload = entity
    override suspend fun update(entity: ExcelRoutePayload): Int = 1
    override suspend fun delete(id: Long): Boolean = true
    override suspend fun deleteList(ids: List<Long>): Boolean = true
    override suspend fun findById(id: Long): ExcelRoutePayload? = null
    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<ExcelRoutePayload> = PageResult(emptyList(), 0)

    override suspend fun simpleList(
        conditions: Map<String, List<String>>,
    ): List<ExcelRoutePayload> = emptyList()
    override suspend fun listByCondition(
        condition: ExcelRoutePayload?,
    ): List<ExcelRoutePayload> = emptyList()
}

private const val XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
