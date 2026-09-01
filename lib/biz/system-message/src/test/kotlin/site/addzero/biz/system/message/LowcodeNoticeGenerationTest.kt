package site.addzero.biz.system.message


import site.addzero.biz.system.message.generated.entity.*
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeNoticeGenerationTest {
    @Test
    fun `generates complete notice CRUD and publish status query from KDoc`() {
        val contract = runtimeModelContract("notice")
        val publishStatus = contract.queryFields.single { field -> field.parameterName == "publishStatus" }

        assertEquals("/system/notice", contract.path)
        assertEquals("通知公告。", contract.modelDescription)
        assertTrue(contract.enabledOperations.containsAll(setOf("CREATE", "UPDATE", "DELETE", "GET", "PAGE")))
        assertEquals("标题。", contract.properties.single { property -> property.name == "title" }.description)
        assertEquals("publishedTime", publishStatus.propertyName)
        assertEquals("STATE_SWITCH", publishStatus.operator)
        assertEquals(
            mapOf("1" to "IS_NOT_NULL", "0" to "IS_NULL"),
            publishStatus.stateCases.associate { state -> state.parameterValue to state.operator },
        )
        assertFalse(contract.queryFields.any { field -> field.parameterName == "userIds" })
        assertFalse(contract.queryFields.any { field -> field.parameterName == "depts" })
    }

    @Test
    fun `builds Jimmer metadata for notice and scope associations`() {
        newKSqlClient {}
        val type = ImmutableType.get(Notice::class.java)

        assertNotNull(type.props["users"])
        assertNotNull(type.props["depts"])
        assertNotNull(type.props["roles"])
        assertTrue(type.props.getValue("users").isAssociation(TargetLevel.ENTITY))
    }
}
