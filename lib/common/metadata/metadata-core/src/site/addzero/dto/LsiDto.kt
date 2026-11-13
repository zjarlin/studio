package site.addzero.dto

import kotlinx.serialization.Serializable

@Serializable
data class LsiDtoType(
    val qualifiedName: String,
    val arguments: List<LsiDtoType> = emptyList(),
    val nullable: Boolean = false,
) {
    fun canonicalName(): String {
        val argumentsSource = arguments
            .takeIf(List<LsiDtoType>::isNotEmpty)
            ?.joinToString(prefix = "<", postfix = ">", transform = LsiDtoType::canonicalName)
            .orEmpty()
        val nullableSuffix = if (nullable) "?" else ""
        return "$qualifiedName$argumentsSource$nullableSuffix"
    }

    companion object {
        val STRING = LsiDtoType("kotlin.String")
        val INT = LsiDtoType("kotlin.Int")
        val LONG = LsiDtoType("kotlin.Long")
        val DOUBLE = LsiDtoType("kotlin.Double")
        val BOOLEAN = LsiDtoType("kotlin.Boolean")

        fun list(elementType: LsiDtoType) = LsiDtoType("kotlin.collections.List", listOf(elementType))

        fun map(keyType: LsiDtoType, valueType: LsiDtoType) =
            LsiDtoType("kotlin.collections.Map", listOf(keyType, valueType))
    }
}
