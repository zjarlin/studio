package site.addzero.studio.metadata

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNull

class FunctionMetadataStoreTest {
    @Test
    fun `accepts a valid groovy function body`() {
        assertNull(validateStoredFunctionScript("return input.value * 2"))
    }

    @Test
    fun `reports invalid groovy function syntax`() {
        assertContains(validateStoredFunctionScript("return input.value +") ?: "", "Groovy 脚本语法错误")
    }
}
