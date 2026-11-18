import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { build } from "vite";

const proofRoot = fileURLToPath(new URL(".", import.meta.url));
const packageRoot = resolve(proofRoot, "..");
const outputRoot = resolve(
  process.env.AXIOS_PROOF_OUTPUT ??
    join(packageRoot, ".proof-output"),
);
const distRoot = join(outputRoot, "dist");
const componentPath = join(packageRoot, "frontend", "AxiosConfigPanel.vue");
const componentSource = await readFile(componentPath);
const componentSourceSha256 = sha256(componentSource);

await rm(outputRoot, { recursive: true, force: true });
await mkdir(outputRoot, { recursive: true });
process.env.AXIOS_COMPONENT_SHA256 = componentSourceSha256;
process.env.AXIOS_PROOF_DIST = distRoot;

await build({
  configFile: join(proofRoot, "vite.config.mjs"),
  mode: "production",
  logLevel: "info",
});

const manifestPath = join(distRoot, ".vite", "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const entry = manifest["index.html"];
if (!entry?.file) throw new Error("Vite manifest is missing the index entry");
const entryBundlePath = join(distRoot, entry.file);
const entryBundleSha256 = sha256(await readFile(entryBundlePath));
const artifactSha256 = await hashBuildArtifact(distRoot, manifestPath);

const artifactProof = {
  component: {
    path: relative(packageRoot, componentPath),
    sha256: componentSourceSha256,
  },
  build: {
    entryFile: entry.file,
    entryBundleSha256,
    artifactSha256,
  },
};
await writeFile(
  join(distRoot, "artifact.json"),
  `${JSON.stringify(artifactProof, null, 2)}\n`,
);

const forbiddenStorageRead = /\b(?:window|globalThis)\.localStorage\b/;
const sourceFiles = [
  "frontend/AxiosConfigPanel.vue",
  "frontend/ports.ts",
  "frontend/useRequestConfiguration.ts",
];
const storageSourceViolations = [];
for (const sourceFile of sourceFiles) {
  const source = await readFile(join(packageRoot, sourceFile), "utf8");
  if (forbiddenStorageRead.test(source)) storageSourceViolations.push(sourceFile);
}

const server = createStaticServer(distRoot);
await new Promise((resolveListen, rejectListen) => {
  server.once("error", rejectListen);
  server.listen(0, "127.0.0.1", resolveListen);
});
const address = server.address();
if (!address || typeof address === "string") {
  throw new Error("Failed to acquire a browser proof port");
}
const origin = `http://127.0.0.1:${address.port}`;

const executablePath =
  process.env.CHROME_PATH ??
  "/root/.cache/puppeteer/chrome/linux-156.0.8078.47/chrome-linux64/chrome";
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-proxy-server"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
await context.addInitScript(() => {
  const audit = [];
  const originalLocalStorage = window.localStorage;
  const prototype = Storage.prototype;
  const getItem = prototype.getItem;
  const setItem = prototype.setItem;
  prototype.getItem = function auditedGetItem(key) {
    if (this === originalLocalStorage) {
      audit.push({ operation: "getItem", key: String(key) });
    }
    return getItem.call(this, key);
  };
  prototype.setItem = function auditedSetItem(key, value) {
    if (this === originalLocalStorage) {
      audit.push({ operation: "setItem", key: String(key) });
    }
    return setItem.call(this, key, value);
  };
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    get() {
      audit.push({ operation: "property" });
      return originalLocalStorage;
    },
  });
  window.__AXIOS_LOCAL_STORAGE_AUDIT__ = audit;
});

const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
const requests = [];
const failedRequests = [];
const badResponses = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("request", (request) => requests.push(request.url()));
page.on("requestfailed", (request) => {
  failedRequests.push({
    url: request.url(),
    failure: request.failure()?.errorText ?? "unknown",
  });
});
page.on("response", (response) => {
  if (response.status() >= 400) {
    badResponses.push({ url: response.url(), status: response.status() });
  }
});

const checks = [];
function check(name, passed, details = null) {
  checks.push({ name, passed: Boolean(passed), details });
  return Boolean(passed);
}

