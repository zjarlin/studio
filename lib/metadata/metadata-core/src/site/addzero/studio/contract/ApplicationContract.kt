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

/** 应用流水线使用的仓库上下文，不携带认证信息。 */
@Serializable
data class StudioRepositoryContext(
    val url: String? = null,
    val branch: String = "main",
    val contextPath: String = ".",
)

/** 可选前端流水线的构建与制品配置。 */
@Serializable
data class StudioFrontendPipelineCommand(
    val repository: StudioRepositoryContext = StudioRepositoryContext(),
    val installCommand: String = "pnpm install --frozen-lockfile",
    val testCommand: String? = null,
    val buildCommand: String = "pnpm build",
    val artifactDirectory: String = "dist",
)

/** 应用部署流水线配置。 */
@Serializable
data class StudioApplicationPipelineCommand(
    val backend: StudioRepositoryContext = StudioRepositoryContext(),
    val frontend: StudioFrontendPipelineCommand? = null,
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
    val pipeline: StudioApplicationPipelineCommand = StudioApplicationPipelineCommand(),
    val frontendSourceDirectory: String? = null,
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
    val pipeline: StudioApplicationPipelineCommand,
    val frontendSourceDirectory: String?,
    val status: Int,
    val contributorId: String,
)

@Serializable
data class FrontendGenerationCommand(
    val applicationId: Long,
    val modelCodes: List<String>,
)

@Serializable
data class FrontendGenerationResult(
    val createdFiles: List<String>,
    val skippedDirectories: List<String>,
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
