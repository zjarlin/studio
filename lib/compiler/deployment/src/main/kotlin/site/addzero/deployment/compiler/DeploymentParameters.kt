package site.addzero.deployment.compiler

internal fun LsiDeploymentDefinition.renderParameters(environment: LsiDeploymentEnvironment): String {
    val variables = environment.requiredEnvironmentVariables.distinct().sorted()
    val parameters = linkedMapOf(
        "env.APPLICATION_ID" to applicationId,
        "env.APPLICATION_PROFILE" to environment.profileName,
        "env.KTOR_ENV" to environment.profileName,
        "env.STUDIO_DB_SCHEMA" to "teamcity_${applicationId.replace('-', '_')}_${environment.profileName}",
        "env.APPLICATION_HEALTH_PATH" to "/actuator/health",
        "env.APPLICATION_RUNTIME_ENVIRONMENT_NAMES" to variables.joinToString(","),
    )
    listOf(
        "APPLICATION_CANDIDATE_CHECK_COMMAND", "APPLICATION_DEPLOY_COMMAND", "APPLICATION_UPSTREAM_BASE_URL",
        "APPLICATION_GATEWAY_CONTROL_BASE_URL", "APPLICATION_GATEWAY_PUBLIC_BASE_URL", "APPLICATION_GATEWAY_REGISTRATION_TOKEN",
    ).forEach { name -> parameters["env.$name"] = "%env.${environment.parameterPrefix}_$name%" }
    variables.forEach { name -> parameters["env.APPLICATION_RUNTIME_$name"] = "%env.${environment.parameterPrefix}_$name%" }
    parameters.putAll(environment.parameters.toSortedMap())
    return parameters.entries.joinToString("\n                ") { (name, value) ->
        "param(\"$name\", \"${value.kotlinStringEscaped()}\")"
    }
}
