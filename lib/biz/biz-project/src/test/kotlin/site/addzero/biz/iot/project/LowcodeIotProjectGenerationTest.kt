package site.addzero.biz.iot.project


import site.addzero.biz.iot.project.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.createResponseFetcher
import site.addzero.platform.persistence.model.BaseNode

class LowcodeIotProjectGenerationTest {
    @Test
    fun `project is a graph node`() {
        assertTrue(BaseNode::class.java.isAssignableFrom(IotProject::class.java))
    }

    @Test
    fun `generates project CRUD and member response shape from model`() {
        val project = runtimeModelContract("iotProject")

        assertEquals("/iot/project", project.path)
        assertTrue("CREATE" in project.enabledOperations)
        assertTrue("UPDATE" in project.enabledOperations)
        assertTrue("DELETE" in project.enabledOperations)
        assertTrue("PAGE" in project.enabledOperations)
        assertTrue("users.realname" in project.fetchPaths)
        assertEquals(listOf("users.password"), project.excludePaths)
        assertFalse("password" in project.createResponseFetcher(IotProject::class).toString())
    }
}
