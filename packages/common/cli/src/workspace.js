import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isSeq, parseDocument } from "yaml";
import { SCRIPTS_README } from "./deployment-scaffold.js";
import {
  PLATFORM_ARTIFACTS,
  catalogReference,
  publishedContributorCoordinates,
  publishedContributorIds,
  publishedDependencies,
} from "./infrastructure.js";

// 复用后端库统一在 studio/lib/{biz,system,common}/<name>；
// studio/packages/{biz,system,common}/<name> 是前端复用包，由 Vite/pnpm 消费，不登记为 Kotlin 模块。
// IoT 的业务聚合与协议驱动融合在 studio/lib/biz/iot/ 下（module.yaml 与子模块同级），
// 因此 biz/iot 需要额外一层通配。
export const STUDIO_NESTED_LIBRARIES = ["./studio/lib/biz/iot/*", "./studio/lib/common/*/*"];
export const STUDIO_MODULES = [
  "./studio/build-tools/*",
  "./studio/lib/biz/*",
  ...STUDIO_NESTED_LIBRARIES,
  "./studio/lib/system/*",
];
export const STUDIO_PLUGINS = [
  "./studio/build-tools/source-generation",
  "./studio/build-tools/dto-analysis",
];
// studio 只提供可复用库、前端包和构建工具：studio/apps 已取消，studio/tools 也已取消。
// tools 里的 client-contract、dev-host 分别由运行时 OpenAPI（Studio 协议边界内的 /v3/api-docs）
// 与宿主自身 Studio（app.studio.editableContributors）取代，不再有第二套入口。
// 旧工作区在 init/upgrade 时自动把历史登记改成现行清单。
export const RETIRED_STUDIO_MODULE_PATHS = Object.freeze({
  "./studio/apps/client-contract": null,
  "./studio/apps/dev-host": null,
  "./studio/tools/client-contract": null,
  "./studio/tools/dev-host": null,
  "./studio/tools/*": null,
});
// 目录布局：flat 是新默认（backend/lib/ui/scripts 直接在仓库根），legacy 保留 apps/<app>/ui。
// flat 布局下一个仓库只有一个应用：backend 是 JVM 宿主，ui 是唯一管理端，lib/<name> 与 studio/lib 同构。
export const WORKSPACE_LAYOUTS = Object.freeze(["flat", "legacy"]);
const LAYOUT_MARKER = path.join(".code-studio", "layout");
export const FLAT_APPLICATION_DIRECTORY = "backend";
export const FLAT_FRONTEND_DIRECTORY = "ui";

export function resolveWorkspaceLayout(root, environment = process.env) {
  const marker = path.join(root, LAYOUT_MARKER);
  // 环境变量 CODE_STUDIO_LAYOUT 只影响「还没有布局标记且没有 apps 目录」的新工作区；
  // 已有工作区一律以 .code-studio/layout 或磁盘现状为准。
  const environmentLayout = (environment?.CODE_STUDIO_LAYOUT ?? process.env.CODE_STUDIO_LAYOUT ?? "").trim();
  if (environmentLayout && !WORKSPACE_LAYOUTS.includes(environmentLayout)) {
    throw new Error(`CODE_STUDIO_LAYOUT must be one of ${WORKSPACE_LAYOUTS.join(", ")}`);
  }
  const fallback = existsSync(path.join(root, "apps"))
    ? "legacy"
    : environmentLayout || "flat";
  if (!existsSync(marker)) {
    return fallback;
  }
  const value = readFileSync(marker, "utf8").trim();
  if (!value) {
    return fallback;
  }
  if (!WORKSPACE_LAYOUTS.includes(value)) {
    throw new Error(`${marker} must be one of ${WORKSPACE_LAYOUTS.join(", ")}`);
  }
  return value;
}

// flat 布局在仓库根补齐 scripts/ 与 docs/；legacy 布局仍把应用专属脚本放 apps/<app>/scripts。
// scripts/README.md 只有一份来源：deployment-scaffold 里带发布套件说明的版本。

const DOCS_README = `# docs

应用交付文档：需求、架构、验收与运维记录。

通用平台能力文档在 \`studio/docs\`；这里只放本应用特有的内容。
`;

