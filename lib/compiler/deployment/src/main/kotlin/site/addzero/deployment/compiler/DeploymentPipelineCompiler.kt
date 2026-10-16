package site.addzero.deployment.compiler

/** 生成可提交的 TeamCity Kotlin DSL 和宿主 Docker Compose 配置。 */
object DeploymentPipelineCompiler {
    fun validatePipeline(pipeline: LsiDeploymentPipeline): List<String> = buildList {
        validateRepository(pipeline.backend, "后端仓库", this)
        pipeline.frontend?.let { frontend ->
            validateRepository(frontend.repository, "前端仓库", this)
            if (frontend.installCommand.isBlank()) add("前端依赖安装命令不能为空")
            if (frontend.testCommand.isBlank()) add("前端测试命令不能为空")
            if (frontend.buildCommand.isBlank()) add("前端构建命令不能为空")
            validateRelativePath(frontend.artifactDirectory, "前端制品目录", this)
        }
    }

    fun validate(definition: LsiDeploymentDefinition): List<String> = buildList {
        if (!definition.applicationId.matches(APPLICATION_ID_PATTERN)) {
            add("应用标识不能安全用于流水线标识: ${definition.applicationId}")
        }
        if (!definition.gatewayApplicationId.matches(APPLICATION_ID_PATTERN)) {
            add("网关应用标识不合法: ${definition.gatewayApplicationId}")
        }
        if (definition.displayName.isBlank()) {
            add("应用名称不能为空")
        }
        if (definition.testCommand.isBlank()) {
            add("测试命令不能为空")
        }
        if (definition.apiPrefix != "/" && !definition.apiPrefix.matches(API_PREFIX_PATTERN)) {
            add("API 前缀不合法: ${definition.apiPrefix}")
        }
        if (definition.environments.isEmpty()) {
            add("至少需要一个部署环境")
        }
        addAll(validatePipeline(definition.pipeline))
        definition.publicBaseUrlEnvironmentVariable?.let { variable ->
            if (!variable.matches(ENVIRONMENT_NAME_PATTERN)) {
                add("公开地址环境变量名不合法: $variable")
            }
        }
        definition.runtimeEnvironmentVariables.forEach { variable ->
            if (!variable.matches(ENVIRONMENT_NAME_PATTERN)) {
                add("运行时环境变量名不合法: $variable")
            }
        }
        duplicateValues(definition.environments.map(LsiDeploymentEnvironment::objectSuffix)).forEach { suffix ->
            add("部署环境对象标识重复: $suffix")
        }
        duplicateValues(definition.environments.map(LsiDeploymentEnvironment::profileName)).forEach { profile ->
            add("部署环境配置名重复: $profile")
        }
        definition.environments.forEach { environment ->
            validateEnvironment(environment, this)
            environment.parameters.keys.filterNot { it.matches(Regex("env\\.[A-Z_][A-Z0-9_]*")) }
                .forEach { add("宿主环境参数名不合法: $it") }
        }
    }

    fun compile(definition: LsiDeploymentDefinition): List<GeneratedDeploymentFile> {
        val errors = validate(definition)
        require(errors.isEmpty()) { errors.joinToString("；") }

        return buildList {
            add(GeneratedDeploymentFile("docker-compose.yml", definition.renderDockerCompose()))
            add(GeneratedDeploymentFile("pom.xml", renderDslPom(definition.applicationId)))
            add(GeneratedDeploymentFile("settings.kts", renderDslSettings(definition)))
            if (definition.pipeline.frontend != null) {
                add(GeneratedDeploymentFile("nginx.conf", renderDeploymentNginx(definition.apiPrefix)))
            }
        }
    }

    private fun renderDslSettings(definition: LsiDeploymentDefinition): String {
        val displayName = definition.displayName.kotlinStringEscaped()
        val repositorySources = buildList {
            definition.pipeline.backend.url?.let {
                add(definition.pipeline.backend.renderVcsRoot("ApplicationBackendRepository", "后端", "vcs.backend"))
            }
            definition.pipeline.frontend?.repository?.url?.let {
                add(definition.pipeline.frontend.repository.renderVcsRoot("ApplicationFrontendRepository", "前端", "vcs.frontend"))
            }
        }
        val repositoryReferences = buildList {
            definition.pipeline.backend.url?.let { add("vcsRoot(ApplicationBackendRepository)") }
            definition.pipeline.frontend?.repository?.url?.let { add("vcsRoot(ApplicationFrontendRepository)") }
        }.joinToString("\n                ")
        val environmentsSource = definition.environments
            .sortedBy(LsiDeploymentEnvironment::objectSuffix)
            .joinToString("\n\n") { environment -> definition.renderEnvironment(environment) }
        val frontendSource = definition.pipeline.frontend?.let { frontend ->
            definition.renderFrontend(frontend)
        }
        val projectReferences = definition.environments
            .sortedBy(LsiDeploymentEnvironment::objectSuffix)
            .joinToString("\n                ") { environment ->
                "subProject(Application${environment.objectSuffix})"
            }
        val allProjectReferences = listOf(projectReferences, frontendSource?.let { "subProject(ApplicationFrontend)" })
            .filterNotNull()
            .filter(String::isNotBlank)
            .joinToString("\n                ")
        val projectSource = """
            project {
                description = "部署 $displayName（${definition.applicationId}）应用的开发与生产环境。"

                $repositoryReferences

                $allProjectReferences
            }
        """.trimIndent()
        val header = """
            import jetbrains.buildServer.configs.kotlin.*

            version = "$DSL_VERSION"
        """.trimIndent()
        return (listOf(header) + repositorySources + listOf(projectSource, environmentsSource, frontendSource))
            .filterNotNull()
            .filter(String::isNotBlank)
            .joinToString("\n\n").lineSequence().joinToString("\n", transform = String::trimEnd) + "\n"
    }

