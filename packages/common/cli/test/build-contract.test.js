import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { parse as parseToml } from "smol-toml";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const catalog = parseToml(readFileSync(path.join(repository, "libs.versions.toml"), "utf8"));

function* strings(value) {
  if (typeof value === "string") yield value;
  else if (value && typeof value === "object") {
    for (const entry of Object.values(value)) yield* strings(entry);
  }
}

test("registered library modules own their templates and dependency catalog", () => {
  const files = readdirSync(path.join(repository, "lib"), { recursive: true })
    .filter((file) => file.endsWith("module.yaml") && !file.includes("node_modules"))
    .map((file) => path.join(repository, "lib", file));
  files.push(...readdirSync(path.join(repository, "build-config"))
    .filter((file) => file.endsWith(".yaml"))
    .map((file) => path.join(repository, "build-config", file)));
  for (const file of files) {
    const document = parseYaml(readFileSync(file, "utf8"));
    for (const template of document.apply ?? []) {
      assert.equal(template.startsWith("//build-config/"), false, `${file}: host template ${template}`);
      const target = template.startsWith("//studio/")
        ? path.join(repository, template.slice("//studio/".length))
        : path.resolve(path.dirname(file), template);
      assert.equal(existsSync(target), true, `${file}: missing template ${target}`);
    }
    for (const value of strings(document)) {
      for (const match of value.matchAll(/\$libs\.([a-zA-Z0-9.]+)/g)) {
        const alias = match[1].replaceAll(".", "-");
        assert.ok(catalog.libraries[alias], `${file}: missing catalog alias ${alias}`);
      }
    }
  }
});

test("source generation uses host configuration in standalone and nested workspaces", () => {
  const template = parseYaml(readFileSync(path.join(repository, "build-config/code-studio.module-template.yaml"), "utf8"));
  const settings = template.plugins["source-generation"];
  const hostFiles = {
    contributorIndex: "contributors.json",
    generationTargetProfile: "target-profile.json",
    sourceTemplateDirectory: "templates",
    developmentDatabaseConfig: "local.yaml",
  };
  const workspace = path.resolve("/example-workspace");
  for (const platform of [workspace, path.join(workspace, "studio")]) {
    const templateDirectory = path.join(platform, "build-config");
    const resolveSetting = (value) => value.startsWith("//")
      ? path.join(workspace, value.slice(2))
      : path.resolve(templateDirectory, value);
    for (const [key, file] of Object.entries(hostFiles)) {
      assert.equal(resolveSetting(settings[key]), path.join(workspace, ".code-studio", file));
    }
    assert.equal(
      resolveSetting(settings.platformMigrationDirectory),
      path.join(platform, "lib/common/studio/server/src/main/resources/db/studio/core"),
    );
  }
});