export function flatWorkspaceDirectories(root) {
  const files = [];
  for (const [directory, content] of [
    [path.join(root, "scripts"), SCRIPTS_README],
    [path.join(root, "docs"), DOCS_README],
  ]) {
    if (!existsSync(directory)) {
      files.push([path.join(directory, "README.md"), content]);
      continue;
    }
    const readme = path.join(directory, "README.md");
    if (readdirSync(directory).length === 0) {
      files.push([readme, content]);
    }
  }
  return files;
}

export function renderLayout(layout) {
  if (!WORKSPACE_LAYOUTS.includes(layout)) {
    throw new Error(`layout must be one of ${WORKSPACE_LAYOUTS.join(", ")}`);
  }
  return `${layout}\n`;
}

export function newWorkspaceModules(layout, infrastructureMode = "source") {
  // published 模式的伴生库只有一层（lib/<name>），不再登记嵌套通配。
  const base = layout === "legacy"
    ? ["./apps/*", "./lib/*"]
    : ["./backend", "./lib/*"];
  return infrastructureMode === "published"
    ? [...base, ...STUDIO_MODULES]
    : [...base, "./lib/*/*", ...STUDIO_MODULES];
}

// 应用判据：legacy 是仓库根的 apps/*，flat 是仓库根的 backend（单一应用）。
export function isApplicationModulePath(relativeDirectory) {
  const segments = relativeDirectory.split("/");
  return segments[0] === "apps" || segments[0] === FLAT_APPLICATION_DIRECTORY;
}

export function frontendDirectory(root, relativeModule, layout = resolveWorkspaceLayout(root)) {
  return layout === "legacy" ? path.posix.join(relativeModule, "ui") : FLAT_FRONTEND_DIRECTORY;
}
const CONTRIBUTOR_FILE = path.join("src", "main", "resources", "META-INF", "code-studio", "contributor.json");
const CONTRIBUTOR_MIGRATIONS = path.join("src", "main", "lowcode-metadata", "db", "studio", "migration");
const APPLICATION_SOURCE_DEPENDENCIES = [
  "//studio/lib/common/banner/impl-banner-ktor",
  "//studio/lib/common/business-controller/impl-business-controller-ktor",
  "//studio/lib/common/cache/impl-cache-ktor",
  "//studio/lib/common/captcha/impl-captcha-ktor",
  "//studio/lib/common/core/impl-application-ktor",
  "//studio/lib/common/core/platform-core",
  "//studio/lib/common/database/impl-database-ktor",
  "//studio/lib/common/dictionary/translation",
  "//studio/lib/common/logging/impl-logging-ktor",
  "//studio/lib/common/object-storage/impl-object-storage-local",
  "//studio/lib/common/object-storage/impl-object-storage-postgresql",
  "//studio/lib/common/openapi/impl-openapi-ktor",
  "//studio/lib/common/scheduling/impl-scheduling-ktor",
  "//studio/lib/common/security/impl-security-ktor",
  "//studio/lib/common/studio/impl-studio-ktor",
  "//studio/lib/system/file",
  "//studio/lib/system/foundation",
  "//studio/lib/system/logger",
  "//studio/lib/system/message",
  "//studio/lib/system/tenant",
  "//studio/lib/system/user",
  "//studio/lib/common/web/impl-web-ktor",
];
const APPLICATION_SOURCE_CONTRIBUTORS = [
  "system-file",
  "system-foundation",
  "system-logger",
  "system-message",
  "system-tenant",
  "system-user",
];
// 可选领域预设：只装配通用脚手架之外的能力，宿主与业务库职责边界保持不变。
export const APPLICATION_PRESETS = Object.freeze(["none", "iot"]);
const IOT_PRESET_DEPENDENCIES = [
  "//studio/lib/biz/biz-project",
  "//studio/lib/biz/iot",
  "//studio/lib/biz/report",
  "//studio/lib/biz/scada",
  "//studio/lib/biz/iot/device-runtime",
  "//studio/lib/biz/iot/impl-iot-modbus",
  "//studio/lib/biz/iot/impl-iot-s7",
  "//studio/lib/biz/iot/impl-iot-sixin",
  "//studio/lib/biz/iot/impl-iot-xunrao",
  "//studio/lib/biz/iot/impl-iot-ktor",
  "//studio/lib/biz/iot/impl-iot-scada-ktor",
  "//studio/lib/biz/iot/protocol-reader",
  "//studio/lib/system/agent",
  "//studio/lib/system/area",
  "//studio/lib/system/mail",
  "//studio/lib/system/oauth2",
  "//studio/lib/system/sms",
];
// iot 预设新增的可选运行时贡献者；这些不在默认脚手架里。
const IOT_PRESET_CONTRIBUTORS = ["biz-project", "iot", "system-agent", "system-area", "system-mail", "system-oauth2", "system-sms"];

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

