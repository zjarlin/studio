package site.addzero.platform.web

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import tools.jackson.core.JsonGenerator
import tools.jackson.core.JsonParser
import tools.jackson.databind.BeanDescription
import tools.jackson.databind.JacksonModule
import tools.jackson.databind.PropertyName
import tools.jackson.databind.SerializationConfig
import tools.jackson.databind.SerializationContext
import tools.jackson.databind.ValueDeserializer
import tools.jackson.databind.deser.DeserializationProblemHandler
import tools.jackson.databind.module.SimpleModule
import tools.jackson.databind.ser.BeanPropertyWriter
import tools.jackson.databind.ser.ValueSerializerModifier

internal class AssociationJsonCompatibilityModule : SimpleModule(MODULE_NAME) {
    override fun setupModule(context: JacksonModule.SetupContext) {
        super.setupModule(context)
        context.addHandler(AssociationIdProblemHandler)
        context.addSerializerModifier(AssociationIdSerializerModifier)
    }

    private companion object {
        const val MODULE_NAME = "association-json-compatibility"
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
        val existingNames = beanProperties.mapTo(mutableSetOf(), BeanPropertyWriter::getName)
        val aliases = immutableType.props.values
            .asSequence()
            .filter { property -> property.isAssociation(TargetLevel.ENTITY) }
            .filter { property -> property.idViewProp == null }
            .mapNotNull { property ->
                beanProperties.firstOrNull { writer -> writer.name == property.name }
                    ?.let { writer -> AssociationIdPropertyWriter(property, writer) }
            }
            .filter { writer -> writer.name !in existingNames }
            .toList()
        return beanProperties + aliases
    }
}

private class AssociationIdPropertyWriter(
    private val association: ImmutableProp,
    source: BeanPropertyWriter,
) : BeanPropertyWriter(source, PropertyName(association.idAlias())) {
    private val alias = association.idAlias()

    override fun getName(): String = alias

    override fun getFullName(): PropertyName = PropertyName(alias)

    override fun fixAccess(config: SerializationConfig) = Unit

    override fun serializeAsProperty(bean: Any, generator: JsonGenerator, context: SerializationContext) {
        if (!ImmutableObjects.isLoaded(bean, association)) {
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
    property.isAssociation(TargetLevel.ENTITY) &&
        property.idViewProp == null &&
        property.idAlias() == alias
}

private fun ImmutableProp.idAlias(): String = if (isReference(TargetLevel.ENTITY)) {
    "${name}Id"
} else {
    when {
        name.endsWith("ies") -> name.dropLast(3) + "yIds"
        name.endsWith("s") -> name.dropLast(1) + "Ids"
        else -> name + "Ids"
    }
}
