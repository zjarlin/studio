import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const bareName = value => value.startsWith('@') ? value.split('/').slice(0, 2).join('/') : value.split('/')[0]

/**
 * 读仓库根 `bun.lock`。
 *
 * bun 的文本锁文件是 **JSONC 风格**：没有注释，但对象/数组末尾允许尾逗号，所以
 * `JSON.parse` 会直接 SyntaxError。这里只做「去尾逗号」这一处宽松处理：它不会改变
 * 任何字符串里的内容（`"(\\s*[}\\]])"` 要求逗号后只有空白再遇到 `}` / `]`），
 * 也不会让损坏的锁文件蒙混过关（结构错位仍然抛错）。
 */
export function readBunLock(root) {
  const file = path.join(root, 'bun.lock')
  if (!fs.existsSync(file)) { return null }
  const text = fs.readFileSync(file, 'utf8')
  return { file: 'bun.lock', lock: JSON.parse(text.replace(/,(\s*[}\]])/g, '$1')), sha256: crypto.createHash('sha256').update(text).digest('hex') }
}

/**
 * 缺本机安装时，从**仓库根的 bun.lock**取源码所属包已经锁定的版本，绝不选 latest、
 * 绝不修改依赖目录。
 *
 * 为什么不能沿用 `pnpm-lock.yaml` 的读法：本仓已统一 `bun install`（根 `bun.lock` 是
 * 唯一真源）。锁文件没了以后旧解析器只会一直返回 `null`，症状是 page-symbols 把每个
 * 已声明的依赖都记成 `uninstalled-package`，而门禁仍然是绿的 —— 静默降级比报错更难查。
 *
 * bun 的 resolved 版本按**提升路径**编码在 `packages` 的键里：
 *   - 裸名 `qs` = 提升到仓库根的那一份（`linker = "hoisted"`）；
 *   - `app-admin/vite` = workspace `app-admin`（`ui/`）自己的嵌套副本；
 *   - `@types/pg/@types/node` = 传递依赖的更深一层。
 * 所以「某个 workspace 声明的 D 解析到哪个版本」按 bun 自己的优先级查两级即可：
 * 先 `<workspace 名>/<D>`（嵌套副本），再 `D`（根上那一份）。实测 `ui` 的 `vite`
 * 8.3.6 与根的 8.2.2 就是这个形状（`app-admin/vite`）。
 */
export function createLockedDependencyResolver(root, { semver }) {
  const read = readBunLock(root)
  if (read === null) { return () => null }
  const { lock, sha256 } = read
  const workspaces = lock.workspaces ?? {}
  const packages = lock.packages ?? {}
  const catalog = lock.catalog ?? {}
  const catalogs = lock.catalogs ?? {}
  /**
   * `catalog:` / `catalog:peer` 不是 semver 范围，而是根清单的**引用**。
   * 解析器必须先从锁文件的 `catalog` / `catalogs.<组>` 取回真实范围，再交给 semver；
   * 直接把字面量交给 `semver.validRange()` 会得到 null，症状是每个走 catalog 的依赖
   * 都被记成「未锁定」（2026-12 统一 catalog 后，`ui/vite.config.ts` 的 `vite` 就是这样）。
   */
  const rangeOf = (name, declared) => {
    const match = /^catalog:(.*)$/.exec(declared)
    if (match === null) { return declared }
    const group = match[1]
    const table = group === '' ? catalog : catalogs[group]
    const value = table?.[name]
    return typeof value === 'string' ? value : null
  }
  const ownerCache = new Map()
  const owner = source => {
    if (ownerCache.has(source)) { return ownerCache.get(source) }
    let directory = path.dirname(path.join(root, source))
    for (; directory.startsWith(root + path.sep); directory = path.dirname(directory)) {
      const manifest = path.join(directory, 'package.json')
      if (!fs.existsSync(manifest)) { continue }
      const importer = path.relative(root, directory).split(path.sep).join('/')
      if (workspaces[importer] === undefined) { break }
      const value = { file: path.relative(root, manifest), importer, name: workspaces[importer].name, manifest: JSON.parse(fs.readFileSync(manifest, 'utf8')), record: workspaces[importer] }
      ownerCache.set(source, value); return value
    }
    ownerCache.set(source, null); return null
  }
  // 锁里那次解析：ident 形如 `qs@6.17.1`；workspace 链接形如 `@zjarlin/x@workspace:...`，
  // 它没有版本也没有 integrity —— 那种包由源码树直接提供，不该出现在 npmDependencies 里。
  const resolution = key => {
    const entry = packages[key]
    if (!Array.isArray(entry) || entry.length < 4) { return null }
    const match = /^(.+)@([^@]+)$/.exec(entry[0])
    const integrity = entry[3]
    if (!match || match[2].startsWith('workspace:') || typeof integrity !== 'string' || !integrity) { return null }
    return { key, version: match[2], integrity }
  }
  return (name, sources) => {
    if (!/^(@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(name)) { return null }
    const imports = sources.filter(source => source.imports.some(item => !item.typeOnly && !item.target && bareName(item.module) === name))
    if (!imports.length) { return null }
    const proofs = []
    for (const source of imports) {
      const pkg = owner(source.path)
      if (!pkg) { return null }
      const declared = ['dependencies', 'optionalDependencies', 'devDependencies', 'peerDependencies'].map(key => pkg.manifest[key]?.[name]).find(Boolean)
      // 锁里记的 spec 必须与清单逐字一致：不一致说明锁文件过期（有人改了 package.json 没
      // 重装），这时宁可报「未锁定」也不要拿一个可能已经不对的版本去打包。
      const recorded = ['dependencies', 'optionalDependencies', 'devDependencies', 'peerDependencies'].map(key => pkg.record[key]?.[name]).find(Boolean)
      if (!declared || recorded !== declared) { return null }
      const range = rangeOf(name, declared)
      if (range === null) { return null }
      const resolved = resolution(`${pkg.name}/${name}`) ?? resolution(name)
      if (resolved === null) { return null }
      if (!semver.valid(resolved.version) || !semver.validRange(range) || !semver.satisfies(resolved.version, range, { includePrerelease: true })) { return null }
      proofs.push({
        source: source.path,
        packageJson: pkg.file,
        importer: pkg.importer,
        declared,
        ...(range === declared ? {} : { range }),
        version: resolved.version,
        lockKey: resolved.key,
      })
    }
    const versions = [...new Set(proofs.map(proof => proof.version))]
    if (versions.length !== 1) { throw new Error(`源码包锁定版本冲突：${name}:${versions.join(',')}`) }
    return { version: versions[0], lockFile: 'bun.lock', lockSha256: sha256, proofs }
  }
}