let report;
try {
  await page.goto(origin, { waitUntil: "networkidle" });
  await page.waitForFunction(
    () => Boolean(window.__AXIOS_CONFIGURATION_PROOF__),
  );

  const publishedArtifact = await page.evaluate(async () => {
    const response = await fetch("/artifact.json");
    return response.json();
  });
  check(
    "build marker matches current AxiosConfigPanel.vue SHA256",
    (await page.evaluate(
      () => window.__AXIOS_CONFIGURATION_PROOF__.componentSha256,
    )) === componentSourceSha256,
    componentSourceSha256,
  );
  check(
    "served artifact metadata matches current source SHA256",
    publishedArtifact.component.sha256 === componentSourceSha256,
    publishedArtifact.component,
  );
  check(
    "loaded entry bundle is bound by SHA256",
    (await sha256HexInBrowser(origin, `/${publishedArtifact.build.entryFile}`)) ===
      entryBundleSha256,
    {
      entryFile: publishedArtifact.build.entryFile,
      entryBundleSha256,
    },
  );
  check(
    "source does not reference window.localStorage or globalThis.localStorage",
    storageSourceViolations.length === 0,
    { violations: storageSourceViolations },
  );

  await page.evaluate(() => window.__AXIOS_CONFIGURATION_PROOF__.mount());
  await page.locator(".axios-config-panel").waitFor({ state: "visible" });

  const nameInput = page.getByLabel("配置名称");
  const urlInput = page.getByLabel("请求路径");
  await nameInput.fill("Browser proof request");
  await urlInput.fill("/proof/items");
  await page.getByRole("button", { name: "保存配置" }).click();
  await page.getByText("Browser proof request", { exact: true }).waitFor();
  await page.screenshot({
    path: join(outputRoot, "after-save.png"),
    fullPage: true,
  });

  const firstOperations = await page.evaluate(
    () => window.__AXIOS_CONFIGURATION_PROOF__.storageOperations(),
  );
  const firstStoredValue = await page.evaluate(
    () => window.__AXIOS_CONFIGURATION_PROOF__.storedValue(),
  );
  const storedState = JSON.parse(firstStoredValue);
  check(
    "injected memory StorageLike reads initial state",
    firstOperations.some(
      (operation) =>
        operation.operation === "read" &&
        operation.key === "proof.request-configuration",
    ),
    firstOperations,
  );
  check(
    "injected memory StorageLike saves the edited configuration",
    firstOperations.some(
      (operation) =>
        operation.operation === "write" &&
        operation.key === "proof.request-configuration",
    ) &&
      storedState.version === 1 &&
      storedState.configs?.[0]?.name === "Browser proof request" &&
      storedState.configs?.[0]?.url === "/proof/items",
    {
      storageValue: firstStoredValue,
      operations: firstOperations,
    },
  );

  await page.evaluate(() => window.__AXIOS_CONFIGURATION_PROOF__.unmount());
  check(
    "component unmount removes the panel from the same document",
    (await page.locator(".axios-config-panel").count()) === 0,
  );
  await page.evaluate(() => window.__AXIOS_CONFIGURATION_PROOF__.mount());
  const reopenedName = page.getByText("Browser proof request", { exact: true });
  await reopenedName.waitFor({ state: "visible" });
  await reopenedName.click();
  check(
    "reopened component hydrates the saved state from the injected storage",
    (await nameInput.inputValue()) === "Browser proof request" &&
      (await urlInput.inputValue()) === "/proof/items",
    {
      name: await nameInput.inputValue(),
      url: await urlInput.inputValue(),
    },
  );
  await page.screenshot({
    path: join(outputRoot, "after-reopen.png"),
    fullPage: true,
  });

  const missingStorageError = await page.evaluate(
    () => window.__AXIOS_CONFIGURATION_PROOF__.missingStorage(),
  );
  check(
    "missing storage throws the required explicit TypeError",
    missingStorageError?.name === "TypeError" &&
      missingStorageError.message ===
        "@zjarlin/axios-configuration requires the host to inject storage",
    missingStorageError,
  );

  const localStorageAudit = await page.evaluate(
    () => window.__AXIOS_LOCAL_STORAGE_AUDIT__,
  );
  check(
    "runtime never reads or writes window.localStorage",
    localStorageAudit.length === 0,
    localStorageAudit,
  );

  const requestOrigins = requests.map((url) => new URL(url).origin);
  const externalRequests = requests.filter(
    (url) => new URL(url).origin !== origin,
  );
  check("page emitted no external requests", externalRequests.length === 0, {
    externalRequests,
    requestOrigins: [...new Set(requestOrigins)],
  });
  check("page emitted no failed requests", failedRequests.length === 0, {
    failedRequests,
  });
  check("page received no HTTP error response", badResponses.length === 0, {
    badResponses,
  });
  check("page emitted no runtime errors", pageErrors.length === 0, {
    pageErrors,
  });
  check("page emitted no console errors", consoleErrors.length === 0, {
    consoleErrors,
  });

  report = {
    passed: checks.every((item) => item.passed),
    origin,
    checkedAt: new Date().toISOString(),
    chromeExecutablePath: executablePath,
    artifact: artifactProof,
    checks,
    storage: {
      operations: await page.evaluate(
        () => window.__AXIOS_CONFIGURATION_PROOF__.storageOperations(),
      ),
      storedValue: await page.evaluate(
        () => window.__AXIOS_CONFIGURATION_PROOF__.storedValue(),
      ),
      localStorageAudit,
    },
    network: {
      requests,
      externalRequests,
      failedRequests,
      badResponses,
    },
    console: {
      pageErrors,
      consoleErrors,
    },
    evidence: {
      afterSaveScreenshot: join(outputRoot, "after-save.png"),
      afterReopenScreenshot: join(outputRoot, "after-reopen.png"),
      builtIndex: join(distRoot, "index.html"),
      entryBundle: entryBundlePath,
      manifest: manifestPath,
    },
  };
} catch (error) {
  report = {
    passed: false,
    checkedAt: new Date().toISOString(),
    chromeExecutablePath: executablePath,
    artifact: artifactProof,
    checks,
    failure: error instanceof Error ? error.stack ?? error.message : String(error),
    network: { requests, failedRequests, badResponses },
    console: { pageErrors, consoleErrors },
  };
} finally {
  await browser.close();
  await new Promise((resolveClose) => server.close(resolveClose));
}

