package site.addzero.biz.system.message


import site.addzero.biz.system.message.generated.entity.*
import tools.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.web.platformObjectMapper

class NoticeJacksonTest {
    @Test
    fun `reads associations directly from REST request`() {
        val mapper = platformObjectMapper()

        val notice = mapper.readValue(
            """
            {
              "title": "停机通知",
              "messageType": "notice",
              "users": [{"id": 1}, {"id": 2}],
              "depts": [{"id": 3}],
              "roles": [{"id": 4}, {"id": 5}]
            }
            """.trimIndent(),
            Notice::class.java,
        )

        assertEquals(listOf(1L, 2L), notice.users.map { user -> user.id })
        assertEquals(listOf(3L), notice.depts.map { dept -> dept.id })
        assertEquals(listOf(4L, 5L), notice.roles.map { role -> role.id })
    }
}
