import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const bareName = value => value.startsWith('@') ? value.split('/').slice(0, 2).join('/') : value.split('/')[0]

// 缺少本机安装时仅采用源码所属包已有锁定版本，绝不选latest或修改依赖目录。
export function createLockedDependencyResolver(root, { yaml, semver }) {
  const file = path.join(root, 'studio/pnpm-lock.yaml')
  if (!fs.existsSync(file)) { return () => null }
  const text = fs.readFileSync(file, 'utf8')
  const lock = yaml.load(text)
  const lockSha256 = crypto.createHash('sha256').update(text).digest('hex')
  const ownerCache = new Map()
  const owner = source => {
    if (ownerCache.has(source)) { return ownerCache.get(source) }
    let directory = path.dirname(path.join(root, source))
    while (directory.startsWith(path.join(root, 'studio') + path.sep)) {
      const manifest = path.join(directory, 'package.json')
      if (fs.existsSync(manifest)) {
        const value = { file: path.relative(root, manifest), importer: path.relative(path.join(root, 'studio'), directory).split(path.sep).join('/'), manifest: JSON.parse(fs.readFileSync(manifest)) }
        ownerCache.set(source, value); return value
      }
      directory = path.dirname(directory)
    }
    ownerCache.set(source, null); return null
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
      const record = ['dependencies', 'optionalDependencies', 'devDependencies'].map(key => lock.importers?.[pkg.importer]?.[key]?.[name]).find(Boolean)
      if (!declared || !record || record.specifier !== declared || typeof record.version !== 'string' || record.version.includes('patch_hash=')) { return null }
      const version = record.version.split('(')[0]
      if (!semver.valid(version) || !semver.validRange(declared) || !semver.satisfies(version, declared, { includePrerelease: true }) || !lock.packages?.[`${name}@${version}`]?.resolution?.integrity) { return null }
      proofs.push({ source: source.path, packageJson: pkg.file, importer: pkg.importer, declared, version })
    }
    const versions = [...new Set(proofs.map(proof => proof.version))]
    if (versions.length !== 1) { throw new Error(`源码包锁定版本冲突：${name}:${versions.join(',')}`) }
    return { version: versions[0], lockFile: 'studio/pnpm-lock.yaml', lockSha256, proofs }
  }
}
