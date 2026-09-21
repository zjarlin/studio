import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isSeq, parseDocument } from "yaml";
import {
  PLATFORM_ARTIFACTS,
  catalogReference,
  publishedContributorCoordinates,
  publishedContributorIds,
  publishedDependencies,
} from "./infrastructure.js";

export const STUDIO_MODULES = ["./studio/build-tools/*", "./studio/lib/*/*", "./studio/lib/full-stack-*", "./studio/apps/client-contract"];
export const STUDIO_PLUGINS = [
  "./studio/build-tools/source-generation",
  "./studio/build-tools/dto-analysis",
];
const NEW_WORKSPACE_MODULES = ["./apps/*", "./lib/*", "./lib/*/*", ...STUDIO_MODULES];
const CONTRIBUTOR_FILE = path.join("src", "main", "resources", "META-INF", "code-studio", "contributor.json");
const CONTRIBUTOR_MIGRATIONS = path.join("src", "main", "lowcode-metadata", "db", "studio", "migration");
const METADATA_SNAPSHOT = path.join("src", "main", "lowcode-metadata", "metadata.json");
const APPLICATION_SOURCE_DEPENDENCIES = [
  "//studio/lib/business-controller/impl-business-controller-ktor",
  "//studio/lib/cache/impl-cache-ktor",
  "//studio/lib/captcha/impl-captcha-ktor",
  "//studio/lib/core/impl-application-ktor",
  "//studio/lib/database/impl-database-ktor",
  "//studio/lib/object-storage/impl-object-storage-postgresql",
  "//studio/lib/openapi/impl-openapi-ktor",
  "//studio/lib/security/impl-security-ktor",
  "//studio/lib/studio/impl-studio-ktor",
  "//studio/lib/system/file",
  "//studio/lib/system/logger",
  "//studio/lib/system/message",
  "//studio/lib/system/tenant",
  "//studio/lib/system/user",
  "//studio/lib/web/impl-web-ktor",
];
const APPLICATION_SOURCE_CONTRIBUTORS = ["system-file", "system-logger", "system-message", "system-tenant", "system-user"];
// 可选领域预设：只装配通用脚手架之外的能力，宿主与业务库职责边界保持不变。
export const APPLICATION_PRESETS = Object.freeze(["none", "iot"]);
const IOT_PRESET_DEPENDENCIES = [
  "//studio/lib/biz/biz-project",
  "//studio/lib/biz/iot",
  "//studio/lib/iot/device-simulator",
  "//studio/lib/iot/impl-iot-modbus",
  "//studio/lib/iot/impl-iot-s7",
  "//studio/lib/iot/impl-iot-sixin",
  "//studio/lib/iot/impl-iot-xunrao",
  "//studio/lib/iot/protocol-reader",
  "//studio/lib/system/area",
];
// iot 预设新增的可选运行时贡献者；这些不在默认脚手架里。
const IOT_PRESET_CONTRIBUTORS = ["biz-project", "iot", "system-area"];

export function resolveApplicationPreset(preset) {
  const value = (preset ?? "none").trim();
  if (!APPLICATION_PRESETS.includes(value)) {
    throw new Error(`--preset must be one of ${APPLICATION_PRESETS.join(", ")}`);
  }
  return value;
}

function presetDependencies(preset) {
  return preset === "iot" ? IOT_PRESET_DEPENDENCIES : [];
}

function presetContributors(preset) {
  return preset === "iot" ? IOT_PRESET_CONTRIBUTORS : [];
}

// iot 预设的应用生命周期：采集调度与模拟器回收/停机。宿主只负责协程生命周期，
// 协议与业务规则仍留在 //studio/lib/biz/iot 与 //studio/lib/iot。
function presetApplicationFiles(packageName, packageDirectory, preset) {
  if (preset !== "iot") {
    return [];
  }
  return [
    [path.join(packageDirectory, "CollectionStarter.kt"), renderCollectionStarter(packageName)],
    [path.join(packageDirectory, "SimulationStarter.kt"), renderSimulationStarter(packageName)],
    [path.join(packageDirectory, "SimulationEngine.kt"), renderSimulationEngine(packageName)],
  ];
}

