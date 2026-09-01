package site.addzero.dictionary.translation

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.lang.annotation.RetentionPolicy

class DictTest {
    @Test
    fun `retains dictionary metadata for downstream processors`() {
        val retention = Dict::class.java.getAnnotation(java.lang.annotation.Retention::class.java)

        assertEquals(RetentionPolicy.CLASS, retention.value)
    }
}
