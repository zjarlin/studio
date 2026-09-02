package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
enum class FunctionLanguage {
    JEXL,
    GROOVY,
}

@Serializable
data class FunctionListCommand(
    val featureId: Long? = null,
    val keyword: String? = null,
)

@Serializable
data class FunctionDefinitionCommand(
    val id: Long? = null,
    val featureId: Long,
    val functionCode: String,
    val name: String,
    val parameterNames: List<String> = emptyList(),
    val dependencies: List<String> = emptyList(),
    val body: String,
    val language: FunctionLanguage = FunctionLanguage.JEXL,
    val status: Int = 1,
)

@Serializable
data class FunctionDefinitionView(
    val id: Long,
    val featureId: Long,
    val featurePackageName: String,
    val contributorId: String,
    val functionCode: String,
    val name: String,
    val parameterNames: List<String> = emptyList(),
    val dependencies: List<String> = emptyList(),
    val body: String,
    val language: FunctionLanguage,
    val status: Int,
)
