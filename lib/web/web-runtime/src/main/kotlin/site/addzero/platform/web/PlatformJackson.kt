package site.addzero.platform.web

import org.babyfish.jimmer.jackson.v3.ImmutableModuleV3
import tools.jackson.core.JsonParser
import tools.jackson.databind.DeserializationContext
import tools.jackson.databind.DeserializationFeature
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.ValueDeserializer
import tools.jackson.databind.cfg.DateTimeFeature
import tools.jackson.databind.cfg.MapperBuilder
import tools.jackson.databind.ext.javatime.ser.LocalDateTimeSerializer
import tools.jackson.databind.json.JsonMapper
import tools.jackson.databind.module.SimpleModule
import tools.jackson.databind.ser.std.ToStringSerializer
import tools.jackson.module.kotlin.KotlinModule
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

fun <M : ObjectMapper, B : MapperBuilder<M, B>> B.configurePlatformJackson(): B =
    addModule(KotlinModule.Builder().build())
        .addModule(AssociationJsonCompatibilityModule())
        .addModule(ImmutableModuleV3())
        .addModule(
            SimpleModule().apply {
                addSerializer(Long::class.javaObjectType, ToStringSerializer.instance)
                addSerializer(Long::class.javaPrimitiveType, ToStringSerializer.instance)
                addSerializer(LocalDateTime::class.java, LocalDateTimeSerializer(PLATFORM_DATE_TIME_FORMATTER))
                addDeserializer(LocalDateTime::class.java, PlatformLocalDateTimeDeserializer)
            },
        )
        .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
        .disable(DateTimeFeature.WRITE_DATES_AS_TIMESTAMPS)

fun platformObjectMapper(): ObjectMapper = JsonMapper.builder()
    .configurePlatformJackson()
    .build()

private object PlatformLocalDateTimeDeserializer : ValueDeserializer<LocalDateTime>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): LocalDateTime {
        val value = parser.string.trim()
        return runCatching { LocalDateTime.parse(value, PLATFORM_DATE_TIME_FORMATTER) }
            .recoverCatching { LocalDateTime.parse(value) }
            .getOrElse { cause ->
                throw context.weirdStringException(value, LocalDateTime::class.java, cause.message ?: "日期时间格式错误")
            }
    }
}

private val PLATFORM_DATE_TIME_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