const reportPath = join(outputRoot, "proof-report.json");
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      passed: report.passed,
      report: reportPath,
      artifactSha256: artifactProof.build.artifactSha256,
      componentSha256: componentSourceSha256,
      checks: checks.length,
      failedChecks: checks.filter((item) => !item.passed).map((item) => item.name),
    },
    null,
    2,
  ),
);

if (!report.passed) process.exitCode = 1;

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function hashBuildArtifact(root, manifestFile) {
  const files = await listFiles(root);
  const aggregate = createHash("sha256");
  for (const file of files.sort()) {
    if (file === manifestFile) continue;
    aggregate.update(relative(root, file).split(sep).join("/"));
    aggregate.update("\0");
    aggregate.update(await readFile(file));
    aggregate.update("\0");
  }
  return aggregate.digest("hex");
}

async function listFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(path)));
    else files.push(path);
  }
  return files;
}

function createStaticServer(root) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const requested = url.pathname === "/" ? "/index.html" : url.pathname;
      const file = resolve(root, `.${decodeURIComponent(requested)}`);
      if (file !== root && !file.startsWith(`${root}${sep}`)) {
        response.writeHead(403).end("Forbidden");
        return;
      }
      const body = await readFile(file);
      response.writeHead(200, {
        "Content-Type": contentType(file),
        "Cache-Control": "no-store",
      });
      response.end(body);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
}

function contentType(file) {
  const types = new Map([
    [".css", "text/css; charset=utf-8"],
    [".html", "text/html; charset=utf-8"],
    [".js", "text/javascript; charset=utf-8"],
    [".json", "application/json; charset=utf-8"],
    [".svg", "image/svg+xml"],
  ]);
  return types.get(extname(file)) ?? "application/octet-stream";
}

async function sha256HexInBrowser(pageOrigin, assetPath) {
  return page.evaluate(
    async ({ pageOrigin, assetPath }) => {
      const bytes = new Uint8Array(
        await (await fetch(`${pageOrigin}${assetPath}`)).arrayBuffer(),
      );
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    },
    { pageOrigin, assetPath },
  );
}
