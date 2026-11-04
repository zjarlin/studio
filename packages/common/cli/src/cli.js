import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
  FLAT_APPLICATION_DIRECTORY,
  flatWorkspaceDirectories,
  frontendDirectory,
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
  renderLocalConfig,
  renderProjectYaml,
  renderTargetProfile,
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
import { frontendPagePackageFiles } from "./frontend-page-packages.js";
import { DEFAULT_STUDIO_URL, generateFrontend, parseGenerateArguments } from "./frontend-generate.js";
import { metadataPipelineFiles } from "./pipeline-metadata.js";
import { resolvePipelineTargets, teamcityScaffoldFiles } from "./teamcity-scaffold.js";
import { desktopModuleFile, validateDesktopInitialization } from "./desktop-scaffold.js";
import { deploymentScaffoldFiles, resolveDeploymentPorts } from "./deployment-scaffold.js";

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
      "app-port": { type: "string" },
      "web-port": { type: "string" },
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
      layout: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });
}

function usage() {
  return `Usage: code-studio <command>\n\nCommands:\n  init [directory] [--app <name>] [--preset none|iot] [--layout flat|legacy] [--infra source|published] [--platform-version yyyy.MM.dd]\n  add app <name> [--preset none|iot] [--infra source|published] [--platform-version yyyy.MM.dd]\n  add library <name>\n  dev <module>\n  refresh <module>\n  sync <module>\n  package <app>\n  generate frontend <app> --models <modelCode...>\n  generate pipeline <app> [--target web|desktop] [--studio-url <url>]\n  doctor\n  upgrade\n\nOptions:\n  --frontend <yudao|none> (default: yudao)\n  --app-title <title>\n  --app-logo <file|url>\n  --theme-color <#rrggbb>\n  --ui-base </path/>\n  --api-base </path|url>\n  --login-config <json-file>\n  --login-layout <split|centered>\n  --login-background <file|url>\n  --login-background-color <#rrggbb>\n  --login-hero-image <file|url>\n  --login-title <text>\n  --captcha-watermark <text> (empty string hides the watermark)
  --app-port <port> (default: 48088; must be free on the deploy host)
  --web-port <port> (default: 48220; must be free on the deploy host)\n  --preset <none|iot> (default: none)\n  --models <modelCode...>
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

function existingFrontendDirectories(root, layout) {
  const candidates = layout === "legacy"
    ? (existsSync(path.join(root, "apps"))
      ? readdirSync(path.join(root, "apps")).sort().map((name) => path.join(root, "apps", name, "ui"))
      : [])
    : [path.join(root, "ui")];
  return candidates.filter((directory) => existsSync(path.join(directory, "package.json")));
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
    frontendFiles(frontendRoot, application.id, frontend, logo, loginAssets, application.directory);
  }
  if (!values["dry-run"]) {
    await mkdir(root, { recursive: true });
  }

  // 已存在的应用工作区：studio 的页面包与系统 API 更新后，由 init/upgrade 把副本同步回 ui/，
  // 各应用不保留第二份实现；内容一致的文件不会被重写。
  if (!applicationSegments) {
    for (const uiDirectory of existingFrontendDirectories(root, layout)) {
      for (const [file, content] of frontendPagePackageFiles(uiDirectory)) {
        await writeIfChanged(file, content.toString("utf8"), values["dry-run"], context.output);
      }
    }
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
  const localFile = path.join(root, ".code-studio", "local.yaml");
  const targetProfileFile = path.join(root, ".code-studio", "target-profile.json");
  const sourceTemplateDirectory = path.join(root, ".code-studio", "templates");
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
    const uiFiles = frontendFiles(frontendRoot, application.id, frontend, logo, loginAssets, application.directory);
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
    const executable = kotlinExecutable(root);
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

// 元数据由 Studio API 写入 PostgreSQL，禁止旧命令恢复文件元数据。
async function addModel() {
  throw new Error("元数据已统一到 PostgreSQL；请通过 Studio 模型编辑接口保存，CLI 不再读写 metadata.json。构建直接读取 JDBC。");
}

async function addDto() {
  throw new Error("元数据已统一到 PostgreSQL；请通过 Studio DTO 编辑接口保存，CLI 不再读写 metadata.json。构建直接读取 JDBC。");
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
  const root = findWorkspace(context.cwd);
  const layout = resolveWorkspaceLayout(root, context.env);
  const relativeModule = resolveModule(root, application);
  const applicationUi = path.join(root, frontendDirectory(root, relativeModule, layout));
  const result = await generateFrontend({
    application: parsed.applicationCode,
    modelCodes: parsed.modelCodes,
    cwd: applicationUi,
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
  const studioUrl = values["studio-url"] ?? context.env.STUDIO_URL;
  const files = studioUrl && targets.includes("web")
    ? await metadataPipelineFiles({
      root, relativeModule, applicationId, studioUrl,
      token: context.env.STUDIO_TOKEN,
    })
    : teamcityScaffoldFiles(root, applicationId, { targets, relativeModule });
  if (studioUrl && targets.includes("web") && targets.includes("desktop")) {
    files.push(...teamcityScaffoldFiles(root, applicationId, { targets: ["desktop"], relativeModule }));
  }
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

function moduleTask(positionals, context, command, taskName) {
  if (!positionals[1] || positionals.length !== 2) {
    throw new Error(`usage: code-studio ${command} <module>`);
  }
  const root = findWorkspace(context.cwd);
  const relativeModule = resolveModule(root, positionals[1]);
  const task = `:${path.basename(relativeModule)}:${taskName}@source-generation`;
  const executable = kotlinExecutable(root);
  runCommand(executable, ["task", task], { cwd: root, env: context.env });
}

function assertPublishedApplicationDependencies(root, contributors, platformVersion) {
  const expectedDependencies = publishedDependencies();
  const expectedContributorClasspath = publishedContributorCoordinates(platformVersion);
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
    const relativeDirectory = path.relative(root, contributorModuleDirectory(contributor.file)).split(path.sep).join("/");
    return isApplicationModulePath(relativeDirectory) && contributor.requires.includes("cache");
  });
  if (invalidApplication) {
    throw new Error(`${invalidApplication.id} must not require cache as a metadata contributor`);
  }
}

// studio/tools 下的工具模块（client-contract、dev-host）只在 studio 自己的 project.yaml 里编译；
// 应用工作区只登记应用壳确实引用的 client-contract。
const STUDIO_CLIENT_CONTRACT = "studio/tools/client-contract";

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
  // 只核对应用工作区必然消费的两类目录；studio/tools 下的工具模块（client-contract、dev-host）
  // 归 studio 自己的 project.yaml，应用工作区不登记它们。
  for (const category of ["studio/build-tools", "studio/lib"]) {
    walk(category);
  }
  if (existsSync(path.join(root, STUDIO_CLIENT_CONTRACT))) {
    found.push(STUDIO_CLIENT_CONTRACT);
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
    const executable = kotlinExecutable(root);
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
