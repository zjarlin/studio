import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import {
  INFRASTRUCTURE_FILE,
  assertPublishedCatalog,
  publishedContributorCoordinates,
  publishedContributors,
  publishedDependencies,
  mergeVersionCatalogDefaults,
  renderInfrastructureConfig,
  renderPublishedCatalog,
  resolveInfrastructureConfig,
} from "./infrastructure.js";
import {
  STUDIO_MODULES,
  STUDIO_PLUGINS,
  assertUniqueApplicationRoots,
  assertScaffoldAvailable,
  assertSharedLibraryCompatible,
  contributorModuleDirectory,
  findWorkspace,
  isDirectoryNonEmpty,
  isModuleRegistered,
  isPluginRegistered,
  moduleScaffolds,
  moduleContributor,
  normalizeModuleName,
  readContributors,
  renderGitignore,
  renderContributorIndex,
  renderCreateApplicationRunConfiguration,
  renderLocalConfig,
  renderProjectYaml,
  renderTargetProfile,
  resolveApplicationPreset,
  resolveModule,
  writeIfChanged,
} from "./workspace.js";
import { runCommand } from "./command.js";
import { ADMINISTRATOR_OPTIONS, administratorInput, administratorFiles } from "./administrator.js";
import {
  FRONTEND_FILE,
  FRONTEND_OPTIONS,
  frontendFiles,
  renderFrontendConfig,
  resolveFrontendConfig,
  resolveFrontendLogo,
} from "./frontend.js";
import { resolveLoginAssets } from "./frontend-login.js";
import { DEFAULT_STUDIO_URL, generateFrontend, parseGenerateArguments } from "./frontend-generate.js";
import { resolvePipelineTargets, teamcityScaffoldFiles } from "./teamcity-scaffold.js";
import { desktopModuleFile, validateDesktopInitialization } from "./desktop-scaffold.js";
import {
  METADATA_SNAPSHOT_PATH,
  assertDtoCode,
  assertModelCode,
  buildDto,
  buildModel,
  camelCase,
  featureForContributor,
  findDto,
  findModel,
  metadataMigrationDirectory,
  metadataMigrationFileName,
  modulePackageName,
  nextMigrationStamp,
  nextNegativeId,
  parseFieldSpec,
  pascalCase,
  readMetadataSnapshot,
  renderMetadataMigration,
  snakeCase,
  writeMetadataSnapshot,
} from "./metadata.js";

const PACKAGE_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CREATE_APPLICATION_RUN_FILE = path.join(".run", "Code Studio - Create Application.run.xml");
const SOURCE_TEMPLATE_FILES = [
  "controller.kt.tpl",
  "service-implementation.kt.tpl",
  "service.kt.tpl",
  "scheduled-job.kt.tpl",
];

function outputWriter(stream) {
  return (value) => stream.write(`${value}\n`);
}

async function packageVersion() {
  const source = await readFile(path.join(PACKAGE_ROOT, "package.json"), "utf8");
  return JSON.parse(source).version;
}

