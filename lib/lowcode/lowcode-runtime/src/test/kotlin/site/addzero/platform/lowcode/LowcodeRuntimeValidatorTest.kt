package site.addzero.platform.lowcode

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.generator.LsiLowcodeApiSchema
import site.addzero.platform.lowcode.generator.LsiLowcodeDtoRef
import site.addzero.platform.lowcode.generator.LsiLowcodeDtoSchema
import site.addzero.validation.compiler.LsiValidationRule
import site.addzero.platform.web.platformObjectMapper

class LowcodeRuntimeValidatorTest {
    @Test
    fun `accepts missing required immutable properties with defaults on create`() {
        val route = LowcodeRestContract(
            modelName = "示例",
            schemaName = "example",
            path = "/examples",
            enabledOperations = setOf("CREATE"),
            properties = listOf(
                LowcodeSchemaProperty(name = "id", type = "integer", required = true, identifier = true),
                LowcodeSchemaProperty(name = "status", type = "integer", required = true),
            ),
            modelCode = "example",
        )
        val record = platformObjectMapper().readValue("{\"id\":1}", ExampleDefaultRecord::class.java)
        val validator = validator(MutableContractResolver(route))

        assertSame(record, validator.validateModel("example", LowcodeValidationPhase.CREATE, record))
    }

    @Test
    fun `validates contract input from the latest resolved metadata`() {
        val resolver = MutableContractResolver(contract(maximum = 5))
        val validator = validator(resolver)
        val valid = ExampleInput("hello")

        assertSame(valid, validator.validateContractInput("example", "exampleInput", valid))
        assertThrows(ValidationException::class.java) {
            validator.validateContractInput("example", "exampleInput", ExampleInput("too-long"))
        }

        resolver.contract = contract(maximum = 10)

        assertEquals(
            "too-long",
            validator.validateContractInput("example", "exampleInput", ExampleInput("too-long")).name,
        )
    }

    @Test
    fun `validates model write constraints before persistence`() {
        val route = LowcodeRestContract(
            modelName = "示例",
            schemaName = "example",
            path = "/examples",
            enabledOperations = setOf("CREATE"),
            properties = listOf(
                LowcodeSchemaProperty(
                    name = "name",
                    type = "string",
                    required = true,
                    maxLength = 4,
                ),
                LowcodeSchemaProperty(
                    name = "createTime",
                    type = "string",
                    required = true,
                    createWritable = false,
                    updateWritable = false,
                ),
            ),
            modelCode = "example",
        )
        val validator = validator(MutableContractResolver(route))

        assertThrows(ValidationException::class.java) {
            validator.validateModel("example", LowcodeValidationPhase.CREATE, ExampleInput("hello"))
        }
        assertEquals(
            "ok",
            validator.validateModel("example", LowcodeValidationPhase.CREATE, ExampleInput("ok")).name,
        )
    }

    @Test
    fun `executes all standard runtime validation predicates`() {
        val contract = LowcodeRestContract(
            modelName = "示例契约",
            schemaName = "example_contract",
            path = "/examples",
            enabledOperations = emptySet(),
            properties = emptyList(),
            dtoSchemas = listOf(
                LsiLowcodeDtoSchema(
                    ref = LsiLowcodeDtoRef(dtoCode = "exampleInput"),
                    className = "ExampleCollectionInput",
                    properties = mapOf(
                        "name" to LsiLowcodeApiSchema(type = "string"),
                        "tags" to LsiLowcodeApiSchema(type = "array"),
                    ),
                    required = setOf("name", "tags"),
                    validations = mapOf(
                        "name" to listOf(LsiValidationRule(code = "notBlank")),
                        "tags" to listOf(
                            LsiValidationRule(code = "notEmpty"),
                            LsiValidationRule(code = "noBlankElements"),
                        ),
                    ),
                ),
            ),
        )
        val validator = validator(MutableContractResolver(contract))

        assertThrows(ValidationException::class.java) {
            validator.validateContractInput(
                "example",
                "exampleInput",
                ExampleCollectionInput(name = " ", tags = listOf("valid")),
            )
        }
        assertThrows(ValidationException::class.java) {
            validator.validateContractInput(
                "example",
                "exampleInput",
                ExampleCollectionInput(name = "valid", tags = emptyList()),
            )
        }
        assertThrows(ValidationException::class.java) {
            validator.validateContractInput(
                "example",
                "exampleInput",
                ExampleCollectionInput(name = "valid", tags = listOf(" ")),
            )
        }
        validator.validateContractInput(
            "example",
            "exampleInput",
            ExampleCollectionInput(name = "valid", tags = listOf("tag")),
        )
    }

    private fun validator(resolver: LowcodeContractResolver): LowcodeRuntimeValidator =
        LowcodeRuntimeValidator(resolver, listOf(StandardLowcodeValidationRuleExecutor()))

    private fun contract(maximum: Int): LowcodeRestContract = LowcodeRestContract(
        modelName = "示例契约",
        schemaName = "example_contract",
        path = "/examples",
        enabledOperations = emptySet(),
        properties = emptyList(),
        dtoSchemas = listOf(
            LsiLowcodeDtoSchema(
                ref = LsiLowcodeDtoRef(dtoCode = "exampleInput"),
                className = "ExampleInput",
                properties = mapOf("name" to LsiLowcodeApiSchema(type = "string")),
                required = setOf("name"),
                validations = mapOf(
                    "name" to listOf(
                        LsiValidationRule(
                            code = "maxLength",
                            parameters = mapOf("value" to maximum.toString()),
                        ),
                    ),
                ),
            ),
        ),
    )
}

private data class ExampleInput(val name: String)

private data class ExampleCollectionInput(
    val name: String,
    val tags: List<String>,
)

private class MutableContractResolver(
    var contract: LowcodeRestContract,
) : LowcodeContractResolver {
    override fun requireModel(modelCode: String): LowcodeRestContract = contract

    override fun requireContract(contractCode: String): LowcodeRestContract = contract
}
