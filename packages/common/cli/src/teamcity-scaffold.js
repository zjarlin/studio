import path from "node:path";
import { desktopScaffoldFiles, renderDesktopSettings } from "./desktop-scaffold.js";
import { DEPLOYMENT_PORTS } from "./deployment-scaffold.js";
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

// 发布只在这些构建机上成立：宿主有 /usr/local/sbin/<app>-deploy，且 ui 构建需要本机 npm。
// 不钉住会让构建投到别的 agent，跑到部署步骤才失败（2026-10-30 实际踩到）。
export const DEFAULT_DEPLOY_AGENT = "okm182_1";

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
    // studio 是 git submodule：变更只体现为路径 "studio" 上的 gitlink，`studio/**` 永远匹配不到，
    // 页面包/后端库升级不会触发重建。必须显式匹配 gitlink 路径。
    : `+:${relativeModule}/**\\n+:lib/**\\n+:scripts/**\\n+:studio\\n+:.teamcity-${applicationId}-backend/**\\n+:project.yaml\\n+:libs.versions.toml\\n-:ui/**`;
  const frontendTriggerRules = layout === "legacy"
    ? `+:${frontendSource}/**`
    // 同理：前端页面包在 submodule 内，必须匹配 gitlink 路径 `studio` 而不是 `studio/packages/**`。
    : `+:ui/**\\n+:scripts/**\\n+:studio\\n+:.teamcity-${applicationId}-frontend/**`;
  const agent = options.deployAgent ?? DEFAULT_DEPLOY_AGENT;
  const ports = {...DEPLOYMENT_PORTS, ...options.ports};
  const files = [];
  if (targets.includes("web")) {
    const backendDirectory = path.join(pipelineRoot, `.teamcity-${applicationId}-backend`);
    files.push(
      [path.join(backendDirectory, "settings.kts"),
        renderBackendSettingsKts(applicationId, {relativeModule, moduleName, triggerRules: backendTriggerRules, agent, ports})],
      [path.join(backendDirectory, "pom.xml"), renderPomXml(`${applicationId}-backend`)],
    );
    const frontendDirectory = path.join(pipelineRoot, `.teamcity-${applicationId}-frontend`);
    files.push(
      [path.join(frontendDirectory, "settings.kts"),
        renderFrontendSettingsKts(applicationId, {frontendSource, triggerRules: frontendTriggerRules, agent, ports})],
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


// 后端流水线：只负责打包与部署；前端由独立流水线产出制品。
// 不写「测试应用」步骤：按 AGENTS.md，默认不跑测试，交付走构建 → 部署 → 端上重查。
function renderBackendSettingsKts(applicationId, options) {
  const app = applicationId;
  const {relativeModule, moduleName, triggerRules, agent, ports} = options;
  const idFragment = teamcityIdFragment(app);
  // 工具链入口只有 studio/kotlin 一处，仓库根不再放 kotlin/kotlin.bat 副本。
  // 命令按「相对仓库根」计算，所以先 cd 进 backend（legacy 是 apps/<app>）也能找到 wrapper。
  const moduleChangeDirectory = relativeModule === FLAT_APPLICATION_DIRECTORY
    ? "# 使用仓库根目录（工具链入口在 studio/kotlin）"
    : relativeModule === `apps/${app}`
      ? "cd -- '.'"
      : `cd -- '${relativeModule}'`;
  // flat 与 `apps/<app>` 都留在仓库根执行，只有自定义模块目录（如 server）才需要回退层级。
  const kotlinDirectoryDepth = relativeModule === FLAT_APPLICATION_DIRECTORY || relativeModule === `apps/${app}`
    ? 0
    : relativeModule.split("/").filter(Boolean).length;
  const kotlinCommand = `${"../".repeat(kotlinDirectoryDepth) || "./"}studio/kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache`;
  const deployCommand = `sudo -n /usr/local/sbin/${app}-deploy backend "${KOTLIN_DOLLAR}(pwd)" "${KOTLIN_DOLLAR}APPLICATION_ARTIFACT" "${KOTLIN_DOLLAR}APPLICATION_REVISION"`;
  const deployCommandProd = `${deployCommand} prod`;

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
    description = "校验依赖闭包、打包可执行 JAR、部署 dev 环境并回归健康状态（不运行测试）。"

    paused = false

    params {
        param("env.APPLICATION_ID", "${app}")
        param("env.APPLICATION_PROFILE", "dev")
        param("env.KOTLIN_CLI_BOOTSTRAP_CACHE_DIR", "%teamcity.agent.work.dir%/.teamcity-kotlin-bootstrap")
        param("env.KTOR_ENV", "dev")
        // 运行目录与端口必须与 scripts/deploy.sh 装出来的 .env 默认值一致（默认值只有一个来源）。
        param("env.APPLICATION_DEPLOY_DIR", "/root/DockerCompose/${app}")
        param("env.APPLICATION_CONTAINER_NAME", "${app}")
        param("env.APPLICATION_UPSTREAM_PORT", "${ports.app}")
        param("env.APPLICATION_CONTAINER_PORT", "${ports.app}")
        param("env.APPLICATION_RUNTIME_API_PREFIX", "/admin-api")
        param("env.APPLICATION_DEPLOY_COMMAND", """${deployCommand}""")
        param("env.APPLICATION_UPSTREAM_BASE_URL", "http://127.0.0.1:${ports.app}")
        param("env.APPLICATION_PUBLIC_BASE_URL", "")
        // 元数据连接不写在这里：.code-studio/local.yaml 被 git 忽略，CI 用构建机 agent 的环境变量
        // METADATA_DB_JDBC_URL / _USERNAME / _PASSWORD / _SCHEMA 注入（含口令，不进版本化设置）。
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        // studio 是 git submodule：必须检出子模块，否则检出后没有 studio/，
        // 构建、页面同步与元数据全部落空。
        // 不要开 cleanCheckout：Amper 的增量产物（build/ic-cache、build/tasks）就在检出目录内，
        // 每次清空都会丢掉全部增量，应用模块的整条依赖闭包只能全量重编
        // （water-treatment 实测 90 个模块 32.5 分钟）。改由第一个构建步骤
        // 显式同步 submodule 与源码，同时保留 build/。
        cleanCheckout = false
        checkoutDir = "application-${app}-backend-dev"
    }

    steps {
        step {
            name = "同步源码与 submodule（保留 build/ 增量缓存）"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                # cleanCheckout=false 时 TeamCity 只更新主仓库；studio 是 submodule，必须自己同步，
                # 否则会拿上一轮的 studio 源码编译新 backend。
                git submodule sync --recursive
                git submodule update --init --recursive --force
                git submodule foreach --recursive 'git reset --hard --quiet && git clean -dff --quiet'
                # 只清理未跟踪、未被忽略的源码；build/ 在 .gitignore 里，
                # 不带 -x 的 git clean 不会碰它，Amper 的增量缓存因此得以保留。
                git reset --hard --quiet
                git clean -dff --quiet
                echo "源码同步完成，保留 build/ 增量缓存"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "打包可执行 JAR（含依赖闭包校验）"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                ${moduleChangeDirectory}
                # package 自带编译，原来的「先 build 再 package」是两次完整编译 + 两次项目评估。
                ${kotlinCommand} package -m ${moduleName} -f executable-jar
                revision="${KOTLIN_DOLLAR}(git rev-parse HEAD)"
                case "${KOTLIN_DOLLAR}revision" in
                    "" | *[!A-Za-z0-9._-]*)
                        echo "当前源码的 VCS revision 格式不合法。" >&2
                        exit 2
                        ;;
                esac
                mkdir -p build/tasks/_${moduleName}_executableJarJvm
                printf '%s\\n' "${KOTLIN_DOLLAR}revision" > build/tasks/_${moduleName}_executableJarJvm/application-revision.txt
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
                curl --fail --silent --show-error --retry 30 --retry-delay 2 \\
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
            param("triggerRules", "${triggerRules}")
        }
    }

    artifactRules = """
        build/tasks/_${moduleName}_executableJarJvm/*-jvm-executable.jar => .
        build/tasks/_${moduleName}_executableJarJvm/application-revision.txt => .
    """.trimIndent()

    requirements {
        // exists() 只匹配 agent 的环境属性，不能用来查构建自身参数（否则会出现「没有可用 agent」）。
        equals("teamcity.agent.name", "${agent}")
        exists("env.JAVA_HOME")
        exists("env.METADATA_DB_JDBC_URL")
    }
})

