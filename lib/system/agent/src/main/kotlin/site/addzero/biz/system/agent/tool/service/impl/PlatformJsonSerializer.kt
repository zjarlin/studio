package site.addzero.biz.system.agent.tool.service.impl

import ai.koog.serialization.JSONArray
import ai.koog.serialization.JSONElement
import ai.koog.serialization.JSONNull
import ai.koog.serialization.JSONObject
import ai.koog.serialization.JSONPrimitive
import ai.koog.serialization.JSONUnquotedPrimitive
import ai.koog.serialization.JSONSerializer
import ai.koog.serialization.JavaClassToken
import ai.koog.serialization.JavaTypeToken
import ai.koog.serialization.KotlinClassToken
import ai.koog.serialization.KotlinTypeToken
import ai.koog.serialization.TypeToken
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import java.lang.reflect.ParameterizedType
import java.lang.reflect.Type
import kotlin.reflect.KClass
import kotlin.reflect.KType

/**
 * 用平台 Jackson 3 实现 Koog 的 JSON 序列化协议。
 *
 * Koog 自带的 `JacksonSerializer` 绑定 Jackson 2，会让整个运行时同时携带两套 Jackson。
 * 工具调用的参数与返回值都是普通 JSON，改用平台 mapper 后仍然是同一份
 * `platformObjectMapper()` 规则（Long -> 字符串、日期格式等），无需第二套配置。
 */
internal class PlatformJsonSerializer(
    private val mapper: ObjectMapper,
) : JSONSerializer {
    override fun <T> encodeToString(value: T, typeToken: TypeToken): String =
        mapper.writeValueAsString(value)

    override fun <T> decodeFromString(value: String, typeToken: TypeToken): T =
        mapper.readValue(value, mapper.typeFactory.constructType(typeToken.toJavaType()))

    override fun <T> encodeToJSONElement(value: T, typeToken: TypeToken): JSONElement =
        mapper.valueToTree<JsonNode>(value).toKoogElement()

    override fun <T> decodeFromJSONElement(value: JSONElement, typeToken: TypeToken): T =
        mapper.treeToValue(
            value.toJsonNode(mapper),
            mapper.typeFactory.constructType(typeToken.toJavaType()),
        )

    // 默认实现会反过来回调本类的 encodeToString/decodeFromString，形成递归，因此显式给出。
    override fun encodeJSONElementToString(value: JSONElement): String =
        mapper.writeValueAsString(value.toJsonNode(mapper))

    override fun decodeJSONElementFromString(value: String): JSONElement =
        mapper.readTree(value).toKoogElement()
}

/** 把 Koog 的类型标记还原成 Jackson 能识别的 Java 类型，保留泛型参数。 */
private fun TypeToken.toJavaType(): Type = when (this) {
    is JavaTypeToken -> type
    is JavaClassToken -> klass.toJavaType(typeArguments)
    is KotlinTypeToken -> type.toJavaType()
    is KotlinClassToken -> klass.toJavaType(typeArguments)
    else -> throw IllegalArgumentException("Koog 序列化暂不支持的类型标记: ${this::class.simpleName}")
}

private fun Class<*>.toJavaType(typeArguments: List<TypeToken>): Type {
    if (typeArguments.isEmpty()) {
        return this
    }
    val arguments = typeArguments.map(TypeToken::toJavaType).toTypedArray()
    return parameterizedType(this, arguments)
}

private fun KClass<*>.toJavaType(typeArguments: List<TypeToken>): Type =
    java.toJavaType(typeArguments)

private fun KType.toJavaType(): Type {
    val rawClass = (classifier as? KClass<*>)
        ?: throw IllegalArgumentException("Koog 序列化暂不支持的 Kotlin 类型: $this")
    val javaArguments = arguments.map { argument ->
        argument.type
            ?: throw IllegalArgumentException("Koog 序列化暂不支持的 Kotlin 类型: $this")
    }.map(KType::toJavaType)
    if (javaArguments.isEmpty()) {
        return rawClass.java
    }
    return parameterizedType(rawClass.java, javaArguments.toTypedArray())
}

private fun parameterizedType(rawType: Class<*>, arguments: Array<Type>): ParameterizedType =
    object : ParameterizedType {
        override fun getRawType(): Type = rawType

        override fun getActualTypeArguments(): Array<Type> = arguments.clone()

        override fun getOwnerType(): Type? = rawType.enclosingClass
    }

private fun JsonNode.toKoogElement(): JSONElement = when {
    isNull -> JSONNull
    isObject -> JSONObject(
        properties().associate { entry -> entry.key to entry.value.toKoogElement() },
    )
    isArray -> JSONArray(values().map { element -> element.toKoogElement() })
    isString -> JSONPrimitive.of(asString())
    else -> JSONUnquotedPrimitive(asString())
}

private fun JSONElement.toJsonNode(mapper: ObjectMapper): JsonNode = when (this) {
    is JSONObject -> mapper.createObjectNode().also { node ->
        entries.forEach { (key, value) -> node.set(key, value.toJsonNode(mapper)) }
    }
    is JSONArray -> mapper.createArrayNode().also { node ->
        elements.forEach { element -> node.add(element.toJsonNode(mapper)) }
    }
    is JSONNull -> mapper.nullNode()
    // 未标记为字符串的原语是 JSON 字面量（数字/布尔），按字面量还原，避免退化成 "1"；
    // 不是合法字面量时退回字符串，不能让工具参数解析直接抛异常。
    is JSONPrimitive -> if (isString) {
        mapper.nodeFactory.stringNode(content)
    } else {
        runCatching { mapper.readTree(content) }.getOrNull()
            ?.takeIf { node -> !node.isMissingNode }
            ?: mapper.nodeFactory.stringNode(content)
    }
}