function parseOptions(args) {
  return parseArgs({
    args,
    allowPositionals: true,
    strict: true,
    options: {
      "dry-run": { type: "boolean", default: false },
      yes: { type: "boolean", short: "y", default: false },
      repo: { type: "string" },
      "studio-repo": { type: "string" },
      infra: { type: "string" },
      app: { type: "string" },
      preset: { type: "string" },
      "captcha-watermark": { type: "string" },
      "studio-url": { type: "string" },
      models: { type: "string", multiple: true },
      table: { type: "string" },
      path: { type: "string" },
      name: { type: "string" },
      field: { type: "string", multiple: true },
      query: { type: "string", multiple: true },
      tree: { type: "boolean", default: false },
      "tree-keyword": { type: "string" },
      "tree-sort": { type: "string" },
      "base-model": { type: "string", multiple: true },
      "no-menu": { type: "boolean", default: false },
      kind: { type: "string" },
      "source-model": { type: "string" },
      "tree-model": { type: "string" },
      "tree-query-parameter": { type: "string" },
      "tree-node-type-property": { type: "string" },
      "tree-draggable": { type: "boolean", default: false },
      "library-name": { type: "string" },
      ...Object.fromEntries(ADMINISTRATOR_OPTIONS.map((name) => [name, { type: "string" }])),
      ...Object.fromEntries(FRONTEND_OPTIONS.map((name) => [name, { type: "string" }])),
      "platform-version": { type: "string" },
      target: { type: "string", multiple: true },
      "database-url": { type: "string" },
      "database-username": { type: "string" },
      "database-password": { type: "string" },
      "skip-studio": { type: "boolean", default: false },
      "skip-submodule": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });
}

function usage() {
  return `Usage: code-studio <command>\n\nCommands:\n  init [directory] [--app <name>] [--preset none|iot] [--infra source|published] [--platform-version yyyy.MM.dd]\n  add app <name> [--preset none|iot] [--infra source|published] [--platform-version yyyy.MM.dd]\n  add library <name>\n  add model <module> <modelCode> --field <spec> [--query <spec>]\n  add dto <module> <dtoCode> --kind <INPUT|OUTPUT|STRUCTURE|VIEW> --field <spec>\n  dev <module>\n  refresh <module>\n  sync <module>\n  package <app>\n  generate frontend <app> --models <modelCode...>\n  generate pipeline <app> [--target web|desktop]\n  doctor\n  upgrade\n\nOptions:\n  --frontend <yudao|none> (default: yudao)\n  --app-title <title>\n  --app-logo <file|url>\n  --theme-color <#rrggbb>\n  --ui-base </path/>\n  --api-base </path|url>\n  --login-config <json-file>\n  --login-layout <split|centered>\n  --login-background <file|url>\n  --login-background-color <#rrggbb>\n  --login-hero-image <file|url>\n  --login-title <text>\n  --captcha-watermark <text> (empty string hides the watermark)\n  --preset <none|iot> (default: none)\n  --models <modelCode...>
  --studio-url <url>
  --admin-username <username>\n  --admin-password <password>\n  --admin-password-env <environment-variable>\n  --dry-run\n  --yes\n  --studio-repo <url>\n  --repo <url> (deprecated alias)\n  --infra <source|published>\n  --platform-version <yyyy.MM.dd>
  --target <web|desktop> (generate pipeline; repeatable, default web)\n  --database-url <url>\n  --database-username <username>\n  --database-password <password>\n  --skip-studio\n`;
}

function gitRepositoryRoot(directory) {
  try {
    return runCommand("git", ["rev-parse", "--show-toplevel"], { cwd: directory, capture: true });
  } catch {
    return undefined;
  }
}

function canonicalPath(value) {
  try {
    return realpathSync(value);
  } catch {
    return path.resolve(value);
  }
}

function ensureGitRepository(root, dryRun, output) {
  const repositoryRoot = gitRepositoryRoot(root);
  if (repositoryRoot && canonicalPath(repositoryRoot) === canonicalPath(root)) {
    return;
  }
  output(`${dryRun ? "would run" : "run"} git init`);
  if (!dryRun) {
    runCommand("git", ["init", "-b", "main"], { cwd: root });
  }
}

function studioRepository(values, environment, root) {
  if (values["studio-repo"] && values.repo && values["studio-repo"] !== values.repo) {
    throw new Error("--studio-repo and --repo must identify the same repository");
  }
  const requested = values["studio-repo"]
    ?? values.repo
    ?? environment.CODE_STUDIO_STUDIO_REPOSITORY_URL
    ?? environment.CODE_STUDIO_REPOSITORY_URL;
  if (requested) return requested;
  const studio = path.join(root, "studio");
  if (!existsSync(studio)) {
    throw new Error("Studio repository is required; pass --studio-repo <url> or set CODE_STUDIO_STUDIO_REPOSITORY_URL");
  }
  const checkoutRoot = gitRepositoryRoot(studio);
  if (!checkoutRoot || canonicalPath(checkoutRoot) !== canonicalPath(studio)) {
    throw new Error(`${studio} is not a Git checkout`);
  }
  return runCommand("git", ["remote", "get-url", "origin"], { cwd: studio, capture: true });
}

function ensureStudioCheckout(root, repository, dryRun, output) {
  const studio = path.join(root, "studio");
  if (!existsSync(studio)) {
    output(`${dryRun ? "would clone" : "clone"} Studio ${repository} into ${studio}`);
    if (dryRun) {
      return;
    }
    runCommand("git", ["clone", "--", repository, "studio"], { cwd: root });
  } else if (!gitRepositoryRoot(studio)) {
    throw new Error(`${studio} exists and is not a Git repository`);
  }

  const actualRepository = runCommand("git", ["remote", "get-url", "origin"], { cwd: studio, capture: true });
  if (actualRepository !== repository) {
    throw new Error(`studio remote is ${actualRepository}, expected ${repository}`);
  }
  if (!dryRun && runCommand("git", ["status", "--porcelain"], { cwd: studio, capture: true })) {
    throw new Error("studio checkout has local changes");
  }
}

async function initialize(positionals, values, context, version) {
  const targetArgument = positionals[1] ?? ".";
  const root = path.resolve(context.cwd, targetArgument);
  const projectFile = path.join(root, "project.yaml");
  const projectExists = existsSync(projectFile);
  const databaseOptions = [
    values["database-url"],
    values["database-username"],
    values["database-password"],
  ];
  if (databaseOptions.some((value) => value !== undefined) && databaseOptions.some((value) => value === undefined)) {
    throw new Error("--database-url, --database-username, and --database-password must be provided together");
  }

  if (!projectExists && isDirectoryNonEmpty(root) && !values.yes) {
    throw new Error("target is not empty; pass --yes to initialize it");
  }
  const skipStudio = values["skip-studio"]
    || values["skip-submodule"]
    || context.env.CODE_STUDIO_SKIP_STUDIO === "1"
    || context.env.CODE_STUDIO_SKIP_SUBMODULE === "1";
  const repository = skipStudio ? undefined : studioRepository(values, context.env, root);
  const frontend = resolveFrontendConfig(root, values, context.cwd);
  const loginAssets = resolveLoginAssets(frontend, root);
  const logo = frontend.template === "yudao"
    ? resolveFrontendLogo(frontend, values["app-logo"] ? context.cwd : root)
    : undefined;
  const applicationSegments = values.app ? normalizeModuleName(values.app) : undefined;
  const applicationOptions = {
    captchaWatermark: values["captcha-watermark"] ?? frontend.defaults.title,
    preset: resolveApplicationPreset(values.preset),
  };

  const infrastructure = resolveInfrastructureConfig(
    root,
    values.infra,
    values["platform-version"],
    { defaultMode: "source" },
  ).config;
  if (applicationSegments) {
    const scaffolds = moduleScaffolds(root, "app", applicationSegments, infrastructure, applicationOptions);
    const external = infrastructure.mode === "published" ? publishedContributors() : [];
    validateNewScaffolds(root, scaffolds, readContributors(root, external));
    const application = scaffolds[0];
    frontendFiles(application.directory, application.id, frontend, logo, loginAssets);
  }
  if (!values["dry-run"]) {
    await mkdir(root, { recursive: true });
  }
  const projectSource = projectExists ? await readFile(projectFile, "utf8") : "";
  const newWorkspaceModules = infrastructure.mode === "source"
    ? undefined
    : ["./apps/*", "./lib/*", ...STUDIO_MODULES];
  const renderedProject = renderProjectYaml(
    projectSource,
    STUDIO_MODULES,
    projectExists,
    STUDIO_PLUGINS,
    newWorkspaceModules,
  );
  const gitignoreFile = path.join(root, ".gitignore");
  const gitignoreSource = existsSync(gitignoreFile) ? await readFile(gitignoreFile, "utf8") : "";
  const localFile = path.join(root, ".code-studio", "local.yaml");
  const targetProfileFile = path.join(root, ".code-studio", "target-profile.json");
  const sourceTemplateDirectory = path.join(root, ".code-studio", "templates");
  const contributorIndexFile = path.join(root, ".code-studio", "contributors.json");
  const infrastructureFile = path.join(root, INFRASTRUCTURE_FILE);
  if (!skipStudio) {
    ensureGitRepository(root, values["dry-run"], context.output);
    ensureStudioCheckout(root, repository, values["dry-run"], context.output);
  }
  if (applicationSegments) {
    const scaffolds = moduleScaffolds(root, "app", applicationSegments, infrastructure, applicationOptions);
    const external = infrastructure.mode === "published" ? publishedContributors() : [];
    validateNewScaffolds(root, scaffolds, readContributors(root, external));
  }

  const studioCatalog = path.join(root, "studio", "libs.versions.toml");
  const rootCatalog = path.join(root, "libs.versions.toml");
  const rootCatalogExists = existsSync(rootCatalog);
  const rootCatalogSource = rootCatalogExists ? await readFile(rootCatalog, "utf8") : "";
  const studioCatalogSource = existsSync(studioCatalog) ? await readFile(studioCatalog, "utf8") : "";
  let catalog = rootCatalogExists
    ? mergeVersionCatalogDefaults(rootCatalogSource, studioCatalogSource)
    : studioCatalogSource;
  if (infrastructure.mode === "published") {
    catalog = renderPublishedCatalog(catalog, infrastructure.platformVersion);
  }
  await writeIfChanged(rootCatalog, catalog, values["dry-run"], context.output);
  for (const name of ["kotlin", "kotlin.bat"]) {
    const studioWrapper = path.join(root, "studio", name);
    const rootWrapper = path.join(root, name);
    if (!existsSync(rootWrapper) && existsSync(studioWrapper)) {
      const wrapper = await readFile(studioWrapper, "utf8");
      const written = await writeIfChanged(rootWrapper, wrapper, values["dry-run"], context.output);
      if (written && !values["dry-run"] && name === "kotlin") {
        await chmod(rootWrapper, 0o755);
      }
    }
  }

  await writeIfChanged(projectFile, renderedProject, values["dry-run"], context.output);
  await writeIfChanged(gitignoreFile, renderGitignore(gitignoreSource), values["dry-run"], context.output);
  if (!existsSync(localFile) || databaseOptions.some((value) => value !== undefined)) {
    await writeIfChanged(
      localFile,
      renderLocalConfig({
        url: values["database-url"],
        username: values["database-username"],
        password: values["database-password"],
      }),
      values["dry-run"],
      context.output,
    );
  }
  const existingTargetProfile = existsSync(targetProfileFile)
    ? await readFile(targetProfileFile, "utf8")
    : undefined;
  await writeIfChanged(
    targetProfileFile,
    renderTargetProfile(existingTargetProfile),
    values["dry-run"],
    context.output,
  );
  for (const fileName of SOURCE_TEMPLATE_FILES) {
    const target = path.join(sourceTemplateDirectory, fileName);
    if (!existsSync(target)) {
      const source = path.join(PACKAGE_ROOT, "templates", fileName);
      await writeIfChanged(target, await readFile(source, "utf8"), values["dry-run"], context.output);
    }
  }
  await writeIfChanged(
    infrastructureFile,
    renderInfrastructureConfig(infrastructure.mode, infrastructure.platformVersion),
    values["dry-run"],
    context.output,
  );
  if (logo) {
    const relativeLogo = path.posix.join(".code-studio", "assets", logo.fileName);
    await writeIfChanged(path.join(root, relativeLogo), logo.content, values["dry-run"], context.output);
    frontend.defaults.logo = relativeLogo;
  }
  for (const asset of loginAssets) {
    const relativeFile = path.posix.join(".code-studio", "assets", asset.fileName);
    await writeIfChanged(path.join(root, relativeFile), asset.content, values["dry-run"], context.output);
    frontend.defaults.login[asset.field] = relativeFile;
  }
  await writeIfChanged(path.join(root, FRONTEND_FILE), renderFrontendConfig(frontend), values["dry-run"], context.output);
  const externalContributors = infrastructure.mode === "published" ? publishedContributors() : [];
  const contributors = readContributors(root, externalContributors);
  await writeIfChanged(
    contributorIndexFile,
    renderContributorIndex(root, contributors),
    values["dry-run"],
    context.output,
  );
  const applicationCount = contributors.filter((contributor) =>
    path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep)[0] === "apps").length;
  const runFile = path.join(root, CREATE_APPLICATION_RUN_FILE);
  if (applicationCount === 0) {
    await writeIfChanged(
      runFile,
      renderCreateApplicationRunConfiguration(),
      values["dry-run"],
      context.output,
    );
  } else if (applicationCount > 0 && existsSync(runFile)) {
    context.output(`${values["dry-run"] ? "would remove" : "remove"} ${runFile}`);
    if (!values["dry-run"]) {
      await rm(runFile);
    }
  }
  if (values.app) {
    await addModule(["add", "app", values.app], values, context, {
      root,
      infrastructure,
      projectSource: renderedProject,
      frontend,
      logo,
      loginAssets,
    });
  }
  context.output(`code-studio ${version} initialized at ${root}`);
}

