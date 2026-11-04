package site.addzero.deployment.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Test

class DeploymentResponseValidationTest {
    @Test
    fun `健康检查拒绝 HTTP 成功但业务失败和非 UP 状态`() {
        listOf("""{"status":"UP"}""", """{"code":0,"data":{"status":"UP"}}""").forEach {
            assertEquals(0, checkResponse(it, health = true))
        }
        listOf("""{"code":404,"msg":"missing","data":null}""", """{"status":"DOWN"}""", "{}", "null", "<html>").forEach {
            assertNotEquals(0, checkResponse(it, health = true))
        }
    }

    @Test
    fun `注册必须返回本次应用上游和版本`() {
        val body = """{"code":0,"data":{"applicationId":"example","upstreamBaseUrl":"http://localhost:8080","revision":"revision-1"}}"""
        assertEquals(0, checkResponse(body, health = false))
        listOf(body.replace("revision-1", "old-revision"), body.replace("example", "different"), body.replace(":8080", ":8081"), """{"code":404,"data":null}""").forEach {
            assertNotEquals(0, checkResponse(it, health = false))
        }
    }

    private fun checkResponse(response: String, health: Boolean): Int {
        val script = responseValidationScript(health).replace("\${'$'}", "$")
        val process = ProcessBuilder("sh", "-eu", "-c", script)
            .redirectErrorStream(true)
            .apply {
                environment().putAll(mapOf("response" to response, "gateway_application" to "example", "revision" to "revision-1", "upstream" to "http://localhost:8080"))
            }.start()
        process.inputStream.readAllBytes()
        return process.waitFor()
    }
}
