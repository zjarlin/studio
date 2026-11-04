package site.addzero.platform.lowcode

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import site.addzero.platform.web.allowAnonymous

/** 页面只消费展示契约，不暴露实体实现、脚本或自定义操作定义。 */
data class LowcodePageMetadata(
    val version: Int = 1,
    val modelCode: String?,
    val label: String,
    val columns: List<LowcodeSchemaProperty>,
    val fields: List<LowcodeSchemaProperty>,
    val queryFields: List<LowcodePageQueryField>,
)

data class LowcodePageQueryField(
    val propertyName: String,
    val parameterName: String,
    val label: String?,
    val type: String,
    val format: String?,
    val operator: String,
    val endParameterName: String?,
    val dictionaryCode: String?,
    val formControl: String?,
    val enumValues: List<String>,
    val stateValues: List<String>,
)

fun LowcodeRestContract.toPageMetadata(): LowcodePageMetadata {
    val visibleProperties = properties.filterNot { property ->
        excludePaths.any { path -> path == property.name }
    }.sortedBy(LowcodeSchemaProperty::orderNo)
    return LowcodePageMetadata(
        modelCode = modelCode,
        label = modelName,
        columns = visibleProperties.filter(LowcodeSchemaProperty::listVisible),
        fields = visibleProperties.filter(LowcodeSchemaProperty::formVisible),
        queryFields = queryFields.filterNot { field ->
            excludePaths.any { path -> field.propertyName == path || field.propertyName.startsWith("$path.") }
        }.map { field ->
            val property = properties.find { it.name == field.propertyName }
            LowcodePageQueryField(
                propertyName = field.propertyName,
                parameterName = field.parameterName,
                label = field.label ?: property?.label ?: field.description,
                type = field.type,
                format = field.format,
                operator = field.operator,
                endParameterName = field.endParameterName,
                dictionaryCode = property?.dictionaryCode,
                formControl = property?.formControl,
                enumValues = field.enumValues,
                stateValues = field.stateCases.map { it.parameterValue },
            )
        },
    )
}

/** 挂在实体 CRUD 路径下，继承宿主的身份和资源权限校验。 */
internal fun Route.installPageMetadata(contract: () -> LowcodeRestContract) {
    val current = contract()
    if ("PAGE" !in current.enabledOperations) {
        return
    }
    if (!current.authenticated) {
        allowAnonymous {
            registerPageMetadata(contract)
        }
        return
    }
    registerPageMetadata(contract)
}

private fun Route.registerPageMetadata(contract: () -> LowcodeRestContract) {
    get("/metadata") {
        val response = contract().toPageMetadata()
        call.respond(response)
    }
}
