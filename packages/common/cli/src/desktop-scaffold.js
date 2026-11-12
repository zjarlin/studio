import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { FLAT_APPLICATION_DIRECTORY, resolveWorkspaceLayout } from "./workspace.js";
import { isSeq, parseDocument } from "yaml";

const templateDirectory = new URL("../templates/desktop/", import.meta.url);
const localProvider = "//studio/lib/common/object-storage/impl-object-storage-local";

export function validateDesktopInitialization(root, relativeModule) {
  const directory = path.join(root, relativeModule, "src/main/resources/db/migration-sqlite");
  const hasMigrations = existsSync(directory) && readdirSync(directory, { withFileTypes: true })
    .some((entry) => entry.isFile() && /^V[^_]+(?:_[^_]+)*__.+\.sql$/.test(entry.name));
  if (!hasMigrations) {
    throw new Error(`desktop requires application SQLite initialization migrations in ${directory}; initialize with the current CLI or port the application's administrator and navigation seeds before generating desktop`);
  }
}

// 只补齐宿主依赖，保留 YAML 中已有的配置和注释。
export function desktopModuleFile(root, relativeModule) {
  const file = path.join(root, relativeModule, "module.yaml");
  const document = parseDocument(readFileSync(file, "utf8"));
  if (document.errors.length > 0) throw new Error(`${file}: ${document.errors[0].message}`);
  let dependencies = document.get("dependencies", true);
  if (dependencies == null) {
    document.set("dependencies", document.createNode([]));
    dependencies = document.get("dependencies", true);
  }
  if (!isSeq(dependencies)) throw new Error(`${file}: dependencies must be a YAML sequence`);
  const expected = path.join(root, localProvider.slice(2));
  const included = dependencies.toJSON().some((entry) => {
    const reference = typeof entry === "string" ? entry : Object.keys(entry ?? {})[0];
    if (typeof reference !== "string" || reference.startsWith("$")) return false;
    const resolved = reference.startsWith("//")
      ? path.resolve(root, reference.slice(2))
      : path.resolve(path.dirname(file), reference);
    return resolved === expected;
  });
  if (included) return null;
  dependencies.add(localProvider);
  return [file, document.toString()];
}

export function desktopScaffoldFiles(root, applicationId, relativeModule) {
  relativeModule ??= resolveWorkspaceLayout(root) === "legacy" ? `apps/${applicationId}` : FLAT_APPLICATION_DIRECTORY;
  const directory = path.join(root, relativeModule, "desktop");
  const manifest = JSON.parse(readFileSync(new URL("package.json", templateDirectory), "utf8"));
  manifest.name = `${applicationId}-desktop`;
  manifest.description = `${applicationId} desktop application`;
  manifest.build.appId = `application.${applicationId.replaceAll("-", ".")}`;
  manifest.build.productName = applicationId;
  const lock = JSON.parse(readFileSync(new URL("package-lock.json", templateDirectory), "utf8"));
  lock.name = manifest.name;
  lock.packages[""].name = manifest.name;
  const files = [
    [path.join(directory, "package.json"), JSON.stringify(manifest, null, 2) + "\n"],
    [path.join(directory, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n"],
  ];
  // configuration.cjs 是构建期配置的唯一读取处（`ui/.env` 的 VITE_*），必须随模板一起下发。
  for (const name of ["main.cjs", "preload.cjs", "runtime.cjs", "configuration.cjs", "sidecars.cjs", "paths.cjs", "migration.cjs", "secrets.cjs", "build.cjs", "release.cjs", "launch.cjs", "desktop.yaml", "README.md", ".gitignore"]) {
    files.push([path.join(directory, name), readFileSync(new URL(name, templateDirectory), "utf8")]);
  }
  return files;
}

export function renderDesktopSettings(app, id, version, relativeModule) {
  relativeModule ??= FLAT_APPLICATION_DIRECTORY;
  const platforms = [
    { id: "Mac", os: "Mac OS X", label: "macOS" },
    { id: "Windows", os: "Windows", label: "Windows" },
    { id: "Linux", os: "Linux", label: "Linux" },
  ];
  const builds = platforms.map((platform) => `
object Desktop${platform.id} : BuildType({
    id("Application_${id}_Desktop_${platform.id}")
    name = "Package ${app} (${platform.label})"
    paused = true
    params { param("env.DESKTOP_BUILD_MODE", "development") }
    vcs {
        root(DslContext.settingsRoot)
        checkoutMode = CheckoutMode.ON_AGENT
        cleanCheckout = true
    }
    steps {
        step {
            name = "Build and smoke-test desktop application"
            type = "simpleRunner"
            param("script.content", "node ${relativeModule}/desktop/build.cjs")
            param("use.custom.script", "true")
        }
    }
    failureConditions { executionTimeoutMin = 90 }
    artifactRules = """
        ${relativeModule}/desktop/dist/*.dmg => ${platform.id.toLowerCase()}
        ${relativeModule}/desktop/dist/*.exe => ${platform.id.toLowerCase()}
        ${relativeModule}/desktop/dist/*.AppImage => ${platform.id.toLowerCase()}
        ${relativeModule}/desktop/dist/build-info.json => ${platform.id.toLowerCase()}
        ${relativeModule}/desktop/dist/SHA256SUMS => ${platform.id.toLowerCase()}
    """.trimIndent()
    requirements {
        contains("teamcity.agent.jvm.os.name", "${platform.os}")
        exists("env.JAVA_HOME")
    }
})`).join("\n");
  return `import jetbrains.buildServer.configs.kotlin.*

version = "${version}"

project {
    description = "Native desktop packages; configure signing secrets on the project or agent."
${platforms.map((platform) => `    buildType(Desktop${platform.id})`).join("\n")}
}
${builds}
`;
}
