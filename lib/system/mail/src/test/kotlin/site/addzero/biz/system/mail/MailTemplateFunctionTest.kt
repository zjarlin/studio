package site.addzero.biz.system.mail

import kotlin.test.Test
import kotlin.test.assertEquals
import site.addzero.biz.system.mail.generated.function.FunctionCatalog
import site.addzero.platform.lowcode.DefaultStoredFunctionExecutor

class MailTemplateFunctionTest {
    @Test
    fun `邮件模板由编译后的 Studio 函数渲染`() {
        val executor = DefaultStoredFunctionExecutor(listOf(FunctionCatalog()))
        val result = executor.invoke(
            "mail.renderTemplate",
            mapOf(
                "template" to "您好，${'$'}{name}，验证码是 {code}",
                "params" to mapOf("name" to "张三", "code" to 1234),
            ),
        )

        assertEquals("您好，张三，验证码是 1234", result)
    }
}
