package site.addzero.deployment.compiler

/** 生成 Git VCS 根；用户名和密码由 TeamCity 项目参数提供，不进入版本库。 */
internal fun LsiRepositoryContext.renderVcsRoot(
    objectName: String,
    label: String,
    credentialParameterPrefix: String,
): String {
    val repositoryUrl = requireNotNull(url)
    val branch = branch.removePrefix("refs/heads/")
    return """
        object $objectName : VcsRoot({
            id("$objectName")
            name = "${label}仓库"
            type = "jetbrains.git"
            param("url", "${repositoryUrl.kotlinStringEscaped()}")
            param("branch", "refs/heads/${branch.kotlinStringEscaped()}")
            param("branchSpec", "+:refs/heads/*")
            param("submoduleCheckout", "CHECKOUT")
            param("authMethod", "PASSWORD")
            param("username", "%$credentialParameterPrefix.username%")
            param("secure:password", "%$credentialParameterPrefix.password%")
        })
    """.trimIndent()
}

/** 生成前端独立构建项目。 */
internal fun LsiDeploymentDefinition.renderFrontend(frontend: LsiFrontendPipeline): String {
    val normalizedApplicationId = applicationId.replace('-', '_')
    val repositoryRoot = frontend.repository.url?.let { "ApplicationFrontendRepository" } ?: "DslContext.settingsRoot"
    val contextPath = frontend.repository.contextPath.normalizedRelativePath()
    val artifactPath = joinRelativePath(contextPath, frontend.artifactDirectory.normalizedRelativePath())
    val buildObjectName = "ApplicationFrontendBuild"
    val checkoutDirectory = "frontend-$applicationId"
    val installStep = frontend.installCommand.renderFrontendStep(
        name = "安装前端依赖",
        contextPath = contextPath,
    )
    val testStep = frontend.testCommand.renderFrontendStep(
        name = "测试前端",
        contextPath = contextPath,
    )
    val buildStep = frontend.buildCommand.renderFrontendStep(
        name = "构建前端",
        contextPath = contextPath,
    )
    return """
        object ApplicationFrontend : Project({
            id("Frontend")
            name = "frontend"
            description = "构建 $applicationId 的前端仓库。"

            buildType($buildObjectName)
        })

        object $buildObjectName : BuildType({
            id("Application_${normalizedApplicationId}_Frontend_Build")
            name = "Build $applicationId frontend"
            description = "安装依赖、测试并构建前端制品。"
            paused = false
            maxRunningBuilds = 1

            params {
                param("env.APPLICATION_ID", "$applicationId")
            }

            vcs {
                root($repositoryRoot)
                checkoutMode = CheckoutMode.ON_AGENT
                cleanCheckout = true
                checkoutDir = "$checkoutDirectory"
            }

            steps {
                $installStep
                $testStep
                $buildStep
            }

            failureConditions {
                executionTimeoutMin = 30
            }

            triggers {
                trigger {
                    type = "vcsTrigger"
                    param("branchFilter", "+:<default>")
                    param("triggerRules", "+:**")
                }
            }

            artifactRules = "$artifactPath/**/* => frontend"
        })
    """.trimIndent().lineSequence().joinToString("\n", transform = String::trimEnd)
}

private fun String.renderFrontendStep(
    name: String,
    contextPath: String,
): String {
    val script = listOfNotNull(contextPath.shellChangeDirectory(), this)
        .joinToString("\n")
        .kotlinStringEscaped()
    return """
        step {
            name = "$name"
            type = "simpleRunner"
            param("script.content", "$script")
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
    """.trimIndent().prependIndent("                ")
}

private fun String.normalizedRelativePath(): String = trim().ifEmpty { "." }

private fun joinRelativePath(base: String, child: String): String = when {
    base == "." -> child
    child == "." -> base
    else -> "$base/$child"
}

private fun String.shellChangeDirectory(): String? = takeUnless { it == "." }?.let { path ->
    "cd -- ${path.shellSingleQuoted()}"
}

internal fun String.shellSingleQuoted(): String = "'${replace("'", "'\\''")}'"
