package site.addzero.platform.crud.routing.controller

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.content.PartData
import io.ktor.http.content.forEachPart
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.request.receiveMultipart
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondBytes
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.util.getValue
import io.ktor.utils.io.readRemaining
import kotlinx.io.readByteArray
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.routing.model.CrudExcelUpload
import site.addzero.platform.crud.routing.model.CrudRouteSpec
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

internal fun <E : Any> Route.installCrudExcelController(spec: CrudRouteSpec<E>) {
    val excel = spec.excelOperations ?: return
    if (excel.spec.exportEnabled) {
        get("/export-excel") {
            val conditions = call.request.queryParameters.entries()
                .associate { entry -> entry.key to entry.value }
            val file = excel.export(conditions)
            call.respondCrudExcel(file)
        }
    }
    if (excel.spec.importEnabled) {
        get("/get-import-template") {
            val file = excel.importTemplate()
            call.respondCrudExcel(file)
        }
        post("/import") {
            val upload = call.receiveCrudExcelUpload()
            val affectedRows = excel.import(upload.bytes, upload.updateSupport)
            call.respond(affectedRows)
        }
    }
}

private suspend fun ApplicationCall.receiveCrudExcelUpload(): CrudExcelUpload {
    var fileBytes: ByteArray? = null
    val updateSupport: Boolean? by request.queryParameters
    var resolvedUpdateSupport = updateSupport ?: false
    val multipart = receiveMultipart()
    multipart.forEachPart { part ->
        try {
            when (part) {
                is PartData.FileItem -> {
                    if (part.name == "file") {
                        val packet = part.provider().readRemaining(MAX_EXCEL_FILE_BYTES + 1L)
                        val bytes = packet.readByteArray()
                        if (bytes.size > MAX_EXCEL_FILE_BYTES) {
                            throw ValidationException("Excel 文件不能超过 10 MB")
                        }
                        fileBytes = bytes
                    }
                }
                is PartData.FormItem -> {
                    if (part.name == "updateSupport") {
                        resolvedUpdateSupport = part.value.toOptionalBoolean("updateSupport") ?: false
                    }
                }
                else -> Unit
            }
        } finally {
            part.release()
        }
    }
    return CrudExcelUpload(
        bytes = fileBytes ?: throw ValidationException("Excel 文件不能为空"),
        updateSupport = resolvedUpdateSupport,
    )
}

private suspend fun ApplicationCall.respondCrudExcel(file: CrudExcelFile) {
    val encodedFileName = URLEncoder.encode(file.fileName, StandardCharsets.UTF_8).replace("+", "%20")
    response.header(HttpHeaders.ContentDisposition, "attachment; filename*=UTF-8''$encodedFileName")
    val contentType = if (file.fileName.endsWith(".xls", ignoreCase = true)) XLS_CONTENT_TYPE else XLSX_CONTENT_TYPE
    respondBytes(file.bytes, ContentType.parse(contentType))
}

private fun String?.toOptionalBoolean(name: String): Boolean? {
    if (isNullOrBlank()) {
        return null
    }
    return when (trim().lowercase()) {
        "true" -> true
        "false" -> false
        else -> throw ValidationException("请求参数 $name 必须是 true 或 false")
    }
}

private const val MAX_EXCEL_FILE_BYTES = 10L * 1024 * 1024
private const val XLS_CONTENT_TYPE = "application/vnd.ms-excel"
private const val XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
