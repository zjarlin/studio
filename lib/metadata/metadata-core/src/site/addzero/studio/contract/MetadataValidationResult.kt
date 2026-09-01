package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
data class MetadataValidationResult(
    val valid: Boolean,
    val errors: List<String> = emptyList(),
    val warnings: List<String> = emptyList(),
)