function renderSimulationEngine(packageName) {
  return `package ${packageName}

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single
import site.addzero.iot.simulation.DeviceSimulator
import site.addzero.iot.simulation.DeviceSimulators
import site.addzero.iot.simulation.SimulatorRuntimeOptions

/** iot 预设：把设备模拟器 SPI 绑定为 Koin 单例，供 SimulatorService 与控制器注入。 */
@Single
class SimulationEngine(config: ApplicationConfig) : DeviceSimulator by DeviceSimulators.create(
    SimulatorRuntimeOptions(
        serialBridgeExecutable = config.propertyOrNull("app.simulator.serialBridge")?.getString() ?: "socat",
    ),
)
`;
}

function renderCollectionStarter(packageName) {
  return `package ${packageName}

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.ApplicationStopping
import io.ktor.server.config.ApplicationConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineName
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyRuntime
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.starter.database.DatabaseStarter

/** iot 预设：在应用启动后按秒轮询装配运行，停机时取消协程。 */
@Single
class CollectionStarter(
    private val runtime: AssemblyRuntime,
    private val config: ApplicationConfig,
    private val databaseConfig: DatabaseConfigSpi,
) : AppStarter {
    override val order = 210
    override val dependsOn = setOf(DatabaseStarter::class)
    override val enabled: Boolean
        get() = databaseConfig.enabled &&
            (config.propertyOrNull("app.collection.enabled")?.getString()?.toBooleanStrict() ?: true)

    override fun install(target: Application) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineName("device-collection"))
        target.monitor.subscribe(ApplicationStarted) {
            scope.launch {
                while (isActive) {
                    try {
                        runtime.run()
                    } catch (error: CancellationException) {
                        throw error
                    } catch (error: Exception) {
                        target.environment.log.error("设备采集调度失败", error)
                    }
                    delay(1000)
                }
            }
        }
        target.monitor.subscribe(ApplicationStopping) { scope.cancel() }
    }
}
`;
}

function renderSimulationStarter(packageName) {
  return `package ${packageName}

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.ApplicationStopping
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.koin.core.annotation.Single
import site.addzero.biz.iot.simulation.SimulatorService
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.starter.database.DatabaseStarter

/** iot 预设：周期性回收模拟器状态，停机时关闭所有模拟器。 */
@Single
class SimulationStarter(
    private val simulator: SimulatorService,
    private val databaseConfig: DatabaseConfigSpi,
) : AppStarter {
    override val dependsOn = setOf(DatabaseStarter::class)
    override val enabled: Boolean
        get() = databaseConfig.enabled

    override fun install(target: Application) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        target.monitor.subscribe(ApplicationStarted) {
            scope.launch {
                while (isActive) {
                    delay(5000)
                    try {
                        simulator.reap()
                    } catch (error: CancellationException) {
                        throw error
                    } catch (error: Exception) {
                        target.environment.log.error("模拟器状态检查失败", error)
                    }
                }
            }
        }
        target.monitor.subscribe(ApplicationStopping) {
            scope.cancel()
            runBlocking { simulator.shutdown() }
        }
    }
}
`;
}
// 业务库承载元数据生成的实体、Service 与 Controller，需要持久化、DI 与 HTTP 契约模板。
const LIBRARY_SOURCE_APPLY = [
  "//studio/build-config/persistence.module-template.yaml",
  "//studio/build-config/code-studio.module-template.yaml",
  "//studio/build-config/dependency-injection.module-template.yaml",
  "//studio/build-config/http-contract.module-template.yaml",
];
const LIBRARY_SOURCE_DEPENDENCIES = [
  "//studio/lib/crud/platform-crud",
  "//studio/lib/dictionary/translation",
  "//studio/lib/lowcode/lowcode-runtime: exported",
  "//studio/lib/system/audit-model: exported",
  "//studio/lib/web/web-runtime",
];
const LIBRARY_SOURCE_PROCESSORS = ["//studio/lib/dictionary/translation"];
const LIBRARY_PUBLISHED_ARTIFACTS = [
  "crud",
  "dictionary-translation",
  "lowcode",
  "persistence",
  "starter-database",
  "web",
];

