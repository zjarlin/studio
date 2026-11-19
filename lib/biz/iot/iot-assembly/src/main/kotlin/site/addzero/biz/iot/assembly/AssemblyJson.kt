package site.addzero.biz.iot.assembly

import io.ktor.server.application.createRouteScopedPlugin
import site.addzero.platform.web.useResponseMapper
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.cfg.DateTimeFeature
import tools.jackson.databind.cfg.MapperBuilder
import tools.jackson.databind.json.JsonMapper
import tools.jackson.module.kotlin.KotlinModule

// 聚合契约里的 ID 已经是字符串。模式定义的数值在 HTTP 与存储中都必须
// 保持 JSON 数字形式，包括嵌套的 Int64 值。
internal fun <M : ObjectMapper, B : MapperBuilder<M, B>> B.assemblyJson(): B =
    addModule(KotlinModule.Builder().build()).disable(DateTimeFeature.WRITE_DATES_AS_TIMESTAMPS)

val assemblyMapper: ObjectMapper = JsonMapper.builder().assemblyJson().build()

val AssemblyJson = createRouteScopedPlugin("AssemblyJson") {
    onCall { call -> call.useResponseMapper(assemblyMapper) }
}
