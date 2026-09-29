package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.user.generated.service.SystemDeptService
import site.addzero.platform.crud.entity.service.CrudService
import site.addzero.platform.lowcode.createResponseFetcher

class LowcodeUserGenerationTest {
    @Test
    fun `generates department CRUD and user mixed routes`() {
        assertTrue(CrudService::class.java.isAssignableFrom(SystemDeptService::class.java))
        val contracts = listOf(
            runtimeModelContract("systemUser"),
            runtimeModelContract("systemDept"),
            runtimeModelContract("systemRole"),
            runtimeModelContract("systemMenu"),
        )
        val (user, department, role, menu) = contracts

        assertEquals("/system/user", user.path)
        assertFalse("CREATE" in user.enabledOperations)
        assertFalse("UPSERT" in user.enabledOperations)
        assertFalse("UPDATE" in user.enabledOperations)
        assertFalse("PAGE" in user.enabledOperations)
        assertFalse("SIMPLE_LIST" in user.enabledOperations)
        assertTrue("GET" in user.enabledOperations)
        assertTrue("DELETE" in user.enabledOperations)
        assertEquals(listOf("password"), user.excludePaths)
        assertTrue("roles.*" in user.fetchPaths)
        assertTrue("posts.*" in user.fetchPaths)
        assertFalse("password" in user.createResponseFetcher(SystemUser::class).toString())
        assertEquals("string", user.properties.single { property -> property.name == "deptName" }.type)
        assertTrue("deptName" in user.createResponseFetcher(SystemUser::class).toString())
        val userWithDepartments = SystemUser {
            depts = listOf(
                SystemDept { name = "研发部" },
                SystemDept { name = "运维部" },
            )
        }
        assertEquals("研发部, 运维部", userWithDepartments.deptName)
        val userExcel = checkNotNull(user.excel)
        assertTrue(userExcel.customImport)
        assertTrue(userExcel.customExport)
        assertEquals(
            listOf(
                "username",
                "realname",
                "mobile",
                "sex",
                "idCard",
                "workNo",
                "entryDate",
                "nation",
                "nativePlace",
                "detailAddress",
                "status",
            ),
            userExcel.importColumns.map { column -> column.name },
        )
        assertEquals(
            listOf(
                "username",
                "realname",
                "mobile",
                "sex",
                "idCard",
                "workNo",
                "entryDate",
                "nation",
                "nativePlace",
                "address",
                "status",
                "departmentNames",
                "roleNames",
                "createTime",
                "remark",
            ),
            userExcel.exportColumns.map { column -> column.name },
        )
        assertEquals("用户数据.xls", userExcel.fileName)
        assertEquals("用户导入模板.xls", userExcel.templateFileName)
        assertEquals("数据", userExcel.sheetName)
        assertEquals("用户列表", userExcel.templateSheetName)

        assertEquals("/system/dept", department.path)
        assertTrue("CREATE" in department.enabledOperations)
        assertTrue("PAGE" in department.enabledOperations)
        assertTrue("personInCharge.id" in department.fetchPaths)
        assertEquals(listOf("personInCharge.password"), department.excludePaths)
        assertTrue(department.properties.any { property -> property.name == "personInCharge" })
        assertTrue(department.properties.any { property -> property.name == "personInChargeId" })
        assertFalse(department.properties.any { property -> property.name == "leader" })
        assertFalse(department.properties.any { property -> property.name == "leaderUserId" })

        assertEquals("/system/role", role.path)
        assertFalse("CREATE" in role.enabledOperations)
        assertFalse("UPDATE" in role.enabledOperations)
        assertFalse("DELETE" in role.enabledOperations)
        assertFalse("PAGE" in role.enabledOperations)
        assertTrue("GET" in role.enabledOperations)
        assertEquals(listOf("menuIds"), role.fetchPaths)
        val roleExcel = checkNotNull(role.excel)
        assertTrue(roleExcel.importEnabled)
        assertTrue(roleExcel.exportEnabled)
        assertTrue(roleExcel.customExport)
        assertEquals(
            listOf("code", "sort", "name", "remark", "status", "type", "dataScope"),
            roleExcel.importColumns.map { column -> column.name },
        )
        assertEquals("common_status", roleExcel.importColumns.single { column -> column.name == "status" }.dictionaryCode)
        assertEquals(
            listOf("code", "sort", "name", "status", "type", "dataScope"),
            roleExcel.exportColumns.map { column -> column.name },
        )
        assertEquals("role.xls", roleExcel.fileName)
        assertEquals("Role导入模板.xls", roleExcel.templateFileName)
        assertEquals("data", roleExcel.sheetName)

        assertEquals("/system/menu", menu.path)
        assertTrue("CREATE" in menu.enabledOperations)
        assertTrue("PAGE" in menu.enabledOperations)
        assertFalse("SIMPLE_LIST" in menu.enabledOperations)
        assertEquals(listOf("parentId"), menu.fetchPaths)
        assertFalse(menu.properties.single { property -> property.name == "children" }.required)
        assertFalse(menu.properties.single { property -> property.name == "childrenIds" }.required)
    }
}
