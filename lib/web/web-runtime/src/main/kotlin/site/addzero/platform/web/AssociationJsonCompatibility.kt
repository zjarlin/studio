package site.addzero.platform.web

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import org.babyfish.jimmer.runtime.ImmutableSpi
import tools.jackson.core.JsonGenerator
import tools.jackson.core.JsonParser
import tools.jackson.databind.BeanDescription
import tools.jackson.databind.JacksonModule
import tools.jackson.databind.PropertyName
import tools.jackson.databind.SerializationConfig
import tools.jackson.databind.SerializationContext
import tools.jackson.databind.ValueDeserializer
import tools.jackson.databind.ValueSerializer
import tools.jackson.databind.deser.DeserializationProblemHandler
import tools.jackson.databind.module.SimpleModule
import tools.jackson.databind.ser.BeanPropertyWriter
import tools.jackson.databind.ser.ValueSerializerModifier

internal class AssociationJsonCompatibilityModule : SimpleModule(MODULE_NAME) {
    override fun setupModule(context: JacksonModule.SetupContext) {
        super.setupModule(context)
        context.addHandler(AssociationIdProblemHandler)
        context.addSerializerModifier(AssociationIdSerializerModifier)
        context.addSerializerModifier(IdOnlySerializerModifier)
    }

    private companion object {
        const val MODULE_NAME = "association-json-compatibility"
    }
}

/**
 * id-only 实体直接写主键：与 okm-platform 的 Jimmer Jackson 约定一致。
 *
 * 只加载了主键的关联对象（例如按 id 引用的协议）不再写成 {"id": 5}，
 * 而是写成裸 id，并与平台 Long -> 字符串规则叠加，避免浏览器精度丢失。
 */
private object IdOnlySerializerModifier : ValueSerializerModifier() {
    override fun modifySerializer(
        config: SerializationConfig,
        beanDesc: BeanDescription.Supplier,
        serializer: ValueSerializer<*>,
    ): ValueSerializer<*> {
        val immutableType = ImmutableType.tryGet(beanDesc.beanClass) ?: return serializer
        if (!immutableType.isEntity) {
            return serializer
        }
        return IdOnlyValueSerializer(immutableType, serializer)
    }
}

private class IdOnlyValueSerializer(
    private val immutableType: ImmutableType,
    private val delegate: ValueSerializer<*>,
) : ValueSerializer<Any>() {
    override fun serialize(value: Any, generator: JsonGenerator, context: SerializationContext) {
        if (value is ImmutableSpi && ImmutableObjects.isIdOnly(value)) {
            context.writeValue(generator, value.__get(immutableType.idProp.id))
            return
        }
        @Suppress("UNCHECKED_CAST")
        (delegate as ValueSerializer<Any>).serialize(value, generator, context)
    }

    override fun isEmpty(context: SerializationContext, value: Any): Boolean {
        @Suppress("UNCHECKED_CAST")
        return (delegate as ValueSerializer<Any>).isEmpty(context, value)
    }
}

private object AssociationIdProblemHandler : DeserializationProblemHandler() {
    override fun handleUnknownProperty(
        context: tools.jackson.databind.DeserializationContext,
        parser: JsonParser,
        deserializer: ValueDeserializer<*>,
        beanOrClass: Any,
        propertyName: String,
    ): Boolean {
        val immutableType = beanOrClass.immutableBuilderType() ?: return false
        val association = immutableType.associationForIdAlias(propertyName) ?: return false
        val targetType = association.targetType ?: return false
        val value = if (association.isReferenceList(TargetLevel.ENTITY)) {
            val idType = context.typeFactory.constructCollectionType(List::class.java, targetType.idProp.returnClass)
            val ids = context.readValue<List<Any>>(parser, idType)
            ids.map { id -> ImmutableObjects.makeIdOnly<Any>(targetType, id) }
        } else {
            if (parser.currentToken() == tools.jackson.core.JsonToken.VALUE_NULL) {
                null
            } else {
                val idType = context.typeFactory.constructType(targetType.idProp.returnClass)
                val id = context.readValue<Any>(parser, idType)
                ImmutableObjects.makeIdOnly<Any>(targetType, id)
            }
        }
        val setter = beanOrClass.javaClass.methods.firstOrNull { method ->
            method.name == association.name && method.parameterCount == 1
        } ?: return false
        setter.invoke(beanOrClass, value)
        return true
    }
}