object ApplicationBackendProductionDeployment : BuildType({
    id("Application_${idFragment}_Backend_Production_Deploy")
    name = "Deploy ${app} backend (prod)"
    description = "校验依赖闭包、打包可执行 JAR、部署 prod 环境并回归健康状态（不运行测试）。"

    // 生产默认暂停：需要人工排队并确认运行目录 .env 已就绪。
    paused = true

    params {
        param("env.APPLICATION_ID", "${app}")
        param("env.APPLICATION_PROFILE", "prod")
        param("env.KOTLIN_CLI_BOOTSTRAP_CACHE_DIR", "%teamcity.agent.work.dir%/.teamcity-kotlin-bootstrap")
        param("env.KTOR_ENV", "prod")
        param("env.APPLICATION_DEPLOY_DIR", "/root/DockerCompose/${app}-prod")
        param("env.APPLICATION_CONTAINER_NAME", "${app}-prod")
        param("env.APPLICATION_UPSTREAM_PORT", "${ports.app}")
        param("env.APPLICATION_CONTAINER_PORT", "${ports.app}")
        param("env.APPLICATION_RUNTIME_API_PREFIX", "/admin-api")
        param("env.APPLICATION_DEPLOY_COMMAND", """${deployCommandProd}""")
        param("env.APPLICATION_UPSTREAM_BASE_URL", "http://127.0.0.1:${ports.app}")
        param("env.APPLICATION_PUBLIC_BASE_URL", "")
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        // 与 dev 一致：保留检出目录里的 build/ 增量产物，submodule 由构建步骤显式同步。
        cleanCheckout = false
        checkoutDir = "application-${app}-backend-prod"
    }

    steps {
        step {
            name = "同步源码与 submodule（保留 build/ 增量缓存）"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                # cleanCheckout=false 时 TeamCity 只更新主仓库；studio 是 submodule，必须自己同步，
                # 否则会拿上一轮的 studio 源码编译新 backend。
                git submodule sync --recursive
                git submodule update --init --recursive --force
                git submodule foreach --recursive 'git reset --hard --quiet && git clean -dff --quiet'
                # 只清理未跟踪、未被忽略的源码；build/ 在 .gitignore 里，
                # 不带 -x 的 git clean 不会碰它，Amper 的增量缓存因此得以保留。
                git reset --hard --quiet
                git clean -dff --quiet
                echo "源码同步完成，保留 build/ 增量缓存"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "打包可执行 JAR（含依赖闭包校验）"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                ${moduleChangeDirectory}
                # package 自带编译，原来的「先 build 再 package」是两次完整编译 + 两次项目评估。
                ${kotlinCommand} package -m ${moduleName} -f executable-jar
                revision="${KOTLIN_DOLLAR}(git rev-parse HEAD)"
                case "${KOTLIN_DOLLAR}revision" in
                    "" | *[!A-Za-z0-9._-]*)
                        echo "当前源码的 VCS revision 格式不合法。" >&2
                        exit 2
                        ;;
                esac
                mkdir -p build/tasks/_${moduleName}_executableJarJvm
                printf '%s\\n' "${KOTLIN_DOLLAR}revision" > build/tasks/_${moduleName}_executableJarJvm/application-revision.txt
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
                curl --fail --silent --show-error --retry 30 --retry-delay 2 \\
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
        equals("teamcity.agent.name", "${agent}")
        exists("env.JAVA_HOME")
        exists("env.METADATA_DB_JDBC_URL")
    }
})
`;
}

// 前端流水线：独立目录、目录级触发器，只构建并部署 ui 目录下的前端制品。
function renderFrontendSettingsKts(applicationId, options) {
  const app = applicationId;
  const {frontendSource, triggerRules, agent, ports} = options;
  const idFragment = teamcityIdFragment(app);
  const deployCommand = `sudo -n /usr/local/sbin/${app}-deploy frontend "${KOTLIN_DOLLAR}(pwd)" "${KOTLIN_DOLLAR}APPLICATION_FRONTEND_ARTIFACT" "${KOTLIN_DOLLAR}APPLICATION_REVISION"`;
  const deployCommandProd = `${deployCommand} prod`;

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
    description = "安装依赖、构建前端、部署 dev 环境并回归公开入口（不运行测试）。"

    paused = false

    params {
        param("env.APPLICATION_ID", "${app}")
        param("env.APPLICATION_PROFILE", "dev")
        param("env.APPLICATION_DEPLOY_DIR", "/root/DockerCompose/${app}")
        param("env.APPLICATION_PUBLIC_BASE_URL", "")
        param("env.APPLICATION_FRONTEND_DEPLOY_COMMAND", """${deployCommand}""")
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        // studio 是 git submodule：必须检出，否则 studio/packages 的页面包缺失，构建直接失败。
        // 不要开 cleanCheckout：ui/node_modules 就在检出目录内，每次清空都会整目录重装依赖
        // （实测 1m24s）。改由第一个步骤显式同步 submodule 与源码，同时保留 node_modules。
        cleanCheckout = false
        checkoutDir = "application-${app}-frontend-dev"
    }

    steps {
        step {
            name = "同步源码与 submodule（保留 node_modules）"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                # cleanCheckout=false 时 TeamCity 只做增量更新主仓库，不会动 submodule：
                # studio 是 submodule，不显式同步就会拿着上一轮的 studio/packages 页面包构建。
                git submodule sync --recursive
                git submodule update --init --recursive --force
                git submodule foreach --recursive 'git reset --hard --quiet && git clean -dff --quiet'
                # 不带 -x：node_modules 在 .gitignore 里，可以跨构建保留。
                git reset --hard --quiet
                git clean -dff --quiet
                echo "源码同步完成，保留 node_modules"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "安装前端依赖"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                cd -- '${frontendSource}'
                # lockfile 未变且上次安装留下了戳记时不重装；变了才走精确同步的 npm ci。
                stamp=node_modules/.lockfile.sha256
                want="${KOTLIN_DOLLAR}(sha256sum package-lock.json | cut -d' ' -f1)"
                if [ -f "${KOTLIN_DOLLAR}stamp" ] && [ "${KOTLIN_DOLLAR}want" = "${KOTLIN_DOLLAR}(cat ${KOTLIN_DOLLAR}stamp)" ]; then
                    echo "package-lock.json 未变化，复用检出目录里的 node_modules"
                else
                    npm ci
                    printf '%s\n' "${KOTLIN_DOLLAR}want" > "${KOTLIN_DOLLAR}stamp"
                fi
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "前端静态门禁（功能包自包含 + submodule pin）"
            type = "simpleRunner"
            // 在仓库根跑，两个脚本都在 studio 子模块里，随 studio 一起分发给每个应用。
            // 第 1 条：一个功能 = 一个包 = 装一个依赖就完整组装；尤其「后端下发的菜单页面必须由
            // 宿主真的装了的页面包提供」——包拆好了却忘了加依赖时，构建与 CI 全绿、线上点进去是空页。
            // 第 2 条：studio gitlink 必须已推到共享远端，否则干净 agent 上 submodule update 直接失败。
            param("script.content", """
                set -eu
                node studio/scripts/feature-package-check/cli.mjs
                bash studio/scripts/verify-submodule-pin.sh
                echo "前端静态门禁通过"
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
                # 未登记对外域名时回归本机站点端口：否则 public 为空，curl 直接失败，
                # 新应用第一次发布必然报红。
                public="${KOTLIN_DOLLAR}{APPLICATION_PUBLIC_BASE_URL:-http://127.0.0.1:${ports.web}}"
                curl --fail --silent --show-error --retry 10 --retry-delay 2 \\
                    "${KOTLIN_DOLLAR}{public%/}/index"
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
            param("triggerRules", "${triggerRules}")
        }
    }

    artifactRules = "${frontendSource}/dist/**/* => frontend"

    requirements {
        // exists() 只匹配 agent 环境属性，不能用来查构建自身参数（否则会出现「没有可用 agent」）。
        equals("teamcity.agent.name", "${agent}")
        exists("env.HOME")
    }
})

object ApplicationFrontendProductionDeployment : BuildType({
    id("Application_${idFragment}_Frontend_Production_Deploy")
    name = "Deploy ${app} frontend (prod)"
    description = "安装依赖、构建前端、部署 prod 环境并回归公开入口（不运行测试）。"

    paused = true

    params {
        param("env.APPLICATION_ID", "${app}")
        param("env.APPLICATION_PROFILE", "prod")
        param("env.APPLICATION_DEPLOY_DIR", "/root/DockerCompose/${app}-prod")
        param("env.APPLICATION_PUBLIC_BASE_URL", "")
        param("env.APPLICATION_FRONTEND_DEPLOY_COMMAND", """${deployCommandProd}""")
    }

    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        // 与 dev 一致：保留 ui/node_modules，submodule 由构建步骤显式同步。
        cleanCheckout = false
        checkoutDir = "application-${app}-frontend-prod"
    }

    steps {
        step {
            name = "同步源码与 submodule（保留 node_modules）"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                # cleanCheckout=false 时 TeamCity 只做增量更新主仓库，不会动 submodule：
                # studio 是 submodule，不显式同步就会拿着上一轮的 studio/packages 页面包构建。
                git submodule sync --recursive
                git submodule update --init --recursive --force
                git submodule foreach --recursive 'git reset --hard --quiet && git clean -dff --quiet'
                # 不带 -x：node_modules 在 .gitignore 里，可以跨构建保留。
                git reset --hard --quiet
                git clean -dff --quiet
                echo "源码同步完成，保留 node_modules"
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "安装前端依赖"
            type = "simpleRunner"
            param("script.content", """
                set -eu
                cd -- '${frontendSource}'
                stamp=node_modules/.lockfile.sha256
                want="${KOTLIN_DOLLAR}(sha256sum package-lock.json | cut -d' ' -f1)"
                if [ -f "${KOTLIN_DOLLAR}stamp" ] && [ "${KOTLIN_DOLLAR}want" = "${KOTLIN_DOLLAR}(cat ${KOTLIN_DOLLAR}stamp)" ]; then
                    echo "package-lock.json 未变化，复用检出目录里的 node_modules"
                else
                    npm ci
                    printf '%s\n' "${KOTLIN_DOLLAR}want" > "${KOTLIN_DOLLAR}stamp"
                fi
            """.trimIndent())
            param("teamcity.step.mode", "default")
            param("use.custom.script", "true")
        }
        step {
            name = "前端静态门禁（功能包自包含 + submodule pin）"
            type = "simpleRunner"
            // 在仓库根跑，两个脚本都在 studio 子模块里，随 studio 一起分发给每个应用。
            // 第 1 条：一个功能 = 一个包 = 装一个依赖就完整组装；尤其「后端下发的菜单页面必须由
            // 宿主真的装了的页面包提供」——包拆好了却忘了加依赖时，构建与 CI 全绿、线上点进去是空页。
            // 第 2 条：studio gitlink 必须已推到共享远端，否则干净 agent 上 submodule update 直接失败。
            param("script.content", """
                set -eu
                node studio/scripts/feature-package-check/cli.mjs
                bash studio/scripts/verify-submodule-pin.sh
                echo "前端静态门禁通过"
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
                # 未登记对外域名时回归本机站点端口：否则 public 为空，curl 直接失败，
                # 新应用第一次发布必然报红。
                public="${KOTLIN_DOLLAR}{APPLICATION_PUBLIC_BASE_URL:-http://127.0.0.1:${ports.web}}"
                curl --fail --silent --show-error --retry 10 --retry-delay 2 \\
                    "${KOTLIN_DOLLAR}{public%/}/index"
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
        equals("teamcity.agent.name", "${agent}")
        exists("env.HOME")
    }
})
`;
}
