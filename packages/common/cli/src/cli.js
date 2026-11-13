import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import {
  INFRASTRUCTURE_FILE,
  assertPublishedCatalog,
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
  FLAT_APPLICATION_DIRECTORY,
  flatWorkspaceDirectories,
  isApplicationModulePath,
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
  renderProjectYaml,
  renderLayout,
  resolveApplicationPreset,
  resolveModule,
  resolveWorkspaceLayout,
  newWorkspaceModules,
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
import { resolvePipelineTargets, teamcityScaffoldFiles } from "./teamcity-scaffold.js";
import { desktopModuleFile, validateDesktopInitialization } from "./desktop-scaffold.js";
import { deploymentScaffoldFiles, resolveDeploymentPorts } from "./deployment-scaffold.js";

const PACKAGE_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CREATE_APPLICATION_RUN_FILE = path.join(".run", "Code Studio - Create Application.run.xml");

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
      "app-port": { type: "string" },
      "web-port": { type: "string" },
      ...Object.fromEntries(ADMINISTRATOR_OPTIONS.map((name) => [name, { type: "string" }])),
      ...Object.fromEntries(FRONTEND_OPTIONS.map((name) => [name, { type: "string" }])),
      "platform-version": { type: "string" },
      target: { type: "string", multiple: true },
      "skip-studio": { type: "boolean", default: false },
      "skip-submodule": { type: "boolean", default: false },
      layout: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });
}

function usage() {
  return `Usage: code-studio <command>

Commands:
  init [directory] [--app <name>] [--preset none|iot] [--layout flat|legacy] [--infra source|published] [--platform-version yyyy.MM.dd]
  add app <name> [--preset none|iot] [--infra source|published] [--platform-version yyyy.MM.dd]
  add library <name>
  dev <module>
  package <app>
  generate pipeline <app> [--target web|desktop]
  doctor
  upgrade

Options:
  --frontend <yudao|none> (default: yudao)
  --app-title <title>
  --app-logo <file|url>
  --theme-color <#rrggbb>
  --ui-base </path/>
  --api-base </path|url>
  --login-config <json-file>
  --login-layout <split|centered>
  --login-background <file|url>
  --login-background-color <#rrggbb>
  --login-hero-image <file|url>
  --login-title <text>
  --captcha-watermark <text> (empty string hides the watermark)
  --app-port <port> (default: 48088; must be free on the deploy host)
  --web-port <port> (default: 48220; must be free on the deploy host)
  --preset <none|iot> (default: none)
  --admin-username <username>
  --admin-password <password>
  --admin-password-env <environment-variable>
  --dry-run
  --yes
  --studio-repo <url>
  --repo <url> (deprecated alias)
  --infra <source|published>
  --platform-version <yyyy.MM.dd>
  --target <web|desktop> (generate pipeline; repeatable, default web)
  --skip-studio
`;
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

// studio 必须是 git submodule：只用 .gitignore 忽略一个普通 clone 会让 CI/流水线 checkout 后
// 根本没有 studio/（构建、页面同步、元数据全部落空），两个开发者也可能锁到不同 revision。
// 已登记但 url 指本机路径时同样致命：本地 clone 出来的子模块 origin 是路径，
// 直接写进 .gitmodules 等于把别人的 checkout 和流水线全焊死在这台机器上。

// 同一仓库的 URL 写法有多种（带/不带凭据、带/不带 .git）：比较时必须归一，
// 否则 `git remote get-url` 与用户传入的地址永远「不相等」。
function canonicalRepositoryUrl(repository) {
  return repository
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/^[^@/]*@/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "");
}

// .gitmodules 会进仓库并跟随 clone：凭据只能留在本地 origin，绝不能写进去。
function publicRepositoryUrl(repository) {
  return repository.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, "$1");
}

function isLocalRepositoryUrl(repository) {
  return repository.startsWith("/")
    || repository.startsWith("./")
    || repository.startsWith("file://")
    || /^[A-Za-z]:[\\/]/.test(repository);
}

// 按行取 studio 这一段：正则里 `(?=\n\[|$)` 带 m 标志时 `$` 在每个行尾都命中，
// 会把整段截成标题一行，url 永远读不到（写完也毫无变化）。
function studioSubmoduleBlock(source) {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.trim() === '[submodule "studio"]');
  if (start === -1) {
    return undefined;
  }
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => line.startsWith("["));
  return [lines[start], ...(next === -1 ? rest : rest.slice(0, next))].join("\n").replace(/\n+$/, "");
}

function gitmodulesUrl(block) {
  const match = block.match(/^\s*url = (.+)$/m);
  return match ? match[1].trim() : undefined;
}

