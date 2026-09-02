package site.addzero.biz.system.mail

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import site.addzero.platform.lowcode.DefaultStoredFunctionExecutor
import site.addzero.platform.lowcode.StoredFunctionCatalog
import site.addzero.platform.lowcode.StoredFunctionDefinition
import site.addzero.platform.lowcode.StoredFunctionLanguage

class MailTemplateFunctionTest {
    @Test
    fun `邮件模板由 Studio 函数渲染`() {
        val metadata = Path.of(METADATA_PATH).readText()
        val migration = Path.of(MIGRATION_PATH).readText()
        val body = migration.substringAfter("$" + "function$").substringBefore("$" + "function$").trim()
        assertContains(metadata, "\"functionCode\" : \"$FUNCTION_CODE\"")
        val executor = DefaultStoredFunctionExecutor(
            listOf(
                TestFunctionCatalog(
                    listOf(
                        StoredFunctionDefinition(
                            code = FUNCTION_CODE,
                            name = "渲染邮件模板",
                            parameterNames = listOf("params", "template"),
                            dependencies = emptySet(),
                            body = body,
                            language = StoredFunctionLanguage.JEXL,
                        ),
                    ),
                ),
            ),
        )

        val result = executor.invoke(
            FUNCTION_CODE,
            mapOf(
                "template" to "您好，${'$'}{name}，验证码是 {code}",
                "params" to mapOf("name" to "张三", "code" to 1234),
            ),
        )

        assertEquals("您好，张三，验证码是 1234", result)
    }
}

private class TestFunctionCatalog(
    override val functions: List<StoredFunctionDefinition>,
) : StoredFunctionCatalog

private const val FUNCTION_CODE = "mail.renderTemplate"
private const val METADATA_PATH = "src/main/lowcode-metadata/metadata.json"
private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260902_091000__mail_template_function.sql"