export function renderLibraryModule(mainClass, infrastructure = { mode: "source" }) {
  const applySource = LIBRARY_SOURCE_APPLY.map((template) => `  - ${template}`).join("\n");
  // published 模式不能引用 //studio/lib 源码模块，否则工作区会被判定为混合模式。
  const dependencies = infrastructure.mode === "published"
    ? [
      `bom: $libs.${catalogReference(PLATFORM_ARTIFACTS.bom.alias)}`,
      ...LIBRARY_PUBLISHED_ARTIFACTS.map((artifact) => `$libs.${catalogReference(artifact)}`),
    ]
    : LIBRARY_SOURCE_DEPENDENCIES;
  const dependencySource = dependencies.map((dependency) => `  - ${dependency}`).join("\n");
  const kspSection = infrastructure.mode === "published"
    ? ""
    : `    ksp:
      processors:
${LIBRARY_SOURCE_PROCESSORS.map((processor) => `        - ${processor}`).join("\n")}
`;
  return `product: jvm/lib

apply:
${applySource}

dependencies:
${dependencySource}

settings:
  kotlin:
    compilerPlugins:
      - id: io.insert-koin.compiler.plugin
        dependency: $libs.koin.compiler.plugin
        options:
          compileSafety: "true"
          unsafeDslChecks: "true"
          skipDefaultValues: "true"
          moduleId: ":${mainClass}"
          logSeverity: info
          versionCheckSeverity: info
${kspSection}`;
}

function applicationHostTemplate(fileName, values = {}) {
  const source = readFileSync(new URL(`../templates/application-host/${fileName}`, import.meta.url), "utf8");
  return source.replace(/\{\{([A-Z_]+)\}\}/g, (_marker, name) => {
    if (values[name] === undefined) {
      throw new Error(`application host template ${fileName} requires ${name}`);
    }
    return values[name];
  });
}

function parseYamlDocument(source, fileName) {
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    throw new Error(`${fileName} is not valid YAML: ${document.errors[0].message}`);
  }
  return document;
}

function stringSequence(document, key) {
  let sequence = document.get(key, true);
  if (sequence == null) {
    document.set(key, document.createNode([]));
    sequence = document.get(key, true);
  }
  if (!isSeq(sequence)) {
    throw new Error(`project.yaml ${key} must be a YAML sequence`);
  }
  return sequence;
}

function sequenceValues(sequence) {
  return sequence.items.map((item) => String(item.toJSON()));
}

function appendMissing(sequence, requested) {
  const existing = new Set(sequenceValues(sequence));
  for (const value of requested) {
    if (!existing.has(value)) {
      sequence.add(value);
      existing.add(value);
    }
  }
}

export function renderProjectYaml(
  source,
  requestedModules,
  fileExists,
  requestedPlugins = [],
  newWorkspaceModules = NEW_WORKSPACE_MODULES,
) {
  const document = parseYamlDocument(source, "project.yaml");
  const modules = stringSequence(document, "modules");
  const moduleDefaults = fileExists ? requestedModules : newWorkspaceModules;
  appendMissing(modules, moduleDefaults);
  if (!fileExists || requestedPlugins.length > 0) {
    const plugins = stringSequence(document, "plugins");
    const pluginDefaults = fileExists ? requestedPlugins : STUDIO_PLUGINS;
    appendMissing(plugins, pluginDefaults);
  }
  return document.toString({ lineWidth: 0 });
}

