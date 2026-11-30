import fs from 'node:fs'
import path from 'node:path'

const sourceExtensions = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.json']
const indexExtensions = ['/index.ts', '/index.tsx', '/index.mts', '/index.js', '/index.mjs', '/index.vue']
const workspaceIgnore = new Set(['.git', '.pnpm', 'dist', 'node_modules'])

function insideRoot(root, target) {
  const relative = path.relative(root, target)
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
}

function toPosix(value) {
  return value.split(path.sep).join('/')
}

function existingFile(candidate) {
  const names = [...sourceExtensions.map((suffix) => candidate + suffix), ...indexExtensions.map((suffix) => candidate + suffix)]
  return names.find((name) => {
    try {
      return fs.statSync(name).isFile()
    } catch {
      return false
    }
  })
}

function globPattern(pattern) {
  const source = toPosix(pattern)
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('**', '\u0000')
    .replaceAll('*', '[^/]+')
    .replaceAll('\u0000', '.*')
  return new RegExp(`^${source}$`)
}

/**
 * 工作区根的清单：`package.json` 里的 `workspaces`（bun / npm / yarn 的形状）。
 *
 * 历史读的是 `pnpm-workspace.yaml`。本仓 2026-11 从 pnpm 换到 bun workspaces 之后，
 * 工作区清单只有一个真源 —— 根 `package.json`。继续读 YAML 的后果是：
 * glob 在两个文件里各写一份，改了一个忘了另一个，表现成「本地能解析、CI 报找不到包」，
 * 而报错点离真正漂掉的那份清单很远。
 *
 * 返回 `{ file, patterns }` 或 `null`（往上找到仓库根都没有 `workspaces`）。
 */
function workspaceFor(root, directory) {
  let current = directory
  while (insideRoot(root, current)) {
    const manifest = path.join(current, 'package.json')
    if (fs.existsSync(manifest)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(manifest, 'utf8'))
        if (Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0) {
          // `workspaces` 也允许写成 `{ packages: [...] }`（yarn 的对象形态）。
          const patterns = Array.isArray(parsed.workspaces)
            ? parsed.workspaces
            : (parsed.workspaces.packages ?? [])
          if (patterns.length > 0) return { file: manifest, patterns }
        }
      } catch {
        // 清单坏了由别的门禁报，这里当作「这层没有工作区」继续往上找。
      }
    }
    if (current === root) {
      break
    }
    current = path.dirname(current)
  }
  return null
}

function collectPackageDirectories(workspaceRoot) {
  const directories = []
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || workspaceIgnore.has(entry.name) || entry.name.startsWith('.')) {
        continue
      }
      const child = path.join(directory, entry.name)
      if (fs.existsSync(path.join(child, 'package.json'))) {
        directories.push(child)
      }
      visit(child)
    }
  }
  visit(workspaceRoot)
  return directories
}

function readWorkspacePackages(root, workspace) {
  const workspaceRoot = fs.realpathSync(path.dirname(workspace.file))
  const matchers = workspace.patterns.map(globPattern)
  const packages = new Map()
  for (const directory of collectPackageDirectories(workspaceRoot)) {
    const relative = toPosix(path.relative(workspaceRoot, directory))
    if (!matchers.some((matcher) => matcher.test(relative))) {
      continue
    }
    const real = fs.realpathSync(directory)
    if (!insideRoot(root, real) || !insideRoot(workspaceRoot, real)) {
      continue
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(real, 'package.json'), 'utf8'))
    if (typeof manifest.name !== 'string' || packages.has(manifest.name)) {
      continue
    }
    packages.set(manifest.name, real)
  }
  return packages
}

function closestConfig(root, file) {
  let directory = path.dirname(path.resolve(root, file))
  while (insideRoot(root, directory)) {
    const config = path.join(directory, 'tsconfig.json')
    if (fs.existsSync(config)) {
      return config
    }
    if (directory === root) {
      break
    }
    directory = path.dirname(directory)
  }
  return null
}

function aliasMatch(pattern, specifier) {
  if (!pattern.includes('*')) {
    return pattern === specifier ? '' : null
  }
  const [prefix, suffix] = pattern.split('*')
  if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix) || specifier.length < prefix.length + suffix.length) {
    return null
  }
  return specifier.slice(prefix.length, specifier.length - suffix.length)
}

