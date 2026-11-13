package site.addzero.platform.lowcode

import org.babyfish.jimmer.runtime.ImmutableSpi
import org.koin.core.annotation.Single
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.lowcode.contract.LsiLowcodeDtoSchema
import site.addzero.validation.LsiValidationPredicate
import site.addzero.validation.LsiValidationRule
import site.addzero.validation.LsiValidationRuleMetadata
import site.addzero.validation.StandardValidationRuleMetadataProvider
import site.addzero.validation.requireValid
import site.addzero.validation.resolveMessage
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.JsonNode
import kotlin.reflect.KClass

/** 运行时元数据校验阶段。 */
enum class LowcodeValidationPhase {
    CREATE,
    UPSERT,
    UPDATE,
}

/** 通过 Koin 聚合的校验规则执行器。 */
interface LowcodeValidationRuleExecutor {
    val metadata: Collection<LsiValidationRuleMetadata>

    fun isInvalid(rule: LsiValidationRule, value: JsonNode?): Boolean
}

/** 执行 validation-compiler 提供的平台标准规则。 */
@Single
class StandardLowcodeValidationRuleExecutor : LowcodeValidationRuleExecutor {
    override val metadata: Collection<LsiValidationRuleMetadata> =
        StandardValidationRuleMetadataProvider().metadata()

    private val metadataByCode = metadata.associateBy(LsiValidationRuleMetadata::code)

    override fun isInvalid(rule: LsiValidationRule, value: JsonNode?): Boolean {
        val predicate = requireNotNull(metadataByCode[rule.code]) {
            "标准校验执行器不支持规则: ${rule.code}"
        }.predicate
        return when (predicate) {
            LsiValidationPredicate.BLANK -> value == null || value.isNull || value.stringValue().isBlank()
            LsiValidationPredicate.EMPTY -> value == null || value.isNull || value.size() == 0
            LsiValidationPredicate.BLANK_ELEMENTS ->
                value?.takeUnless(JsonNode::isNull)?.any { element -> element.stringValue().isBlank() } == true
            LsiValidationPredicate.MAX_LENGTH -> {
                val maximum = requireNotNull(rule.parameters["value"]?.toIntOrNull()) {
                    "校验规则 ${rule.code} 参数 value 必须是整数"
                }
                value != null && !value.isNull && value.stringValue().length > maximum
            }
        }
    }
}

/** 直接解释业务库中的最新低代码契约，不依赖 DTO 重新生成。 */
@Single
class LowcodeRuntimeValidator(
    private val contractResolver: LowcodeContractResolver,
    executors: List<LowcodeValidationRuleExecutor>,
) {
    private val objectMapper = platformObjectMapper()
    private val rulesByCode: Map<String, RuntimeRule> = executors
        .flatMap { executor -> executor.metadata.map { metadata -> RuntimeRule(metadata, executor) } }
        .also { rules ->
            val duplicates = rules.groupingBy { rule -> rule.metadata.code }
                .eachCount()
                .filterValues { count -> count > 1 }
                .keys
            require(duplicates.isEmpty()) {
                "运行时校验规则编码重复: ${duplicates.sorted().joinToString()}"
            }
        }
        .associateBy { rule -> rule.metadata.code }

    fun <T : Any> validateModel(
        modelCode: String,
        phase: LowcodeValidationPhase,
        value: T,
    ): T = validateModel(contractResolver.requireModel(modelCode), phase, value)

    fun <T : Any> validateModel(
        contract: LowcodeRestContract,
        phase: LowcodeValidationPhase,
        value: T,
    ): T {
        val node = value.toValidationNode(contract)
        requireObject(node, "模型 ${contract.modelCode ?: contract.schemaName}")
        val errors = buildList {
            contract.properties.forEach { property ->
                val propertyValue = node.get(property.name)
                val requiredValueMissing = when (phase) {
                    LowcodeValidationPhase.CREATE,
                    LowcodeValidationPhase.UPSERT -> propertyValue.isAbsent()
                    LowcodeValidationPhase.UPDATE -> propertyValue?.isNull == true
                }
                val defaultedValueMissing = requiredValueMissing && !value.hasDefaultValue(property.name, phase)
                if (property.required && property.isWritable(phase) && !property.identifier && defaultedValueMissing) {
                    add("字段 ${property.name} 不能为空")
                }
                property.maxLength?.let { maximum ->
                    validateRule(
                        property.name,
                        propertyValue,
                        LsiValidationRule(
                            code = "maxLength",
                            message = "${property.displayName()}长度不能超过 $maximum",
                            parameters = mapOf("value" to maximum.toString()),
                        ),
                    )?.let(::add)
                }
                validateEnum(property.name, propertyValue, property.enumValues)?.let(::add)
            }
        }
        errors.throwIfNotEmpty()
        return value
    }

    fun <T : Any> validateContractInput(
        contractCode: String,
        schemaName: String,
        value: T,
    ): T {
        val contract = contractResolver.requireContract(contractCode)
        val schema = contract.dtoSchemas.singleOrNull { candidate -> candidate.schemaName == schemaName }
            ?: throw IllegalStateException("运行时契约 $contractCode 缺少 DTO Schema: $schemaName")
        validateSchema(schema, value)
        return value
    }

    private fun validateSchema(schema: LsiLowcodeDtoSchema, value: Any) {
        val node = objectMapper.valueToTree<JsonNode>(value)
        requireObject(node, "DTO ${schema.className}")
        val errors = buildList {
            schema.required.sorted().forEach { propertyName ->
                if (node.get(propertyName).isAbsent()) {
                    add("字段 $propertyName 不能为空")
                }
            }
            schema.validations.toSortedMap().forEach { (propertyName, rules) ->
                val propertyValue = node.get(propertyName)
                rules.sortedBy(LsiValidationRule::code).forEach { rule ->
                    validateRule(propertyName, propertyValue, rule)?.let(::add)
                }
            }
            schema.properties.toSortedMap().forEach { (propertyName, propertySchema) ->
                validateEnum(propertyName, node.get(propertyName), propertySchema.enumValues)?.let(::add)
            }
        }
        errors.throwIfNotEmpty()
    }

    private fun validateRule(
        propertyName: String,
        value: JsonNode?,
        rule: LsiValidationRule,
    ): String? {
        val runtimeRule = requireNotNull(rulesByCode[rule.code]) {
            "运行时未注册校验规则: ${rule.code}"
        }
        runtimeRule.metadata.requireValid(rule)
        if (!runtimeRule.executor.isInvalid(rule, value)) {
            return null
        }
        val message = runtimeRule.metadata.resolveMessage(rule)
        return if (rule.message.isNullOrBlank()) "字段 $propertyName：$message" else message
    }

    private fun validateEnum(propertyName: String, value: JsonNode?, allowed: List<String>): String? {
        if (value.isAbsent() || allowed.isEmpty() || value?.stringValue() in allowed) {
            return null
        }
        return "字段 $propertyName 的值必须是 ${allowed.sorted().joinToString()} 之一"
    }

    private fun requireObject(node: JsonNode, label: String) {
        require(node.isObject) { "$label 必须是对象" }
    }

    /**
     * Jimmer 实体不能直接 `valueToTree`：平台 Jackson 会把只加载主键的关联写成裸 id，
     * 只加载 id 的实体本身也会被写成标量，校验器随后报「必须是对象」。
     * 这里按契约字段逐个读取，只包含已加载属性，保持「未加载 = 缺省」的更新语义。
     */
    private fun Any.toValidationNode(contract: LowcodeRestContract): JsonNode {
        if (this !is ImmutableSpi) {
            return objectMapper.valueToTree<JsonNode>(this)
        }
        val immutableType = __type()
        val node = objectMapper.createObjectNode()
        contract.properties.forEach { property ->
            val immutableProp = immutableType.props[property.name] ?: return@forEach
            if (!__isLoaded(immutableProp.id)) {
                return@forEach
            }
            node.set(property.name, objectMapper.valueToTree<JsonNode>(__get(immutableProp.id)))
        }
        return node
    }

    private data class RuntimeRule(
        val metadata: LsiValidationRuleMetadata,
        val executor: LowcodeValidationRuleExecutor,
    )
}

