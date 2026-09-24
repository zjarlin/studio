import jetbrains.buildServer.configs.kotlin.*

version = "2025.11"

project {
    description = "部署 物联网（iot-app）应用的开发与生产环境。"



    subProject(ApplicationDevelopment)
    subProject(ApplicationProduction)
}

object ApplicationDevelopment : Project({
    id("Development")
    name = "dev"
    description = "开发环境默认启用并跟随主分支部署。"

    buildType(ApplicationDevelopmentDeployment)
})

object ApplicationDevelopmentDeployment : BuildType({
    id("Application_iot_app_Development_Deploy")
    name = "Deploy iot-app"
    description = "测试、打包并部署 dev 环境，完成服务与统一入口回归。"
    paused = false
    maxRunningBuilds = 1

    params {
        param("env.APPLICATION_ID", "iot-app")
        param("env.APPLICATION_PROFILE", "dev")
        param("env.KOTLIN_CLI_BOOTSTRAP_CACHE_DIR", "%teamcity.agent.work.dir%/.teamcity-kotlin-bootstrap")
        param("env.KTOR_ENV", "dev")
        param("env.STUDIO_DB_SCHEMA", "teamcity_iot_app_dev")
        param("env.APPLICATION_HEALTH_PATH", "/actuator/health")
        param("env.APPLICATION_RUNTIME_ENVIRONMENT_NAMES", "")
        param("env.APPLICATION_CANDIDATE_CHECK_COMMAND", "%env.DEV_APPLICATION_CANDIDATE_CHECK_COMMAND%")
        param("env.APPLICATION_DEPLOY_COMMAND", "/opt/okm-iot/shared/candidates/consolidation-20260922/deploy.sh")
        param("env.APPLICATION_UPSTREAM_BASE_URL", "http://127.0.0.1:48091")
        param("env.APPLICATION_GATEWAY_CONTROL_BASE_URL", "http://127.0.0.1:48080")
        param("env.APPLICATION_GATEWAY_PUBLIC_BASE_URL", "https://okm-iot.addzero.site")
        param("env.APPLICATION_GATEWAY_REGISTRATION_TOKEN", "%env.DEV_APPLICATION_GATEWAY_REGISTRATION_TOKEN%")

    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        cleanCheckout = true
        checkoutDir = "application-iot-app-dev"
    }

    steps {
        step {
            name = "校验应用依赖闭包"
            type = "simpleRunner"
            param("script.content", "./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache build -m iot-app")
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "测试应用"
            type = "simpleRunner"
            param("script.content", "./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache test -m iot-app -m agent -m area -m biz-project -m file -m foundation -m full-stack-report -m impl-application-ktor -m impl-banner-ktor -m impl-business-controller-ktor -m impl-cache-ktor -m impl-captcha-ktor -m impl-database-ktor -m impl-iot-modbus -m impl-iot-s7 -m impl-iot-sixin -m impl-iot-xunrao -m impl-logging-ktor -m impl-object-storage-postgresql -m impl-openapi-ktor -m impl-scheduling-ktor -m impl-security-ktor -m impl-studio-ktor -m impl-web-ktor -m iot -m logger -m mail -m message -m oauth2 -m platform-core -m sms -m tenant -m translation -m user --format=teamcity")
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "打包可执行 JAR"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                # 使用仓库根目录
                ./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache package -m iot-app -f executable-jar
                revision="${'$'}(git rev-parse HEAD)"
                case "${'$'}revision" in
                    "" | *[!A-Za-z0-9._-]*)
                        echo "当前源码的 VCS revision 格式不合法。" >&2
                        exit 2
                        ;;
                esac
                printf '%s\n' "${'$'}revision" > \
                    build/tasks/_iot-app_executableJarJvm/application-revision.txt
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "构建前端管理壳"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                cd apps/iot-app/ui
                corepack pnpm install --frozen-lockfile --ignore-workspace --config.node-linker=hoisted
                corepack pnpm build
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "验证候选运行时与空库 Schema"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                artifact="${'$'}(find "${'$'}(pwd)/build/tasks/_iot-app_executableJarJvm" -type f -name '*-jvm-executable.jar' | head -n 1)"
                test -n "${'$'}artifact"
                export APPLICATION_ARTIFACT="${'$'}artifact"

                sh -c "${'$'}APPLICATION_CANDIDATE_CHECK_COMMAND"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "执行宿主部署钩子"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                artifact="${'$'}(find "${'$'}(pwd)/build/tasks/_iot-app_executableJarJvm" -type f -name '*-jvm-executable.jar' | head -n 1)"
                if [ -z "${'$'}artifact" ]; then
                    echo "未找到应用可执行 JAR 制品。" >&2
                    exit 2
                fi
                export APPLICATION_ARTIFACT="${'$'}artifact"
                revision_file="build/tasks/_iot-app_executableJarJvm/application-revision.txt"
                if [ ! -f "${'$'}revision_file" ]; then
                    echo "未找到应用制品的 VCS revision 文件。" >&2
                    exit 2
                fi
                revision="${'$'}(sed -n '1p' "${'$'}revision_file")"
                if [ -z "${'$'}revision" ]; then
                    echo "未取得应用制品对应的 VCS revision。" >&2
                    exit 2
                fi
                case "${'$'}revision" in
                    *[!A-Za-z0-9._-]*)
                        echo "应用制品的 VCS revision 格式不合法。" >&2
                        exit 2
                        ;;
                esac
                export APPLICATION_REVISION="${'$'}revision"
                printf "##teamcity[setParameter name='env.APPLICATION_REVISION' value='%s']\n" "${'$'}revision"
                export APPLICATION_FRONTEND_ARTIFACT="${'$'}(pwd)/apps/iot-app/ui/dist"

                gateway="${'$'}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                export PUBLIC_BASE_URL="${'$'}gateway"
                sh -c "${'$'}APPLICATION_DEPLOY_COMMAND"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "检查应用内部健康状态"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                upstream="${'$'}{APPLICATION_UPSTREAM_BASE_URL%/}"
                curl --fail --silent --show-error --retry 30 --retry-delay 2 \
                    "${'$'}upstream${'$'}APPLICATION_HEALTH_PATH"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "注册 Studio 网关上游"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                control="${'$'}{APPLICATION_GATEWAY_CONTROL_BASE_URL%/}"
                upstream="${'$'}{APPLICATION_UPSTREAM_BASE_URL%/}"
                revision="${'$'}{APPLICATION_REVISION:-}"
                if [ -z "${'$'}revision" ]; then
                    echo "未取得应用制品对应的 VCS revision。" >&2
                    exit 2
                fi
                payload="{\"upstreamBaseUrl\":\"${'$'}upstream\",\"revision\":\"${'$'}revision\"}"
                curl --fail --silent --show-error \
                    --request PUT \
                    --header "Authorization: Bearer ${'$'}APPLICATION_GATEWAY_REGISTRATION_TOKEN" \
                    --header "Content-Type: application/json" \
                    --data "${'$'}payload" \
                    "${'$'}control/internal/application-gateway/upstreams/iot-app"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "回归统一网关入口"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                gateway="${'$'}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                curl --fail --silent --show-error --retry 10 --retry-delay 2 \
                    "${'$'}gateway${'$'}APPLICATION_HEALTH_PATH"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "输出前端接入地址"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                gateway="${'$'}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                application_base="${'$'}gateway"
                api_prefix="${'$'}{APPLICATION_RUNTIME_API_PREFIX:-/admin-api}"
                if [ "${'$'}api_prefix" = "/" ]; then
                    api_base="${'$'}application_base"
                else
                    api_base="${'$'}application_base${'$'}api_prefix"
                fi
                printf '前端接口基地址: %s\n' "${'$'}api_base"
                printf 'Studio 接口文档入口: %s/studio/?mode=api-docs\n' "${'$'}application_base"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
    }

    failureConditions {
        executionTimeoutMin = 90
    }

    triggers {
        trigger {
            type = "vcsTrigger"
            param("branchFilter", "+:<default>")
            param("triggerRules", "+:**")
        }
    }

    artifactRules = """
        build/tasks/_iot-app_executableJarJvm/*-jvm-executable.jar => .
        build/tasks/_iot-app_executableJarJvm/application-revision.txt => .
        apps/iot-app/ui/dist => frontend
    """.trimIndent()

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

object ApplicationProduction : Project({
    id("Production")
    name = "prod"
    description = "生产环境默认暂停，只允许人工启用和部署。"

    buildType(ApplicationProductionDeployment)
})

object ApplicationProductionDeployment : BuildType({
    id("Application_iot_app_Production_Deploy")
    name = "Deploy iot-app"
    description = "测试、打包并部署 prod 环境，完成服务与统一入口回归。"
    paused = true
    maxRunningBuilds = 1

    params {
        param("env.APPLICATION_ID", "iot-app")
        param("env.APPLICATION_PROFILE", "prod")
        param("env.KOTLIN_CLI_BOOTSTRAP_CACHE_DIR", "%teamcity.agent.work.dir%/.teamcity-kotlin-bootstrap")
        param("env.KTOR_ENV", "prod")
        param("env.STUDIO_DB_SCHEMA", "teamcity_iot_app_prod")
        param("env.APPLICATION_HEALTH_PATH", "/actuator/health")
        param("env.APPLICATION_RUNTIME_ENVIRONMENT_NAMES", "DB_JDBC_URL,DB_PASSWORD,DB_USERNAME,JWT_SECRET")
        param("env.APPLICATION_CANDIDATE_CHECK_COMMAND", "%env.PROD_APPLICATION_CANDIDATE_CHECK_COMMAND%")
        param("env.APPLICATION_DEPLOY_COMMAND", "%env.PROD_APPLICATION_DEPLOY_COMMAND%")
        param("env.APPLICATION_UPSTREAM_BASE_URL", "%env.PROD_APPLICATION_UPSTREAM_BASE_URL%")
        param("env.APPLICATION_GATEWAY_CONTROL_BASE_URL", "%env.PROD_APPLICATION_GATEWAY_CONTROL_BASE_URL%")
        param("env.APPLICATION_GATEWAY_PUBLIC_BASE_URL", "%env.PROD_APPLICATION_GATEWAY_PUBLIC_BASE_URL%")
        param("env.APPLICATION_GATEWAY_REGISTRATION_TOKEN", "%env.PROD_APPLICATION_GATEWAY_REGISTRATION_TOKEN%")
        param("env.APPLICATION_RUNTIME_DB_JDBC_URL", "%env.PROD_DB_JDBC_URL%")
        param("env.APPLICATION_RUNTIME_DB_PASSWORD", "%env.PROD_DB_PASSWORD%")
        param("env.APPLICATION_RUNTIME_DB_USERNAME", "%env.PROD_DB_USERNAME%")
        param("env.APPLICATION_RUNTIME_JWT_SECRET", "%env.PROD_JWT_SECRET%")
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        cleanCheckout = true
        checkoutDir = "application-iot-app-prod"
    }

    steps {
        step {
            name = "校验应用依赖闭包"
            type = "simpleRunner"
            param("script.content", "./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache build -m iot-app")
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "测试应用"
            type = "simpleRunner"
            param("script.content", "./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache test -m iot-app -m agent -m area -m biz-project -m file -m foundation -m full-stack-report -m impl-application-ktor -m impl-banner-ktor -m impl-business-controller-ktor -m impl-cache-ktor -m impl-captcha-ktor -m impl-database-ktor -m impl-iot-modbus -m impl-iot-s7 -m impl-iot-sixin -m impl-iot-xunrao -m impl-logging-ktor -m impl-object-storage-postgresql -m impl-openapi-ktor -m impl-scheduling-ktor -m impl-security-ktor -m impl-studio-ktor -m impl-web-ktor -m iot -m logger -m mail -m message -m oauth2 -m platform-core -m sms -m tenant -m translation -m user --format=teamcity")
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "打包可执行 JAR"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                # 使用仓库根目录
                ./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache package -m iot-app -f executable-jar
                revision="${'$'}(git rev-parse HEAD)"
                case "${'$'}revision" in
                    "" | *[!A-Za-z0-9._-]*)
                        echo "当前源码的 VCS revision 格式不合法。" >&2
                        exit 2
                        ;;
                esac
                printf '%s\n' "${'$'}revision" > \
                    build/tasks/_iot-app_executableJarJvm/application-revision.txt
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "验证候选运行时与空库 Schema"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                artifact="${'$'}(find "${'$'}(pwd)/build/tasks/_iot-app_executableJarJvm" -type f -name '*-jvm-executable.jar' | head -n 1)"
                test -n "${'$'}artifact"
                export APPLICATION_ARTIFACT="${'$'}artifact"
                export DB_JDBC_URL="${'$'}APPLICATION_RUNTIME_DB_JDBC_URL"
                export DB_PASSWORD="${'$'}APPLICATION_RUNTIME_DB_PASSWORD"
                export DB_USERNAME="${'$'}APPLICATION_RUNTIME_DB_USERNAME"
                export JWT_SECRET="${'$'}APPLICATION_RUNTIME_JWT_SECRET"
                sh -c "${'$'}APPLICATION_CANDIDATE_CHECK_COMMAND"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "执行宿主部署钩子"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                artifact="${'$'}(find "${'$'}(pwd)/build/tasks/_iot-app_executableJarJvm" -type f -name '*-jvm-executable.jar' | head -n 1)"
                if [ -z "${'$'}artifact" ]; then
                    echo "未找到应用可执行 JAR 制品。" >&2
                    exit 2
                fi
                export APPLICATION_ARTIFACT="${'$'}artifact"
                revision_file="build/tasks/_iot-app_executableJarJvm/application-revision.txt"
                if [ ! -f "${'$'}revision_file" ]; then
                    echo "未找到应用制品的 VCS revision 文件。" >&2
                    exit 2
                fi
                revision="${'$'}(sed -n '1p' "${'$'}revision_file")"
                if [ -z "${'$'}revision" ]; then
                    echo "未取得应用制品对应的 VCS revision。" >&2
                    exit 2
                fi
                case "${'$'}revision" in
                    *[!A-Za-z0-9._-]*)
                        echo "应用制品的 VCS revision 格式不合法。" >&2
                        exit 2
                        ;;
                esac
                export APPLICATION_REVISION="${'$'}revision"
                printf "##teamcity[setParameter name='env.APPLICATION_REVISION' value='%s']\n" "${'$'}revision"
                export DB_JDBC_URL="${'$'}APPLICATION_RUNTIME_DB_JDBC_URL"
                export DB_PASSWORD="${'$'}APPLICATION_RUNTIME_DB_PASSWORD"
                export DB_USERNAME="${'$'}APPLICATION_RUNTIME_DB_USERNAME"
                export JWT_SECRET="${'$'}APPLICATION_RUNTIME_JWT_SECRET"
                gateway="${'$'}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                export PUBLIC_BASE_URL="${'$'}gateway/iot-app"
                sh -c "${'$'}APPLICATION_DEPLOY_COMMAND"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "检查应用内部健康状态"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                upstream="${'$'}{APPLICATION_UPSTREAM_BASE_URL%/}"
                curl --fail --silent --show-error --retry 30 --retry-delay 2 \
                    "${'$'}upstream${'$'}APPLICATION_HEALTH_PATH"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "注册 Studio 网关上游"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                control="${'$'}{APPLICATION_GATEWAY_CONTROL_BASE_URL%/}"
                upstream="${'$'}{APPLICATION_UPSTREAM_BASE_URL%/}"
                revision="${'$'}{APPLICATION_REVISION:-}"
                if [ -z "${'$'}revision" ]; then
                    echo "未取得应用制品对应的 VCS revision。" >&2
                    exit 2
                fi
                payload="{\"upstreamBaseUrl\":\"${'$'}upstream\",\"revision\":\"${'$'}revision\"}"
                curl --fail --silent --show-error \
                    --request PUT \
                    --header "Authorization: Bearer ${'$'}APPLICATION_GATEWAY_REGISTRATION_TOKEN" \
                    --header "Content-Type: application/json" \
                    --data "${'$'}payload" \
                    "${'$'}control/internal/application-gateway/upstreams/iot-app"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "回归统一网关入口"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                gateway="${'$'}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                curl --fail --silent --show-error --retry 10 --retry-delay 2 \
                    "${'$'}gateway/iot-app${'$'}APPLICATION_HEALTH_PATH"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "输出前端接入地址"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                gateway="${'$'}{APPLICATION_GATEWAY_PUBLIC_BASE_URL%/}"
                application_base="${'$'}gateway/iot-app"
                api_prefix="${'$'}{APPLICATION_RUNTIME_API_PREFIX:-/admin-api}"
                if [ "${'$'}api_prefix" = "/" ]; then
                    api_base="${'$'}application_base"
                else
                    api_base="${'$'}application_base${'$'}api_prefix"
                fi
                printf '前端接口基地址: %s\n' "${'$'}api_base"
                printf 'Studio 接口文档入口: %s/studio/?mode=api-docs\n' "${'$'}application_base"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
    }

    failureConditions {
        executionTimeoutMin = 90
    }

    // 生产环境不配置自动触发器。

    artifactRules = """
        build/tasks/_iot-app_executableJarJvm/*-jvm-executable.jar => .
        build/tasks/_iot-app_executableJarJvm/application-revision.txt => .
    """.trimIndent()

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