function readConfig(config, ts, root) {
  const result = ts.readConfigFile(config, ts.sys.readFile)
  if (result.error) {
    throw new Error(ts.formatDiagnostic(result.error, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => path.dirname(config),
      getNewLine: () => '\n',
    }))
  }
  const parsed = ts.parseJsonConfigFileContent(result.config, ts.sys, path.dirname(config), undefined, config)
  if (parsed.errors.length) {
    throw new Error(ts.formatDiagnostics(parsed.errors, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => path.dirname(config),
      getNewLine: () => '\n',
    }))
  }
  const baseUrl = path.resolve(parsed.options.baseUrl ?? path.dirname(config))
  const aliases = Object.entries(parsed.options.paths ?? {})
    .filter(([pattern]) => pattern !== '*')
    .map(([pattern, targets]) => ({ pattern, targets }))
    .sort((left, right) => {
      const specificity = right.pattern.replaceAll('*', '').length - left.pattern.replaceAll('*', '').length
      return specificity || right.pattern.length - left.pattern.length || left.pattern.localeCompare(right.pattern)
    })
  const workspace = workspaceFor(root, path.dirname(config))
  return { config, baseUrl, aliases, workspace }
}

/**
 * 建一个「把别名解析成仓库内相对路径」的解析器。
 *
 * `fallbackConfig` 是**宿主**配置（`ui/tsconfig.json`）。它的语义是「包里那层配置解释不了
 * 这个说明符时，按宿主的同名别名再试一次」，**不是**「包里没有 tsconfig 时才用它」：
 * 功能包自己的 tsconfig 往往只声明 `include` / 编译开关而完全不写 `paths`
 * （`iot-device/tsconfig.json` 就是这样，它只管后端半边的类型检查），
 * 于是包内源码里的 `@/…`、`@ui-kit/…` 只能靠宿主那张表落地 —— 而这些包正是要被
 * 「抽出宿主单独发布」的，它们在宿主构建里能解析、脱离宿主就断，而这层回退就是
 * 让抽取检查（page-symbols）看得见宿主提供的那部分。
 */
export function createSourceAliasResolver(rootValue, { ts, fallbackConfig } = {}) {
  const root = fs.realpathSync(path.resolve(rootValue))
  const configCache = new Map()
  const fileConfigCache = new Map()
  const workspaceCache = new Map()
  const fallback = fallbackConfig ? path.resolve(fallbackConfig) : null

  function workspacePackages(config) {
    if (!config.workspace) {
      return null
    }
    if (!workspaceCache.has(config.workspace.file)) {
      workspaceCache.set(config.workspace.file, readWorkspacePackages(root, config.workspace))
    }
    return workspaceCache.get(config.workspace.file)
  }

  function resolveWorkspaceTarget(config, target) {
    const packageMatch = toPosix(target).match(/^node_modules\/((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/)
    if (!packageMatch) {
      return null
    }
    const packages = workspacePackages(config)
    const packageRoot = packages?.get(packageMatch[1])
    if (!packageRoot) {
      return null
    }
    const targetPath = path.resolve(packageRoot, packageMatch[2] ?? '')
    if (!insideRoot(packageRoot, targetPath)) {
      return null
    }
    return existingFile(targetPath)
  }

  /**
   * 候选配置链：最近的那份在前，宿主配置垫底（两者相同时只留一份）。
   *
   * 顺序就是解析优先级 —— 越靠近源码的配置越权威，宿主只补它没说的那部分。
   */
  function configsFor(file) {
    if (fileConfigCache.has(file)) {
      return fileConfigCache.get(file)
    }
    const nearest = closestConfig(root, file)
    const chain = []
    for (const config of [nearest, fallback]) {
      if (config && !chain.includes(config)) chain.push(config)
    }
    const value = chain.map((config) => {
      if (!configCache.has(config)) {
        configCache.set(config, readConfig(config, ts, root))
      }
      return configCache.get(config)
    })
    fileConfigCache.set(file, value)
    return value
  }

  return {
    resolve(specifier, sourceFile) {
      for (const config of configsFor(sourceFile)) {
        const hit = resolveInConfig(config, specifier)
        if (hit !== null) return hit
      }
      return null
    },
  }

  /** 在单份配置的 `paths` 里解析；解析不到（或越界 / 文件不存在）返回 `null`。 */
  function resolveInConfig(config, specifier) {
    for (const entry of config.aliases) {
      const wildcard = aliasMatch(entry.pattern, specifier)
      if (wildcard === null) {
        continue
      }
      for (const target of entry.targets) {
        const rendered = target.replace('*', wildcard)
        const candidate = path.resolve(config.baseUrl, rendered)
        if (!insideRoot(root, candidate)) {
          continue
        }
        const resolved = existingFile(candidate) ?? resolveWorkspaceTarget(config, rendered)
        if (!resolved) {
          continue
        }
        const real = fs.realpathSync(resolved)
        if (!insideRoot(root, real)) {
          continue
        }
        return toPosix(path.relative(root, real))
      }
    }
    return null
  }
}
