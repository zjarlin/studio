package site.addzero.platform.lowcode.generator

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class LowcodeStoredFunctionSourceGeneratorTest {
    @Test
    fun `生成函数目录时保留参数依赖和脚本文本`() {
        val files = LowcodeStoredFunctionSourceGenerator.generate(
            functions = listOf(
                LowcodeStoredFunctionMeta(
                    functionCode = "invoice.total",
                    name = "计算总额",
                    featurePackageName = "example.invoice",
                    contributorId = "example.library",
                    parameterNames = listOf("amount", "rate"),
                    dependencies = listOf("invoice.discount"),
                    body = "return \"${'$'}{input.amount}\" * input.rate\\n",
                    language = LowcodeFunctionLanguage.JEXL,
                ),
            ),
            contributorId = "example.library",
        )

        assertEquals(1, files.size)
        val file = files.single()
        assertEquals("example.invoice.generated.function", file.packageName)
        assertTrue(file.content.contains("code = \"invoice.total\""))
        assertTrue(file.content.contains("parameterNames = listOf(\"amount\", \"rate\")"))
        assertTrue(file.content.contains("dependencies = setOf(\"invoice.discount\")"))
        assertTrue(file.content.contains("language = StoredFunctionLanguage.JEXL"))
        assertTrue(file.content.contains("body = \"return \\\"\\${'$'}{input.amount}\\\" * input.rate\\\\n\""))
    }
}
