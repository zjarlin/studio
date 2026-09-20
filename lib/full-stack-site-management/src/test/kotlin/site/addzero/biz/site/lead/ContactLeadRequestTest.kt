package site.addzero.biz.site.lead

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.biz.site.lead.generated.dto.ContactLeadInput
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.exc.MismatchedInputException

class ContactLeadRequestTest {
    private val objectMapper = platformObjectMapper()

    @Test
    fun `contact form accepts the three required fields`() {
        val request = objectMapper.readValue(
            """{"name":"访客","phone":"13800138000","message":"咨询产品能力"}""",
            ContactLeadInput::class.java,
        )

        assertEquals("访客", request.name)
        assertEquals("13800138000", request.phone)
        assertEquals("咨询产品能力", request.message)
    }

    @Test
    fun `contact form requires a message`() {
        assertThrows(MismatchedInputException::class.java) {
            objectMapper.readValue(
                """{"name":"访客","phone":"13800138000"}""",
                ContactLeadInput::class.java,
            )
        }
    }
}
