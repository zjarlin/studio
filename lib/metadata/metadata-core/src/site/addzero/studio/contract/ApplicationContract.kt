package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
enum class StudioApplicationIdentityMode { EXTERNAL_JWT, LOCAL }

@Serializable
enum class StudioApplicationConfigProfile { COMMON, DEVELOPMENT, PRODUCTION }

@Serializable
enum class StudioApplicationConfigSource { LITERAL, ENVIRONMENT }

@Serializable
data class StudioApplicationInfrastructureCommand(
    val capability: String,
    val providerId: String,
    val dependency: String,
)

@Serializable
data class StudioApplicationConfigEntryCommand(
    val path: String,
    val profile: StudioApplicationConfigProfile = StudioApplicationConfigProfile.COMMON,
    val source: StudioApplicationConfigSource = StudioApplicationConfigSource.ENVIRONMENT,
    val value: String = "",
    val defaultValue: String? = null,
    val description: String? = null,
    val sensitive: Boolean = false,
)

@Serializable
data class StudioApplicationCommand(
    val id: Long? = null,
    val applicationCode: String,
    val name: String,
    val identityMode: StudioApplicationIdentityMode = StudioApplicationIdentityMode.EXTERNAL_JWT,
    val libraryIds: List<Long> = emptyList(),
    val infrastructure: List<StudioApplicationInfrastructureCommand> = emptyList(),
    val configuration: List<StudioApplicationConfigEntryCommand> = emptyList(),
    val status: Int = 1,
)

@Serializable
data class StudioApplicationView(
    val id: Long,
    val applicationCode: String,
    val name: String,
    val identityMode: StudioApplicationIdentityMode,
    val libraryIds: List<Long>,
    val infrastructure: List<StudioApplicationInfrastructureCommand>,
    val configuration: List<StudioApplicationConfigEntryCommand>,
    val status: Int,
    val contributorId: String,
)

@Serializable
data class ApplicationPreview(
    val applicationId: String,
    val files: List<PreviewFile> = emptyList(),
)

@Serializable
data class ApplicationInfrastructureProviderView(
    val capability: String,
    val providerId: String,
    val name: String,
    val description: String,
    val dependency: String,
    val configuration: List<StudioApplicationConfigEntryCommand> = emptyList(),
)
