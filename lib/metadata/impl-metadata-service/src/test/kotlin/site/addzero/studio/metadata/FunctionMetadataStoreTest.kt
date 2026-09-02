package site.addzero.studio.metadata

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNull

class FunctionMetadataStoreTest {
    @Test
    fun `accepts a valid jexl function body`() {
        assertNull(validateStoredFunctionScript("return input.value * 2"))
    }

    @Test
    fun `reports invalid jexl function syntax`() {
        assertContains(validateStoredFunctionScript("return input.value +") ?: "", "JEXL 脚本语法错误")
    }

    @Test
    fun `keeps groovy validation for legacy functions`() {
        assertNull(validateStoredFunctionScript("return [value: input.value]", "GROOVY"))
    }
}
