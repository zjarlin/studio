package site.addzero.deployment.compiler

internal fun LsiDeploymentDefinition.renderEnvironment(environment: LsiDeploymentEnvironment): String {
    val normalizedApplicationId = applicationId.replace('-', '_')
    val projectObjectName = "Application${environment.objectSuffix}"
    val deploymentObjectName = "${projectObjectName}Deployment"
    val deploymentTypeId = "Application_${normalizedApplicationId}_${environment.objectSuffix}_Deploy"
    val metadataSchema = "teamcity_${normalizedApplicationId}_${environment.profileName}"
    val scriptDelimiter = "\"\"\""
    val ktsDollar = "\${'$'}"
    val backendRoot = pipeline.backend.url?.let { "ApplicationBackendRepository" } ?: "DslContext.settingsRoot"
    val backendContextPath = pipeline.backend.contextPath.trim().ifEmpty { "." }
    val backendArtifactRoot = backendContextPath.takeUnless { it == "." }?.let { "$it/" }.orEmpty()
    val backendDirectoryCommand = backendContextPath.takeUnless { it == "." }?.let { path ->
        "cd -- ${path.shellSingleQuoted()}"
    }.orEmpty()
    val environmentVariables = environment.requiredEnvironmentVariables.distinct().sorted()
    val runtimeEnvironmentNames = environmentVariables.joinToString(",")
    val runtimeParams = environmentVariables.joinToString("\n                ") { variable ->
        "param(\"env.APPLICATION_RUNTIME_$variable\", \"%env.${environment.parameterPrefix}_$variable%\")"
    }
    val runtimeExports = environmentVariables.joinToString("\n                        ") { variable ->
        "export $variable=\"${ktsDollar}APPLICATION_RUNTIME_$variable\""
    }
    val publicBaseUrlExport = publicBaseUrlEnvironmentVariable?.let { variable ->
        "export $variable=\"${ktsDollar}gateway/$applicationId\""
    }.orEmpty()
    val description = environment.description.kotlinStringEscaped()
    val escapedTestCommand = listOfNotNull(
        backendDirectoryCommand.takeIf(String::isNotBlank),
        testCommand.withTeamCityKotlinCache(),
    )
        .joinToString("\n")
        .kotlinStringEscaped()
    val triggerSource = if (environment.vcsTriggerEnabled) {
        """
            triggers {
                trigger {
                    type = "vcsTrigger"
                    param("branchFilter", "+:<default>")
                    param("triggerRules", "+:**")
                }
            }
        """.trimIndent().replace("\n", "\n            ")
    } else {
        "// 生产环境不配置自动触发器。"
    }
    return """
        object $projectObjectName : Project({
            id("${environment.objectSuffix}")
            name = "${environment.profileName}"
            description = "$description"

            buildType($deploymentObjectName)
        })

        object $deploymentObjectName : BuildType({
            id("$deploymentTypeId")
            name = "Deploy $applicationId"
            description = "测试、打包并部署 ${environment.profileName} 环境，完成服务与统一入口回归。"
            paused = ${environment.pausedByDefault}
            maxRunningBuilds = 1

            params {
                param("env.APPLICATION_ID", "$applicationId")
                param("env.APPLICATION_PROFILE", "${environment.profileName}")
                param("env.KOTLIN_CLI_BOOTSTRAP_CACHE_DIR", "%teamcity.agent.work.dir%/.teamcity-kotlin-bootstrap")
                param("env.KOTLIN_CLI_JAVA_HOME", "%env.JAVA_HOME%")
                param("env.KTOR_ENV", "${environment.profileName}")
                param("env.STUDIO_DB_SCHEMA", "$metadataSchema")
                param("env.APPLICATION_HEALTH_PATH", "/actuator/health")
                param("env.APPLICATION_RUNTIME_ENVIRONMENT_NAMES", "$runtimeEnvironmentNames")
                param("env.APPLICATION_CANDIDATE_CHECK_COMMAND", "%env.${environment.parameterPrefix}_APPLICATION_CANDIDATE_CHECK_COMMAND%")
                param("env.APPLICATION_DEPLOY_COMMAND", "%env.${environment.parameterPrefix}_APPLICATION_DEPLOY_COMMAND%")
                param("env.APPLICATION_UPSTREAM_BASE_URL", "%env.${environment.parameterPrefix}_APPLICATION_UPSTREAM_BASE_URL%")
                param("env.APPLICATION_GATEWAY_CONTROL_BASE_URL", "%env.${environment.parameterPrefix}_APPLICATION_GATEWAY_CONTROL_BASE_URL%")
                param("env.APPLICATION_GATEWAY_PUBLIC_BASE_URL", "%env.${environment.parameterPrefix}_APPLICATION_GATEWAY_PUBLIC_BASE_URL%")
                param("env.APPLICATION_GATEWAY_REGISTRATION_TOKEN", "%env.${environment.parameterPrefix}_APPLICATION_GATEWAY_REGISTRATION_TOKEN%")
                $runtimeParams
            }

            vcs {
                root($backendRoot)
                checkoutMode = CheckoutMode.ON_AGENT
                cleanCheckout = true
                checkoutDir = "application-$applicationId-${environment.profileName}"
            }

            steps {
                step {
                    name = "校验应用依赖闭包"
                    type = "simpleRunner"
                    param("script.content", "${listOfNotNull(backendDirectoryCommand.takeIf(String::isNotBlank), "$TEAMCITY_KOTLIN_COMMAND build -m $applicationId").joinToString("\n").kotlinStringEscaped()}")
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
                step {
                    name = "测试应用"
                    type = "simpleRunner"
                    param("script.content", "$escapedTestCommand")
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
                step {
                    name = "打包可执行 JAR"
                    type = "simpleRunner"
                    param("script.content", $scriptDelimiter
                        set -eu
                        ${backendDirectoryCommand.ifBlank { "# 使用仓库根目录" }}
                        $TEAMCITY_KOTLIN_COMMAND package -m $applicationId -f executable-jar
                        revision="${ktsDollar}(git rev-parse HEAD)"
                        case "${ktsDollar}revision" in
                            "" | *[!A-Za-z0-9._-]*)
                                echo "当前源码的 VCS revision 格式不合法。" >&2
                                exit 2
                                ;;
                        esac
                        printf '%s\n' "${ktsDollar}revision" > \
                            build/tasks/_${applicationId}_executableJarJvm/application-revision.txt
                    $scriptDelimiter.trimIndent())
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
                step {
                    name = "验证候选运行时与空库 Schema"
                    type = "simpleRunner"
                    param("script.content", $scriptDelimiter
                        set -eu
                        artifact="${ktsDollar}(find "${ktsDollar}(pwd)/${backendArtifactRoot}build/tasks/_${applicationId}_executableJarJvm" -type f -name '*-jvm-executable.jar' | head -n 1)"
                        test -n "${ktsDollar}artifact"
                        export APPLICATION_ARTIFACT="${ktsDollar}artifact"
                        $runtimeExports
                        sh -c "${ktsDollar}APPLICATION_CANDIDATE_CHECK_COMMAND"
                    $scriptDelimiter.trimIndent())
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
                step {
                    name = "执行宿主部署钩子"
                    type = "simpleRunner"
                    param("script.content", $scriptDelimiter
                        set -eu
                        artifact="${ktsDollar}(find "${ktsDollar}(pwd)/${backendArtifactRoot}build/tasks/_${applicationId}_executableJarJvm" -type f -name '*-jvm-executable.jar' | head -n 1)"
                        if [ -z "${ktsDollar}artifact" ]; then
                            echo "未找到应用可执行 JAR 制品。" >&2
                            exit 2
                        fi
                        export APPLICATION_ARTIFACT="${ktsDollar}artifact"
                        revision_file="${backendArtifactRoot}build/tasks/_${applicationId}_executableJarJvm/application-revision.txt"
                        if [ ! -f "${ktsDollar}revision_file" ]; then
                            echo "未找到应用制品的 VCS revision 文件。" >&2
                            exit 2
                        fi
                        revision="${ktsDollar}(sed -n '1p' "${ktsDollar}revision_file")"
                        if [ -z "${ktsDollar}revision" ]; then
                            echo "未取得应用制品对应的 VCS revision。" >&2
                            exit 2
                        fi
                        case "${ktsDollar}revision" in
                            *[!A-Za-z0-9._-]*)
                                echo "应用制品的 VCS revision 格式不合法。" >&2
                                exit 2
                                ;;
                        esac
                        export APPLICATION_REVISION="${ktsDollar}revision"
                        printf "##teamcity[setParameter name='env.APPLICATION_REVISION' value='%s']\n" "${ktsDollar}revision"
                        $runtimeExports
                        gateway="${ktsDollar}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                        $publicBaseUrlExport
                        sh -c "${ktsDollar}APPLICATION_DEPLOY_COMMAND"
                    $scriptDelimiter.trimIndent())
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
                step {
                    name = "检查应用内部健康状态"
                    type = "simpleRunner"
                    param("script.content", $scriptDelimiter
                        set -eu
                        upstream="${ktsDollar}{APPLICATION_UPSTREAM_BASE_URL%/}"
                        curl --fail --silent --show-error --retry 30 --retry-delay 2 \
                            "${ktsDollar}upstream${ktsDollar}APPLICATION_HEALTH_PATH"
                    $scriptDelimiter.trimIndent())
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
                step {
                    name = "注册 Studio 网关上游"
                    type = "simpleRunner"
                    param("script.content", $scriptDelimiter
                        set -eu
                        control="${ktsDollar}{APPLICATION_GATEWAY_CONTROL_BASE_URL%/}"
                        upstream="${ktsDollar}{APPLICATION_UPSTREAM_BASE_URL%/}"
                        revision="${ktsDollar}{APPLICATION_REVISION:-}"
                        if [ -z "${ktsDollar}revision" ]; then
                            echo "未取得应用制品对应的 VCS revision。" >&2
                            exit 2
                        fi
                        payload="{\"upstreamBaseUrl\":\"${ktsDollar}upstream\",\"revision\":\"${ktsDollar}revision\"}"
                        curl --fail --silent --show-error \
                            --request PUT \
                            --header "Authorization: Bearer ${ktsDollar}APPLICATION_GATEWAY_REGISTRATION_TOKEN" \
                            --header "Content-Type: application/json" \
                            --data "${ktsDollar}payload" \
                            "${ktsDollar}control/internal/application-gateway/upstreams/$applicationId"
                    $scriptDelimiter.trimIndent())
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
                step {
                    name = "回归统一网关入口"
                    type = "simpleRunner"
                    param("script.content", $scriptDelimiter
                        set -eu
                        gateway="${ktsDollar}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                        curl --fail --silent --show-error --retry 10 --retry-delay 2 \
                            "${ktsDollar}gateway/$applicationId${ktsDollar}APPLICATION_HEALTH_PATH"
                    $scriptDelimiter.trimIndent())
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
                step {
                    name = "输出前端接入地址"
                    type = "simpleRunner"
                    param("script.content", $scriptDelimiter
                        set -eu
                        gateway="${ktsDollar}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                        application_base="${ktsDollar}gateway/$applicationId"
                        api_prefix="${ktsDollar}{APPLICATION_RUNTIME_API_PREFIX:-$apiPrefix}"
                        if [ "${ktsDollar}api_prefix" = "/" ]; then
                            api_base="${ktsDollar}application_base"
                        else
                            api_base="${ktsDollar}application_base${ktsDollar}api_prefix"
                        fi
                        printf '前端接口基地址: %s\n' "${ktsDollar}api_base"
                        printf 'Studio 接口文档入口: %s/lowcode-studio/?mode=api-docs\n' "${ktsDollar}gateway"
                    $scriptDelimiter.trimIndent())
                    param("teamcity.step.mode", "default")
                    param("use.custom.script", "true")
                }
            }

            failureConditions {
                executionTimeoutMin = 30
            }

            $triggerSource

            artifactRules = $scriptDelimiter
                ${backendArtifactRoot}build/tasks/_${applicationId}_executableJarJvm/*-jvm-executable.jar => .
                ${backendArtifactRoot}build/tasks/_${applicationId}_executableJarJvm/application-revision.txt => .
            $scriptDelimiter.trimIndent()

            requirements {
                exists("env.JAVA_HOME")
                exists("env.APPLICATION_CANDIDATE_CHECK_COMMAND")
                exists("env.APPLICATION_DEPLOY_COMMAND")
                exists("env.APPLICATION_UPSTREAM_BASE_URL")
                exists("env.APPLICATION_GATEWAY_CONTROL_BASE_URL")
                exists("env.APPLICATION_GATEWAY_PUBLIC_BASE_URL")
                exists("env.APPLICATION_GATEWAY_REGISTRATION_TOKEN")
            }
        })
    """.trimIndent().lineSequence().joinToString("\n", transform = String::trimEnd)
}

private const val TEAMCITY_KOTLIN_COMMAND =
    "./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache"

private fun String.withTeamCityKotlinCache(): String =
    replaceFirst("./kotlin ", "$TEAMCITY_KOTLIN_COMMAND ")
