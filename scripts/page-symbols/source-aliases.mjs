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

function readWorkspacePatterns(file) {
  const patterns = []
  let inPackages = false
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true
      continue
    }
    if (inPackages && line && !/^\s/.test(line)) {
      break
    }
    const entry = inPackages && line.match(/^\s*-\s*['"]?([^'"]+?)['"]?\s*(?:#.*)?$/)
    if (entry) {
      patterns.push(entry[1])
    }
  }
  return patterns
}

function workspaceFileFor(root, directory) {
  let current = directory
  while (insideRoot(root, current)) {
    const candidate = path.join(current, 'pnpm-workspace.yaml')
    if (fs.existsSync(candidate)) {
      return candidate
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

function readWorkspacePackages(root, workspaceFile) {
  const workspaceRoot = fs.realpathSync(path.dirname(workspaceFile))
  const matchers = readWorkspacePatterns(workspaceFile).map(globPattern)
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
  const workspaceFile = workspaceFileFor(root, path.dirname(config))
  return { config, baseUrl, aliases, workspaceFile }
}

export function createSourceAliasResolver(rootValue, { ts, fallbackConfig } = {}) {
  const root = fs.realpathSync(path.resolve(rootValue))
  const configCache = new Map()
  const fileConfigCache = new Map()
  const workspaceCache = new Map()
  const fallback = fallbackConfig ? path.resolve(fallbackConfig) : null

  function workspacePackages(config) {
    if (!config.workspaceFile) {
      return null
    }
    if (!workspaceCache.has(config.workspaceFile)) {
      workspaceCache.set(config.workspaceFile, readWorkspacePackages(root, config.workspaceFile))
    }
    return workspaceCache.get(config.workspaceFile)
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

  function configFor(file) {
    if (fileConfigCache.has(file)) {
      return fileConfigCache.get(file)
    }
    const nearest = closestConfig(root, file)
    const config = nearest ?? fallback
    if (!config) {
      fileConfigCache.set(file, null)
      return null
    }
    if (!configCache.has(config)) {
      configCache.set(config, readConfig(config, ts, root))
    }
    const value = configCache.get(config)
    fileConfigCache.set(file, value)
    return value
  }

  return {
    resolve(specifier, sourceFile) {
      const config = configFor(sourceFile)
      if (!config) {
        return null
      }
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
    },
  }
}
