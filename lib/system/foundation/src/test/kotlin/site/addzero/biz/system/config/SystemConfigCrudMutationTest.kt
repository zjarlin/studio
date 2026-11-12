package site.addzero.biz.system.config

import org.babyfish.jimmer.ImmutableObjects
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.runtimeModelContract
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.LowcodeContractResolver
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.LowcodeRuntimeValidator
import site.addzero.platform.lowcode.LowcodeValidationPhase
import site.addzero.platform.lowcode.StandardLowcodeValidationRuleExecutor
import site.addzero.biz.system.config.generated.entity.SystemConfig
import site.addzero.biz.system.config.generated.entity.SystemConfigDraft

/**
 * 回归：`POST /infra/config/create` 不带 `type` 时曾在元数据校验处 400「字段 type 不能为空」。
 * 契约里 `type` 是 required + createWritable，而实体没有 `@Default`，DB 的 `DEFAULT 2` 在校验之后，
 * 所以唯一能生效的挂载点是 `CrudMutationSpi.prepareCreate`。
 */
class SystemConfigCrudMutationTest {
    private val hook = SystemConfigCrudMutationImpl()

    @Test
    fun `未提交 type 的新增补自定义默认值`() {
        val prepared = hook.prepareCreate(newConfig())

        assertTrue(ImmutableObjects.isLoaded(prepared, "type"))
        assertEquals(2, prepared.type)
    }

    @Test
    fun `显式提交 type 不被覆盖`() {
        assertEquals(1, hook.prepareCreate(newConfig { type = 1 }).type)
        assertEquals(2, hook.prepareCreate(newConfig { type = 2 }).type)
    }

    @Test
    fun `更新不改动 type`() {
        val existing = newConfig { id = 1L }
        val result = hook.prepareUpdate(existing)

        assertSame(existing, result)
        assertFalse(ImmutableObjects.isLoaded(result, "type"))
    }

    @Test
    fun `upsert 命中已有行时不补默认值`() {
        val existing = newConfig { id = 1L }

        assertSame(existing, hook.prepareUpsert(existing))
        assertFalse(ImmutableObjects.isLoaded(hook.prepareUpsert(existing), "type"))
    }

    @Test
    fun `upsert 新行与 create 语义一致`() {
        assertEquals(2, hook.prepareUpsert(newConfig()).type)
    }

    @Test
    fun `补默认值后能通过运行时契约校验，不补则仍被拦下`() {
        val contract = runtimeModelContract("systemConfig")
        val validator = LowcodeRuntimeValidator(
            FakeContractResolver(contract),
            listOf(StandardLowcodeValidationRuleExecutor()),
        )

        assertThrows(ValidationException::class.java) {
            validator.validateModel("systemConfig", LowcodeValidationPhase.CREATE, newConfig())
        }

        val prepared = hook.prepareCreate(newConfig())
        assertEquals(prepared, validator.validateModel("systemConfig", LowcodeValidationPhase.CREATE, prepared))
    }

    private fun newConfig(block: SystemConfigDraft.() -> Unit = {}) =
        SystemConfig {
            category = "测试"
            key = "test"
            name = "测试1"
            value = "阿达西"
            visible = true
            block()
        }

    private class FakeContractResolver(private val contract: LowcodeRestContract) : LowcodeContractResolver {
        override fun requireModel(modelCode: String): LowcodeRestContract = contract

        override fun requireContract(contractCode: String): LowcodeRestContract = contract
    }
}
