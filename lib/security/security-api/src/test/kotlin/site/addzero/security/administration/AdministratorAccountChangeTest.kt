package site.addzero.security.administration

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class AdministratorAccountChangeTest {
    @Test
    fun `blank password preserves credential and nonblank password preserves whitespace`() {
        assertNull(AdministratorAccountChange(" admin ", "").password)
        val change = AdministratorAccountChange(" admin ", " padded-secret ")
        assertEquals("admin", change.username)
        assertEquals(" padded-secret ", change.password)
        assertFalse(change.toString().contains("padded-secret"))
    }

    @Test
    fun `password bounds use bcrypt utf8 bytes and username rejects whitespace`() {
        assertThrows(IllegalArgumentException::class.java) { AdministratorAccountChange("admin", "short") }
        assertThrows(IllegalArgumentException::class.java) { AdministratorAccountChange("admin", "密".repeat(25)) }
        assertEquals("密".repeat(24), AdministratorAccountChange("admin", "密".repeat(24)).password)
        assertThrows(IllegalArgumentException::class.java) { AdministratorAccountChange(" ") }
        assertThrows(IllegalArgumentException::class.java) { AdministratorAccountChange("ad min") }
    }
}
