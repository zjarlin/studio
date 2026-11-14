import fs from 'node:fs'
import path from 'node:path'

export function materializeSourcePackage(manifest, archive) {
  const records = new Map(manifest.sources.map((source) => [source.path, source]))
  const files = archive.files.map((file) => {
    if (file.encoding) { throw new Error(`二进制文件需构建器支持：${file.path}`) }
    let content = file.content
    const imports = records.get(file.path).imports.filter((dependency) => dependency.target && ['module', 'dynamic-module'].includes(dependency.kind)).sort((a, b) => b.offset - a.offset)
    for (const dependency of imports) {
      if (content.slice(dependency.offset, dependency.offset + dependency.specifier.length) !== dependency.specifier) { throw new Error(`引用位置不匹配：${file.path}:${dependency.offset}`) }
      const relative = path.posix.relative(path.posix.dirname(file.path), dependency.target)
      const specifier = relative.startsWith('.') ? relative : `./${relative}`
      content = content.slice(0, dependency.offset) + specifier + content.slice(dependency.offset + dependency.specifier.length)
    }
    return { path: file.path, content }
  })
  return { ...archive, files }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const output = path.resolve(process.argv[2])
  const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'))
  fs.mkdirSync(path.join(output, 'normalized'), { recursive: true })
  for (const entry of manifest.entries.filter((entry) => !entry.blockers.length)) {
    const archive = JSON.parse(fs.readFileSync(path.join(output, entry.package), 'utf8'))
    fs.writeFileSync(path.join(output, 'normalized', `${entry.id}.json`), JSON.stringify(materializeSourcePackage(manifest, archive)))
  }
}