function validateNewScaffolds(root, scaffolds, contributors) {
  const contributorIds = new Set();
  const moduleNames = new Set();
  const newScaffolds = [];
  for (const scaffold of scaffolds) {
    if (scaffold.shared && !scaffold.contributesMetadata && assertSharedLibraryCompatible(scaffold)) {
      moduleNames.add(path.basename(scaffold.directory));
      continue;
    }
    const duplicateId = contributors.find((contributor) => contributor.id === scaffold.id);
    if (duplicateId) {
      const existingDirectory = path.relative(root, contributorModuleDirectory(duplicateId.file))
        .split(path.sep)
        .join("/");
      if (scaffold.shared && existingDirectory === scaffold.relativeDirectory) {
        contributorIds.add(scaffold.id);
        moduleNames.add(path.basename(scaffold.directory));
        continue;
      }
      throw new Error(`contributor id ${scaffold.id} already exists at ${contributorModuleDirectory(duplicateId.file)}`);
    }
    if (contributorIds.has(scaffold.id)) {
      throw new Error(`contributor id ${scaffold.id} already exists`);
    }
    contributorIds.add(scaffold.id);

    const moduleName = path.basename(scaffold.directory);
    const duplicateModuleName = contributors.find((contributor) =>
      path.basename(contributorModuleDirectory(contributor.file)) === moduleName);
    if (duplicateModuleName || moduleNames.has(moduleName)) {
      const location = duplicateModuleName ? ` at ${contributorModuleDirectory(duplicateModuleName.file)}` : "";
      throw new Error(`Kotlin Toolchain module name ${moduleName} already exists${location}`);
    }
    moduleNames.add(moduleName);
    assertScaffoldAvailable(scaffold);
    newScaffolds.push(scaffold);
  }
  return newScaffolds;
}

