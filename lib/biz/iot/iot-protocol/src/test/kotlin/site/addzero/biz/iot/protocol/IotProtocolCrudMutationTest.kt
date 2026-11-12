package site.addzero.biz.iot.protocol

import org.babyfish.jimmer.ImmutableObjects
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.protocol.generated.entity.IotProtocol
import site.addzero.biz.iot.protocol.generated.entity.IotProtocolDraft
import site.addzero.biz.iot.protocol.generated.entity.IotProtocolField
import site.addzero.biz.iot.protocol.generated.entity.IotProtocolFieldDraft
import site.addzero.biz.iot.runtimeModelContract
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.LowcodeContractResolver
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.LowcodeRuntimeValidator
import site.addzero.platform.lowcode.LowcodeValidationPhase
import site.addzero.platform.lowcode.StandardLowcodeValidationRuleExecutor

/**
 * 回归：`POST /iot/protocol/create` 不带 builtin、`POST /iot/protocol-field/create`
 * 不带 required / sortNo 时，曾在元数据校验处 400「字段 xx 不能为空」。
 */
class IotProtocolCrudMutationTest {
    private val protocolHook = IotProtocolCrudMutationImpl()
    private val fieldHook = IotProtocolFieldCrudMutationImpl()

    @Test
    fun `新增协议补齐 builtin 默认值`() {
        val prepared = protocolHook.prepareCreate(newProtocol())

        assertTrue(ImmutableObjects.isLoaded(prepared, "builtin"))
        assertFalse(prepared.builtin)
    }

    @Test
    fun `显式提交 builtin 不被覆盖`() {
        assertTrue(protocolHook.prepareCreate(IotProtocol { builtin = true }).builtin)
    }

    @Test
    fun `更新协议不改动 builtin`() {
        val existing = IotProtocol { id = 1L }

        assertSame(existing, protocolHook.prepareUpdate(existing))
        assertFalse(ImmutableObjects.isLoaded(protocolHook.prepareUpdate(existing), "builtin"))
    }

    @Test
    fun `upsert 命中已有行时不补 builtin`() {
        val existing = IotProtocol { id = 1L }

        assertSame(existing, protocolHook.prepareUpsert(existing))
        assertFalse(ImmutableObjects.isLoaded(existing, "builtin"))
    }

    @Test
    fun `新增协议字段补齐 required 与 sortNo`() {
        val prepared = fieldHook.prepareCreate(newField())

        assertTrue(ImmutableObjects.isLoaded(prepared, "required"))
        assertTrue(ImmutableObjects.isLoaded(prepared, "sortNo"))
        assertFalse(prepared.required)
        assertEquals(0, prepared.sortNo)
    }

    @Test
    fun `显式提交 required 与 sortNo 不被覆盖`() {
        val prepared = fieldHook.prepareCreate(newField { required = true; sortNo = 7 })

        assertTrue(prepared.required)
        assertEquals(7, prepared.sortNo)
    }

    @Test
    fun `只缺一个字段时只补那一个`() {
        val prepared = fieldHook.prepareCreate(newField { sortNo = 3 })

        assertFalse(prepared.required)
        assertEquals(3, prepared.sortNo)
    }

    @Test
    fun `更新协议字段不改动 required 与 sortNo`() {
        val existing = IotProtocolField { id = 1L }

        assertSame(existing, fieldHook.prepareUpdate(existing))
        assertFalse(ImmutableObjects.isLoaded(existing, "required"))
        assertFalse(ImmutableObjects.isLoaded(existing, "sortNo"))
    }

    @Test
    fun `补默认值后能通过运行时契约校验，不补则仍被拦下`() {
        val validator = LowcodeRuntimeValidator(
            FakeContractResolver(mapOf(
                "iotProtocol" to runtimeModelContract("iotProtocol"),
                "iotProtocolField" to runtimeModelContract("iotProtocolField"),
            )),
            listOf(StandardLowcodeValidationRuleExecutor()),
        )

        assertThrows(ValidationException::class.java) {
            validator.validateModel(
                "iotProtocol",
                LowcodeValidationPhase.CREATE,
                IotProtocol { name = "probe"; protocolKey = "probe"; protocolType = 1 },
            )
        }
        assertThrows(ValidationException::class.java) {
            validator.validateModel(
                "iotProtocolField",
                LowcodeValidationPhase.CREATE,
                IotProtocolField { fieldGroup = "g"; fieldKey = "k"; label = "l"; protocolId = 1L },
            )
        }

        // upsert 走同一套校验，默认值补齐后同样能过。
        val upsert = protocolHook.prepareUpsert(newProtocol())
        assertEquals(upsert, validator.validateModel("iotProtocol", LowcodeValidationPhase.UPSERT, upsert))
    }

    private fun newProtocol(block: IotProtocolDraft.() -> Unit = {}) = IotProtocol {
        name = "probe"
        protocolKey = "probe"
        protocolType = 1
        block()
    }

    private fun newField(block: IotProtocolFieldDraft.() -> Unit = {}) = IotProtocolField {
        fieldGroup = "g"
        fieldKey = "k"
        label = "l"
        protocolId = 962000003001L
        block()
    }

    private class FakeContractResolver(private val contracts: Map<String, LowcodeRestContract>) : LowcodeContractResolver {
        override fun requireModel(modelCode: String): LowcodeRestContract = contracts.getValue(modelCode)

        override fun requireContract(contractCode: String): LowcodeRestContract = contracts.getValue(contractCode)
    }
}
