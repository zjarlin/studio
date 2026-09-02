package site.addzero.platform.lowcode

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class FunctionExecutionTest {
    @Test
    fun `函数可以组合已声明依赖`() {
        val catalog = catalog(
            StoredFunctionDefinition("double", "加倍", listOf("value"), emptySet(), "return input.value * 2"),
            StoredFunctionDefinition(
                "quadruple",
                "四倍",
                listOf("value"),
                setOf("double"),
                "return functions.call('double', [value: functions.call('double', input)])",
            ),
        )

        val result = DefaultStoredFunctionExecutor(listOf(catalog)).invoke("quadruple", mapOf("value" to 3))

        assertEquals(12, result)
    }

    @Test
    fun `拒绝调用未声明依赖`() {
        val catalog = catalog(
            StoredFunctionDefinition("entry", "入口", emptyList(), emptySet(), "return functions.call('hidden')"),
            StoredFunctionDefinition("hidden", "隐藏", emptyList(), emptySet(), "return 1"),
        )

        assertFailsWith<IllegalArgumentException> {
            DefaultStoredFunctionExecutor(listOf(catalog)).invoke("entry")
        }
    }

    private fun catalog(vararg functions: StoredFunctionDefinition): StoredFunctionCatalog = object : StoredFunctionCatalog {
        override val functions = functions.toList()
    }
}
