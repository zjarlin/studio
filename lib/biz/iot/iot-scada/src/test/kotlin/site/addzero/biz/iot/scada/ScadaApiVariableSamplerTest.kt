package site.addzero.biz.iot.scada

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import site.addzero.onlineopenapi.OnlineOpenApiGateway
import site.addzero.onlineopenapi.OnlineOpenApiRequest
import site.addzero.onlineopenapi.OnlineOpenApiResponse
import kotlin.test.*

/**
 * 接口变量取值：变量资产只声明「哪个接口 + 响应里哪个字段」，值必须来自真实调用。
 * 这里覆盖成功取值与各种失败原因，失败一律给出可读错误，不允许静默变成常量。
 */
class ScadaApiVariableSamplerTest {
    private fun api(code: String, content: Map<String, Any?> = emptyMap()) =
        ScadaAsset("api-$code", code, "接口 $code", "API", "1", mapOf("method" to "GET", "url" to "https://example.test/$code") + content)

    private fun variable(code: String, api: String?, path: String) = ScadaAsset(
        "var-$code", code, "变量 $code", "VARIABLE", "1",
        mapOf("type" to "number", "source" to "API", "api" to api, "path" to path, "maxAgeMillis" to 30000L),
    )

    private fun gateway(status: Int, body: String) = object : OnlineOpenApiGateway {
        var calls = 0
        override suspend fun send(request: OnlineOpenApiRequest): OnlineOpenApiResponse {
            calls++
            return OnlineOpenApiResponse(status, body)
        }
    }

    @Test
    fun `取值路径支持整包 点号与下标并区分字段缺失与空值`() {
        val body = mapOf("data" to mapOf("trend" to listOf(mapOf("value" to 3), mapOf("value" to null))))
        assertEquals(true to body, readApiValuePath(body, "$"))
        assertEquals(true to 3, readApiValuePath(body, "data.trend[0].value"))
        assertEquals(true to 3, readApiValuePath(body, "$.data.trend[0].value"))
        // 字段存在但值是 null 是合法取值，不能当成缺失。
        assertEquals(true to null, readApiValuePath(body, "data.trend[1].value"))
        assertEquals(false to null, readApiValuePath(body, "data.missing"))
        assertEquals(false to null, readApiValuePath(body, "data.trend[2].value"))
        assertEquals(false to null, readApiValuePath(body, "data.trend[x].value"))
        assertEquals(false to null, readApiValuePath(body, "data.trend[0]."))
        assertEquals(false to null, readApiValuePath(null, "data"))
        // 列表类接口的响应根就是数组：路径直接以下标开头，不写 `$[0]` 也要能取到。
        val rows = listOf(mapOf("name" to "Ada"), mapOf("name" to null))
        assertEquals(true to "Ada", readApiValuePath(rows, "[0].name"))
        assertEquals(true to rows[0], readApiValuePath(rows, "[0]"))
        assertEquals(true to "Ada", readApiValuePath(rows, "$[0].name"))
        // 存在但值是 null 同样是合法取值。
        assertEquals(true to null, readApiValuePath(rows, "[1].name"))
        assertEquals(false to null, readApiValuePath(rows, "[2].name"))
    }

    @Test
    fun `成功调用只取声明字段并保留采样时间`() = runBlocking {
        val gateway = gateway(200, """{"data":{"speed":1180}}""")
        val sample = ScadaApiVariableSampler(gateway).sample(
            listOf(api("speed_api"), variable("speed", "speed_api", "data.speed")),
        ).getValue("speed")
        assertNull(sample.error)
        assertEquals(1180, sample.value)
        assertTrue(sample.sampledAt > 0)
        assertEquals(1, gateway.calls)
    }

    @Test
    fun `失败场景给出具体原因而不是留空`() = runBlocking {
        suspend fun sampleOf(
            content: Map<String, Any?> = mapOf("type" to "number", "source" to "API", "api" to "x_api", "path" to "value"),
            apis: List<ScadaAsset> = listOf(api("x_api")),
            http: OnlineOpenApiGateway? = gateway(200, """{"value":1}"""),
        ) = ScadaApiVariableSampler(http).sample(apis + ScadaAsset("v", "v", "变量", "VARIABLE", "1", content))["v"]

        assertContains(sampleOf(http = null)!!.error.orEmpty(), "未配置 HTTP 动作网关")
        assertContains(sampleOf(apis = emptyList())!!.error.orEmpty(), "接口资产不存在")
        assertContains(sampleOf(http = gateway(500, "{}"))!!.error.orEmpty(), "接口返回 500")
        assertContains(sampleOf(http = gateway(200, "<html>"))!!.error.orEmpty(), "接口响应不是 JSON")
        // 缺字段与请求失败同样要报出来，不能把 null 当成读数。
        assertContains(sampleOf(http = gateway(200, """{"other":1}"""))!!.error.orEmpty(), "接口响应缺少字段：value")
        // 宿主接口与调用逻辑依赖浏览器宿主，JVM 侧明确拒绝而不是假装取到值。
        assertContains(sampleOf(apis = listOf(api("x_api", mapOf("transport" to "host"))))!!.error.orEmpty(), "宿主接口")
        assertContains(
            sampleOf(apis = listOf(api("x_api", mapOf("logic" to mapOf("language" to "ts", "source" to "return 1")))))!!.error.orEmpty(),
            "调用逻辑",
        )
        // 只声明路径不写接口标识也是配置错误。
        assertContains(sampleOf(content = mapOf("type" to "number", "source" to "API", "path" to "value"))!!.error.orEmpty(), "接口资产不存在")
    }

    @Test
    fun `按变量标识缩小预取范围`() = runBlocking {
        val gateway = gateway(200, """{"value":1}""")
        val assets = listOf(api("x_api"), variable("a", "x_api", "value"), variable("b", "x_api", "value"))
        val samples = ScadaApiVariableSampler(gateway).sample(assets, setOf("var-b"))
        assertEquals(setOf("b"), samples.keys)
        assertEquals(1, gateway.calls)
    }
}