function globPattern(pattern) {
  const marker = "\u0000";
  const escaped = pattern
    .replace(/^\.\//, "")
    .replaceAll("**", marker)
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replaceAll("*", "[^/]+")
    .replaceAll(marker, ".*");
  return new RegExp(`^${escaped}$`);
}

export function isModuleRegistered(projectSource, relativeModulePath) {
  const document = parseYamlDocument(projectSource, "project.yaml");
  const modules = stringSequence(document, "modules");
  const normalized = relativeModulePath.replace(/^\.\//, "");
  return sequenceValues(modules).some((candidate) => globPattern(candidate).test(normalized));
}

export function isPluginRegistered(projectSource, pluginPath) {
  const document = parseYamlDocument(projectSource, "project.yaml");
  const plugins = stringSequence(document, "plugins");
  return sequenceValues(plugins).includes(pluginPath);
}

export function renderGitignore(source) {
  const lines = source.split(/\r?\n/);
  const missing = ["/studio/", ".code-studio/local.yaml"].filter((entry) => !lines.includes(entry));
  if (missing.length === 0) {
    return source;
  }
  const prefix = source.length === 0 || source.endsWith("\n") ? source : `${source}\n`;
  return `${prefix}${missing.join("\n")}\n`;
}

export function renderLocalConfig({ url, username, password } = {}) {
  const scalar = (value, environmentName) => JSON.stringify(value ?? `\${${environmentName}}`);
  return `database:\n  url: ${scalar(url, "DB_JDBC_URL")}\n  username: ${scalar(username, "DB_USERNAME")}\n  password: ${scalar(password, "DB_PASSWORD")}\n`;
}

export function renderTargetProfile(existingSource) {
  if (existingSource !== undefined) {
    const profile = JSON.parse(existingSource);
    const legacy = profile?.id === "default"
      && Object.keys(profile).length === 3
      && profile.symbols !== null
      && typeof profile.symbols === "object"
      && !Array.isArray(profile.symbols)
      && Object.keys(profile.symbols).length === 0
      && Array.isArray(profile.capabilities)
      && profile.capabilities.length === 0;
    if (!legacy) {
      return existingSource;
    }
  }
  return readFileSync(new URL("../../../.code-studio/target-profile.json", import.meta.url), "utf8");
}

export function renderCreateApplicationRunConfiguration() {
  return `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Code Studio - 创建应用" type="NodeJSConfigurationType" application-parameters="add app &quot;$Prompt:应用模块名:my-app$&quot;" path-to-js-file="$PROJECT_DIR$/studio/packages/cli/bin/code-studio.js" working-dir="$PROJECT_DIR$">
    <method v="2" />
  </configuration>
</component>
`;
}

export function renderContributorIndex(root, contributors = readContributors(root), additional = {}) {
  const entries = contributors
    .map((contributor) => [
      contributor.id,
      path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep).join("/"),
    ])
    .concat(Object.entries(additional))
    .sort(([left], [right]) => left.localeCompare(right));
  if (new Set(entries.map(([id]) => id)).size !== entries.length) {
    throw new Error("contributor index contains duplicate IDs");
  }
  return `${JSON.stringify({
    formatVersion: 1,
    contributors: Object.fromEntries(entries),
  }, null, 2)}\n`;
}

export async function writeIfChanged(file, content, dryRun, output) {
  const current = existsSync(file) ? await readFile(file, "utf8") : undefined;
  if (current === content) {
    return false;
  }
  output(`${dryRun ? "would write" : "write"} ${file}`);
  if (!dryRun) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return true;
}

export function findWorkspace(start) {
  let current = path.resolve(start);
  while (true) {
    if (existsSync(path.join(current, "project.yaml"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      throw new Error("no Kotlin Toolchain project found (project.yaml is missing)");
    }
    current = parent;
  }
}

export function normalizeModuleName(value) {
  const normalized = value.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  const segments = normalized.split("/");
  const valid = segments.length > 0 && segments.every((segment) => /^[a-z][a-z0-9-]*$/.test(segment));
  if (!valid) {
    throw new Error("module name must contain lowercase letters, digits, hyphens, or path separators");
  }
  return segments;
}

export function contributorId(segments) {
  return segments.join(".");
}

export function renderModule(
  kind,
  mainClass,
  dependencies = [],
  contributorClasspath = [],
  contributesMetadata = true,
) {
  const product = kind === "app" ? "jvm/app" : "jvm/lib";
  const template = contributesMetadata
    ? "//studio/build-config/code-studio.module-template.yaml"
    : "//studio/build-config/common-jvm.module-template.yaml";
  const base = `product: ${product}\n\napply:\n  - ${template}\n`;
  if (dependencies.length === 0 && kind !== "app") {
    return base;
  }
  const dependencySource = [...new Set(dependencies)]
    .sort((left, right) => {
      const leftBom = left.startsWith("bom: ");
      const rightBom = right.startsWith("bom: ");
      return leftBom === rightBom ? left.localeCompare(right) : leftBom ? -1 : 1;
    })
    .map((dependency) => `  - ${dependency}`)
    .join("\n");
  const pluginSettings = contributorClasspath.length === 0
    ? ""
    : `\nplugins:\n  source-generation:\n    contributorClasspath:\n${contributorClasspath
      .map((dependency) => `      - ${dependency}`)
      .join("\n")}\n`;
  if (kind === "app") {
    return applicationHostTemplate("module.yaml.tpl", {
      METADATA_TEMPLATE: template,
      DEPENDENCIES: dependencySource,
      CONTRIBUTOR_CONFIGURATION: pluginSettings.trimEnd(),
      MAIN_CLASS: mainClass,
    });
  }
  return `${base}\ndependencies:\n${dependencySource}\n${pluginSettings}`;
}

export function renderContributor(id, requires = []) {
  return `${JSON.stringify({
    formatVersion: 1,
    id,
    migrationLocation: `classpath:db/studio/metadata/${id}`,
    requires: [...new Set(requires)].sort(),
  }, null, 2)}\n`;
}

export function renderEmptyMetadataSnapshot(id, requires = []) {
  return `${JSON.stringify({
    formatVersion: 1,
    contributorId: id,
    contributorIds: [...new Set([id, ...requires])].sort(),
    metadata: {
      models: [],
      dtoDefinitions: [],
      routeBindings: [],
      contracts: [],
      features: [],
      dictionaries: [],
      constantGroups: [],
    },
  }, null, 2)}\n`;
}

function initialMigrationName(id) {
  const stableId = id.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return `R__${stableId}_contributor.sql`;
}

function renderInitialMigration() {
  return "-- Keeps an empty contributor migration location resolvable.\nSELECT '${contributorId}';\n";
}

function kotlinPackageSegment(segment) {
  return segment.replaceAll("-", "_");
}

export function renderApplication(packageName) {
  return applicationHostTemplate("Application.kt.tpl", { PACKAGE_NAME: packageName });
}

export function renderDevelopmentLogging() {
  return `<configuration>
    <appender name="console" class="ch.qos.logback.core.ConsoleAppender">
        <encoder>
            <pattern>%date{HH:mm:ss.SSS} %-5level %logger{36} - %msg%n</pattern>
        </encoder>
    </appender>

    <logger name="com.zaxxer.hikari" level="WARN"/>
    <logger name="org.flywaydb" level="ERROR"/>

    <root level="INFO">
        <appender-ref ref="console"/>
    </root>
</configuration>
`;
}

export function scaffoldFiles(root, kind, segments, options = {}) {
  const category = kind === "app" ? "apps" : "lib";
  const directory = path.join(root, category, ...segments);
  const id = options.id ?? contributorId(segments);
  const packageName = ["application", ...segments.map(kotlinPackageSegment)].join(".");
  const packageDirectory = path.join(directory, "src", "main", "kotlin", ...packageName.split("."));
  const hostValues = {
    PACKAGE_NAME: packageName,
    APPLICATION_ID: id,
    MODULE_NAME: segments.at(-1),
    CAPTCHA_WATERMARK: JSON.stringify(`$CAPTCHA_WATERMARK:${options.captchaWatermark ?? id}`),
  };
  const applicationFiles = kind === "app"
    ? [
      [path.join(packageDirectory, "Application.kt"), renderApplication(packageName)],
      ...presetApplicationFiles(packageName, packageDirectory, options.preset),
      [path.join(packageDirectory, "README.md"), `# ${id} Application\n\n宿主入口复用 Koin 与 AppStarter；配置与运行说明见模块根目录 README.md。\n`],
      [path.join(directory, "README.md"), applicationHostTemplate("README.md.tpl", hostValues)],
      [path.join(directory, "src", "main", "resources", "application.yaml"), applicationHostTemplate("application.yaml.tpl", hostValues)],
      [path.join(directory, "src", "main", "resources", "config", "common.yaml"), applicationHostTemplate("common.yaml.tpl", hostValues)],
      [path.join(directory, "src", "main", "resources", "config", "dev", "application.yaml"), applicationHostTemplate("dev.yaml.tpl")],
      [path.join(directory, "src", "main", "resources", "config", "prod", "application.yaml"), applicationHostTemplate("prod.yaml.tpl")],
      [path.join(directory, "src", "main", "resources", "logback.xml"), renderDevelopmentLogging()],
      [path.join(directory, "docker-compose.yml"), applicationHostTemplate("docker-compose.yml.tpl")],
    ]
    : [];
  const moduleContent = kind === "app"
    ? renderModule(
      kind,
      `${packageName}.ApplicationKt`,
      options.dependencies,
      options.contributorClasspath,
      options.contributesMetadata !== false,
    )
    : options.contributesMetadata === false
      ? renderModule(kind, undefined, options.dependencies, options.contributorClasspath, false)
      : renderLibraryModule(segments.at(-1), options.infrastructure);
  const contributorFiles = options.contributesMetadata === false
    ? []
    : [
      [path.join(directory, CONTRIBUTOR_FILE), renderContributor(id, options.requires)],
      [path.join(directory, CONTRIBUTOR_MIGRATIONS, initialMigrationName(id)), renderInitialMigration()],
      [path.join(directory, METADATA_SNAPSHOT), renderEmptyMetadataSnapshot(id, options.requires)],
    ];
  return {
    id,
    contributesMetadata: options.contributesMetadata !== false,
    shared: options.shared ?? false,
    relativeDirectory: path.posix.join(category, ...segments),
    directory,
    moduleFile: path.join(directory, "module.yaml"),
    contributorFile: path.join(directory, CONTRIBUTOR_FILE),
    files: new Map([
      [path.join(directory, "module.yaml"), moduleContent],
      [path.join(directory, "README.md"), `# ${id}\n\n${options.description ?? "Code Studio contributor."}\n`],
      ...contributorFiles,
      ...applicationFiles,
    ]),
  };
}

export function moduleScaffolds(root, kind, segments, infrastructure = { mode: "source" }, applicationOptions = {}) {
  if (kind === "library") {
    return [scaffoldFiles(root, kind, segments, { infrastructure })];
  }
  const librarySegments = [...segments.slice(0, -1), `${segments.at(-1)}-lib`];
  const applicationLibrary = scaffoldFiles(root, "library", librarySegments, { infrastructure });
  if (infrastructure.mode === "published") {
    const application = scaffoldFiles(root, kind, segments, {
      captchaWatermark: applicationOptions.captchaWatermark,
      dependencies: [`//${applicationLibrary.relativeDirectory}`, ...publishedDependencies()],
      requires: [applicationLibrary.id, ...publishedContributorIds()],
      contributorClasspath: publishedContributorCoordinates(infrastructure.platformVersion),
    });
    return [application, applicationLibrary];
  }
  const application = scaffoldFiles(root, kind, segments, {
    captchaWatermark: applicationOptions.captchaWatermark,
    preset: applicationOptions.preset,
    dependencies: [
      `//${applicationLibrary.relativeDirectory}`,
      ...APPLICATION_SOURCE_DEPENDENCIES,
      ...presetDependencies(applicationOptions.preset),
    ],
    requires: [
      applicationLibrary.id,
      ...APPLICATION_SOURCE_CONTRIBUTORS,
      ...presetContributors(applicationOptions.preset),
    ],
  });
  return [application, applicationLibrary];
}

export function assertScaffoldAvailable(scaffold) {
  for (const file of scaffold.files.keys()) {
    if (existsSync(file)) {
      throw new Error(`${file} already exists`);
    }
  }
  if (!existsSync(scaffold.directory)) {
    return;
  }
  if (readdirSync(scaffold.directory).length > 0) {
    throw new Error(`${scaffold.directory} is not empty`);
  }
}

export function assertSharedLibraryCompatible(scaffold) {
  if (!existsSync(scaffold.moduleFile)) {
    return false;
  }
  if (scaffold.contributesMetadata || existsSync(scaffold.contributorFile)) {
    throw new Error(`${scaffold.directory} conflicts with the non-contributor infrastructure library`);
  }
  const moduleSource = readFileSync(scaffold.moduleFile, "utf8");
  if (!/^product:\s+jvm\/lib\s*$/m.test(moduleSource)) {
    throw new Error(`${scaffold.moduleFile} is not a jvm/lib module`);
  }
  if (moduleSource.includes("code-studio.module-template.yaml")) {
    throw new Error(`${scaffold.moduleFile} enables source generation for a non-contributor library`);
  }
  return true;
}

function findContributorFiles(directory, result) {
  if (!existsSync(directory)) {
    return;
  }
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if ([".git", "build", "node_modules"].includes(entry.name)) {
      continue;
    }
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      findContributorFiles(child, result);
    } else if (entry.name === "contributor.json" && child.endsWith(CONTRIBUTOR_FILE)) {
      result.push(child);
    }
  }
}

export function readContributors(root, externalContributors = []) {
  const files = [];
  findContributorFiles(path.join(root, "apps"), files);
  findContributorFiles(path.join(root, "lib"), files);
  findContributorFiles(path.join(root, "studio", "lib"), files);
  const contributors = files.sort().map((file) => {
    let value;
    try {
      value = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      throw new Error(`${file} is not valid JSON: ${error.message}`);
    }
    if (value.formatVersion !== 1 || typeof value.id !== "string" || typeof value.migrationLocation !== "string" || !Array.isArray(value.requires)) {
      throw new Error(`${file} does not match contributor formatVersion 1`);
    }
    if (!value.requires.every((dependency) => typeof dependency === "string")) {
      throw new Error(`${file} requires must contain contributor IDs`);
    }
    return { ...value, file };
  });

  const byId = new Map();
  for (const contributor of contributors) {
    if (byId.has(contributor.id)) {
      throw new Error(`duplicate contributor id ${contributor.id}`);
    }
    byId.set(contributor.id, contributor);
  }
  const externalIds = new Set(externalContributors.map((contributor) => contributor.id));
  for (const contributor of externalContributors) {
    if (byId.has(contributor.id)) {
      throw new Error(`contributor id ${contributor.id} exists in source and published infrastructure`);
    }
  }
  for (const contributor of contributors) {
    for (const dependency of contributor.requires) {
      if (!byId.has(dependency) && !externalIds.has(dependency)) {
        throw new Error(`${contributor.id} requires missing contributor ${dependency}`);
      }
    }
  }
  assertAcyclicContributors(contributors);
  assertContributorMigrations(contributors);
  return contributors;
}

export function assertUniqueApplicationRoots(root, contributors, externalContributors = []) {
  const contributorsById = new Map(
    [...externalContributors, ...contributors].map((contributor) => [contributor.id, contributor]),
  );
  const applications = contributors.filter((contributor) =>
    path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep)[0] === "apps");
  for (const application of applications) {
    const closure = new Map();
    const pending = [application.id];
    while (pending.length > 0) {
      const id = pending.pop();
      if (closure.has(id)) {
        continue;
      }
      const contributor = contributorsById.get(id);
      if (!contributor) {
        throw new Error(`${application.id} requires missing contributor ${id}`);
      }
      closure.set(id, contributor);
      pending.push(...contributor.requires);
    }
    const requiredIds = new Set(Array.from(closure.values()).flatMap((contributor) => contributor.requires));
    const roots = Array.from(closure.keys()).filter((id) => !requiredIds.has(id)).sort();
    if (roots.length !== 1 || roots[0] !== application.id) {
      throw new Error(`${application.id} contributor closure must have one root; found ${roots.join(", ") || "<none>"}`);
    }
  }
}

