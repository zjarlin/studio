package site.addzero.biz.system.logger

import site.addzero.biz.system.logger.generated.entity.ApiErrorLog
import site.addzero.biz.system.logger.generated.service.ApiErrorLogService
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.excel.model.CrudExcelSpec

internal class TestApiErrorLogService : ApiErrorLogService {
    override val contract = runtimeModelContract("apiErrorLog")
    override val entityClass = ApiErrorLog::class
    override val spec = CrudExcelSpec(
        importEnabled = true,
        exportEnabled = true,
        fileName = "api-error-log.xls",
        templateFileName = "api-error-log-template.xls",
        sheetName = "data",
        importColumns = listOf(TEST_EXCEL_COLUMN),
        exportColumns = listOf(TEST_EXCEL_COLUMN),
    )
    var pageNo: Int? = null
    var pageSize: Int? = null

    override suspend fun create(entity: ApiErrorLog): ApiErrorLog = entity

    override suspend fun upsert(entity: ApiErrorLog): ApiErrorLog = entity

    override suspend fun update(entity: ApiErrorLog): Int = 1

    override suspend fun delete(id: Long): Boolean = true

    override suspend fun deleteList(ids: List<Long>): Boolean = true

    override suspend fun findById(id: Long): ApiErrorLog? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<ApiErrorLog> {
        this.pageNo = pageNo
        this.pageSize = pageSize
        return PageResult(emptyList(), 0)
    }

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<ApiErrorLog> = emptyList()

    override suspend fun listByCondition(condition: ApiErrorLog?): List<ApiErrorLog> = emptyList()

    override suspend fun importTemplate(): CrudExcelFile =
        CrudExcelFile("api-error-log-template.xls", byteArrayOf())

    override suspend fun export(conditions: Map<String, List<String>>): CrudExcelFile =
        CrudExcelFile("api-error-log.xls", byteArrayOf())

    override suspend fun import(bytes: ByteArray, updateSupport: Boolean): Int = 0
}

private val TEST_EXCEL_COLUMN = CrudExcelColumn(
    propertyName = "id",
    title = "编号",
    required = false,
    type = "integer",
)
