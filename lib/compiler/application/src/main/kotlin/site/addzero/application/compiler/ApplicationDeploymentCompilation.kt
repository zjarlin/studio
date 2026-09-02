package site.addzero.application.compiler

import site.addzero.deployment.compiler.DeploymentPipelineCompiler
import site.addzero.deployment.compiler.LsiDeploymentDefinition
import site.addzero.deployment.compiler.LsiDeploymentEnvironment

/** 将应用元数据收敛为部署中间态。 */
internal fun compileApplicationDeployment(
    definition: LsiApplicationDefinition,
    configurationDescriptors: Map<String, ApplicationConfigurationDescriptor>,
    resolvedSecrets: ApplicationResolvedSecrets,
): List<GeneratedApplicationFile> {
    val publicBaseUrlEnvironmentVariable = definition.configuration
        .singleOrNull { entry ->
            entry.path == PUBLIC_BASE_URL_CONFIG_PATH &&
                entry.profile == ApplicationConfigProfile.COMMON &&
                entry.source == ApplicationConfigSource.ENVIRONMENT
        }
        ?.value
    val environments = ApplicationDeploymentEnvironment.entries.map { environment ->
        LsiDeploymentEnvironment(
            objectSuffix = environment.objectSuffix,
            profileName = environment.profileName,
            parameterPrefix = environment.parameterPrefix,
            description = environment.description,
            pausedByDefault = environment.pausedByDefault,
            vcsTriggerEnabled = environment.vcsTriggerEnabled,
            requiredEnvironmentVariables = requiredEnvironmentVariables(
                definition = definition,
                profile = environment.configurationProfile,
                configurationDescriptors = configurationDescriptors,
                resolvedSecrets = resolvedSecrets,
            ).filterNot { variable -> variable == publicBaseUrlEnvironmentVariable },
        )
    }
    val deployment = LsiDeploymentDefinition(
        applicationId = definition.applicationId,
        displayName = definition.displayName,
        testCommand = renderDeploymentTestCommand(definition),
        apiPrefix = definition.resolveApiEndpoint()?.apiPrefix ?: "/",
        publicBaseUrlEnvironmentVariable = publicBaseUrlEnvironmentVariable,
        runtimeEnvironmentVariables = definition.configuration
            .filter { entry -> entry.source == ApplicationConfigSource.ENVIRONMENT }
            .map(LsiApplicationConfigEntry::value)
            .distinct()
            .sorted(),
        environments = environments,
        pipeline = definition.pipeline,
    )
    return DeploymentPipelineCompiler.compile(deployment).map { file ->
        GeneratedApplicationFile(file.filePath, file.content)
    }
}

private enum class ApplicationDeploymentEnvironment(
    val objectSuffix: String,
    val profileName: String,
    val configurationProfile: ApplicationConfigProfile,
    val parameterPrefix: String,
    val description: String,
    val pausedByDefault: Boolean,
    val vcsTriggerEnabled: Boolean,
) {
    DEVELOPMENT(
        objectSuffix = "Development",
        profileName = "dev",
        configurationProfile = ApplicationConfigProfile.DEVELOPMENT,
        parameterPrefix = "DEV",
        description = "开发环境默认启用并跟随主分支部署。",
        pausedByDefault = false,
        vcsTriggerEnabled = true,
    ),
    PRODUCTION(
        objectSuffix = "Production",
        profileName = "prod",
        configurationProfile = ApplicationConfigProfile.PRODUCTION,
        parameterPrefix = "PROD",
        description = "生产环境默认暂停，只允许人工启用和部署。",
        pausedByDefault = true,
        vcsTriggerEnabled = false,
    ),
}

private fun requiredEnvironmentVariables(
    definition: LsiApplicationDefinition,
    profile: ApplicationConfigProfile,
    configurationDescriptors: Map<String, ApplicationConfigurationDescriptor>,
    resolvedSecrets: ApplicationResolvedSecrets,
): List<String> = definition.configuration
    .asSequence()
    .filter { entry ->
        entry.source == ApplicationConfigSource.ENVIRONMENT &&
            (entry.profile == ApplicationConfigProfile.COMMON || entry.profile == profile)
    }
    .filter { entry ->
        val descriptor = configurationDescriptors[entry.key()]
        entry.defaultValue == null &&
            descriptor?.defaultValueTemplate == null &&
            resolvedSecrets.values[entry.key()] == null
    }
    .map(LsiApplicationConfigEntry::value)
    .distinct()
    .sorted()
    .toList()

private fun renderDeploymentTestCommand(definition: LsiApplicationDefinition): String {
    val selectedModules = definition.applicationDependencies()
        .mapNotNull(String::internalModuleName)
        .toSet()
    val moduleArguments = (listOf(definition.applicationId) + selectedModules.sorted())
        .joinToString(" ") { module -> "-m $module" }
    return "./kotlin test $moduleArguments --format=teamcity"
}

private fun String.internalModuleName(): String? =
    takeIf { dependency -> dependency.startsWith("//") }
        ?.substringAfterLast('/')
        ?.substringBefore(':')

private fun ApplicationConfigurationDescriptor.key(): String = "$profile:$path"

private fun LsiApplicationConfigEntry.key(): String = "$profile:$path"

private const val PUBLIC_BASE_URL_CONFIG_PATH = "app.publicBaseUrl"
