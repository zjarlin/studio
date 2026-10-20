package site.addzero.biz.system.agent.tool

import ai.koog.serialization.JSONArray
import ai.koog.serialization.JSONObject
import ai.koog.serialization.JSONPrimitive
import ai.koog.serialization.JSONUnquotedPrimitive
import ai.koog.serialization.JavaClassToken
import ai.koog.serialization.JavaTypeToken
import ai.koog.serialization.TypeToken
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.tool.service.impl.PlatformJsonSerializer
import site.addzero.platform.web.platformObjectMapper

/**
 * 平台工具参数走 Jackson 3 序列化；这里锁定 Koog 协议的关键形状。
 */
class PlatformJsonSerializerTest {
    private val serializer = PlatformJsonSerializer(platformObjectMapper())

    @Test
    fun `decodes koog json object into tool argument type`() {
        val element = JSONObject(
            mapOf(
                "name" to JSONPrimitive.of("温度"),
                "count" to JSONPrimitive.of(3),
            ),
        )

        val decoded = serializer.decodeFromJSONElement<Arguments>(
            element,
            JavaClassToken(Arguments::class.java),
        )

        assertEquals("温度", decoded.name)
        assertEquals(3, decoded.count)
    }

    @Test
    fun `keeps list element types when decoding`() {
        val tokens = TypeToken.of(List::class.java, listOf(TypeToken.of(String::class.java)))
        val element = JSONArray(listOf(JSONPrimitive.of("a"), JSONPrimitive.of("b")))

        val decoded = serializer.decodeFromJSONElement<List<String>>(element, tokens)

        assertEquals(listOf("a", "b"), decoded)
    }

    @Test
    fun `writes numeric primitives without quotes`() {
        val element = JSONObject(
            mapOf(
                "count" to JSONUnquotedPrimitive("3"),
                "flag" to JSONUnquotedPrimitive("true"),
                "name" to JSONPrimitive.of("温度"),
            ),
        )

        val json = serializer.encodeJSONElementToString(element)

        // 数字与布尔不能退化成 "3"/"true"，否则工具参数类型会变。
        assertEquals("""{"count":3,"flag":true,"name":"温度"}""", json)
        val decoded = serializer.decodeFromJSONElement<Arguments>(
            element,
            JavaClassToken(Arguments::class.java),
        )
        assertEquals(3, decoded.count)
        assertEquals("温度", decoded.name)
    }

    @Test
    fun `falls back to text when primitive is not json literal`() {
        val element = JSONObject(mapOf("note" to JSONUnquotedPrimitive("not-json")))

        val decoded = serializer.decodeFromJSONElement<NoteArguments>(
            element,
            JavaClassToken(NoteArguments::class.java),
        )

        assertEquals("not-json", decoded.note)
    }

    @Test
    fun `accepts java type token for reflected types`() {
        val element = JSONObject(mapOf("name" to JSONPrimitive.of("压力"), "count" to JSONPrimitive.of(1)))

        val decoded = serializer.decodeFromJSONElement<Arguments>(
            element,
            JavaTypeToken(Arguments::class.java),
        )

        assertEquals("压力", decoded.name)
    }
}

private data class Arguments(
    val name: String = "",
    val count: Int = 0,
)

private data class NoteArguments(
    val note: String = "",
)
