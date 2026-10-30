import path from "node:path";
import { desktopScaffoldFiles, renderDesktopSettings } from "./desktop-scaffold.js";
import { FLAT_APPLICATION_DIRECTORY, resolveWorkspaceLayout } from "./workspace.js";

// 目录路径里允许的片段：只接受相对路径，禁止绝对路径、盘符与 ".." 跳转。
function assertSafeRelativeDirectory(directory, label) {
  if (!/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(directory) || directory.split("/").includes("..")) {
    throw new Error(`${label} must be a safe relative directory, got ${directory}`);
  }
}

// Shell dollars must survive the enclosing Kotlin raw string.
const KOTLIN_DOLLAR = "${'$'}";

// TeamCity DSL 版本与 Kotlin DeploymentPipelineCompiler 保持一致。
export const TEAMCITY_DSL_VERSION = "2025.11";

// web 目标展开为后端与前端两条独立流水线，各自拥有独立目录与目录级触发器；
// desktop 使用独立流水线目录。
export const PIPELINE_TARGETS = [
  { id: "web", description: "后端部署流水线 + 前端构建部署流水线" },
  { id: "desktop", description: "Electron 桌面安装包" },
];

// web 目标实际落盘的流水线角色；每个角色一个 settings 目录与一条触发规则。
export const WEB_PIPELINE_ROLES = ["backend", "frontend"];

// 规范化目标集合；未指定时保持既有行为，只产出 web。
export function resolvePipelineTargets(targets) {
  const requested = targets == null || (Array.isArray(targets) && targets.length === 0) ? ["web"] : targets;
  if (!Array.isArray(requested)) {
    throw new Error("pipeline targets must be an array");
  }
  const known = PIPELINE_TARGETS.map((target) => target.id);
  for (const target of requested) {
    if (!known.includes(target)) {
      throw new Error(`unknown pipeline target ${target}; expected one of ${known.join(", ")}`);
    }
  }
  return known.filter((target) => requested.includes(target));
}

// Each target owns a separate settings directory; existing pipelines remain user-owned.
export function teamcityScaffoldFiles(root, applicationId, options = {}) {
  if (!applicationId.split(".").every((segment) => /^[a-z0-9][a-z0-9-]*$/.test(segment))) {
    throw new Error("application id must contain safe lowercase module segments");
  }
  const targets = resolvePipelineTargets(options.targets);
  const layout = options.layout ?? resolveWorkspaceLayout(root);
  const relativeModule = options.relativeModule
    ?? (layout === "legacy" ? `apps/${applicationId}` : FLAT_APPLICATION_DIRECTORY);
  assertSafeRelativeDirectory(relativeModule, "application module");
  // flat 布局下模块目录固定是 backend，Kotlin 模块名取目录名；legacy 布局沿用应用名。
  const moduleName = options.moduleName ?? path.basename(relativeModule);
  const frontendSource = layout === "legacy" ? `${relativeModule}/ui` : "ui";
  // flat 布局的流水线目录放仓库根：backend 目录本身是 Kotlin 模块，不塞 CI 配置。
  const pipelineRoot = layout === "legacy" ? path.join(root, relativeModule) : root;
  const backendTriggerRules = layout === "legacy"
    ? `+:${relativeModule}/**\\n-:${relativeModule}/ui/**`
    : `+:${relativeModule}/**\\n+:lib/**\\n+:studio/**\\n+:project.yaml\\n+:libs.versions.toml\\n-:ui/**`;
  const frontendTriggerRules = layout === "legacy"
    ? `+:${frontendSource}/**`
    : `+:ui/**\\n+:studio/packages/**`;
  const files = [];
  if (targets.includes("web")) {
    const backendDirectory = path.join(pipelineRoot, `.teamcity-${applicationId}-backend`);
    files.push(
      [path.join(backendDirectory, "settings.kts"), renderBackendSettingsKts(applicationId, relativeModule, moduleName, backendTriggerRules)],
      [path.join(backendDirectory, "pom.xml"), renderPomXml(`${applicationId}-backend`)],
      [path.join(backendDirectory, "docker-compose.yml"), renderDockerComposeYml()],
    );
    const frontendDirectory = path.join(pipelineRoot, `.teamcity-${applicationId}-frontend`);
    files.push(
      [path.join(frontendDirectory, "settings.kts"), renderFrontendSettingsKts(applicationId, frontendSource, frontendTriggerRules)],
      [path.join(frontendDirectory, "pom.xml"), renderPomXml(`${applicationId}-frontend`)],
    );
  }
  if (targets.includes("desktop")) {
    const directory = path.join(pipelineRoot, `.teamcity-${applicationId}-desktop`);
    files.push(
      [path.join(directory, "settings.kts"), renderDesktopSettings(applicationId, teamcityIdFragment(applicationId), TEAMCITY_DSL_VERSION, relativeModule)],
      [path.join(directory, "pom.xml"), renderPomXml(`${applicationId}-desktop`)],
      ...desktopScaffoldFiles(root, applicationId, relativeModule),
    );
  }
  return files;
}

