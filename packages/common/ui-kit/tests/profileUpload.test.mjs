import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAvatarUploadForm, resolveApiAssetUrl, withResolvedAvatar } from '../frontend/features/account/profileUpload.mjs'

test('相对头像地址保留 API 根路径，绝对地址和内嵌预览不变', () => {
  assert.equal(
    resolveApiAssetUrl('/admin-api/', '/infra/file/content/42'),
    '/admin-api/infra/file/content/42'
  )
  assert.equal(
    resolveApiAssetUrl('https://example.invalid/admin-api', 'infra/file/content/42'),
    'https://example.invalid/admin-api/infra/file/content/42'
  )
  assert.equal(
    resolveApiAssetUrl('/admin-api', 'https://cdn.example.invalid/avatar.png'),
    'https://cdn.example.invalid/avatar.png'
  )
  assert.equal(
    resolveApiAssetUrl('/admin-api', 'data:image/png;base64,avatar'),
    'data:image/png;base64,avatar'
  )
})

test('头像上传表单提交原始文件和头像目录', async () => {
  const file = new File(['avatar'], 'me.png', { type: 'image/png' })
  const data = buildAvatarUploadForm(file)
  const uploaded = data.get('file')
  assert.ok(uploaded instanceof File)
  assert.equal(uploaded.name, file.name)
  assert.equal(uploaded.type, file.type)
  assert.equal(await uploaded.text(), 'avatar')
  assert.equal(data.get('directory'), 'avatar')
})

test('资料缺失时返回 null 而不是抛错，头像地址按需拼 API 根路径', () => {
  assert.equal(withResolvedAvatar('/admin-api', null), null)
  assert.equal(withResolvedAvatar('/admin-api', undefined), null)

  const untouched = withResolvedAvatar('/admin-api', { id: 1, nickname: '管理员', avatar: '' })
  assert.equal(untouched.avatar, '')
  assert.equal(untouched.nickname, '管理员')

  const relative = withResolvedAvatar('/admin-api/', { id: 1, avatar: '/infra/file/content/42' })
  assert.equal(relative.avatar, '/admin-api/infra/file/content/42')
  // 不改入参：调用方可能仍持有接口返回的原始对象。
  const source = { id: 1, avatar: 'infra/file/content/42' }
  assert.notEqual(withResolvedAvatar('/admin-api', source), source)
  assert.equal(source.avatar, 'infra/file/content/42')
})
