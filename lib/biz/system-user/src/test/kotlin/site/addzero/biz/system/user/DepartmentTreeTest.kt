package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import tools.jackson.module.kotlin.jacksonObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.platformObjectMapper

class DepartmentTreeTest {
    @Test
    fun `builds hierarchy and retains ancestors matching child keyword`() {
        val root = department(1, "总部")
        val technology = department(2, "技术部", 1)
        val operations = department(3, "运维组", 2)
        val finance = department(4, "财务部", 1)

        val tree = buildDepartmentTree(listOf(finance, operations, root, technology), "运维")

        assertEquals(listOf(1L), tree.map(SystemDept::id))
        assertEquals(listOf(2L), tree.single().children.map(SystemDept::id))
        assertEquals(listOf(3L), tree.single().children.single().children.map(SystemDept::id))

        val objectMapper = platformObjectMapper()
        val json = objectMapper.readTree(objectMapper.writeValueAsString(tree))
        assertEquals(2L, json[0]["children"][0]["id"].asLong())
        assertEquals(false, json[0]["leafFlag"].asBoolean())
    }

    @Test
    fun `builds breadcrumb and rejects missing node`() {
        val departments = listOf(
            department(1, "总部"),
            department(2, "技术部", 1),
            department(3, "运维组", 2),
        )

        assertEquals(
            listOf("总部", "技术部", "运维组"),
            buildDepartmentBreadcrumb(departments, 3).map(SystemDept::name),
        )
        assertThrows(ValidationException::class.java) {
            buildDepartmentBreadcrumb(departments, 99)
        }
    }
}

private fun department(id: Long, name: String, parentId: Long? = null): SystemDept = SystemDept {
    this.id = id
    this.name = name
    status = 1
    parent = parentId?.let { id -> SystemDept { this.id = id } }
}
