package site.addzero.util.str

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class TrimExtensionsTest {
    @Test
    fun trimsNonBlankText() {
        assertEquals("value", "  value\t".optionalTrim())
    }

    @Test
    fun returnsNullForMissingOrBlankText() {
        assertNull(null.optionalTrim())
        assertNull(" \n\t ".optionalTrim())
    }
}
