import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreUploadForm, validateUploadEntries } from '../frontend/core/html-upload.mjs'

test('multipart重复字段顺序、原字节、文件名MIME时间与路径字符串保持', async () => {
  const entries = [
    { name: 'files', blob: new Blob([new Uint8Array([0, 255, 128])], { type: 'application/octet-stream' }), fileName: '测试.bin', lastModified: 1234 },
    { name: 'relativePaths', value: '目录/测试.bin' },
    { name: 'files', blob: new Blob(['second'], { type: 'text/plain' }), fileName: 'second.txt', lastModified: 5678 },
    { name: 'relativePaths', value: '目录/second.txt' },
    { name: 'keepOriginalName', value: 'true' }
  ]
  const form = restoreUploadForm(structuredClone(entries))
  assert.deepEqual([...form.keys()], ['files', 'relativePaths', 'files', 'relativePaths', 'keepOriginalName'])
  const files = form.getAll('files')
  assert.equal(files[0].name, '测试.bin')
  assert.equal(files[0].type, 'application/octet-stream')
  assert.equal(files[0].lastModified, 1234)
  assert.deepEqual([...new Uint8Array(await files[0].arrayBuffer())], [0, 255, 128])
  assert.equal(await files[1].text(), 'second')
  assert.deepEqual(form.getAll('relativePaths'), ['目录/测试.bin', '目录/second.txt'])
})

test('上传预算按UTF8字节、文件大小总量和数量校验，拒伪造文件与额外配置', () => {
  assert.throws(() => validateUploadEntries([{ name: 'text', value: '中'.repeat(22000) }]), /UTF-8/)
  assert.throws(() => validateUploadEntries(Array.from({ length: 101 }, () => ({ name: 'x', value: '' }))), /100/)
  const file = { name: 'files', blob: new Blob(['x']), fileName: 'x.txt' }
  assert.throws(() => validateUploadEntries(Array(21).fill(file)), /20/)
  assert.throws(() => validateUploadEntries([{ ...file, blob: {} }]), /Blob/)
  assert.throws(() => validateUploadEntries([{ ...file, headers: {} }]), /额外/)
  assert.throws(() => validateUploadEntries([{ ...file, blob: new Blob([new Uint8Array(16 * 1024 * 1024 + 1)]) }]), /16 MiB/)
  const large = { ...file, blob: new Blob([new Uint8Array(12 * 1024 * 1024)]) }
  assert.throws(() => validateUploadEntries([large, large, large]), /32 MiB/)
})
