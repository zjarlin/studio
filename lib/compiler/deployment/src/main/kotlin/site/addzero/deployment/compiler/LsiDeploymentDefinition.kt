package site.addzero.deployment.compiler

/** 可确定性生成流水线的部署中间态。 */
data class LsiDeploymentDefinition(
    val applicationId: String,
    val displayName: String,
    val testCommand: String,
    val apiPrefix: String = "/",
    val publicBaseUrlEnvironmentVariable: String? = null,
    val environments: List<LsiDeploymentEnvironment>,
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
)

/** 部署编译生成的文本文件。 */
data class GeneratedDeploymentFile(
    val filePath: String,
    val content: String,
)