async function addModule(positionals, values, context, initialized = {}) {
  const kind = positionals[1];
  const name = positionals[2];
  if (kind === "model") {
    return addModel(positionals, values, context);
  }
  if (kind === "dto") {
    return addDto(positionals, values, context);
  }
  if (!["app", "library"].includes(kind) || !name || positionals.length !== 3) {
    throw new Error("usage: code-studio add <app|library|model|dto> <name>");
  }
  const root = initialized.root ?? findWorkspace(context.cwd);
  if (kind === "library" && (values.infra || values["platform-version"])) {
    throw new Error("--infra and --platform-version are only valid for add app");
  }
  const resolvedInfrastructure = initialized.infrastructure
    ? { config: initialized.infrastructure, initialized: false }
    : resolveInfrastructureConfig(
      root,
      values.infra,
      values["platform-version"],
      { defaultMode: kind === "library" ? "source" : undefined },
    );
  const infrastructure = resolvedInfrastructure.config;
  const externalContributors = infrastructure.mode === "published" ? publishedContributors() : [];
  const segments = normalizeModuleName(name);
  const frontend = kind === "app"
    ? initialized.frontend ?? resolveFrontendConfig(root, values, context.cwd)
    : undefined;
  const applicationOptions = {
    captchaWatermark: values["captcha-watermark"] ?? frontend?.defaults.title,
    preset: resolveApplicationPreset(values.preset),
  };
  const scaffolds = moduleScaffolds(root, kind, segments, infrastructure, applicationOptions);
  if (kind === "app") {
    const loginAssets = initialized.loginAssets ?? resolveLoginAssets(frontend, root);
    const logo = initialized.logo ?? (frontend.template === "yudao"
      ? resolveFrontendLogo(frontend, values["app-logo"] ? context.cwd : root)
      : undefined);
    const application = scaffolds[0];
    const uiFiles = frontendFiles(application.directory, application.id, frontend, logo, loginAssets);
    for (const [file, content] of uiFiles) {
      application.files.set(file, content);
    }
    // TeamCity 流水线本身就是配置文件，直接落盘到 .teamcity-<app>/ 目录，不引入中间抽象。
    for (const [file, content] of teamcityScaffoldFiles(root, application.id)) {
      application.files.set(file, content);
    }
  }
  const contributors = readContributors(root, externalContributors);
  const newScaffolds = validateNewScaffolds(root, scaffolds, contributors);
  const adminInput = kind === "app" ? administratorInput(values, context.env) : undefined;
  const administrator = kind === "app"
    ? await administratorFiles(scaffolds[0].directory, adminInput, values["dry-run"])
    : undefined;
  const projectFile = path.join(root, "project.yaml");
  const projectSource = initialized.projectSource ?? await readFile(projectFile, "utf8");
  const missingModules = scaffolds
    .map((scaffold) => scaffold.relativeDirectory)
    .filter((relativeDirectory) => !isModuleRegistered(projectSource, relativeDirectory))
    .map((relativeDirectory) => `./${relativeDirectory}`);
  const projectOutput = missingModules.length === 0
    ? projectSource
    : renderProjectYaml(projectSource, missingModules, true);

  const rootCatalog = path.join(root, "libs.versions.toml");
  const catalogOutput = infrastructure.mode === "published"
    ? renderPublishedCatalog(
      existsSync(rootCatalog) ? await readFile(rootCatalog, "utf8") : "",
      infrastructure.platformVersion,
    )
    : undefined;

  for (const scaffold of newScaffolds) {
    for (const [file, content] of scaffold.files) {
      await writeIfChanged(file, content, values["dry-run"], context.output);
    }
  }
  if (administrator) {
    // 管理员初始化脚本只写入摘要，重复创建应用不会覆盖已生成的迁移。
    for (const [file, content] of [
      [administrator.migrationFile, administrator.content],
      [administrator.sqliteMigrationFile, administrator.sqliteContent],
    ]) {
      context.output(`${values["dry-run"] ? "would write" : "write"} ${file}`);
      if (!values["dry-run"]) {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, content, { mode: 0o600, flag: "wx" });
      }
    }
  }
  await writeIfChanged(projectFile, projectOutput, values["dry-run"], context.output);
  if (catalogOutput !== undefined) {
    await writeIfChanged(rootCatalog, catalogOutput, values["dry-run"], context.output);
  }
  if (resolvedInfrastructure.initialized) {
    await writeIfChanged(
      path.join(root, INFRASTRUCTURE_FILE),
      renderInfrastructureConfig(infrastructure.mode, infrastructure.platformVersion),
      values["dry-run"],
      context.output,
    );
  }
  const pendingContributors = Object.fromEntries(
    newScaffolds
      .filter((scaffold) => scaffold.contributesMetadata)
      .map((scaffold) => [scaffold.id, scaffold.relativeDirectory]),
  );
  await writeIfChanged(
    path.join(root, ".code-studio", "contributors.json"),
    renderContributorIndex(root, contributors, pendingContributors),
    values["dry-run"],
    context.output,
  );
  if (kind === "app" && !values["dry-run"]) {
    await rm(path.join(root, CREATE_APPLICATION_RUN_FILE), { force: true });
  }
  context.output(`${kind} ${name} added`);
  if (administrator && !values["dry-run"]) {
    context.output(`Administrator username: ${adminInput.username}`);
    if (administrator.generatedPassword) {
      context.output(`Generated administrator password (shown once): ${administrator.generatedPassword}`);
    }
  }
}

function studioCommand(root, args, context, extraEnv = {}) {
  const executable = path.join(root, "studio", "kotlin");
  if (!existsSync(executable)) {
    throw new Error(`${executable} does not exist; run code-studio init`);
  }
  runCommand(executable, args, {
    cwd: root,
    env: { ...context.env, ...extraEnv },
  });
}

function devModule(positionals, context) {
  if (!positionals[1] || positionals.length !== 2) {
    throw new Error("usage: code-studio dev <module>");
  }
  const root = findWorkspace(context.cwd);
  const relativeModule = resolveModule(root, positionals[1]);
  const contributor = moduleContributor(root, relativeModule);
  const moduleSource = readFileSyncUtf8(path.join(root, relativeModule, "module.yaml"));
  if (/^product:\s+jvm\/app\s*$/m.test(moduleSource)) {
    const executable = existsSync(path.join(root, "kotlin")) ? path.join(root, "kotlin") : "kotlin";
    runCommand(executable, ["run", "-m", path.basename(relativeModule), "-p", "jvm"], {
      cwd: root,
      env: context.env,
    });
    return;
  }
  const schema = `code_studio_dev_${contributor.id.toLowerCase().replace(/[^a-z0-9_]/g, "_")}`;
  if (schema.length > 63) {
    throw new Error(`development schema exceeds PostgreSQL's 63-character identifier limit: ${schema}`);
  }
  studioCommand(root, [
    "run",
    "--project-dir=studio",
    "--module=dev-host",
    "--",
    "--workspace",
    root,
    "--module",
    relativeModule,
  ], context, { CODE_STUDIO_SCHEMA: schema });
}