function writeGitmodulesUrl(gitmodules, source, repository) {
  const block = studioSubmoduleBlock(source);
  if (block !== undefined) {
    if (gitmodulesUrl(block) === repository) {
      return false;
    }
    // 只改 studio 这一段的 url，其他子模块条目原样保留。
    writeFileSync(gitmodules, source.replace(block, block.replace(/^(\s*url = ).*$/m, `$1${repository}`)));
    return true;
  }
  const prefix = source.length === 0 || source.endsWith("\n") ? source : `${source}\n`;
  writeFileSync(gitmodules, `${prefix}[submodule "studio"]\n\tpath = studio\n\turl = ${repository}\n`);
  return true;
}

function ensureStudioSubmodule(root, repository, dryRun, output) {
  const modulePath = "studio";
  const gitmodules = path.join(root, ".gitmodules");
  // ls-files -s 的字段是 <mode> <sha> <stage>\t<path>，revision 是第二列。
  const link = runCommand("git", ["ls-files", "-s", "--", modulePath], { cwd: root, capture: true, allowFailure: true });
  const revision = link && link.startsWith("160000") ? link.split(/\s+/)[1] : undefined;
  const publicUrl = publicRepositoryUrl(repository);
  if (isLocalRepositoryUrl(repository)) {
    output(`警告：studio 地址是本机路径 ${repository}，CI 与其他开发者无法 checkout；`
      + "请用 --studio-repo 或 CODE_STUDIO_STUDIO_REPOSITORY_URL 指定仓库 URL 后重跑");
  }

  if (revision) {
    output(`studio 已是 git submodule（${revision}）`);
  } else {
    output(`${dryRun ? "would register" : "register"} Studio as git submodule at ${modulePath}`);
  }
  if (dryRun) {
    return;
  }
  // 每次 init/upgrade 都刷新 gitlink：子模块 checkout 已经 fast-forward，
  // gitlink 却停在旧 revision 的话，别人 clone 到的 studio 与本地不一致。
  runCommand("git", ["add", "--force", "--", modulePath], { cwd: root, capture: true });

  // 已登记也要校正 url：从本机工作区 clone 出来的子模块 origin 是文件路径，
  // 照抄进 .gitmodules 会让流水线 checkout 直接失败。
  const existing = existsSync(gitmodules) ? readFileSync(gitmodules, "utf8") : "";
  if (writeGitmodulesUrl(gitmodules, existing, publicUrl)) {
    output(`写入 .gitmodules 中 studio 的地址：${publicUrl}`);
  }
  // .gitmodules 必须一起进提交，否则 clone 出来的仓库不知道 studio 是子模块。
  runCommand("git", ["add", "--force", "--", ".gitmodules"], { cwd: root, capture: true, allowFailure: true });
  // 历史工作区把 studio 当普通 clone 忽略过，那行必须去掉，否则 gitlink 永远进不了提交。
  // 已登记 submodule 的仓库也要清：忽略规则会让子模块 checkout 后的内容不参与 gitlink 提交。
  const ignoreFile = path.join(root, ".gitignore");
  if (existsSync(ignoreFile)) {
    const source = readFileSync(ignoreFile, "utf8");
    const cleaned = source
      .split("\n")
      .filter((line) => !["/studio/", "studio/", "studio", "/studio"].includes(line.trim()))
      .join("\n");
    if (cleaned !== source) {
      writeFileSync(ignoreFile, cleaned);
      output("从 .gitignore 移除 studio 忽略规则（studio 是 git submodule）");
    }
  }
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
  const dirty = runCommand("git", ["status", "--porcelain"], { cwd: studio, capture: true });
  if (canonicalRepositoryUrl(actualRepository) !== canonicalRepositoryUrl(repository)) {
    // 从本机另一个工作区 clone 出来的子模块，origin 是文件路径：.gitmodules 若照抄，
    // 其他人/流水线 checkout 直接失败。请求的是真正仓库地址时把 origin 改过来。
    if (!isLocalRepositoryUrl(repository) && isLocalRepositoryUrl(actualRepository) && !dirty) {
      output(`${dryRun ? "would point" : "point"} studio origin at ${repository}（原为 ${actualRepository}）`);
      if (!dryRun) {
        runCommand("git", ["remote", "set-url", "origin", repository], { cwd: studio });
      }
    } else {
      throw new Error(`studio remote is ${actualRepository}, expected ${repository}`);
    }
  }
  if (!dryRun && dirty) {
    throw new Error("studio checkout has local changes");
  }
}