private object AssociationIdSerializerModifier : ValueSerializerModifier() {
    override fun changeProperties(
        config: SerializationConfig,
        beanDesc: BeanDescription.Supplier,
        beanProperties: List<BeanPropertyWriter>,
    ): List<BeanPropertyWriter> {
        val immutableType = ImmutableType.tryGet(beanDesc.beanClass) ?: return beanProperties
        // 显式 id 视图是否存在不影响挂载：已加载时由实体属性自身输出，未加载时由派生写出器补齐，
        // 由写出器在运行时判断，避免同一字段重复出现（对齐 okm-platform 的 shouldWrite 策略）。
        val aliases = immutableType.props.values
            .asSequence()
            .filter { property -> property.isAssociation(TargetLevel.ENTITY) }
            .mapNotNull { property ->
                beanProperties.firstOrNull { writer -> writer.name == property.name }
                    ?.let { writer -> AssociationIdPropertyWriter(property, writer) }
            }
            .toList()
        return beanProperties + aliases
    }
}

private class AssociationIdPropertyWriter(
    private val association: ImmutableProp,
    source: BeanPropertyWriter,
) : BeanPropertyWriter(source, PropertyName(association.idAlias())) {
    private val explicitIdView = association.idViewProp
    private val alias = explicitIdView?.name ?: association.idAlias()

    override fun getName(): String = alias

    override fun getFullName(): PropertyName = PropertyName(alias)

    override fun fixAccess(config: SerializationConfig) = Unit

    override fun serializeAsProperty(bean: Any, generator: JsonGenerator, context: SerializationContext) {
        if (!ImmutableObjects.isLoaded(bean, association)) {
            return
        }
        // 显式 id 视图已加载且可见时，字段由实体属性自身输出，这里跳过以免重复。
        if (explicitIdView != null &&
            bean is ImmutableSpi &&
            bean.__isLoaded(explicitIdView.id) &&
            bean.__isVisible(explicitIdView.id)
        ) {
            return
        }
        val associated = ImmutableObjects.get(bean, association)
        val idProperty = association.targetType.idProp
        val value = if (association.isReferenceList(TargetLevel.ENTITY)) {
            (associated as? Iterable<*>)?.mapNotNull { target ->
                target?.let { ImmutableObjects.get(it, idProperty) }
            }.orEmpty()
        } else {
            associated?.let { target -> ImmutableObjects.get(target, idProperty) }
        }
        context.defaultSerializeProperty(alias, value, generator)
    }
}

private fun Any.immutableBuilderType(): ImmutableType? {
    var declaringClass: Class<*>? = if (this is Class<*>) this else javaClass
    while (declaringClass != null) {
        ImmutableType.tryGet(declaringClass)?.let { return it }
        declaringClass = declaringClass.declaringClass
    }
    return null
}

private fun ImmutableType.associationForIdAlias(alias: String): ImmutableProp? = props.values.firstOrNull { property ->
    property.isAssociation(TargetLevel.ENTITY) && property.idAlias() == alias
}

private fun ImmutableProp.idAlias(): String = if (isReference(TargetLevel.ENTITY)) {
    // 显式 id 视图用它的字段名；没有 id 视图时按约定 name + Id。
    idViewProp?.name ?: "${name}Id"
} else {
    when {
        name.endsWith("ies") -> name.dropLast(3) + "yIds"
        name.endsWith("s") -> name.dropLast(1) + "Ids"
        else -> name + "Ids"
    }
}