// 解析库模块的元数据快照路径；只有带 contributor 的库才允许写元数据。
function resolveMetadataModule(root, input) {
  const relativeModule = resolveModule(root, input);
  const contributorFile = path.join(root, relativeModule, "src", "main", "resources", "META-INF", "code-studio", "contributor.json");
  if (!existsSync(contributorFile)) {
    throw new Error(`${relativeModule} has no metadata contributor; use "add library <name>" first`);
  }
  const contributor = JSON.parse(readFileSync(contributorFile, "utf8"));
  const snapshotFile = path.join(root, relativeModule, METADATA_SNAPSHOT_PATH);
  const segments = relativeModule.split("/").slice(1);
  return {
    relativeModule,
    contributorId: contributor.id,
    snapshotFile,
    packageName: modulePackageName(segments),
    migrationDirectory: metadataMigrationDirectory(path.join(root, relativeModule)),
    moduleSlug: relativeModule.split("/").at(-1).replace(/[^a-zA-Z0-9]+/g, "_"),
  };
}

// 解析字段列表；支持逗号分隔或重复 --field。
function modelFields(values) {
  const raw = values.field === undefined ? [] : Array.isArray(values.field) ? values.field : [values.field];
  return raw.flatMap((entry) => String(entry).split(",")).map((entry) => entry.trim()).filter(Boolean).map(parseFieldSpec);
}

function queryFields(values, fields) {
  const raw = values.query === undefined ? [] : Array.isArray(values.query) ? values.query : [values.query];
  return raw
    .flatMap((entry) => String(entry).split(","))
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [name, operator, type] = entry.split(":");
      const field = fields.find((candidate) => candidate.name === name);
      if (!field) {
        throw new Error(`--query ${entry} references unknown field ${name}`);
      }
      return {
        field: name,
        label: field.label ?? name,
        operator: operator ?? "LIKE",
        kotlinType: field.kotlinType,
        valueType: type ?? "SINGLE",
      };
    });
}

// add model：向贡献者快照与 Studio 元数据迁移同时追加一个实体模型。
async function addModel(positionals, values, context) {
  if (positionals.length !== 4) {
    throw new Error("usage: code-studio add model <module> <modelCode> --table <name> [--field ...] [--query ...]");
  }
  const root = findWorkspace(context.cwd);
  const target = resolveMetadataModule(root, positionals[2]);
  const modelCode = assertModelCode(positionals[3]);
  const snapshot = readMetadataSnapshot(target.snapshotFile);
  if (findModel(snapshot, modelCode)) {
    throw new Error(`model ${modelCode} already exists in ${target.relativeModule}`);
  }
  const fields = modelFields(values);
  if (fields.length === 0) {
    throw new Error("add model requires at least one --field, for example --field name:String:required");
  }
  const tableName = values.table ?? snakeCase(modelCode);
  const name = values.name ?? modelCode;
  const routePath = values.path ?? `/${modelCode.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
  const featureIsNew = !snapshot.metadata.features.some((item) => item.contributorId === target.contributorId);
  const feature = featureForContributor(snapshot, target.contributorId, target.packageName, {
    libraryName: values["library-name"],
    dependency: `//${target.relativeModule}`,
  });
  const isTree = Boolean(values.tree);
  const baseModels = values["base-model"] === undefined
    ? isTree ? ["NODE"] : ["BASE_ENTITY", "DELETED"]
    : Array.isArray(values["base-model"])
      ? values["base-model"]
      : [values["base-model"]];
  const model = buildModel({
    id: nextNegativeId(snapshot, -20260000000),
    modelCode,
    name,
    packageName: target.packageName,
    className: pascalCase(modelCode),
    tableName,
    contributorId: target.contributorId,
    featurePackageName: target.packageName,
    baseModels,
    tree: isTree
      ? {
          parentIdProperty: "parentId",
          childrenProperty: "children",
          keywordProperty: values["tree-keyword"] ?? "name",
          sortProperty: values["tree-sort"] ?? "sort",
        }
      : null,
    fields,
    queries: queryFields(values, fields),
    routePath,
    menuEnabled: values["no-menu"] !== true,
    treeTable: values["tree-model"]
      ? {
          treeModelCode: assertModelCode(values["tree-model"]),
          queryParameter: values["tree-query-parameter"] ?? `${values["tree-model"]}Id`,
          nodeTypeProperty: values["tree-node-type-property"],
          draggable: values["tree-draggable"] === true,
        }
      : null,
  });
  snapshot.metadata.models.push(model);
  feature.modelCodes = [...new Set([...feature.modelCodes, modelCode])].sort();
  await writeMetadataSnapshot(target.snapshotFile, snapshot);

  const stamp = nextMigrationStamp(target.migrationDirectory, context.env.CODE_STUDIO_METADATA_TIME ? new Date(context.env.CODE_STUDIO_METADATA_TIME) : new Date());
  const fileName = metadataMigrationFileName(stamp, `${target.moduleSlug}_add_model_${snakeCase(modelCode)}`);
  const migrationFile = path.join(target.migrationDirectory, fileName);
  const content = renderMetadataMigration({
    snapshot,
    models: [model],
    dtos: [],
    feature: { ...feature, existing: !featureIsNew },
    library: { displayName: values["library-name"] ?? target.contributorId, dependency: `//${target.relativeModule}` },
  });
  if (values["dry-run"]) {
    context.output(`would write ${migrationFile}`);
  } else {
    await mkdir(path.dirname(migrationFile), { recursive: true });
    await writeFile(migrationFile, content);
    context.output(`wrote ${migrationFile}`);
  }
  context.output(`snapshot ${target.snapshotFile}`);
  context.output(`model ${modelCode} -> ${routePath}`);
}