// 工具链入口唯一来源是 studio/kotlin；仓库根副本只作为历史工作区的兼容回退。
function kotlinExecutable(root) {
  const studioWrapper = path.join(root, "studio", "kotlin");
  if (existsSync(studioWrapper)) {
    return studioWrapper;
  }
  const rootWrapper = path.join(root, "kotlin");
  return existsSync(rootWrapper) ? rootWrapper : "kotlin";
}

async function initialize(positionals, values, context, version) {
  const targetArgument = positionals[1] ?? ".";
  const root = path.resolve(context.cwd, targetArgument);
  const projectFile = path.join(root, "project.yaml");
  const projectExists = existsSync(projectFile);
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
  const layout = values.layout ? renderLayout(values.layout).trim() : resolveWorkspaceLayout(root, context.env);
  const applicationOptions = {
    layout,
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
    const frontendRoot = layout === "legacy" ? application.directory : root;
    frontendFiles(frontendRoot, application.id, frontend, logo, loginAssets, root);
  }
  if (!values["dry-run"]) {
    await mkdir(root, { recursive: true });
  }

  const projectSource = projectExists ? await readFile(projectFile, "utf8") : "";
  const workspaceModules = newWorkspaceModules(layout, infrastructure.mode);
  const renderedProject = renderProjectYaml(
    projectSource,
    STUDIO_MODULES,
    projectExists,
    STUDIO_PLUGINS,
    workspaceModules,
  );
  const gitignoreFile = path.join(root, ".gitignore");
  const contributorIndexFile = path.join(root, ".code-studio", "contributors.json");
  const infrastructureFile = path.join(root, INFRASTRUCTURE_FILE);
  if (!skipStudio) {
    ensureGitRepository(root, values["dry-run"], context.output);
    ensureStudioCheckout(root, repository, values["dry-run"], context.output);
    ensureStudioSubmodule(root, repository, values["dry-run"], context.output);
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
  // 工具链入口只保留 studio/kotlin 一份：仓库根不再复制 kotlin/kotlin.bat，
  // 否则两份 wrapper 各自升版本，Amper 又只认仓库根那份（project.yaml 在根）。
  for (const name of ["kotlin", "kotlin.bat"]) {
    const studioWrapper = path.join(root, "studio", name);
    const rootWrapper = path.join(root, name);
    if (!existsSync(rootWrapper) || !existsSync(studioWrapper)) {
      continue;
    }
    const [studioSource, rootSource] = await Promise.all([readFile(studioWrapper, "utf8"), readFile(rootWrapper, "utf8")]);
    if (studioSource !== rootSource) {
      // 与 studio 不一致说明有人手改过，交给使用方处理，不静默删除。
      context.output(`warn ${path.relative(root, rootWrapper)} 与 studio/${name} 不一致，保留原文件`);
      continue;
    }
    if (!values["dry-run"]) {
      await rm(rootWrapper);
    }
    context.output(`removed ${path.relative(root, rootWrapper)}（工具链入口统一为 studio/${name}）`);
  }

  await writeIfChanged(projectFile, renderedProject, values["dry-run"], context.output);
  // 必须在 ensureStudioSubmodule 之后重读：那一步会删掉历史工作区里的 `/studio/`，
  // 用清理前的快照写回会把 gitlink 的忽略规则又加回来。
  const gitignoreSource = existsSync(gitignoreFile) ? await readFile(gitignoreFile, "utf8") : "";
  await writeIfChanged(gitignoreFile, renderGitignore(gitignoreSource), values["dry-run"], context.output);
  const layoutFile = path.join(root, ".code-studio", "layout");
  await writeIfChanged(layoutFile, renderLayout(layout), values["dry-run"], context.output);
  if (layout !== "legacy") {
    for (const [file, content] of flatWorkspaceDirectories(root)) {
      // 文档是给人读的：不受调用方 umask 影响，固定 0644。
      await writeIfChanged(file, content, values["dry-run"], context.output, 0o644);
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
  const applicationCount = contributors.filter((contributor) => isApplicationModulePath(
    path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep).join("/"),
  )).length;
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
    throw new Error("usage: code-studio add <app|library> <name>");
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
  const layout = resolveWorkspaceLayout(root, context.env);
  const applicationOptions = {
    layout,
    captchaWatermark: values["captcha-watermark"] ?? frontend?.defaults.title,
    preset: resolveApplicationPreset(values.preset),
  };
  const scaffolds = moduleScaffolds(root, kind, segments, infrastructure, applicationOptions);
  // 端口是宿主事实：不同应用不能各自默认同一个端口，否则第二个应用一发布就撞端口。
  const ports = kind === "app" ? resolveDeploymentPorts(values) : undefined;
  if (kind === "app") {
    const loginAssets = initialized.loginAssets ?? resolveLoginAssets(frontend, root);
    const logo = initialized.logo ?? (frontend.template === "yudao"
      ? resolveFrontendLogo(frontend, values["app-logo"] ? context.cwd : root)
      : undefined);
    const application = scaffolds[0];
    const frontendRoot = layout === "legacy" ? application.directory : root;
    const uiFiles = frontendFiles(frontendRoot, application.id, frontend, logo, loginAssets, root);
    for (const [file, content] of uiFiles) {
      application.files.set(file, content);
    }
    // TeamCity 流水线本身就是配置文件，直接落盘到 .teamcity-<app>/ 目录，不引入中间抽象。
    for (const [file, content] of teamcityScaffoldFiles(root, application.id, {
      relativeModule: application.relativeDirectory,
      applicationName: segments.at(-1),
      layout,
      ports,
    })) {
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
  if (kind === "app" && layout !== "legacy") {
    // 发布链路只保留薄封装：真正实现在 studio/scripts/deploy（compose/nginx/发行切换/回滚都在那儿）。
    // 幂等：脚本每次按当前应用名重写；README 只在缺失时生成，不覆盖用户改动。
    for (const [relativeFile, content, mode, overwrite] of deploymentScaffoldFiles(scaffolds[0].id, { ports })) {
      const target = path.join(root, relativeFile);
      if (!overwrite && existsSync(target)) {
        continue;
      }
      await writeIfChanged(target, content, values["dry-run"], context.output, mode);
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

function devModule(positionals, context) {
  if (!positionals[1] || positionals.length !== 2) {
    throw new Error("usage: code-studio dev <module>");
  }
  const root = findWorkspace(context.cwd);
  const relativeModule = resolveModule(root, positionals[1]);
  const moduleSource = readFileSyncUtf8(path.join(root, relativeModule, "module.yaml"));
  if (/^product:\s+jvm\/app\s*$/m.test(moduleSource)) {
    const executable = kotlinExecutable(root);
    runCommand(executable, ["run", "-m", path.basename(relativeModule), "-p", "jvm"], {
      cwd: root,
      env: context.env,
    });
    return;
  }
  // 独立库开发宿主与 Studio 元数据后端均已退役：库没有第二套运行入口，
  // 页面元数据统一写成 runtime_resource 行，由宿主自己的界面运行时渲染。
  const contributor = moduleContributor(root, relativeModule);
  throw new Error(
    `code-studio dev only runs application modules; ${contributor.id} is a library contributor ` +
      "with no standalone host. Run the application module instead.",
  );
}

// 元数据代码生成器与 Studio 元数据后端均已删除，禁止旧命令恢复文件元数据或 DB 生成链路。
const METADATA_RETIRED =
  "模型/DTO 元数据已退役：不再有元数据表与代码生成器。界面用 Avue option 存在应用库的 runtime_resource(code, definition)，" +
  "运行时由 lib/common/crud/runtime-crud 走 JDBC 直接增删改查（只支持 PostgreSQL 与 SQLite）；新增资源请写一条 Flyway 迁移插入该行。";

async function addModel() {
  throw new Error(METADATA_RETIRED);
}

async function addDto() {
  throw new Error(METADATA_RETIRED);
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
  const executable = kotlinExecutable(root);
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

// Studio 元数据后端（/studio/api/lowcode/application/generate-frontend）已删除，
// 页面改由 avue 原生元数据在运行时渲染，这里保留命令名并明确报错。
async function generateFrontendModule() {
  throw new Error(
    "code-studio generate frontend 已退役：Studio 元数据后端与代码生成器已删除；" +
      "业务页面由 @zjarlin/runtime-crud-ui 按 avue 原生 option 元数据运行时渲染。",
  );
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
  if (!isApplicationModulePath(relativeModule)) {
    throw new Error(`pipeline generation requires an app module, got ${relativeModule}`);
  }
  const applicationId = resolveWorkspaceLayout(root, context.env) === "legacy"
    ? path.basename(relativeModule)
    : moduleContributor(root, relativeModule).id;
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
    if (values["dry-run"]) {
      context.output(`would write ${file}`);
      written += 1;
      continue;
    }
    await mkdir(path.dirname(file), { recursive: true });
    try {
      await writeFile(file, content, { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      context.output(`kept ${file}`);
      kept += 1;
      continue;
    }
    context.output(`write ${file}`);
    written += 1;
  }
  context.output(written === 0
    ? `pipeline for ${applicationId} already up to date`
    : `pipeline for ${applicationId} generated (targets: ${targets.join(", ")})`);
  if (kept > 0) {
    context.output(`kept ${kept} existing pipeline file(s)`);
  }
}

// 元数据源码生成器已退役：refresh/sync 依赖的 @source-generation 任务不存在了。
// 保留命令名给出明确失败，而不是让用户对着「task not found」猜。
function retiredGeneratorCommand(command) {
  throw new Error(
    `code-studio ${command} 已退役：元数据代码生成器（build-tools/source-generation）已从 studio 删除，` +
      `不再有贡献者元数据刷新/源码物化。业务界面改用 avue 原生元数据 + runtime-crud 的 JDBC CRUD。`,
  );
}

function assertPublishedApplicationDependencies(root, contributors) {
  const expectedDependencies = publishedDependencies();
  const applications = contributors.filter((contributor) => isApplicationModulePath(
    path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep).join("/"),
  ));
  for (const application of applications) {
    const moduleFile = path.join(contributorModuleDirectory(application.file), "module.yaml");
    const source = readFileSyncUtf8(moduleFile);
    for (const dependency of expectedDependencies) {
      if (!source.split(/\r?\n/).some((line) => line.trim() === `- ${dependency}`)) {
        throw new Error(`${moduleFile} is missing published infrastructure dependency ${dependency}`);
      }
    }
    // contributorClasspath 属于已删除的 source-generation 插件配置，已不再校验。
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
    const relativeDirectory = path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep).join("/");
    return isApplicationModulePath(relativeDirectory) && contributor.requires.includes("cache");
  });
  if (invalidApplication) {
    throw new Error(`${invalidApplication.id} must not require cache as a metadata contributor`);
  }
}

// 递归收集 studio 下真实存在的 Kotlin 模块目录，供 doctor 逐个核对 project.yaml 登记情况。
function studioModuleDirectories(root) {
  const found = [];
  const walk = (relative) => {
    const directory = path.join(root, relative);
    if (!existsSync(directory)) {
      return;
    }
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || ["build", "generated", "node_modules"].includes(entry.name)) {
        continue;
      }
      const child = `${relative}/${entry.name}`;
      if (existsSync(path.join(root, child, "module.yaml"))) {
        found.push(child);
      }
      walk(child);
    }
  };
  // Studio 只提供可复用库与构建工具；studio/tools 已退役，不再有需要单独核对的工具模块。
  for (const category of ["studio/build-tools", "studio/lib"]) {
    walk(category);
  }
  return found.sort();
}

function doctor(context, version) {
  const root = findWorkspace(context.cwd);
  const infrastructure = resolveInfrastructureConfig(root).config;
  const externalContributors = infrastructure.mode === "published" ? publishedContributors() : [];
  const projectSource = readFileSyncUtf8(path.join(root, "project.yaml"));
  // 校验口径按磁盘上的真实 contributor 模块：project.yaml 用通配或显式清单登记都允许，只要每个模块都被覆盖。
  for (const relativeModule of studioModuleDirectories(root)) {
    if (!isModuleRegistered(projectSource, relativeModule)) {
      throw new Error(`project.yaml does not register ${relativeModule}`);
    }
  }
  for (const required of STUDIO_PLUGINS) {
    if (!isPluginRegistered(projectSource, required)) {
      throw new Error(`project.yaml does not register ${required}`);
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
    const applications = assertPublishedApplicationDependencies(root, contributors);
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
    path.join(root, "studio", "packages", "common", "cli", "bin", "code-studio.js"),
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
  if ((values.infra || values["platform-version"]) && !["init", "add"].includes(command)) {
    throw new Error("--infra and --platform-version are only valid for init and add app");
  }
  if (values.preset !== undefined && !((command === "init" && values.app) || (command === "add" && positionals[1] === "app"))) {
    throw new Error("--preset is only valid for init --app and add app");
  }
  if (values.layout !== undefined && command !== "init") {
    throw new Error("--layout is only valid for init");
  }
  const hasPortOption = values["app-port"] !== undefined || values["web-port"] !== undefined;
  if (hasPortOption && !((command === "init" && values.app) || (command === "add" && positionals[1] === "app"))) {
    throw new Error("--app-port and --web-port are only valid for init --app and add app");
  }
  if (hasPortOption) {
    // 只校验取值；真正的端口占用只有部署宿主知道，CLI 不探测本机。
    resolveDeploymentPorts(values);
  }
  if (command === "init") {
    await initialize(positionals, values, context, version);
  } else if (command === "add") {
    await addModule(positionals, values, context);
  } else if (command === "dev") {
    devModule(positionals, context);
  } else if (command === "refresh" || command === "sync") {
    retiredGeneratorCommand(command);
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
