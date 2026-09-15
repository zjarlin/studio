import java.nio.file.Files
import java.nio.file.Path
import java.util.Properties
import site.addzero.deployment.compiler.DeploymentPipelineCompiler
import site.addzero.deployment.compiler.LsiDeploymentDefinition
import site.addzero.deployment.compiler.LsiDeploymentEnvironment

require(args.size == 2) { "Usage: generate.main.kts <deployment.properties> <output-directory>" }
val source = Properties().apply { Files.newBufferedReader(Path.of(args[0])).use(::load) }
fun required(name: String): String = requireNotNull(source.getProperty(name)) { "Missing deployment property: $name" }
fun value(name: String, default: String) = source.getProperty(name, default)
val definition = LsiDeploymentDefinition(
    applicationId = required("applicationId"),
    gatewayApplicationId = value("gatewayApplicationId", required("applicationId")),
    displayName = required("displayName"),
    testCommand = required("testCommand"),
    apiPrefix = value("apiPrefix", "/"),
    publicBaseUrlEnvironmentVariable = source.getProperty("publicBaseUrlEnvironmentVariable"),
    runtimeEnvironmentVariables = value("runtimeEnvironmentVariables", "").split(',').filter(String::isNotBlank),
    environments = required("environments").split(',').map { name ->
        val prefix = "environment.$name."
        LsiDeploymentEnvironment(
            objectSuffix = name,
            profileName = required(prefix + "profileName"),
            parameterPrefix = required(prefix + "parameterPrefix"),
            description = required(prefix + "description"),
            pausedByDefault = required(prefix + "pausedByDefault").toBooleanStrict(),
            vcsTriggerEnabled = required(prefix + "vcsTriggerEnabled").toBooleanStrict(),
            requiredEnvironmentVariables = value(prefix + "requiredEnvironmentVariables", "").split(',').filter(String::isNotBlank),
            parameters = source.stringPropertyNames().filter { it.startsWith(prefix + "parameter.") }
                .associate { it.removePrefix(prefix + "parameter.") to required(it) },
        )
    },
)
val output = Path.of(args[1])
Files.createDirectories(output)
DeploymentPipelineCompiler.compile(definition).forEach { file ->
    Files.writeString(output.resolve(file.filePath), file.content)
}
