package site.addzero.biz.system.config

import org.koin.core.annotation.Single
import site.addzero.biz.system.config.generated.entity.SystemConfig
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.persistence.loaded

/**
 * 参数配置的新增默认值：`type` 未提交时按「自定义」(2) 落库。
 *
 * 为什么需要这一层：契约 `MODEL:systemConfig` 把 `type` 声明为 `required + createWritable`，
 * 而运行时校验只认 Jimmer 实体上的 `@Default`（`LowcodeRuntimeValidation.hasDefaultValue`），
 * 生成的 `SystemConfig.type: Int` 是裸字段、没有 `@Default`，DB 的 `DEFAULT 2` 在 `save()` 之前
 * 根本走不到 —— 于是裸 API（不带 `type`）会被 400「字段 type 不能为空」挡住。
 * `generated/` 不允许手改，所以默认值挂在 `CrudMutationSpi.prepareCreate` 上：
 * 它执行于审计字段补齐之后、元数据校验与持久化之前。
 *
 * 语义边界：
 * - 只在 create/upsert 的**新行**且 `type` 未加载时补 2，**绝不覆盖**显式提交值（含显式 1）；
 * - update 一律不动，避免把 PATCH 语义污染成「缺失就写回默认」；
 * - upsert 命中已有行时不补，宁可让契约继续按现状校验，也不要凭空改写历史行的 `type`。
 */
@Single
class SystemConfigCrudMutationImpl : CrudMutationSpi<SystemConfig> {
    override val entityClass = SystemConfig::class

    override fun prepareCreate(entity: SystemConfig): SystemConfig = entity.withDefaultTypeIfAbsent()

    override fun prepareUpsert(entity: SystemConfig): SystemConfig =
        if (entity.idOrNull() == null) entity.withDefaultTypeIfAbsent() else entity
}

internal fun SystemConfig.withDefaultTypeIfAbsent(): SystemConfig {
    if (loaded("type") { type } != null) {
        return this
    }
    return SystemConfig(this) {
        type = DEFAULT_CONFIG_TYPE
    }
}

private fun SystemConfig.idOrNull(): Long? = loaded("id") { id }

/** 与 `infra_config.type` 的字典 `infra_config_type` / 列默认值保持一致：2 = 自定义。 */
internal const val DEFAULT_CONFIG_TYPE = 2