// 返回 settings.kts 中所需 id 的合法化形式（TeamCity id 只允许字母数字下划线，且以字母开头）。
function teamcityIdFragment(value) {
  const fragment = value.replace(/[^A-Za-z0-9_]/g, "_").replace(/^([^A-Za-z])/, "App_$1");
  return fragment;
}

// 后端流水线：只负责 JAR 的构建、候选校验与部署；前端由独立流水线产出制品。
function renderBackendSettingsKts(applicationId, relativeModule, moduleName = path.basename(relativeModule), triggerRules) {
  const app = applicationId;
  const idFragment = teamcityIdFragment(app);
  // flat 布局的 kotlin wrapper 在仓库根（backend 只是 Kotlin 模块目录），
  // 只有 legacy 布局才需要先 cd 到 apps/<app>。写错会让流水线在 backend 里找不到 ./kotlin。
  const moduleChangeDirectory = relativeModule === FLAT_APPLICATION_DIRECTORY
    ? "# 使用仓库根目录（flat 布局的 kotlin wrapper 在根）"
    : relativeModule === `apps/${app}`
      ? "cd -- '.'"
      : `cd -- '${relativeModule}'`;
  const backendTriggerRules = triggerRules ?? `+:${relativeModule}/**\\n-:${relativeModule}/ui/**`;
  return `import jetbrains.buildServer.configs.kotlin.*

version = "${TEAMCITY_DSL_VERSION}"

project {
    description = "构建并部署 ${app} 后端，前端由独立流水线构建。"

    subProject(ApplicationBackendDevelopment)
    subProject(ApplicationBackendProduction)
}

object ApplicationBackendDevelopment : Project({
    id("Development")
    name = "dev"
    description = "开发环境后端默认启用并跟随主分支部署。"

    buildType(ApplicationBackendDevelopmentDeployment)
})

object ApplicationBackendProduction : Project({
    id("Production")
    name = "prod"
    description = "生产环境后端默认暂停，需要人工确认后再启用。"

    buildType(ApplicationBackendProductionDeployment)
})

object ApplicationBackendDevelopmentDeployment : BuildType({
    id("Application_${idFragment}_Backend_Development_Deploy")
    name = "Deploy ${app} backend (dev)"
    description = "校验依赖闭包、测试、打包可执行 JAR、部署 dev 环境并回归健康状态。"

    paused = false

    params {
        param("env.APPLICATION_ID", "${app}")
        param("env.APPLICATION_PROFILE", "dev")
        param("env.KOTLIN_CLI_BOOTSTRAP_CACHE_DIR", "%teamcity.agent.work.dir%/.teamcity-kotlin-bootstrap")
        param("env.KTOR_ENV", "dev")
        param("env.APPLICATION_DEPLOY_DIR", "/opt/${app}")
        param("env.APPLICATION_CONTAINER_NAME", "${app}-dev")
        param("env.APPLICATION_UPSTREAM_PORT", "48110")
        param("env.APPLICATION_CONTAINER_PORT", "48088")
        param("env.APPLICATION_RUNTIME_API_PREFIX", "/admin-api")
        param("env.APPLICATION_DEPLOY_COMMAND", "")
        param("env.APPLICATION_UPSTREAM_BASE_URL", "")
        param("env.APPLICATION_PUBLIC_BASE_URL", "")
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        cleanCheckout = true
        checkoutDir = "application-${app}-backend-dev"
    }

    steps {
        step {
            name = "校验应用依赖闭包"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                ${moduleChangeDirectory}
                ./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache build -m ${moduleName}
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "测试应用"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                ${moduleChangeDirectory}
                ./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache test -m ${moduleName} --format=teamcity
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "打包可执行 JAR"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                ${moduleChangeDirectory}
                ./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache package -m ${moduleName} -f executable-jar
                revision="${KOTLIN_DOLLAR}(git rev-parse HEAD)"
                case "${KOTLIN_DOLLAR}revision" in
                    "" | *[!A-Za-z0-9._-]*)
                        echo "当前源码的 VCS revision 格式不合法。" >&2
                        exit 2
                        ;;
                esac
                printf '%s\\n' "${KOTLIN_DOLLAR}revision" > \
                    build/tasks/_${moduleName}_executableJarJvm/application-revision.txt
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "执行宿主部署钩子"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                artifact="${KOTLIN_DOLLAR}(find build/tasks/_${moduleName}_executableJarJvm -type f -name '*-jvm-executable.jar' | head -n 1)"
                if [ -z "${KOTLIN_DOLLAR}artifact" ]; then
                    echo "未找到应用可执行 JAR 制品。" >&2
                    exit 2
                fi
                export APPLICATION_ARTIFACT="${KOTLIN_DOLLAR}artifact"
                revision="${KOTLIN_DOLLAR}(sed -n '1p' build/tasks/_${moduleName}_executableJarJvm/application-revision.txt)"
                if [ -z "${KOTLIN_DOLLAR}revision" ]; then
                    echo "未取得应用制品对应的 VCS revision。" >&2
                    exit 2
                fi
                export APPLICATION_REVISION="${KOTLIN_DOLLAR}revision"
                sh -c "${KOTLIN_DOLLAR}APPLICATION_DEPLOY_COMMAND"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "检查应用健康状态"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                upstream="${KOTLIN_DOLLAR}{APPLICATION_UPSTREAM_BASE_URL%/}"
                curl --fail --silent --show-error --retry 30 --retry-delay 2 \
                    "${KOTLIN_DOLLAR}upstream/actuator/health"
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
            param("triggerRules", "${backendTriggerRules}")
        }
    }

    artifactRules = """
        build/tasks/_${moduleName}_executableJarJvm/*-jvm-executable.jar => .
        build/tasks/_${moduleName}_executableJarJvm/application-revision.txt => .
    """.trimIndent()

    requirements {
        exists("env.JAVA_HOME")
        exists("env.APPLICATION_DEPLOY_COMMAND")
        exists("env.APPLICATION_UPSTREAM_BASE_URL")
    }
})

object ApplicationBackendProductionDeployment : BuildType({
    id("Application_${idFragment}_Backend_Production_Deploy")
    name = "Deploy ${app} backend (prod)"
    description = "校验依赖闭包、测试、打包可执行 JAR、部署 prod 环境并回归健康状态。"

    paused = true

    params {
        param("env.APPLICATION_ID", "${app}")
        param("env.APPLICATION_PROFILE", "prod")
        param("env.KOTLIN_CLI_BOOTSTRAP_CACHE_DIR", "%teamcity.agent.work.dir%/.teamcity-kotlin-bootstrap")
        param("env.KTOR_ENV", "prod")
        param("env.APPLICATION_DEPLOY_DIR", "/opt/${app}")
        param("env.APPLICATION_CONTAINER_NAME", "${app}-prod")
        param("env.APPLICATION_UPSTREAM_PORT", "48210")
        param("env.APPLICATION_CONTAINER_PORT", "48088")
        param("env.APPLICATION_RUNTIME_API_PREFIX", "/admin-api")
        param("env.APPLICATION_DEPLOY_COMMAND", "")
        param("env.APPLICATION_UPSTREAM_BASE_URL", "")
        param("env.APPLICATION_PUBLIC_BASE_URL", "")
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        cleanCheckout = true
        checkoutDir = "application-${app}-backend-prod"
    }

    steps {
        step {
            name = "校验应用依赖闭包"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                ${moduleChangeDirectory}
                ./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache build -m ${moduleName}
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "测试应用"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                ${moduleChangeDirectory}
                ./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache test -m ${moduleName} --format=teamcity
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "打包可执行 JAR"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                ${moduleChangeDirectory}
                ./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache package -m ${moduleName} -f executable-jar
                revision="${KOTLIN_DOLLAR}(git rev-parse HEAD)"
                case "${KOTLIN_DOLLAR}revision" in
                    "" | *[!A-Za-z0-9._-]*)
                        echo "当前源码的 VCS revision 格式不合法。" >&2
                        exit 2
                        ;;
                esac
                printf '%s\\n' "${KOTLIN_DOLLAR}revision" > \
                    build/tasks/_${moduleName}_executableJarJvm/application-revision.txt
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "执行宿主部署钩子"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                artifact="${KOTLIN_DOLLAR}(find build/tasks/_${moduleName}_executableJarJvm -type f -name '*-jvm-executable.jar' | head -n 1)"
                if [ -z "${KOTLIN_DOLLAR}artifact" ]; then
                    echo "未找到应用可执行 JAR 制品。" >&2
                    exit 2
                fi
                export APPLICATION_ARTIFACT="${KOTLIN_DOLLAR}artifact"
                revision="${KOTLIN_DOLLAR}(sed -n '1p' build/tasks/_${moduleName}_executableJarJvm/application-revision.txt)"
                if [ -z "${KOTLIN_DOLLAR}revision" ]; then
                    echo "未取得应用制品对应的 VCS revision。" >&2
                    exit 2
                fi
                export APPLICATION_REVISION="${KOTLIN_DOLLAR}revision"
                sh -c "${KOTLIN_DOLLAR}APPLICATION_DEPLOY_COMMAND"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "检查应用健康状态"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                upstream="${KOTLIN_DOLLAR}{APPLICATION_UPSTREAM_BASE_URL%/}"
                curl --fail --silent --show-error --retry 30 --retry-delay 2 \
                    "${KOTLIN_DOLLAR}upstream/actuator/health"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
    }

    failureConditions {
        executionTimeoutMin = 90
    }

    artifactRules = """
        build/tasks/_${moduleName}_executableJarJvm/*-jvm-executable.jar => .
        build/tasks/_${moduleName}_executableJarJvm/application-revision.txt => .
    """.trimIndent()

    requirements {
        exists("env.JAVA_HOME")
        exists("env.APPLICATION_DEPLOY_COMMAND")
        exists("env.APPLICATION_UPSTREAM_BASE_URL")
    }
})
`;
}