    private fun renderDslPom(applicationId: String): String = """
        <?xml version="1.0" encoding="UTF-8"?>
        <project xmlns="http://maven.apache.org/POM/4.0.0"
                 xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
                 xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
            <modelVersion>4.0.0</modelVersion>

            <groupId>site.addzero.application</groupId>
            <artifactId>teamcity-$applicationId</artifactId>
            <version>1.0-SNAPSHOT</version>

            <repositories>
                <repository>
                    <id>teamcity-server</id>
                    <url>https://download.jetbrains.com/teamcity-repository</url>
                    <snapshots>
                        <enabled>true</enabled>
                    </snapshots>
                </repository>
            </repositories>

            <pluginRepositories>
                <pluginRepository>
                    <id>teamcity-server</id>
                    <url>https://download.jetbrains.com/teamcity-repository</url>
                    <snapshots>
                        <enabled>true</enabled>
                    </snapshots>
                </pluginRepository>
            </pluginRepositories>

            <dependencies>
                <dependency>
                    <groupId>org.jetbrains.teamcity</groupId>
                    <artifactId>configs-dsl-kotlin-latest</artifactId>
                    <version>$DSL_VERSION</version>
                </dependency>
            </dependencies>

            <build>
                <plugins>
                    <plugin>
                        <groupId>org.jetbrains.teamcity</groupId>
                        <artifactId>teamcity-configs-maven-plugin</artifactId>
                        <version>$DSL_VERSION</version>
                        <configuration>
                            <format>kotlin</format>
                            <dstDir>target/generated-configs</dstDir>
                        </configuration>
                    </plugin>
                </plugins>
            </build>
        </project>
    """.trimIndent() + "\n"

    private fun validateEnvironment(
        environment: LsiDeploymentEnvironment,
        errors: MutableList<String>,
    ) {
        if (!environment.objectSuffix.matches(OBJECT_SUFFIX_PATTERN)) {
            errors += "部署环境对象标识不合法: ${environment.objectSuffix}"
        }
        if (!environment.profileName.matches(PROFILE_NAME_PATTERN)) {
            errors += "部署环境配置名不合法: ${environment.profileName}"
        }
        if (!environment.parameterPrefix.matches(ENVIRONMENT_NAME_PATTERN)) {
            errors += "部署环境参数前缀不合法: ${environment.parameterPrefix}"
        }
        if (environment.description.isBlank()) {
            errors += "部署环境说明不能为空: ${environment.profileName}"
        }
        environment.requiredEnvironmentVariables.forEach { variable ->
            if (!variable.matches(ENVIRONMENT_NAME_PATTERN)) {
                errors += "运行时环境变量名不合法: $variable"
            }
        }
    }

    private fun validateRepository(
        repository: LsiRepositoryContext,
        label: String,
        errors: MutableList<String>,
    ) {
        if (repository.url?.isBlank() == true) errors += "${label}地址不能为空"
        if (repository.branch.isBlank()) errors += "${label}分支不能为空"
        validateRelativePath(repository.contextPath, "${label}上下文目录", errors)
    }

    private fun validateRelativePath(
        path: String,
        label: String,
        errors: MutableList<String>,
    ) {
        val normalized = path.trim()
        if (normalized.isEmpty() || normalized == ".") return
        val candidate = runCatching { java.nio.file.Path.of(normalized).normalize() }.getOrNull()
        if (
            candidate == null || candidate.isAbsolute || candidate.startsWith("..") ||
            normalized.startsWith('/') || normalized.startsWith('\\') || WINDOWS_ABSOLUTE_PATH.matches(normalized)
        ) {
            errors += "${label}必须是仓库内相对目录: $path"
        }
    }

    private fun duplicateValues(values: List<String>): Set<String> =
        values.groupingBy { value -> value }.eachCount().filterValues { count -> count > 1 }.keys

    private const val DSL_VERSION = "2025.11"
    private val APPLICATION_ID_PATTERN = Regex("[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?")
    private val OBJECT_SUFFIX_PATTERN = Regex("[A-Z][A-Za-z0-9]*")
    private val PROFILE_NAME_PATTERN = Regex("[a-z][a-z0-9-]*")
    private val WINDOWS_ABSOLUTE_PATH = Regex("[A-Za-z]:[/\\\\].*")
    private val ENVIRONMENT_NAME_PATTERN = Regex("[A-Z][A-Z0-9_]*")
    private val API_PREFIX_PATTERN = Regex("^/[A-Za-z0-9._~-]+(?:/[A-Za-z0-9._~-]+)*$")
}

internal fun String.kotlinStringEscaped(): String = buildString {
    this@kotlinStringEscaped.forEach { character ->
        when (character) {
            '\\' -> append("\\\\")
            '"' -> append("\\\"")
            '$' -> append("\\$")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            else -> {
                val code = character.code
                if (code < 0x20 || code == 0x7f || code == 0x2028 || code == 0x2029) {
                    append("\\u")
                    append(code.toString(16).padStart(4, '0'))
                } else {
                    append(character)
                }
            }
        }
    }
}
