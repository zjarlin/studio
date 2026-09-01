package site.addzero.biz.system.mail


import site.addzero.biz.system.mail.generated.entity.*
import tools.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.createResponseFetcher
import site.addzero.platform.web.platformObjectMapper

class LowcodeMailGenerationTest {
    @Test
    fun `generates mail CRUD controllers and nested fetch metadata`() {
        val account = runtimeModelContract("mailAccount")
        val template = runtimeModelContract("mailTemplate")
        val log = runtimeModelContract("mailLog")

        assertEquals("/system/mail-account", account.path)
        assertEquals(listOf("password"), account.excludePaths)
        assertEquals(setOf("account.*", "accountId"), template.fetchPaths.toSet())
        assertEquals(listOf("account.password"), template.excludePaths)
        assertFalse("SIMPLE_LIST" in template.enabledOperations)
        assertTrue("PAGE" in template.enabledOperations)
        assertEquals(
            setOf("account.*", "accountId", "template.*", "template.account.*", "template.accountId", "templateId"),
            log.fetchPaths.toSet(),
        )
        assertEquals(listOf("account.password", "template.account.password"), log.excludePaths)
        assertFalse("password" in account.createResponseFetcher(MailAccount::class).toString())
        assertFalse("password" in template.createResponseFetcher(MailTemplate::class).toString())
        assertFalse("password" in log.createResponseFetcher(MailLog::class).toString())
    }

    @Test
    fun `serializes mail response graph without account passwords`() {
        val account = MailAccount {
            id = 1
            mail = "sender@example.com"
            username = "sender"
            host = "smtp.example.com"
            port = 465
        }
        val template = MailTemplate {
            id = 2
            status = 1
            name = "欢迎邮件"
            code = "welcome"
            this.account = account
            title = "欢迎"
            content = "正文"
        }
        val log = MailLog {
            id = 3
            this.account = account
            this.template = template
        }
        val mapper = platformObjectMapper()

        val accountJson = mapper.readTree(mapper.writeValueAsString(account))
        val templateJson = mapper.readTree(mapper.writeValueAsString(template))
        val logJson = mapper.readTree(mapper.writeValueAsString(log))

        assertFalse(accountJson.has("password"))
        assertFalse(templateJson["account"].has("password"))
        assertFalse(logJson["account"].has("password"))
        assertFalse(logJson["template"]["account"].has("password"))
    }
}
