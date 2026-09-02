package site.addzero.biz.system.file

import site.addzero.biz.system.file.generated.controller.StoredFileController
import site.addzero.biz.system.file.generated.entity.StoredFile
import site.addzero.biz.system.file.generated.service.FileApplicationService
import site.addzero.biz.system.file.generated.service.FileUploadProgressService
import site.addzero.biz.system.file.generated.service.StoredFileService
import site.addzero.platform.core.PageResult
import site.addzero.platform.lowcode.LowcodeRestContract
import tools.jackson.module.kotlin.jacksonObjectMapper

internal fun testStoredFileController(
    applicationService: FileApplicationService,
    progressService: FileUploadProgressService,
): StoredFileController = StoredFileController(
    service = TestStoredFileService(),
    applicationService = applicationService,
    progressService = progressService,
    objectMapper = jacksonObjectMapper(),
)

private class TestStoredFileService(
    override val contract: LowcodeRestContract = runtimeModelContract("storedFile"),
) : StoredFileService {
    override val entityClass = StoredFile::class

    override suspend fun create(entity: StoredFile): StoredFile = entity

    override suspend fun upsert(entity: StoredFile): StoredFile = entity

    override suspend fun update(entity: StoredFile): Int = 0

    override suspend fun delete(id: Long): Boolean = false

    override suspend fun deleteList(ids: List<Long>): Boolean = false

    override suspend fun findById(id: Long): StoredFile? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<StoredFile> = PageResult(emptyList(), 0)

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<StoredFile> = emptyList()

    override suspend fun listByCondition(condition: StoredFile?): List<StoredFile> = emptyList()
}
