package site.addzero.deployment.compiler

/** 可确定性生成流水线的部署中间态。 */
data class LsiDeploymentDefinition(
    val applicationId: String,
    val displayName: String,
    val testCommand: String,
    val apiPrefix: String = "/",
    val publicBaseUrlEnvironmentVariable: String? = null,
    val runtimeEnvironmentVariables: List<String> = emptyList(),
    val environments: List<LsiDeploymentEnvironment>,
    val pipeline: LsiDeploymentPipeline = LsiDeploymentPipeline(),
    val gatewayApplicationId: String = applicationId,
)

/** 应用部署所需的后端仓库与可选前端流水线配置。 */
data class LsiDeploymentPipeline(
    val backend: LsiRepositoryContext = LsiRepositoryContext(),
    val frontend: LsiFrontendPipeline? = null,
)

/** 构建任务使用的源码仓库上下文。仓库地址为空时复用 TeamCity Versioned Settings 根。 */
data class LsiRepositoryContext(
    val url: String? = null,
    val branch: String = "main",
    val contextPath: String = ".",
)

/** 可选的前端仓库构建配置。 */
data class LsiFrontendPipeline(
    val repository: LsiRepositoryContext = LsiRepositoryContext(),
    val installCommand: String = "pnpm install --frozen-lockfile",
    val testCommand: String = "pnpm test",
    val buildCommand: String = "pnpm build",
    val artifactDirectory: String = "dist",
)

/** 单个目标环境的部署参数。 */
data class LsiDeploymentEnvironment(
    val objectSuffix: String,
    val profileName: String,
    val parameterPrefix: String,
    val description: String,
    val pausedByDefault: Boolean,
    val vcsTriggerEnabled: Boolean,
    val requiredEnvironmentVariables: List<String> = emptyList(),
    val parameters: Map<String, String> = emptyMap(),
)

/** 部署编译生成的文本文件。 */
data class GeneratedDeploymentFile(
    val filePath: String,
    val content: String,
)