function assertContributorMigrations(contributors) {
  const versions = new Map();
  const repeatables = new Map();
  for (const contributor of contributors) {
    const expectedLocation = `classpath:db/studio/metadata/${contributor.id}`;
    if (contributor.migrationLocation !== expectedLocation) {
      throw new Error(`${contributor.file} migrationLocation must be ${expectedLocation}`);
    }
    const moduleDirectory = contributorModuleDirectory(contributor.file);
    const migrationDirectory = path.join(moduleDirectory, CONTRIBUTOR_MIGRATIONS);
    if (!existsSync(migrationDirectory) || !statSync(migrationDirectory).isDirectory()) {
      throw new Error(`${contributor.id} has no ${CONTRIBUTOR_MIGRATIONS}`);
    }
    for (const file of sqlFiles(migrationDirectory)) {
      const name = path.basename(file);
      const versioned = /^V(.+)__[^/]+\.sql$/.exec(name);
      const repeatable = /^R__([^/]+)\.sql$/.exec(name);
      if (!versioned && !repeatable) {
        throw new Error(`${file} is not a valid Flyway migration name`);
      }
      if (repeatable) {
        const description = repeatable[1].toLowerCase();
        const previous = repeatables.get(description);
        if (previous) {
          throw new Error(`Flyway repeatable ${description} conflicts between ${previous} and ${file}`);
        }
        repeatables.set(description, file);
        continue;
      }
      const version = versioned[1].replace(/[._]/g, ".");
      const previous = versions.get(version);
      if (previous) {
        throw new Error(`Flyway version ${version} conflicts between ${previous} and ${file}`);
      }
      versions.set(version, file);
    }
  }
}

