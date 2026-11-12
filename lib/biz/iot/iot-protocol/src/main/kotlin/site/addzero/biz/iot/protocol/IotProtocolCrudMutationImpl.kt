package site.addzero.biz.iot.protocol

import org.koin.core.annotation.Single
import site.addzero.biz.iot.protocol.generated.entity.IotProtocol
import site.addzero.biz.iot.protocol.generated.entity.IotProtocolField
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.persistence.loaded

/**
 * 协议目录 / 协议术语字段的列默认值补齐。
 *
 * 与 `SystemConfig.type` 同一个根因：契约把 `builtin`、`required`、`sortNo` 声明为
 * `required + createWritable`，运行时校验只认 Jimmer 实体上的 `@Default`
 * (`LowcodeRuntimeValidation.hasDefaultValue`)，而生成的实体字段是裸 `Boolean` / `Int`，
 * 数据库的 `DEFAULT false` / `DEFAULT 0` 在 `save()` 之前根本走不到 —— 不带这些字段的
 * `POST /iot/protocol/create`、`POST /iot/protocol-field/create` 会被 400 拦下。
 *
 * 语义与 `SystemConfigCrudMutationImpl` 保持一致：只补未加载的字段，显式提交值不覆盖，
 * update 与命中已有行的 upsert 不动。
 */
@Single
class IotProtocolCrudMutationImpl : CrudMutationSpi<IotProtocol> {
    override val entityClass = IotProtocol::class

    override fun prepareCreate(entity: IotProtocol): IotProtocol = entity.withDefaultedBuiltin()

    override fun prepareUpsert(entity: IotProtocol): IotProtocol =
        if (entity.loaded("id") { id } == null) entity.withDefaultedBuiltin() else entity
}

@Single
class IotProtocolFieldCrudMutationImpl : CrudMutationSpi<IotProtocolField> {
    override val entityClass = IotProtocolField::class

    override fun prepareCreate(entity: IotProtocolField): IotProtocolField = entity.withDefaultedColumns()

    override fun prepareUpsert(entity: IotProtocolField): IotProtocolField =
        if (entity.loaded("id") { id } == null) entity.withDefaultedColumns() else entity
}

internal fun IotProtocol.withDefaultedBuiltin(): IotProtocol =
    if (loaded("builtin") { builtin } != null) this else IotProtocol(this) { builtin = DEFAULT_BUILTIN }

internal fun IotProtocolField.withDefaultedColumns(): IotProtocolField {
    val required = loaded("required") { required }
    val sortNo = loaded("sortNo") { sortNo }
    if (required != null && sortNo != null) {
        return this
    }
    return IotProtocolField(this) {
        if (required == null) this.required = DEFAULT_FIELD_REQUIRED
        if (sortNo == null) this.sortNo = DEFAULT_FIELD_SORT_NO
    }
}

/** 新建的协议一律是本地自定义协议，内置协议只能由种子数据产生。 */
private const val DEFAULT_BUILTIN = false

/** 协议字段默认非必填、排在首位；两值与 `iot_protocol_field` 的列默认值一致。 */
private const val DEFAULT_FIELD_REQUIRED = false
private const val DEFAULT_FIELD_SORT_NO = 0