private fun LowcodeSchemaProperty.isWritable(phase: LowcodeValidationPhase): Boolean = when (phase) {
    LowcodeValidationPhase.CREATE,
    LowcodeValidationPhase.UPSERT -> createWritable
    LowcodeValidationPhase.UPDATE -> updateWritable
}

private fun Any.hasDefaultValue(propertyName: String, phase: LowcodeValidationPhase): Boolean {
    if (phase == LowcodeValidationPhase.UPDATE) {
        return false
    }
    val immutable = this as? ImmutableSpi ?: return false
    val property = immutable.__type().props[propertyName] ?: return false
    return property.defaultValueRef != null
}

/** 在业务 Hook 规范化数据后执行元数据校验。 */
internal class MetadataValidatedCrudMutationImpl<E : Any>(
    override val entityClass: KClass<E>,
    private val delegate: CrudMutationSpi<E>?,
    private val validate: (LowcodeValidationPhase, E) -> Unit,
) : CrudMutationSpi<E> {
    override fun prepareCreate(entity: E): E =
        (delegate?.prepareCreate(entity) ?: entity)
            .also { prepared -> validate(LowcodeValidationPhase.CREATE, prepared) }

    override fun prepareUpsert(entity: E): E =
        (delegate?.prepareUpsert(entity) ?: entity)
            .also { prepared -> validate(LowcodeValidationPhase.UPSERT, prepared) }

    override fun prepareUpdate(entity: E): E =
        (delegate?.prepareUpdate(entity) ?: entity)
            .also { prepared -> validate(LowcodeValidationPhase.UPDATE, prepared) }

    override fun beforeCreate(entity: E) = delegate?.beforeCreate(entity) ?: Unit

    override fun afterCreate(entity: E) = delegate?.afterCreate(entity) ?: Unit

    override fun beforeUpsert(entity: E) = delegate?.beforeUpsert(entity) ?: Unit

    override fun afterUpsert(entity: E) = delegate?.afterUpsert(entity) ?: Unit

    override fun beforeUpdate(entity: E) = delegate?.beforeUpdate(entity) ?: Unit

    override fun afterUpdate(entity: E) = delegate?.afterUpdate(entity) ?: Unit

    override fun beforeDelete(ids: List<Long>) = delegate?.beforeDelete(ids) ?: Unit

    override fun afterDelete(ids: List<Long>) = delegate?.afterDelete(ids) ?: Unit
}

private fun JsonNode?.isAbsent(): Boolean = this == null || isNull

private fun LowcodeSchemaProperty.displayName(): String =
    description?.lineSequence()?.firstOrNull()?.trim()?.removeSuffix("。")?.takeIf(String::isNotEmpty) ?: name

private fun List<String>.throwIfNotEmpty() {
    if (isNotEmpty()) {
        throw ValidationException(distinct().joinToString("；"))
    }
}