// 前端流水线：独立目录、目录级触发器，只构建并部署 ui 目录下的前端制品。
function renderFrontendSettingsKts(applicationId, frontendSource, triggerRules) {
  const app = applicationId;
  const idFragment = teamcityIdFragment(app);
  const frontendTriggerRules = triggerRules ?? `+:${frontendSource}/**`;
  return `import jetbrains.buildServer.configs.kotlin.*

version = "${TEAMCITY_DSL_VERSION}"

project {
    description = "构建并部署 ${app} 前端，后端由独立流水线构建。"

    subProject(ApplicationFrontendDevelopment)
    subProject(ApplicationFrontendProduction)
}

object ApplicationFrontendDevelopment : Project({
    id("Development")
    name = "dev"
    description = "开发环境前端默认启用并跟随主分支部署。"

    buildType(ApplicationFrontendDevelopmentDeployment)
})

object ApplicationFrontendProduction : Project({
    id("Production")
    name = "prod"
    description = "生产环境前端默认暂停，需要人工确认后再启用。"

    buildType(ApplicationFrontendProductionDeployment)
})

object ApplicationFrontendDevelopmentDeployment : BuildType({
    id("Application_${idFragment}_Frontend_Development_Deploy")
    name = "Deploy ${app} frontend (dev)"
    description = "安装依赖、测试、构建前端并部署 dev 环境，回归公开入口。"

    paused = false

    params {
        param("env.APPLICATION_ID", "${app}")
        param("env.APPLICATION_PROFILE", "dev")
        param("env.APPLICATION_DEPLOY_DIR", "/opt/${app}")
        param("env.APPLICATION_PUBLIC_BASE_URL", "")
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        cleanCheckout = true
        checkoutDir = "application-${app}-frontend-dev"
    }

    steps {
        step {
            name = "安装前端依赖"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                cd -- '${frontendSource}'
                npm ci
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "构建前端"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                cd -- '${frontendSource}'
                npm run build
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "执行宿主部署钩子"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                export APPLICATION_FRONTEND_ARTIFACT="${KOTLIN_DOLLAR}(pwd)/${frontendSource}/dist"
                export APPLICATION_REVISION="${KOTLIN_DOLLAR}(git rev-parse HEAD)"
                sh -c "${KOTLIN_DOLLAR}APPLICATION_FRONTEND_DEPLOY_COMMAND"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "回归公开入口"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                public="${KOTLIN_DOLLAR}{APPLICATION_PUBLIC_BASE_URL%/}"
                curl --fail --silent --show-error --retry 10 --retry-delay 2 \
                    "${KOTLIN_DOLLAR}public/admin/"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
    }

    failureConditions {
        executionTimeoutMin = 60
    }

    triggers {
        trigger {
            type = "vcsTrigger"
            param("branchFilter", "+:<default>")
            param("triggerRules", "${frontendTriggerRules}")
        }
    }

    artifactRules = "${frontendSource}/dist/**/* => frontend"

    requirements {
        exists("env.APPLICATION_FRONTEND_DEPLOY_COMMAND")
    }
})

object ApplicationFrontendProductionDeployment : BuildType({
    id("Application_${idFragment}_Frontend_Production_Deploy")
    name = "Deploy ${app} frontend (prod)"
    description = "安装依赖、测试、构建前端并部署 prod 环境，回归公开入口。"

    paused = true

    params {
        param("env.APPLICATION_ID", "${app}")
        param("env.APPLICATION_PROFILE", "prod")
        param("env.APPLICATION_DEPLOY_DIR", "/opt/${app}")
        param("env.APPLICATION_PUBLIC_BASE_URL", "")
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        cleanCheckout = true
        checkoutDir = "application-${app}-frontend-prod"
    }

    steps {
        step {
            name = "安装前端依赖"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                cd -- '${frontendSource}'
                npm ci
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "构建前端"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                cd -- '${frontendSource}'
                npm run build
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "执行宿主部署钩子"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                export APPLICATION_FRONTEND_ARTIFACT="${KOTLIN_DOLLAR}(pwd)/${frontendSource}/dist"
                export APPLICATION_REVISION="${KOTLIN_DOLLAR}(git rev-parse HEAD)"
                sh -c "${KOTLIN_DOLLAR}APPLICATION_FRONTEND_DEPLOY_COMMAND"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "回归公开入口"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                public="${KOTLIN_DOLLAR}{APPLICATION_PUBLIC_BASE_URL%/}"
                curl --fail --silent --show-error --retry 10 --retry-delay 2 \
                    "${KOTLIN_DOLLAR}public/admin/"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
    }

    failureConditions {
        executionTimeoutMin = 60
    }

    artifactRules = "${frontendSource}/dist/**/* => frontend"

    requirements {
        exists("env.APPLICATION_FRONTEND_DEPLOY_COMMAND")
    }
})
`;
}

