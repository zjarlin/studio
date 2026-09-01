package site.addzero.platform.web

import tools.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.time.LocalDateTime

class PlatformJacksonTest {
    private val mapper = platformObjectMapper()

    @Test
    fun `serializes date time with REST contract format`() {
        val value = LocalDateTime.of(2026, 7, 29, 19, 10, 11, 999_000_000)

        assertEquals("\"2026-07-29 19:10:11\"", mapper.writeValueAsString(value))
    }

    @Test
    fun `accepts contract and ISO date time input`() {
        assertEquals(
            LocalDateTime.of(2026, 7, 29, 19, 10, 11),
            mapper.readValue("\"2026-07-29 19:10:11\"", LocalDateTime::class.java),
        )
        assertEquals(
            LocalDateTime.of(2026, 7, 29, 19, 10, 11, 123_000_000),
            mapper.readValue("\"2026-07-29T19:10:11.123\"", LocalDateTime::class.java),
        )
    }

    @Test
    fun `serializes Long as string and accepts both string and number input`() {
        val maximum = Long.MAX_VALUE

        assertEquals("\"9223372036854775807\"", mapper.writeValueAsString(maximum))
        assertEquals(maximum, mapper.readValue("\"9223372036854775807\"", Long::class.java))
        assertEquals(maximum, mapper.readValue("9223372036854775807", Long::class.java))
    }
}
