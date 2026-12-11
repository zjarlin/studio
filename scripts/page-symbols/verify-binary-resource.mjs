import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { inlineImageModule } from './binary-resource.mjs'
import { createArchiveReader } from './archive-source.mjs'
const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const digest = value => crypto.createHash('sha256').update(value).digest('hex')
const files = ['studio/packages/system/system-agent/frontend/components/ai-agent-chat/assets/assistant-avatar.png', 'studio/packages/common/components/ui-uploader/frontend/assets/imgs/avatar.gif']
for (const file of files) {
  const bytes = fs.readFileSync(path.join(root, file))
  const module = inlineImageModule(file, { content: bytes.toString('base64'), encoding: 'base64' })
  assert(module.path.split('/').every(part => /^[a-zA-Z0-9_.-]+$/.test(part)))
  const imported = await import('data:text/javascript;base64,' + Buffer.from(module.content).toString('base64'))
  assert.deepEqual(Buffer.from(imported.default.split(',')[1], 'base64'), bytes)
  assert.equal(module.originalSha256, digest(bytes))
}
assert.throws(() => inlineImageModule('bad.png', { content: Buffer.from('not-a-png').toString('base64'), encoding: 'base64' }), /签名/)
assert.throws(() => inlineImageModule('bad.pdf', { content: '', encoding: 'base64' }), /不支持/)
const directory = fs.mkdtempSync(path.join(output, '.binary-proof-'))
const bytes = fs.readFileSync(path.join(root, files[0]))
fs.mkdirSync(path.join(directory, 'packages'))
fs.writeFileSync(path.join(directory, 'image.png'), 'changed-local-source')
const archive = path.join(directory, 'packages/original.json')
fs.writeFileSync(archive, JSON.stringify({ files: [{ path: 'image.png', encoding: 'base64', content: bytes.toString('base64') }] }))
const manifest = { sources: [{ path: 'image.png', sha256: digest(bytes) }], entries: [{ package: 'packages/original.json', files: [{ path: 'image.png' }] }] }
const reader = createArchiveReader(directory, directory, manifest)
const recovered = reader('image.png', { binary: true })
assert.equal(recovered.restored, true)
assert.deepEqual(Buffer.from(recovered.content, 'base64'), bytes)
assert.throws(() => reader('image.png'), /binary-asset-provider-required/)
fs.writeFileSync(archive, JSON.stringify({ files: [{ path: 'image.png', encoding: 'base64', content: Buffer.from('tampered').toString('base64') }] }))
assert.throws(() => createArchiveReader(directory, directory, manifest)('image.png', { binary: true }), /hash不匹配/)
fs.rmSync(directory, { recursive: true })
console.log(JSON.stringify({ checks: 7, passed: true, originalFiles: files }))