// add dto：向贡献者快照与 Studio 元数据迁移同时追加一个 DTO。
async function addDto(positionals, values, context) {
  if (positionals.length !== 4) {
    throw new Error("usage: code-studio add dto <module> <dtoCode> --kind INPUT|OUTPUT|STRUCTURE|VIEW [--field ...]");
  }
  const root = findWorkspace(context.cwd);
  const target = resolveMetadataModule(root, positionals[2]);
  const dtoCode = assertDtoCode(positionals[3]);
  const snapshot = readMetadataSnapshot(target.snapshotFile);
  if (findDto(snapshot, dtoCode)) {
    throw new Error(`dto ${dtoCode} already exists in ${target.relativeModule}`);
  }
  const fields = modelFields(values);
  if (fields.length === 0) {
    throw new Error("add dto requires at least one --field, for example --field name:String:required");
  }
  const kind = (values.kind ?? "STRUCTURE").toUpperCase();
  if (!["INPUT", "OUTPUT", "STRUCTURE", "VIEW"].includes(kind)) {
    throw new Error("--kind must be one of INPUT, OUTPUT, STRUCTURE, VIEW");
  }
  const sourceModel = values["source-model"] ? findModel(snapshot, assertModelCode(values["source-model"])) : undefined;
  if (values["source-model"] && !sourceModel) {
    throw new Error(`source model ${values["source-model"]} does not exist`);
  }
  const featureIsNew = !snapshot.metadata.features.some((item) => item.contributorId === target.contributorId);
  const feature = featureForContributor(snapshot, target.contributorId, target.packageName, {
    libraryName: values["library-name"],
    dependency: `//${target.relativeModule}`,
  });
  const dto = buildDto({
    id: nextNegativeId(snapshot, -20260000000),
    dtoCode,
    name: values.name ?? dtoCode,
    packageName: target.packageName,
    className: pascalCase(dtoCode),
    contributorId: target.contributorId,
    featurePackageName: target.packageName,
    kind,
    sourceModelCode: sourceModel?.modelCode,
    fields,
  });
  dto.sourceModelId = sourceModel?.id ?? null;
  snapshot.metadata.dtoDefinitions.push(dto);
  feature.dtoCodes = [...new Set([...feature.dtoCodes, dtoCode])].sort();
  await writeMetadataSnapshot(target.snapshotFile, snapshot);

  const stamp = nextMigrationStamp(target.migrationDirectory, context.env.CODE_STUDIO_METADATA_TIME ? new Date(context.env.CODE_STUDIO_METADATA_TIME) : new Date());
  const fileName = metadataMigrationFileName(stamp, `${target.moduleSlug}_add_dto_${snakeCase(dtoCode)}`);
  const migrationFile = path.join(target.migrationDirectory, fileName);
  const content = renderMetadataMigration({
    snapshot,
    models: [],
    dtos: [dto],
    feature: { ...feature, existing: !featureIsNew },
    library: { displayName: values["library-name"] ?? target.contributorId, dependency: `//${target.relativeModule}` },
  });
  if (values["dry-run"]) {
    context.output(`would write ${migrationFile}`);
  } else {
    await mkdir(path.dirname(migrationFile), { recursive: true });
    await writeFile(migrationFile, content);
    context.output(`wrote ${migrationFile}`);
  }
  context.output(`snapshot ${target.snapshotFile}`);
  context.output(`dto ${dtoCode} (${kind})`);
}

// 打包可执行 JAR，并把产物路径写入 .run，供 docker-compose 挂载部署。
async function packageModule(positionals, values, context) {
  if (!positionals[1] || positionals.length !== 2) {
    throw new Error("usage: code-studio package <app>");
  }
  const root = findWorkspace(context.cwd);
  const relativeModule = resolveModule(root, positionals[1]);
  const moduleFile = path.join(root, relativeModule, "module.yaml");
  const source = readFileSync(moduleFile, "utf8");
  if (!/^product:\s+jvm\/app\s*$/m.test(source)) {
    throw new Error(`code-studio package requires a jvm/app module: ${relativeModule}`);
  }
  const moduleName = path.basename(relativeModule);
  const executable = existsSync(path.join(root, "kotlin")) ? path.join(root, "kotlin") : "kotlin";
  runCommand(executable, ["package", "-m", moduleName, "-f", "executable-jar"], { cwd: root, env: context.env });
  if (values["dry-run"]) {
    return;
  }
  const outputDirectory = path.join(root, "build", "tasks", `_${moduleName}_executableJarJvm`);
  if (!existsSync(outputDirectory)) {
    throw new Error(`打包未产出目录: ${outputDirectory}`);
  }
  const jar = readdirSync(outputDirectory).find((entry) => entry.endsWith("-jvm-executable.jar"));
  if (!jar) {
    throw new Error(`打包未找到可执行 JAR: ${outputDirectory}`);
  }
  const artifact = path.join(outputDirectory, jar);
  const runDirectory = path.join(root, ".run");
  await mkdir(runDirectory, { recursive: true });
  const artifactFile = path.join(runDirectory, `${moduleName}-artifact.path`);
  await writeFile(artifactFile, `${artifact}\n`);
  context.output(`artifact ${artifact}`);
  context.output(`recorded ${artifactFile}`);
}

// 调用 Studio 授权 API 生成前端页面与菜单迁移；需要应用已带 Studio 启动。
async function generateFrontendModule(positionals, values, context) {
  if (positionals[1] !== "frontend") {
    throw new Error("usage: code-studio generate frontend <app> --models <modelCode...>");
  }
  const application = positionals[2];
  if (!application) {
    throw new Error("usage: code-studio generate frontend <app> --models <modelCode...>");
  }
  const modelCodes = values.models === undefined
    ? []
    : Array.isArray(values.models)
      ? values.models
      : [values.models];
  const parsed = parseGenerateArguments(["--application", application, ...modelCodes]);
  const studioUrl = (values["studio-url"] ?? context.env.STUDIO_URL ?? DEFAULT_STUDIO_URL).replace(/\/$/, "");
  const applicationDirectory = path.join(findWorkspace(context.cwd), "apps", application);
  const result = await generateFrontend({
    application: parsed.applicationCode,
    modelCodes: parsed.modelCodes,
    cwd: path.join(applicationDirectory, "ui"),
    studioUrl,
  });
  if (result.createdFiles.length) context.output(`created ${result.createdFiles.join(", ")}`);
  if (result.skippedDirectories.length) context.output(`skipped ${result.skippedDirectories.join(", ")}`);
  if (result.menuMigration) context.output(`menu migration ${result.menuMigration}`);
}

