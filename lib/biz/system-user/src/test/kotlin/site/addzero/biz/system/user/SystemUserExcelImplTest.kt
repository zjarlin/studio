package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.SystemUserExcelCatalog
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption
import site.addzero.platform.crud.excel.model.CrudExcelRawRow
import java.time.LocalDate

class SystemUserExcelImplTest {
    @Test
    fun `keeps custom user import columns`() {
        assertEquals(
            listOf(
                "账号",
                "姓名",
                "联系方式",
                "性别",
                "身份证号",
                "工号",
                "入职日期",
                "民族",
                "籍贯",
                "详细地址",
                "启用状态",
                "所属部门",
                "人员角色",
            ),
            SYSTEM_USER_IMPORT_COLUMNS.map { column -> column.title },
        )
        assertEquals(
            setOf(
                "账号",
                "姓名",
                "联系方式",
                "性别",
                "身份证号",
                "入职日期",
                "民族",
                "籍贯",
                "启用状态",
                "所属部门",
                "人员角色",
            ),
            SYSTEM_USER_IMPORT_COLUMNS.filter { column -> column.required }.mapTo(linkedSetOf()) { column -> column.title },
        )
    }

    @Test
    fun `parses dictionary labels associations and slash date`() {
        val catalog = catalog()
        val row = CrudExcelRawRow(
            rowNumber = 2,
            values = mapOf(
                "账号" to "zhangsan",
                "姓名" to "张三",
                "联系方式" to "13800000000",
                "性别" to "男",
                "身份证号" to "410000200001011234",
                "工号" to "EMP-001",
                "入职日期" to "2026/7/25",
                "民族" to "汉",
                "籍贯" to "河南洛阳",
                "详细地址" to "洛龙区",
                "启用状态" to "开启",
                "所属部门" to "设备部，运维部",
                "人员角色" to "管理员,操作员",
            ),
        )

        val user = row.toImportedSystemUser(
            catalog,
            100L,
        )

        assertEquals("zhangsan", user.username)
        assertEquals("1", user.sex)
        assertEquals(1, user.status)
        assertEquals(LocalDate.of(2026, 7, 25), user.entryDate)
        assertEquals(listOf(10L, 11L), user.depts.map(SystemDept::id))
        assertEquals(listOf(20L, 21L), user.roles.map(SystemRole::id))
        assertEquals(100L, user.tenantId)
    }

    @Test
    fun `rejects unknown associations and invalid status`() {
        val associationError = assertThrows(ValidationException::class.java) {
            catalog().departmentIds("不存在部门", 3)
        }
        assertEquals("Excel第3行：所属部门 不存在或名称不唯一：不存在部门", associationError.message)

        val statusError = assertThrows(ValidationException::class.java) {
            requiredRow(status = "9").toImportedSystemUser(
                catalog(),
                100L,
            )
        }
        assertEquals("Excel第2行：启用状态只能填写 0 或 1", statusError.message)
    }

    private fun catalog() = SystemUserExcelCatalog(
        departmentIdsByName = mapOf("设备部" to listOf(10L), "运维部" to listOf(11L)),
        roleIdsByName = mapOf("管理员" to listOf(20L), "操作员" to listOf(21L)),
        dictionaries = mapOf(
            "system_user_sex" to listOf(
                CrudExcelDictionaryOption("1", "男"),
                CrudExcelDictionaryOption("2", "女"),
            ),
            "common_status" to listOf(
                CrudExcelDictionaryOption("1", "开启"),
                CrudExcelDictionaryOption("0", "关闭"),
            ),
        ),
    )

    private fun requiredRow(status: String) = CrudExcelRawRow(
        rowNumber = 2,
        values = mapOf(
            "账号" to "zhangsan",
            "姓名" to "张三",
            "联系方式" to "13800000000",
            "性别" to "男",
            "身份证号" to "410000200001011234",
            "入职日期" to "2026-07-25",
            "民族" to "汉",
            "籍贯" to "河南洛阳",
            "启用状态" to status,
            "所属部门" to "设备部",
            "人员角色" to "管理员",
        ),
    )
}