export function contributorModuleDirectory(manifest) {
  return path.resolve(path.dirname(manifest), "../../../../..");
}

function sqlFiles(directory) {
  const result = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      result.push(...sqlFiles(child));
    } else if (entry.name.endsWith(".sql")) {
      result.push(child);
    }
  }
  return result.sort();
}

function assertAcyclicContributors(contributors) {
  const contributorIds = new Set(contributors.map((contributor) => contributor.id));
  const remaining = new Map(contributors.map((contributor) => [
    contributor.id,
    new Set(contributor.requires.filter((dependency) => contributorIds.has(dependency))),
  ]));
  let removed;
  do {
    removed = 0;
    for (const [id, dependencies] of remaining) {
      if (dependencies.size === 0) {
        remaining.delete(id);
        for (const pending of remaining.values()) {
          pending.delete(id);
        }
        removed += 1;
      }
    }
  } while (removed > 0);

  if (remaining.size > 0) {
    throw new Error(`contributor dependency cycle: ${Array.from(remaining.keys()).sort().join(", ")}`);
  }
}

export function resolveModule(root, input) {
  const normalized = input.replace(/^\/\//, "").replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  const direct = path.join(root, normalized);
  if (existsSync(path.join(direct, "module.yaml"))) {
    return normalized;
  }

  const relativeCandidates = ["apps", "lib"]
    .map((category) => path.posix.join(category, normalized))
    .filter((candidate) => existsSync(path.join(root, candidate, "module.yaml")));
  if (relativeCandidates.length === 1) {
    return relativeCandidates[0];
  }
  if (relativeCandidates.length > 1) {
    throw new Error(`module ${input} is ambiguous: ${relativeCandidates.join(", ")}`);
  }

  const candidates = [];
  for (const category of ["apps", "lib"]) {
    const directory = path.join(root, category);
    if (!existsSync(directory)) {
      continue;
    }
    findModulesNamed(directory, input, root, candidates);
  }
  if (candidates.length === 0) {
    throw new Error(`module ${input} was not found`);
  }
  if (candidates.length > 1) {
    throw new Error(`module ${input} is ambiguous: ${candidates.join(", ")}`);
  }
  return candidates[0];
}

function findModulesNamed(directory, name, root, candidates) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || ["build", "generated"].includes(entry.name)) {
      continue;
    }
    const child = path.join(directory, entry.name);
    if (entry.name === name && existsSync(path.join(child, "module.yaml"))) {
      candidates.push(path.relative(root, child).split(path.sep).join("/"));
    }
    findModulesNamed(child, name, root, candidates);
  }
}

export function moduleContributor(root, relativeModule) {
  const file = path.join(root, relativeModule, CONTRIBUTOR_FILE);
  if (!existsSync(file)) {
    throw new Error(`${relativeModule} has no ${CONTRIBUTOR_FILE}`);
  }
  const contributor = JSON.parse(readFileSync(file, "utf8"));
  if (typeof contributor.id !== "string") {
    throw new Error(`${file} has no contributor id`);
  }
  return contributor;
}

export function isDirectoryNonEmpty(directory) {
  return existsSync(directory) && statSync(directory).isDirectory() && readdirSync(directory).length > 0;
}
