package site.addzero.biz.system.agent.formfill

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.definition.AgentDefinition
import site.addzero.biz.system.agent.definition.AgentDefinitionProvider
import site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput
import site.addzero.biz.system.agent.definition.structured.StructuredOutputAgent
import site.addzero.biz.system.agent.definition.structured.StructuredOutputRequest
import site.addzero.biz.system.agent.definition.structured.StructuredOutputResult
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.biz.system.agent.provider.AgentProviderConnectionProvider
import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.platform.core.ValidationException

class PageFormFillServiceTest {
    @Test
    fun `builds nullable schema and forwards only fillable fields`() {
        val output = buildOutput(
            formKey = "IOT_DEVICE_FORM",
            fillable = listOf(
                field("productId", "产品", "integer"),
                field("deviceName", "设备名称", "string"),
            ),
        )

        assertEquals("object", output.schema["type"])
        assertEquals(listOf("productId", "deviceName"), output.schema["required"])
        assertEquals(false, output.schema["additionalProperties"])
        val properties = output.schema["properties"] as Map<*, *>
        assertEquals(listOf("integer", "null"), (properties["productId"] as Map<*, *>)["type"])
    }

    @Test
    fun `normalizes option aliases and numeric strings`() {
        val response = normalize(
            raw = linkedMapOf(
                "productId" to "16 米高压釜",
                "onlineTime" to "1710000000",
                "unknownField" to "ignored",
                "deviceName" to null,
            ),
            fillable = listOf(
                PageFormField(
                    field = "productId",
                    label = "产品",
                    type = "integer",
                    options = listOf(PageFormFieldOption(label = "16 米高压釜", value = 1001L)),
                ),
                PageFormField(field = "onlineTime", label = "上线时间", type = "integer"),
                PageFormField(field = "deviceName", label = "设备名称", type = "string"),
            ),
            modelId = "gpt-test",
        )

        // 选项值落在 Int 范围时归一为 Int，避免平台把 Long 序列化成字符串。
        assertEquals(1001, response.values["productId"])
        assertEquals(1_710_000_000, response.values["onlineTime"])
        assertFalse(response.values.containsKey("unknownField"))
        assertFalse(response.values.containsKey("deviceName"))
        assertEquals(listOf("productId", "onlineTime"), response.filledFields)
        assertEquals("gpt-test", response.model)
    }

    @Test
    fun `rejects output that cannot be parsed for the declared type`() {
        val response = normalize(
            raw = linkedMapOf("onlineTime" to "不是数字"),
            fillable = listOf(PageFormField(field = "onlineTime", label = "上线时间", type = "integer")),
            modelId = "gpt-test",
        )

        assertTrue(response.values.isEmpty())
        assertEquals(1, response.warnings.size)
    }

    @Test
    fun `passes field catalogue and current values to the model`() = runBlocking {
        var received: StructuredOutputRequest? = null
        val service = PageFormFillServiceImpl(
            definitionProvider = AgentDefinitionProvider { code ->
                if (code == "pageFormFill") definition() else null
            },
            connectionProvider = AgentProviderConnectionProvider {
                AgentProviderConnection("secret", "https://example.com")
            },
            structuredOutputAgent = StructuredOutputAgent { _, request, _ ->
                received = request
                StructuredOutputResult(
                    output = linkedMapOf("deviceName" to "三号釜"),
                    contextUsage = AgentContextUsage(1, 1, 2, 128_000, true),
                )
            },
        )

        val response = service.fill(
            PageFormFillRequest(
                formKey = " IOT_DEVICE_FORM ",
                formName = "IoT 设备表单",
                userInput = "设备叫三号釜",
                currentValues = mapOf("productId" to "1001"),
                fields = listOf(
                    PageFormField(
                        field = "productId",
                        label = "产品",
                        type = "integer",
                        options = listOf(PageFormFieldOption(label = "16 米高压釜", value = 1001L)),
                    ),
                    PageFormField(field = "deviceName", label = "设备名称", type = "string"),
                ),
            ),
        )

        assertEquals("三号釜", response.values["deviceName"])
        assertEquals("gpt-5.4-mini", received?.modelId)
        val input = received?.input.orEmpty()
        assertTrue(input.contains("IOT_DEVICE_FORM"))
        assertTrue(input.contains("三号釜"))
        assertTrue(input.contains("1001"))
        assertTrue(received?.instructions.orEmpty().contains("deviceName"))
        assertFalse(received?.instructions.orEmpty().contains("unknownField"))
    }

    @Test
    fun `rejects empty input and forms without fillable fields`() {
        val service = PageFormFillServiceImpl(
            definitionProvider = AgentDefinitionProvider { definition() },
            connectionProvider = AgentProviderConnectionProvider {
                AgentProviderConnection("secret", "https://example.com")
            },
            structuredOutputAgent = StructuredOutputAgent { _, _, _ ->
                error("不应执行")
            },
        )

        assertThrows(ValidationException::class.java) {
            runBlocking {
                service.fill(PageFormFillRequest(formKey = "K", formName = "F", userInput = " "))
            }
        }
        assertThrows(ValidationException::class.java) {
            runBlocking {
                service.fill(
                    PageFormFillRequest(
                        formKey = "K",
                        formName = "F",
                        userInput = "内容",
                        fields = listOf(PageFormField(field = "a", readonly = true)),
                    ),
                )
            }
        }
    }
}

private fun field(name: String, label: String, type: String) = PageFormField(
    field = name,
    label = label,
    type = type,
)

private fun definition() = AgentDefinition(
    code = "pageFormFill",
    name = "页面表单回填",
    modelCode = "gpt-5.4-mini",
    instructions = "根据输入回填表单。",
    output = AgentStructuredOutput(
        name = "page_form_fill",
        schema = mapOf("type" to "object"),
    ),
)
