import { resolveSourceRuntime } from './source-runtime.mjs'
// 源码包只保存文本与声明；校验和解析不执行作者代码，也不访问文件系统。
export const SOURCE_PACKAGE_LIMITS = Object.freeze({ files: 128, fileBytes: 131072, totalBytes: 786432 })
const extensions = ['.vue', '.ts', '.mts', '.tsx', '.jsx', '.html', '.js', '.mjs', '.css']
const allowedDependencies = new Set(['vue', 'echarts'])
const bytes = (value) => new TextEncoder().encode(value).length
const extension = (path) => extensions.find((suffix) => path.endsWith(suffix))

export class SourcePackageError extends Error {
  constructor(code, file, message, line, column) {
    super(`${file || '源码包'}${line ? `:${line}:${column ?? 1}` : ''}: ${message}`)
    this.name = 'SourcePackageError'
    this.diagnostic = { code, file, message, ...(line ? { line, column: column ?? 1 } : {}) }
  }
}

function canonicalPath(path) {
  return typeof path === 'string' && path.length <= 240 && path.split('/').every(
    (part) => part !== '.' && part !== '..' && /^[a-zA-Z0-9_.-]+$/.test(part)
  )
}

export function isSourceNpmDependencyName(name) {
  return /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) &&
    !allowedDependencies.has(name) && !name.startsWith('@vue/')
}

export function validateSourcePackage(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.files) || !Array.isArray(value.dependencies)) {
    throw new SourcePackageError('PACKAGE', '', '需要 version: 1、files 数组与 dependencies 数组')
  }
  if (Object.keys(value).some((key) => !['version', 'entry', 'files', 'dependencies', 'npmDependencies'].includes(key))) {
    throw new SourcePackageError('PACKAGE', '', '源码包含未知字段')
  }
  if (!value.files.length || value.files.length > SOURCE_PACKAGE_LIMITS.files) {
    throw new SourcePackageError('LIMIT', '', `文件数必须为 1–${SOURCE_PACKAGE_LIMITS.files}`)
  }
  const paths = new Set()
  let total = 0
  const files = value.files.map((file) => {
    if (!file || !canonicalPath(file.path) || !extension(file.path)) {
      throw new SourcePackageError('PATH', file?.path ?? '', '文件路径必须是规范的包内相对路径，扩展名为 vue/ts/mts/tsx/jsx/html/js/mjs/css')
    }
    if (Object.keys(file).some((key) => !['path', 'content'].includes(key))) {
      throw new SourcePackageError('PACKAGE', file.path, '文件条目含未知字段')
    }
    if (paths.has(file.path)) {
      throw new SourcePackageError('DUPLICATE', file.path, '重复文件路径')
    }
    paths.add(file.path)
    if (typeof file.content !== 'string') {
      throw new SourcePackageError('CONTENT', file.path, '文件内容必须是文本')
    }
    const size = bytes(file.content)
    total += size
    if (size > SOURCE_PACKAGE_LIMITS.fileBytes || total > SOURCE_PACKAGE_LIMITS.totalBytes) {
      throw new SourcePackageError('LIMIT', file.path, '源码超过单文件或总 UTF-8 字节限额')
    }
    return { path: file.path, content: file.content }
  })
  if (!canonicalPath(value.entry) || !value.entry.endsWith('.vue') || !paths.has(value.entry)) {
    throw new SourcePackageError('ENTRY', value.entry ?? '', '入口必须是文件集内的 Vue SFC')
  }
  const dependencies = [...value.dependencies]
  if (new Set(dependencies).size !== dependencies.length || dependencies.some((name) => !allowedDependencies.has(name))) {
    throw new SourcePackageError('DEPENDENCY', '', '依赖仅允许不重复的 vue、echarts，不支持 URL、版本范围或任意 npm 包')
  }
  if (!dependencies.includes('vue')) {
    throw new SourcePackageError('DEPENDENCY', value.entry, 'Vue 入口必须显式声明 vue 依赖')
  }
  const npmDependencies = value.npmDependencies
  if (npmDependencies !== undefined) {
    if (!npmDependencies || typeof npmDependencies !== 'object' || Array.isArray(npmDependencies) || Object.keys(npmDependencies).length > 32) {
      throw new SourcePackageError('DEPENDENCY', '', 'npmDependencies 必须是最多 32 项的精确版本映射')
    }
    for (const [name, version] of Object.entries(npmDependencies)) {
      if (!isSourceNpmDependencyName(name) ||
          typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?$/.test(version)) {
        throw new SourcePackageError('DEPENDENCY', '', `npm 依赖 ${name} 必须使用精确版本；Vue/ECharts 使用宿主单例`)
      }
    }
  }
  return { version: 1, entry: value.entry, files, dependencies, ...(npmDependencies !== undefined ? { npmDependencies: { ...npmDependencies } } : {}) }
}

export function resolvePackageImport(sourcePackage, importer, specifier) {
  const files = new Set(sourcePackage.files.map((file) => file.path))
  if (!files.has(importer)) {
    throw new SourcePackageError('IMPORT', importer, '导入方不在文件集中')
  }
  const runtime = resolveSourceRuntime(specifier)
  if (runtime) {
    if (!sourcePackage.dependencies.includes(runtime.dependency)) {
      throw new SourcePackageError('DEPENDENCY', importer, `未声明依赖 ${runtime.dependency}`)
    }
    return { kind: 'runtime', id: specifier }
  }
  const npmName = typeof specifier === 'string' ? specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/') : ''
  if (Object.hasOwn(sourcePackage.npmDependencies ?? {}, npmName) && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:\/[a-zA-Z0-9_.-]+)*$/.test(specifier) && !specifier.split('/').some((part) => part === '.' || part === '..')) {
    return { kind: 'npm', id: specifier }
  }
  if (typeof specifier !== 'string'  || !/^(\.\/|\.\.\/)/.test(specifier) || /[\\?#%\u0000]/.test(specifier)) {
    throw new SourcePackageError('IMPORT', importer, `不支持的导入 ${specifier}`)
  }
  const parts = importer.split('/').slice(0, -1)
  for (const part of specifier.split('/')) {
    if (part === '.') {
      continue
    }
    if (part === '..') {
      if (!parts.length) {
        throw new SourcePackageError('PATH', importer, `导入越过包根：${specifier}`)
      }
      parts.pop()
    } else {
      if (!/^[a-zA-Z0-9_.-]+$/.test(part)) {
        throw new SourcePackageError('PATH', importer, `非法导入路径 ${specifier}`)
      }
      parts.push(part)
    }
  }
  const target = parts.join('/')
  if (files.has(target)) {
    return { kind: 'file', id: target }
  }
  const candidates = extensions.flatMap((suffix) => [target + suffix, `${target}/index${suffix}`]).filter((path) => files.has(path))
  if (candidates.length !== 1) {
    throw new SourcePackageError('IMPORT', importer, `${candidates.length ? '导入有歧义' : '找不到文件'}：${specifier}；请使用明确路径`)
  }
  return { kind: 'file', id: candidates[0] }
}

