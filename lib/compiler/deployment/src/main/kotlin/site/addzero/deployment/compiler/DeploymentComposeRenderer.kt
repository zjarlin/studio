package site.addzero.deployment.compiler

/** 生成直接挂载可执行 JAR 的宿主 Docker Compose 配置。 */
internal fun LsiDeploymentDefinition.renderDockerCompose(): String {
    val composeEnvironmentVariables = (
        runtimeEnvironmentVariables + environments.flatMap(LsiDeploymentEnvironment::requiredEnvironmentVariables)
    )
        .asSequence()
        .filterNot { variable -> variable == KTOR_ENVIRONMENT_VARIABLE }
        .distinct()
        .sorted()
        .toList()
    val environmentVariables = listOf(KTOR_ENVIRONMENT_VARIABLE, PORT_ENVIRONMENT_VARIABLE) + composeEnvironmentVariables
    return buildString {
        appendLine("services:")
        appendLine("  application:")
        appendLine("    image: eclipse-temurin:21-jre")
        appendLine("    init: true")
        appendLine("    restart: unless-stopped")
        appendLine("    environment:")
        environmentVariables.distinct().forEach { variable -> appendLine("      - $variable") }
        appendLine("    ports:")
        appendLine("      - \"${'$'}{APPLICATION_BIND_ADDRESS:-127.0.0.1}:${'$'}{PORT:-48080}:${'$'}{PORT:-48080}\"")
        appendLine("    volumes:")
        appendLine("      - type: bind")
        appendLine("        source: \"${'$'}{APPLICATION_ARTIFACT:?APPLICATION_ARTIFACT must be an absolute executable JAR path}\"")
        appendLine("        target: /app/application.jar")
        appendLine("        read_only: true")
        appendLine("    command: [\"java\", \"-jar\", \"/app/application.jar\"]")
        if (pipeline.frontend != null) {
            append(renderDeploymentWebCompose())
        }
    }
}

private const val KTOR_ENVIRONMENT_VARIABLE = "KTOR_ENV"
private const val PORT_ENVIRONMENT_VARIABLE = "PORT"