// 业务库承载元数据生成的实体、Service 与 Controller，需要持久化、DI 与 HTTP 契约模板。
const LIBRARY_SOURCE_APPLY = [
  "//studio/build-config/persistence.module-template.yaml",
  "//studio/build-config/code-studio.module-template.yaml",
  "//studio/build-config/dependency-injection.module-template.yaml",
  "//studio/build-config/http-contract.module-template.yaml",
];
const LIBRARY_SOURCE_DEPENDENCIES = [
  "//studio/lib/common/crud/platform-crud",
  "//studio/lib/common/dictionary/translation",
  "//studio/lib/common/lowcode/lowcode-runtime: exported",
  "//studio/lib/system/audit-model: exported",
  "//studio/lib/common/web/web-runtime",
];
const LIBRARY_SOURCE_PROCESSORS = ["//studio/lib/common/dictionary/translation"];
const LIBRARY_PUBLISHED_ARTIFACTS = [
  "crud",
  "dictionary-translation",
  "lowcode",
  "persistence",
  "starter-database",
  "web",
];

export function renderLibraryModule(mainClass, infrastructure = { mode: "source" }, moduleId) {
  const pluginModuleId = moduleId ?? `:lib:${mainClass}`;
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
          moduleId: "${pluginModuleId}"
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

// seq.add(value) 写入的是原始字符串，读回时可能拿到 Scalar 节点，也可能是字符串本身，两者都要能读。
function sequenceValues(sequence) {
  return sequence.items.map((item) => String(item && typeof item.toJSON === "function" ? item.toJSON() : item));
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
  workspaceModules = newWorkspaceModules("flat"),
) {
  const document = parseYamlDocument(source, "project.yaml");
  const modules = stringSequence(document, "modules");
  migrateRetiredModules(modules);
  const moduleDefaults = fileExists ? requestedModules : workspaceModules;
  appendMissing(modules, moduleDefaults);
  if (!fileExists || requestedPlugins.length > 0) {
    const plugins = stringSequence(document, "plugins");
    const pluginDefaults = fileExists ? requestedPlugins : STUDIO_PLUGINS;
    appendMissing(plugins, pluginDefaults);
  }
  return document.toString({ lineWidth: 0 });
}

// 退役路径映射到 null 表示「直接移除」，映射到字符串表示「换到新路径」。
function migrateRetiredModules(sequence) {
  const values = sequenceValues(sequence);
  if (!values.some((value) => Object.hasOwn(RETIRED_STUDIO_MODULE_PATHS, value))) {
    return;
  }
  const migrated = values
    .map((value) => (Object.hasOwn(RETIRED_STUDIO_MODULE_PATHS, value) ? RETIRED_STUDIO_MODULE_PATHS[value] : value))
    .filter((value) => value !== null)
    .filter((value, index, all) => all.indexOf(value) === index);
  sequence.items = migrated;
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

// 新项目首次 `git add` 之前就必须存在的忽略规则：构建产物、依赖目录与本地凭据不能进仓库。
// studio 是 git submodule（由 init 登记 .gitmodules + gitlink），不能再忽略：
// 忽略它就等于流水线 checkout 后没有 studio，构建/页面同步全部落空。
const BASELINE_GITIGNORE = [
  ".code-studio/local.yaml",
  ".gradle/",
  ".idea/",
  "*.iml",
  "build/",
  "**/build/",
  "**/node_modules/",
  "**/dist/",
  "*.log",
];

export function renderGitignore(source) {
  const lines = source.split(/\r?\n/);
  const missing = BASELINE_GITIGNORE.filter((entry) => !lines.includes(entry));
  if (missing.length === 0) {
    return source;
  }
  const prefix = source.length === 0 || source.endsWith("\n") ? source : `${source}\n`;
  return `${prefix}${missing.join("\n")}\n`;
}

export function renderLocalConfig({ url, username, password } = {}) {
  const scalar = (value, environmentName) => JSON.stringify(value ?? `\${${environmentName}}`);
  // metadataDatabase 与 database 同实例、独立 schema：元数据构建（生成源码、刷新 contributor）
  // 只读这一段，缺了它新工作区第一次 `./studio/kotlin build` 直接失败，不能让人再手写一遍。
  const target = scalar(url, "DB_JDBC_URL").replace(/\$\{DB_JDBC_URL\}/, "${METADATA_DB_JDBC_URL}");
  return `database:\n  url: ${scalar(url, "DB_JDBC_URL")}\n  username: ${scalar(username, "DB_USERNAME")}\n  password: ${scalar(password, "DB_PASSWORD")}\n`
    + `metadataDatabase:\n  url: ${target}\n  username: ${scalar(username, "METADATA_DB_USERNAME")}\n`
    + `  password: ${scalar(password, "METADATA_DB_PASSWORD")}\n  schema: "code_studio"\n`;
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
  return readFileSync(new URL("../../../../.code-studio/target-profile.json", import.meta.url), "utf8");
}

export function renderCreateApplicationRunConfiguration() {
  return `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Code Studio - 创建应用" type="NodeJSConfigurationType" application-parameters="add app &quot;$Prompt:应用模块名:my-app$&quot;" path-to-js-file="$PROJECT_DIR$/studio/packages/common/cli/bin/code-studio.js" working-dir="$PROJECT_DIR$">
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

export async function writeIfChanged(file, content, dryRun, output, mode) {
  const current = existsSync(file) ? await readFile(file, "utf8") : undefined;
  if (current === content) {
    // 内容一致也要校正权限：可执行脚本被复制/检出时可能丢了 +x。
    if (!dryRun && mode !== undefined) {
      await chmod(file, mode);
    }
    return false;
  }
  output(`${dryRun ? "would write" : "write"} ${file}`);
  if (!dryRun) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
    if (mode !== undefined) {
      await chmod(file, mode);
    }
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
  moduleId,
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
      MODULE_ID: moduleId ?? mainClass,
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
  const layout = options.layout ?? resolveWorkspaceLayout(root);
  // flat 布局：应用就是仓库根的 backend，业务库在 lib/<name>；legacy 布局保持 apps/<app> + lib/<app>/<app>-lib。
  const relativeDirectory = kind !== "app"
    ? path.posix.join("lib", ...segments)
    : layout === "legacy"
      ? path.posix.join("apps", ...segments)
      : FLAT_APPLICATION_DIRECTORY;
  const directory = path.join(root, relativeDirectory);
  const id = options.id ?? contributorId(segments);
  const packageName = ["application", ...segments.map(kotlinPackageSegment)].join(".");
  const packageDirectory = path.join(directory, "src", "main", "kotlin", ...packageName.split("."));
  const moduleName = kind === "app" && layout !== "legacy" ? FLAT_APPLICATION_DIRECTORY : segments.at(-1);
  const hostValues = {
    PACKAGE_NAME: packageName,
    APPLICATION_ID: id,
    MODULE_NAME: moduleName,
    MODULE_ID: `:${relativeDirectory.split("/").join(":")}`,
    APPLICATION_LIBRARY_ID: options.applicationLibraryId ?? `${segments.at(-1)}-lib`,
    CAPTCHA_WATERMARK: JSON.stringify(`$CAPTCHA_WATER_MARK:${options.captchaWatermark ?? id}`),
  };
  const applicationFiles = kind === "app"
    ? [
      [path.join(packageDirectory, "Application.kt"), renderApplication(packageName)],
      [path.join(packageDirectory, "README.md"), `# ${id} Application\n\n宿主入口复用 Koin 与 AppStarter；配置与运行说明见模块根目录 README.md。\n`],
      [path.join(directory, "README.md"), applicationHostTemplate("README.md.tpl", hostValues)],
      [path.join(directory, "src", "main", "resources", "application.yaml"), applicationHostTemplate("application.yaml.tpl", hostValues)],
      [path.join(directory, "src", "main", "resources", "config", "common.yaml"), applicationHostTemplate("common.yaml.tpl", hostValues)],
      [path.join(directory, "src", "main", "resources", "config", "dev", "application.yaml"), applicationHostTemplate("dev.yaml.tpl", hostValues)],
      [path.join(directory, "src", "main", "resources", "config", "prod", "application.yaml"), applicationHostTemplate("prod.yaml.tpl", hostValues)],
      [path.join(directory, "src", "main", "resources", "logback.xml"), renderDevelopmentLogging()],
      // legacy 应用没有 scripts/ 发布套件，保留一份自带编排；flat 布局由 studio/scripts/deploy 统一提供，
      // 不在应用目录里再放第二套 compose。
      ...(layout === "legacy"
        ? [[path.join(directory, "docker-compose.yml"), applicationHostTemplate("docker-compose.yml.tpl")]]
        : []),
    ]
    : [];
  const moduleContent = kind === "app"
    ? renderModule(
      kind,
      `${packageName}.ApplicationKt`,
      options.dependencies,
      options.contributorClasspath,
      options.contributesMetadata !== false,
      hostValues.MODULE_ID,
    )
    : options.contributesMetadata === false
      ? renderModule(kind, undefined, options.dependencies, options.contributorClasspath, false)
      : renderLibraryModule(segments.at(-1), options.infrastructure, `:${relativeDirectory.split("/").join(":")}`);
  const contributorFiles = options.contributesMetadata === false
    ? []
    : [
      [path.join(directory, CONTRIBUTOR_FILE), renderContributor(id, options.requires)],
      [path.join(directory, CONTRIBUTOR_MIGRATIONS, initialMigrationName(id)), renderInitialMigration()],
    ];
  return {
    id,
    contributesMetadata: options.contributesMetadata !== false,
    shared: options.shared ?? false,
    layout,
    relativeDirectory,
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
  const layout = applicationOptions.layout ?? resolveWorkspaceLayout(root);
  if (kind === "library") {
    return [scaffoldFiles(root, kind, segments, { infrastructure, layout })];
  }
  const librarySegments = [...segments.slice(0, -1), `${segments.at(-1)}-lib`];
  const applicationLibrary = scaffoldFiles(root, "library", librarySegments, { infrastructure, layout });
  if (infrastructure.mode === "published") {
    const application = scaffoldFiles(root, kind, segments, {
      layout,
      captchaWatermark: applicationOptions.captchaWatermark,
      dependencies: [`//${applicationLibrary.relativeDirectory}`, ...publishedDependencies()],
      requires: [applicationLibrary.id, ...publishedContributorIds()],
      contributorClasspath: publishedContributorCoordinates(infrastructure.platformVersion),
    });
    return [application, applicationLibrary];
  }
  const application = scaffoldFiles(root, kind, segments, {
    layout,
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
  findContributorFiles(path.join(root, FLAT_APPLICATION_DIRECTORY), files);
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
  const applications = contributors.filter((contributor) => isApplicationModulePath(
    path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep).join("/"),
  ));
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

  // flat 布局的应用目录固定叫 backend，允许用应用名（contributor id）或 "backend" 解析到它。
  const backendModuleFile = path.join(root, FLAT_APPLICATION_DIRECTORY, "module.yaml");
  if (existsSync(backendModuleFile)) {
    const contributorFile = path.join(root, FLAT_APPLICATION_DIRECTORY, CONTRIBUTOR_FILE);
    const applicationId = existsSync(contributorFile)
      ? JSON.parse(readFileSync(contributorFile, "utf8")).id
      : undefined;
    if (normalized === FLAT_APPLICATION_DIRECTORY || normalized === applicationId) {
      return FLAT_APPLICATION_DIRECTORY;
    }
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

  // studio 子模块里的平台库也要能按裸模块名解析（例如 sync iot / dev system-user），
  // 否则 flat 布局下根目录只有 backend 与伴生库，平台模块永远查不到。
  const candidates = [];
  for (const category of ["apps", "lib"]) {
    const directory = path.join(root, category);
    if (!existsSync(directory)) {
      continue;
    }
    findModulesNamed(directory, input, root, candidates);
  }
  for (const category of [path.join("studio", "tools"), path.join("studio", "lib")]) {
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