// 为已有应用补齐 TeamCity 流水线配置文件；已存在的文件不覆盖（流水线属于用户可编辑的配置）。
async function generatePipelineModule(positionals, values, context) {
  if (positionals[1] !== "pipeline") {
    throw new Error("usage: code-studio generate pipeline <app>");
  }
  const application = positionals[2];
  if (!application) {
    throw new Error("usage: code-studio generate pipeline <app>");
  }
  const root = findWorkspace(context.cwd);
  const relativeModule = resolveModule(root, application);
  if (!relativeModule.startsWith("apps/")) {
    throw new Error(`pipeline generation requires an app module, got ${relativeModule}`);
  }
  const applicationId = path.basename(relativeModule);
  const requested = values.target ?? [];
  const targets = resolvePipelineTargets(requested);
  let desktopModule;
  if (targets.includes("desktop")) {
    const infrastructure = resolveInfrastructureConfig(root).config;
    if (infrastructure.mode !== "source") {
      throw new Error("desktop currently requires source infrastructure; the local object-storage provider has not been published yet");
    }
    validateDesktopInitialization(root, relativeModule);
    desktopModule = desktopModuleFile(root, relativeModule);
  }
  const files = teamcityScaffoldFiles(root, applicationId, { targets, relativeModule });
  if (desktopModule) {
    await writeIfChanged(desktopModule[0], desktopModule[1], values["dry-run"], context.output);
  }
  let written = 0;
  let kept = 0;
  for (const [file, content] of files) {
    if (existsSync(file)) {
      context.output(`kept ${file}`);
      kept += 1;
      continue;
    }
    await writeIfChanged(file, content, values["dry-run"], context.output);
    written += 1;
  }
  context.output(written === 0
    ? `pipeline for ${applicationId} already up to date`
    : `pipeline for ${applicationId} generated (targets: ${targets.join(", ")})`);
  if (kept > 0) {
    context.output(`kept ${kept} existing pipeline file(s)`);
  }
}

function moduleTask(positionals, context, command, taskName) {
  if (!positionals[1] || positionals.length !== 2) {
    throw new Error(`usage: code-studio ${command} <module>`);
  }
  const root = findWorkspace(context.cwd);
  const relativeModule = resolveModule(root, positionals[1]);
  const task = `:${path.basename(relativeModule)}:${taskName}@source-generation`;
  const executable = existsSync(path.join(root, "kotlin")) ? path.join(root, "kotlin") : "kotlin";
  runCommand(executable, ["task", task], { cwd: root, env: context.env });
}

function assertPublishedApplicationDependencies(root, contributors, platformVersion) {
  const expectedDependencies = publishedDependencies();
  const expectedContributorClasspath = publishedContributorCoordinates(platformVersion);
  const applications = contributors.filter((contributor) =>
    path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep)[0] === "apps");
  for (const application of applications) {
    const moduleFile = path.join(contributorModuleDirectory(application.file), "module.yaml");
    const source = readFileSyncUtf8(moduleFile);
    for (const dependency of expectedDependencies) {
      if (!source.split(/\r?\n/).some((line) => line.trim() === `- ${dependency}`)) {
        throw new Error(`${moduleFile} is missing published infrastructure dependency ${dependency}`);
      }
    }
    for (const dependency of expectedContributorClasspath) {
      if (!source.split(/\r?\n/).some((line) => line.trim() === `- ${dependency}`)) {
        throw new Error(`${moduleFile} is missing published contributor classpath ${dependency}`);
      }
    }
  }
  return applications;
}

function assertSourceInfrastructureBoundary(root, contributors) {
  const cacheContributor = contributors.find((contributor) => {
    const moduleDirectory = path.relative(root, contributorModuleDirectory(contributor.file))
      .split(path.sep)
      .join("/");
    return contributor.id === "cache" && moduleDirectory === "lib/infra/cache";
  });
  if (cacheContributor) {
    throw new Error("lib/infra/cache must be an ordinary library, not a metadata contributor");
  }
  const invalidApplication = contributors.find((contributor) => {
    const category = path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep)[0];
    return category === "apps" && contributor.requires.includes("cache");
  });
  if (invalidApplication) {
    throw new Error(`${invalidApplication.id} must not require cache as a metadata contributor`);
  }
}

function doctor(context, version) {
  const root = findWorkspace(context.cwd);
  const infrastructure = resolveInfrastructureConfig(root).config;
  const externalContributors = infrastructure.mode === "published" ? publishedContributors() : [];
  const projectSource = readFileSyncUtf8(path.join(root, "project.yaml"));
  for (const required of STUDIO_MODULES) {
    if (!isModuleRegistered(projectSource, required.replace("/*", "/example"))) {
      throw new Error(`project.yaml does not register ${required}`);
    }
  }
  for (const required of STUDIO_PLUGINS) {
    if (!isPluginRegistered(projectSource, required)) {
      throw new Error(`project.yaml does not register ${required}`);
    }
  }
  const localFile = path.join(root, ".code-studio", "local.yaml");
  if (!existsSync(localFile)) {
    throw new Error(`${localFile} does not exist`);
  }
  parseYamlFile(localFile);
  const targetProfileFile = path.join(root, ".code-studio", "target-profile.json");
  parseTargetProfile(targetProfileFile);
  for (const fileName of SOURCE_TEMPLATE_FILES) {
    const template = path.join(root, ".code-studio", "templates", fileName);
    if (!existsSync(template)) {
      throw new Error(`${template} does not exist; run code-studio init`);
    }
  }
  const studio = path.join(root, "studio");
  if (!gitRepositoryRoot(studio)) {
    throw new Error(`${studio} is not a Git checkout`);
  }
  const contributors = readContributors(root, externalContributors);
  assertUniqueApplicationRoots(root, contributors, externalContributors);
  const contributorIndexFile = path.join(root, ".code-studio", "contributors.json");
  const expectedContributorIndex = renderContributorIndex(root, contributors);
  if (!existsSync(contributorIndexFile)) {
    throw new Error(`${contributorIndexFile} does not exist`);
  }
  if (readFileSyncUtf8(contributorIndexFile) !== expectedContributorIndex) {
    throw new Error(`${contributorIndexFile} is stale; run code-studio init`);
  }
  if (infrastructure.mode === "published") {
    const catalogFile = path.join(root, "libs.versions.toml");
    if (!existsSync(catalogFile)) {
      throw new Error(`${catalogFile} does not exist`);
    }
    assertPublishedCatalog(readFileSyncUtf8(catalogFile), infrastructure.platformVersion);
    const applications = assertPublishedApplicationDependencies(
      root,
      contributors,
      infrastructure.platformVersion,
    );
    const executable = existsSync(path.join(root, "kotlin")) ? path.join(root, "kotlin") : "kotlin";
    for (const application of applications) {
      const moduleName = path.basename(contributorModuleDirectory(application.file));
      const task = `:${moduleName}:compileCodeStudioSources@source-generation`;
      runCommand(executable, ["task", task], { cwd: root, env: context.env });
    }
    context.output(`ok published infrastructure ${infrastructure.platformVersion}`);
  } else {
    assertSourceInfrastructureBoundary(root, contributors);
    context.output("ok source infrastructure");
  }
  context.output(`ok project.yaml`);
  context.output("ok studio checkout");
  context.output(`ok ${contributors.length} contributors`);
}

