package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import tools.jackson.databind.ObjectMapper
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.DissociateAction
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.web.platformObjectMapper

class SystemDeptCrudMutationImplTest {
    @Test
    fun `department cascade deletion protects only admin and removes duplicate ids`() {
        val users = listOf(
            systemUser(1, "admin"),
            systemUser(2, "admin1"),
            systemUser(3, "user"),
            systemUser(3, "user"),
        )

        assertEquals(listOf(2L, 3L), departmentCascadeDeletableUserIds(users))
    }

    @Test
    fun `deleting responsible user clears department association`() {
        val personInCharge = ImmutableType.get(SystemDept::class.java).getProp("personInCharge")

        assertEquals(DissociateAction.SET_NULL, personInCharge.dissociateAction)
    }

    @Test
    fun `department request body accepts person in charge id`() {
        val mapper = platformObjectMapper()

        val department = mapper.readValue(
            """{"name":"研发部","personInChargeId":"2","status":1}""",
            SystemDept::class.java,
        )

        assertEquals(2L, department.personInCharge?.id)
        assertEquals(2L, department.personInCharge?.id)
    }
}

private fun systemUser(id: Long, username: String): SystemUser = SystemUser {
    this.id = id
    this.username = username
}
