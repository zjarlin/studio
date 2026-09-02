package site.addzero.platform.lowcode

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class FunctionExecutionTest {
    @Test
    fun `JEXL 函数可以在数据库目录更新后立即生效`() {
        var body = "return input.value * 2"
        val catalog = object : StoredFunctionCatalog {
            override val functions: List<StoredFunctionDefinition>
                get() = listOf(
                    StoredFunctionDefinition(
                        code = "calculate",
                        name = "计算",
                        parameterNames = listOf("value"),
                        dependencies = emptySet(),
                        body = body,
                        language = StoredFunctionLanguage.JEXL,
                    ),
                )
        }
        val executor = DefaultStoredFunctionExecutor(listOf(catalog))

        assertEquals(6, executor.invoke("calculate", mapOf("value" to 3)))
        body = "return input.value * 3"
        assertEquals(9, executor.invoke("calculate", mapOf("value" to 3)))
    }

    @Test
    fun `函数可以组合已声明依赖`() {
        val catalog = catalog(
            StoredFunctionDefinition(
                "double",
                "加倍",
                listOf("value"),
                emptySet(),
                "return input.value * 2",
                StoredFunctionLanguage.JEXL,
            ),
            StoredFunctionDefinition(
                "quadruple",
                "四倍",
                listOf("value"),
                setOf("double"),
                "return functions.call('double', {'value': functions.call('double', input)})",
                StoredFunctionLanguage.JEXL,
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

    @Test
    fun `调用前校验函数参数`() {
        val catalog = catalog(
            StoredFunctionDefinition("entry", "入口", listOf("value"), emptySet(), "return input.value"),
        )

        val error = assertFailsWith<IllegalArgumentException> {
            DefaultStoredFunctionExecutor(listOf(catalog)).invoke("entry")
        }

        assertEquals(true, error.message.orEmpty().contains("缺少参数"))
    }

    @Test
    fun `运行时阻断循环调用`() {
        val catalog = catalog(
            StoredFunctionDefinition("first", "第一步", emptyList(), setOf("second"), "return functions.call('second')"),
            StoredFunctionDefinition("second", "第二步", emptyList(), setOf("first"), "return functions.call('first')"),
        )

        val error = assertFailsWith<IllegalArgumentException> {
            DefaultStoredFunctionExecutor(listOf(catalog)).invoke("first")
        }

        assertEquals(true, error.message.orEmpty().contains("循环调用"))
    }

    @Test
    fun `执行时拒绝无效脚本`() {
        val catalog = catalog(
            StoredFunctionDefinition("broken", "错误", emptyList(), emptySet(), "return +"),
        )

        assertFailsWith<IllegalArgumentException> {
            DefaultStoredFunctionExecutor(listOf(catalog)).invoke("broken")
        }
    }

    @Test
    fun `数据库函数覆盖构建期快照`() {
        val snapshot = catalog(
            StoredFunctionDefinition("calculate", "快照", emptyList(), emptySet(), "return 1"),
        )
        var currentFunctions = listOf(
            StoredFunctionDefinition("calculate", "数据库", emptyList(), emptySet(), "return 2"),
        )
        val database = object : StoredFunctionCatalog {
            override val priority: Int = 100
            override val functions: List<StoredFunctionDefinition>
                get() = currentFunctions
        }
        val executor = DefaultStoredFunctionExecutor(listOf(snapshot, database))

        assertEquals(2, executor.invoke("calculate"))
        currentFunctions = emptyList()
        assertFailsWith<IllegalArgumentException> { executor.invoke("calculate") }
    }

    private fun catalog(vararg functions: StoredFunctionDefinition): StoredFunctionCatalog = object : StoredFunctionCatalog {
        override val functions = functions.toList()
    }
}