function readFileSyncUtf8(file) {
  return readFileSync(file, "utf8");
}

function parseYamlFile(file) {
  const source = readFileSyncUtf8(file);
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    throw new Error(`${file} is not valid YAML: ${document.errors[0].message}`);
  }
}

function parseTargetProfile(file) {
  if (!existsSync(file)) {
    throw new Error(`${file} does not exist`);
  }
  let profile;
  try {
    profile = JSON.parse(readFileSyncUtf8(file));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`);
  }
  const validSymbols = profile.symbols !== null && !Array.isArray(profile.symbols) && typeof profile.symbols === "object";
  const validCapabilities = Array.isArray(profile.capabilities)
    && profile.capabilities.every((capability) => typeof capability === "string" && /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(capability));
  const validSymbolEntries = validSymbols
    && Object.entries(profile.symbols).every(([key, value]) =>
      /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(key)
      && typeof value === "string"
      && /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(value));
  if (typeof profile.id !== "string" || profile.id.trim() === "" || !validSymbolEntries || !validCapabilities) {
    throw new Error(`${file} does not match the target profile contract`);
  }
}

async function upgrade(values, context) {
  const root = findWorkspace(context.cwd);
  const repository = studioRepository(values, context.env, root);
  ensureStudioCheckout(root, repository, values["dry-run"], context.output);
  if (values["dry-run"]) {
    context.output("would fast-forward Studio to the remote default branch and run its initializer");
    return;
  }
  runCommand("git", ["pull", "--ff-only", "origin", "HEAD"], { cwd: path.join(root, "studio") });
  // Reload after pulling so initialization uses the updated repository implementation.
  runCommand(process.execPath, [
    path.join(root, "studio", "packages", "cli", "bin", "code-studio.js"),
    "init", root, "--yes", "--studio-repo", repository,
  ], { cwd: root, env: context.env });
  context.output("studio checkout updated");
}

export async function main(args = process.argv.slice(2), overrides = {}) {
  const context = {
    cwd: overrides.cwd ?? process.cwd(),
    env: overrides.env ?? process.env,
    output: overrides.output ?? outputWriter(process.stdout),
  };
  const version = await packageVersion();
  const { positionals, values } = parseOptions(args);

  if (values.version) {
    context.output(version);
    return;
  }
  if (values.help || positionals.length === 0) {
    context.output(usage().trimEnd());
    return;
  }

  const command = positionals[0];
  if (values["captcha-watermark"] !== undefined) {
    if (!((command === "init" && values.app) || (command === "add" && positionals[1] === "app"))) {
      throw new Error("--captcha-watermark is only valid for init --app and add app");
    }
    if (/[\x00-\x1f\x7f]/.test(values["captcha-watermark"])) {
      throw new Error("--captcha-watermark must not contain control characters; use an empty string to hide it");
    }
  }
  if (values.app !== undefined && command !== "init") {
    throw new Error("--app is only valid for init");
  }
  if (values.app !== undefined && !values.app.trim()) {
    throw new Error("--app must contain an application name");
  }
  const hasFrontendOption = FRONTEND_OPTIONS.some((name) => values[name] !== undefined);
  if (hasFrontendOption && command !== "init" && !(command === "add" && positionals[1] === "app")) {
    throw new Error("frontend options are only valid for init and add app");
  }
  const hasAdministratorOption = ADMINISTRATOR_OPTIONS.some((name) => values[name] !== undefined);
  if (hasAdministratorOption && !((command === "init" && values.app) || (command === "add" && positionals[1] === "app"))) {
    throw new Error("administrator options are only valid for init --app and add app");
  }
  if (command === "init" || (command === "add" && positionals[1] === "app")) {
    administratorInput(values, context.env);
  }
  const hasDatabaseOption = [values["database-url"], values["database-username"], values["database-password"]]
    .some((value) => value !== undefined);
  if (hasDatabaseOption && command !== "init") {
    throw new Error("--database-url, --database-username, and --database-password are only valid for init");
  }
  if ((values.infra || values["platform-version"]) && !["init", "add"].includes(command)) {
    throw new Error("--infra and --platform-version are only valid for init and add app");
  }
  if (values.preset !== undefined && !((command === "init" && values.app) || (command === "add" && positionals[1] === "app"))) {
    throw new Error("--preset is only valid for init --app and add app");
  }
  if (command === "init") {
    await initialize(positionals, values, context, version);
  } else if (command === "add") {
    await addModule(positionals, values, context);
  } else if (command === "dev") {
    devModule(positionals, context);
  } else if (command === "refresh") {
    moduleTask(positionals, context, command, "refreshCodeStudioMetadata");
  } else if (command === "sync") {
    moduleTask(positionals, context, command, "codeStudioSync");
  } else if (command === "package") {
    await packageModule(positionals, values, context);
  } else if (command === "generate") {
    if (positionals[1] === "pipeline") {
      await generatePipelineModule(positionals, values, context);
    } else {
      await generateFrontendModule(positionals, values, context);
    }
  } else if (command === "doctor") {
    doctor(context, version);
  } else if (command === "upgrade") {
    await upgrade(values, context);
  } else {
    throw new Error(`unknown command ${command}\n${usage()}`);
  }
}
