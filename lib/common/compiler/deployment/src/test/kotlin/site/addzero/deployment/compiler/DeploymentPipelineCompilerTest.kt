package site.addzero.deployment.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class DeploymentPipelineCompilerTest {
    @Test
    fun `前端流水线生成可配置的代理和静态服务`() {
        val definition = deploymentDefinition().copy(
            apiPrefix = "/api",
            pipeline = LsiDeploymentPipeline(frontend = LsiFrontendPipeline()),
        )
        val files = DeploymentPipelineCompiler.compile(definition)
        val compose = files.single { it.filePath == "docker-compose.yml" }.content
        val nginx = files.single { it.filePath == "nginx.conf" }.content
        assertTrue(compose.contains("  web:"))
        assertTrue(compose.contains("APPLICATION_FRONTEND_ARTIFACT"))
        assertTrue(compose.contains("NGINX_ENVSUBST_FILTER"))
        assertTrue(nginx.contains("location /api/"))
        assertTrue(nginx.contains("try_files ${'$'}uri ${'$'}uri/ /index.html;"))
        assertTrue(nginx.contains("proxy_set_header Host ${'$'}host;"))
        val rootFiles = DeploymentPipelineCompiler.compile(definition.copy(apiPrefix = "/"))
        assertTrue(rootFiles.single { it.filePath == "nginx.conf" }.content.contains("location /backend/"))
    }

    @Test
    fun `宿主可独立指定网关应用标识并覆盖环境参数`() {
        val base = deploymentDefinition()
        val definition = base.copy(
            gatewayApplicationId = "legacy",
            environments = base.environments.map { it.copy(parameters = mapOf("env.APPLICATION_HEALTH_PATH" to "/health", "env.EXAMPLE_VALUE" to "a\"b")) },
        )
        val settings = DeploymentPipelineCompiler.compile(definition).single { it.filePath == "settings.kts" }.content
        assertTrue(settings.contains("./studio/kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache build -m example-app"))


        assertTrue(settings.contains("gateway_application=\"legacy\""))
        assertTrue(settings.contains("gateway/legacy"))
        assertFalse(settings.contains("gateway/example-app"))
        // 宿主覆盖生效：APPLICATION_HEALTH_PATH 被覆盖为 /health（默认 /actuator/health 被同名键取代，不重复）。
        assertTrue(settings.contains("param(\"env.APPLICATION_HEALTH_PATH\", \"/health\")"))
        assertTrue(settings.contains("param(\"env.EXAMPLE_VALUE\", \"a\\\"b\")"))
        assertTrue(DeploymentPipelineCompiler.validate(definition.copy(gatewayApplicationId = "../invalid")).any { it.contains("网关应用标识") })
        assertTrue(DeploymentPipelineCompiler.validate(base.copy(environments = base.environments.map { it.copy(parameters = mapOf("invalid\"name" to "value")) })).any { it.contains("参数名") })
    }

    @Test
    fun `每个环境生成一个完整部署任务`() {
        val definition = deploymentDefinition()

        val first = DeploymentPipelineCompiler.compile(definition)
        val second = DeploymentPipelineCompiler.compile(definition)

        assertEquals(first, second)
        assertEquals(listOf("docker-compose.yml", "pom.xml", "settings.kts"), first.map(GeneratedDeploymentFile::filePath))
        val compose = first.single { file -> file.filePath == "docker-compose.yml" }.content
        assertTrue(compose.contains("image: eclipse-temurin:21-jre"))
        assertTrue(compose.contains("source: \"${'$'}{APPLICATION_ARTIFACT:?APPLICATION_ARTIFACT must be an absolute executable JAR path}\""))
        assertTrue(compose.contains("target: /app/application.jar"))
        assertTrue(compose.contains("read_only: true"))
        assertTrue(compose.contains("- DB_JDBC_URL"))
        assertTrue(compose.contains("- JWT_SECRET"))
        assertTrue(compose.contains("- PORT"))
        assertTrue(compose.contains("- \"${'$'}{APPLICATION_BIND_ADDRESS:-127.0.0.1}:${'$'}{PORT:-48080}:${'$'}{PORT:-48080}\""))
        assertFalse(compose.contains("COPY "))
        val settings = first.single { file -> file.filePath == "settings.kts" }.content
        val ktsDollar = "\${'$'}"
        assertTrue(settings.startsWith("import jetbrains.buildServer.configs.kotlin.*\n"))
        assertTrue(settings.contains("\n    subProject(ApplicationDevelopment)\n"))
        assertTrue(settings.contains("\n    subProject(ApplicationProduction)\n"))
        assertTrue(settings.contains("\nobject ApplicationDevelopment : Project({\n"))
        assertTrue(settings.contains("\n    triggers {\n"))
        assertTrue(
            settings.contains(
                "\n        param(\"env.APPLICATION_RUNTIME_DB_JDBC_URL\", \"%env.PROD_DB_JDBC_URL%\")\n",
            ),
        )
        assertTrue(settings.contains("buildType(ApplicationDevelopmentDeployment)"))
        assertTrue(settings.contains("buildType(ApplicationProductionDeployment)"))
        assertEquals(2, settings.lineSequence().count { line -> line.contains(": BuildType({") })
        assertTrue(settings.contains("id(\"Application_example_app_Development_Deploy\")"))
        assertTrue(settings.contains("id(\"Application_example_app_Production_Deploy\")"))
        assertFalse(settings.contains("_Build\""))
        assertFalse(settings.contains("name = \"Build example-app\""))
        assertFalse(settings.contains("dependencies {"))
        assertFalse(settings.contains("lastSuccessful()"))
        assertEquals(1, settings.lineSequence().count { line -> line.trim() == "paused = false" })
        assertEquals(1, settings.lineSequence().count { line -> line.trim() == "paused = true" })
        assertEquals(1, settings.lineSequence().count { line -> line.contains("type = \"vcsTrigger\"") })
        assertEquals(1, settings.lineSequence().count { line -> line.contains("APPLICATION_PROFILE\", \"dev") })
        assertEquals(1, settings.lineSequence().count { line -> line.contains("APPLICATION_PROFILE\", \"prod") })
        assertEquals(
            2,
            settings.lineSequence().count { line ->
                line.contains("KOTLIN_CLI_BOOTSTRAP_CACHE_DIR\", \"%teamcity.agent.work.dir%/.teamcity-kotlin-bootstrap")
            },
        )
        assertFalse(settings.contains("param(\"env.KOTLIN_CLI_JAVA_HOME\""))
        assertTrue(settings.contains("./studio/kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache build -m example-app"))
        assertTrue(settings.contains("./studio/kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache test -m example-app --format=teamcity"))
        assertTrue(settings.contains("./studio/kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache package -m example-app -f executable-jar"))
        assertTrue(settings.contains("name = \"验证候选运行时与空库 Schema\""))
        assertTrue(settings.contains("APPLICATION_CANDIDATE_CHECK_COMMAND"))
        assertFalse(settings.contains("APPLICATION_SCHEMA_CHECK_COMMAND"))
        assertTrue(
            settings.contains(
                "param(\"env.APPLICATION_RUNTIME_ENVIRONMENT_NAMES\", \"DB_JDBC_URL,JWT_SECRET\")",
            ),
        )
        assertTrue(settings.contains("name = \"执行宿主部署钩子\""))
        assertTrue(settings.contains("name = \"检查应用内部健康状态\""))
        assertTrue(settings.contains("name = \"注册 Studio 网关上游\""))
        assertTrue(settings.contains("name = \"回归统一网关入口\""))
        assertTrue(settings.contains("name = \"输出前端接入地址\""))
        val dependencyClosureStepIndex = settings.indexOf("name = \"校验应用依赖闭包\"")
        val testStepIndex = settings.indexOf("name = \"测试应用\"")
        val packageStepIndex = settings.indexOf("name = \"打包可执行 JAR\"")
        val candidateStepIndex = settings.indexOf("name = \"验证候选运行时与空库 Schema\"")
        val deployStepIndex = settings.indexOf("name = \"执行宿主部署钩子\"")
        assertTrue(dependencyClosureStepIndex < testStepIndex)
        assertTrue(testStepIndex < packageStepIndex)
        assertTrue(packageStepIndex < candidateStepIndex)
        assertTrue(candidateStepIndex < deployStepIndex)
        assertTrue(deployStepIndex < settings.indexOf("name = \"输出前端接入地址\""))
        assertEquals(
            2,
            settings.lineSequence().count { line -> line.trim() == "executionTimeoutMin = 90" },
        )
        assertTrue(
            settings.contains(
                "revision_file=\"build/tasks/_example-app_executableJarJvm/application-revision.txt\"",
            ),
        )
        assertFalse(settings.contains("revision_file=\"application/application-revision.txt\""))
        assertTrue(settings.contains("export DB_JDBC_URL=\"${ktsDollar}APPLICATION_RUNTIME_DB_JDBC_URL\""))
        assertTrue(settings.contains("export PUBLIC_BASE_URL=\"${ktsDollar}gateway/example-app\""))
        assertTrue(settings.contains("printf '前端接口基地址: %s\\n'"))
        assertTrue(
            settings.contains(
                "printf 'OpenAPI 文档入口: %s/v3/api-docs\\n'",
            ),
        )
    }

    @Test
    fun `转义展示名称并校验部署元数据`() {
        val base = deploymentDefinition()
        val escaped = base.copy(
            displayName = "示例 \"${'$'}name\"\n应用\u0000",
            testCommand = "run \"${'$'}test\"",
            environments = base.environments.map { environment ->
                environment.copy(description = "环境 \"${'$'}name\"")
            },
        )

        val settings = DeploymentPipelineCompiler.compile(escaped)
            .single { file -> file.filePath == "settings.kts" }
            .content

        assertTrue(settings.contains("部署 示例 \\\"\\\$name\\\"\\n应用\\u0000（example-app）应用的开发与生产环境。"))
        assertTrue(settings.contains("description = \"环境 \\\"\\\$name\\\"\""))
        assertTrue(settings.contains("param(\"script.content\", \"run \\\"\\\$test\\\"\")"))
        val invalid = escaped.copy(
            applicationId = "../invalid",
            environments = escaped.environments + escaped.environments.first(),
        )
        val errors = DeploymentPipelineCompiler.validate(invalid)
        assertTrue(errors.any { error -> error.contains("应用标识") })
        assertTrue(errors.any { error -> error.contains("部署环境对象标识重复") })
    }

    @Test
    fun `前端仓库生成独立构建任务`() {
        val definition = deploymentDefinition().copy(
            pipeline = LsiDeploymentPipeline(
                backend = LsiRepositoryContext(
                    url = "https://git.example.test/backend.git",
                    branch = "release",
                    contextPath = "server",
                ),
                frontend = LsiFrontendPipeline(
                    repository = LsiRepositoryContext(
                        url = "https://git.example.test/frontend.git",
                        branch = "main",
                        contextPath = "web",
                    ),
                    installCommand = "pnpm install --frozen-lockfile",
                    testCommand = "pnpm test",
                    buildCommand = "pnpm build",
                    artifactDirectory = "build",
                ),
            ),
        )

        val settings = DeploymentPipelineCompiler.compile(definition)
            .single { file -> file.filePath == "settings.kts" }
            .content

        assertTrue(settings.contains("object ApplicationBackendRepository : VcsRoot"))
        assertTrue(settings.contains("object ApplicationFrontendRepository : VcsRoot"))
        assertTrue(settings.indexOf("import jetbrains.buildServer.configs.kotlin.*") < settings.indexOf("object ApplicationBackendRepository : VcsRoot"))
        assertTrue(settings.contains("param(\"url\", \"https://git.example.test/frontend.git\")"))
        assertTrue(settings.contains("param(\"submoduleCheckout\", \"CHECKOUT\")"))
        assertEquals(2, settings.lineSequence().count { line -> line.contains("param(\"authMethod\", \"PASSWORD\")") })
        assertTrue(settings.contains("param(\"username\", \"%vcs.backend.username%\")"))
        assertTrue(settings.contains("param(\"secure:password\", \"%vcs.backend.password%\")"))
        assertTrue(settings.contains("param(\"username\", \"%vcs.frontend.username%\")"))
        assertTrue(settings.contains("param(\"secure:password\", \"%vcs.frontend.password%\")"))
        assertFalse(settings.contains("param(\"authMethod\", \"ANONYMOUS\")"))
        assertTrue(settings.contains("root(ApplicationBackendRepository)"))
        assertTrue(settings.contains("root(ApplicationFrontendRepository)"))
        assertTrue(settings.contains("id(\"Application_example_app_Frontend_Build\")"))
        assertTrue(settings.contains("name = \"安装前端依赖\""))
        assertTrue(settings.contains("name = \"测试前端\""))
        assertTrue(settings.contains("name = \"构建前端\""))
        assertTrue(settings.contains("cd -- 'web'\\npnpm build"))
        assertTrue(settings.contains("artifactRules = \"web/build/**/* => frontend\""))
        assertTrue(settings.contains("param(\"script.content\", \"cd -- 'server'\\n../studio/kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache build -m example-app\")"))
        assertTrue(settings.contains("cd -- 'server'\\n../studio/kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache test -m example-app --format=teamcity"))
    }

    @Test
    fun `前端最小配置使用编译器约定`() {
        val definition = deploymentDefinition().copy(
            pipeline = LsiDeploymentPipeline(
                frontend = LsiFrontendPipeline(
                    repository = LsiRepositoryContext(url = "https://git.example.test/frontend.git"),
                ),
            ),
        )

        val settings = DeploymentPipelineCompiler.compile(definition)
            .single { file -> file.filePath == "settings.kts" }
            .content

        assertTrue(settings.contains("param(\"branch\", \"refs/heads/main\")"))
        assertTrue(settings.contains("param(\"script.content\", \"pnpm install --frozen-lockfile\")"))
        assertTrue(settings.contains("param(\"script.content\", \"pnpm test\")"))
        assertTrue(settings.contains("param(\"script.content\", \"pnpm build\")"))
        assertTrue(settings.contains("artifactRules = \"dist/**/* => frontend\""))
        assertTrue(settings.contains("name = \"测试前端\""))
    }

    @Test
    fun `拒绝越过仓库的流水线上下文目录`() {
        val definition = deploymentDefinition().copy(
            pipeline = LsiDeploymentPipeline(
                backend = LsiRepositoryContext(contextPath = "../outside"),
                frontend = LsiFrontendPipeline(
                    repository = LsiRepositoryContext(contextPath = "/absolute"),
                ),
            ),
        )

        val errors = DeploymentPipelineCompiler.validate(definition)

        assertEquals(2, errors.count { error -> error.contains("仓库内相对目录") })
    }

    private fun deploymentDefinition() = LsiDeploymentDefinition(
        applicationId = "example-app",
        displayName = "示例应用",
        testCommand = "./kotlin test -m example-app --format=teamcity",
        apiPrefix = "/admin-api",
        publicBaseUrlEnvironmentVariable = "PUBLIC_BASE_URL",
        environments = listOf(
            LsiDeploymentEnvironment(
                objectSuffix = "Development",
                profileName = "dev",
                parameterPrefix = "DEV",
                description = "开发环境",
                pausedByDefault = false,
                vcsTriggerEnabled = true,
                requiredEnvironmentVariables = listOf("JWT_SECRET"),
            ),
            LsiDeploymentEnvironment(
                objectSuffix = "Production",
                profileName = "prod",
                parameterPrefix = "PROD",
                description = "生产环境",
                pausedByDefault = true,
                vcsTriggerEnabled = false,
                requiredEnvironmentVariables = listOf("JWT_SECRET", "DB_JDBC_URL"),
            ),
        ),
    )
}