function renderPomXml(applicationId) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <groupId>site.addzero.application</groupId>
    <artifactId>teamcity-${applicationId}</artifactId>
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
            <version>${TEAMCITY_DSL_VERSION}</version>
        </dependency>
    </dependencies>

    <build>
        <plugins>
            <plugin>
                <groupId>org.jetbrains.teamcity</groupId>
                <artifactId>teamcity-configs-maven-plugin</artifactId>
                <version>${TEAMCITY_DSL_VERSION}</version>
                <configuration>
                    <format>kotlin</format>
                    <dstDir>target/generated-configs</dstDir>
                </configuration>
            </plugin>
        </plugins>
    </build>
</project>
`;
}

function renderDockerComposeYml() {
  return `services:
  application:
    image: eclipse-temurin:21-jre
    init: true
    restart: unless-stopped
    environment:
      - KTOR_ENV
      - PORT
      - ADMIN_PASSWORD_HASH
      - API_PREFIX
      - CAPTCHA_AES_ENABLED
      - CAPTCHA_CHECK_MINUTE_LIMIT
      - CAPTCHA_ENABLED
      - CAPTCHA_FREQUENCY_LIMIT_ENABLED
      - CAPTCHA_GET_LOCK_LIMIT
      - CAPTCHA_GET_LOCK_SECONDS
      - CAPTCHA_GET_MINUTE_LIMIT
      - CAPTCHA_INTERFERENCE_OPTIONS
      - CAPTCHA_TYPE
      - CAPTCHA_VERIFY_MINUTE_LIMIT
      - CAPTCHA_WATER_MARK
      - DB_JDBC_URL
      - DB_PASSWORD
      - DB_USERNAME
      - JWT_SECRET
      - PUBLIC_BASE_URL
      - REST_PERMISSION_VALIDATION
      - STUDIO_ENABLED
      - TOKEN_VALIDATION
    ports:
      - "\${PORT:-48080}:\${PORT:-48080}"
    volumes:
      - type: bind
        source: "\${APPLICATION_ARTIFACT:?APPLICATION_ARTIFACT must be an absolute executable JAR path}"
        target: /app/application.jar
        read_only: true
    command: ["java", "-jar", "/app/application.jar"]
`;
}
