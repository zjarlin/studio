package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.entity.SystemDept
import site.addzero.biz.system.user.generated.entity.SystemMenu
import site.addzero.biz.system.user.generated.entity.SystemRole
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.service.SystemDeptService
import site.addzero.biz.system.user.generated.service.SystemMenuService
import site.addzero.biz.system.user.generated.service.SystemRoleService
import site.addzero.biz.system.user.generated.service.SystemUserService
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.lowcode.IExcelService
import site.addzero.platform.lowcode.IService
import kotlin.reflect.KClass

internal class TestSystemUserCrudService : TestExcelCrudService<SystemUser>(
    entityClass = SystemUser::class,
    modelCode = "systemUser",
), SystemUserService

internal class TestSystemDeptCrudService : TestCrudService<SystemDept>(
    entityClass = SystemDept::class,
    modelCode = "systemDept",
), SystemDeptService

internal class TestSystemRoleCrudService : TestExcelCrudService<SystemRole>(
    entityClass = SystemRole::class,
    modelCode = "systemRole",
), SystemRoleService

internal class TestSystemMenuCrudService : TestCrudService<SystemMenu>(
    entityClass = SystemMenu::class,
    modelCode = "systemMenu",
), SystemMenuService

internal abstract class TestCrudService<E : Any>(
    override val entityClass: KClass<E>,
    modelCode: String,
) : IService<E> {
    override val contract = runtimeModelContract(modelCode)
    var pageNo: Int? = null
    var pageSize: Int? = null
    var conditions: Map<String, List<String>> = emptyMap()

    override suspend fun create(entity: E): E = entity

    override suspend fun upsert(entity: E): E = entity

    override suspend fun update(entity: E): Int = 1

    override suspend fun delete(id: Long): Boolean = true

    override suspend fun deleteList(ids: List<Long>): Boolean = true

    override suspend fun findById(id: Long): E? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<E> {
        this.pageNo = pageNo
        this.pageSize = pageSize
        this.conditions = conditions
        return PageResult(emptyList(), 0)
    }

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<E> = emptyList()

    override suspend fun listByCondition(condition: E?): List<E> = emptyList()
}

internal abstract class TestExcelCrudService<E : Any>(
    entityClass: KClass<E>,
    modelCode: String,
) : TestCrudService<E>(entityClass, modelCode), IExcelService<E> {
    override val spec = CrudExcelSpec(
        importEnabled = true,
        exportEnabled = true,
        fileName = "test.xls",
        templateFileName = "test-template.xls",
        sheetName = "data",
        importColumns = listOf(TEST_EXCEL_COLUMN),
        exportColumns = listOf(TEST_EXCEL_COLUMN),
    )

    override suspend fun importTemplate(): CrudExcelFile = CrudExcelFile("test-template.xls", byteArrayOf())

    override suspend fun export(conditions: Map<String, List<String>>): CrudExcelFile =
        CrudExcelFile("test.xls", byteArrayOf())

    override suspend fun import(bytes: ByteArray, updateSupport: Boolean): Int = 0
}

private val TEST_EXCEL_COLUMN = CrudExcelColumn(
    propertyName = "id",
    title = "编号",
    required = false,
    type = "integer",
)
