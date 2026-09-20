package site.addzero.biz.iot.assembly

import io.ktor.server.application.createRouteScopedPlugin
import site.addzero.platform.web.useResponseMapper
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.cfg.DateTimeFeature
import tools.jackson.databind.cfg.MapperBuilder
import tools.jackson.databind.json.JsonMapper
import tools.jackson.module.kotlin.KotlinModule

// IDs in the aggregate contracts are already strings. Schema-defined numeric values
// must stay JSON numbers in both HTTP and storage, including nested Int64 values.
internal fun <M : ObjectMapper, B : MapperBuilder<M, B>> B.assemblyJson(): B =
    addModule(KotlinModule.Builder().build()).disable(DateTimeFeature.WRITE_DATES_AS_TIMESTAMPS)

internal val assemblyMapper: ObjectMapper = JsonMapper.builder().assemblyJson().build()

internal val AssemblyJson = createRouteScopedPlugin("AssemblyJson") {
    onCall { call -> call.useResponseMapper(assemblyMapper) }
}
