// 配置中心管理页的分组 / 遮罩判据（纯函数，node --test 直接跑）。
//
// 守三件事：
//   1. 分组只由键名派生，不依赖 `category`（后者固定是 `env`，是后端筛选条件）；
//   2. 认不出的键落进「其它」而不是被隐藏；
//   3. 敏感键按 `_` 分段判定，`TOKEN_VALIDATION` 这类布尔开关不误遮。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configCenterGroupIdOf,
  groupConfigCenterEntries,
  groupLabelOf,
  isBootstrapOnlyKey,
  isSensitiveKey,
} from '../frontend/management/config-groups.ts'

const entry = (key, value = '', description = '') => ({
  key,
  value,
  description,
  deletable: true,
})

const idsOf = (groups) => groups.map((group) => group.id)
const keysOf = (groups) => groups.flatMap((group) => group.entries.map((item) => item.key))

test('按键名前缀分组，组内按键名自然排序', () => {
  const groups = groupConfigCenterEntries([
    entry('JWT_SECRET'),
    entry('DB_HOST'),
    entry('MINIO_ENDPOINT'),
    entry('IOT_WORKER_ENABLED'),
    entry('DB_PORT'),
    entry('CUSTOM_FLAG'),
  ])
  assert.deepEqual(idsOf(groups), ['database', 'auth', 'storage', 'iot', 'other'])
  assert.deepEqual(
    groups.find((group) => group.id === 'database').entries.map((item) => item.key),
    ['DB_HOST', 'DB_PORT'],
  )
  assert.deepEqual(keysOf(groups).sort(), [
    'CUSTOM_FLAG',
    'DB_HOST',
    'DB_PORT',
    'IOT_WORKER_ENABLED',
    'JWT_SECRET',
    'MINIO_ENDPOINT',
  ])
})

test('没有前缀的宿主键按完整键名归组', () => {
  assert.equal(configCenterGroupIdOf('HOST'), 'network')
  assert.equal(configCenterGroupIdOf('PORT'), 'network')
  assert.equal(configCenterGroupIdOf('APP_TITLE'), 'application')
  assert.equal(configCenterGroupIdOf('OPENAPI_DOCS_ENABLED'), 'application')
  assert.equal(groupLabelOf('HOST'), '监听与访问')
  assert.equal(configCenterGroupIdOf('DESKTOP_INSTALLER_KEEP_JOBS'), 'desktop')
  assert.equal(groupLabelOf('DESKTOP_INSTALLER_KEEP_JOBS'), '桌面端安装包')
})

test('搜索同时匹配键名与描述，匹配为空时不返回空分组', () => {
  const groups = groupConfigCenterEntries(
    [
      entry('DB_HOST', '127.0.0.1', '主库地址'),
      entry('JWT_SECRET', 'x', '登录签名'),
      entry('MINIO_ENDPOINT', '', '对象存储'),
    ],
    { query: '主库' },
  )
  assert.deepEqual(idsOf(groups), ['database'])
  assert.deepEqual(keysOf(groupConfigCenterEntries([entry('IOT_RETENTION_DAYS')], { query: '保留天数' })), ['IOT_RETENTION_DAYS'])
  assert.deepEqual(keysOf(groups), ['DB_HOST'])
  assert.deepEqual(groupConfigCenterEntries([], {}), [])
  assert.deepEqual(groupConfigCenterEntries([entry('DB_HOST')], { query: '不存在' }), [])
})

test('引导期键只认随前端发布的清单', () => {
  assert.equal(isBootstrapOnlyKey('DB_DIALECT'), true)
  assert.equal(isBootstrapOnlyKey('SQLITE_LOCATION'), true)
  // 功能包的 startupOnly 声明只在后端注册表里，前端不能假装知道。
  assert.equal(isBootstrapOnlyKey('ADMIN_LOGIN_PASSWORD_OVERRIDE'), false)
  assert.equal(isBootstrapOnlyKey('LOG_LEVEL'), false)
})

test('敏感键按 _ 分段判定：中间出现敏感词也遮罩，布尔开关不误遮', () => {
  for (const key of [
    'JWT_SECRET',
    'MINIO_SECRET_KEY',
    'MINIO_ACCESS_KEY',
    'ADMIN_LOGIN_PASSWORD_OVERRIDE',
    'NOTE_VAULT_KEY',
    'TUNNEL_AGENT_TOKEN',
    'DATABASE_URL',
  ]) {
    assert.equal(isSensitiveKey(key), true, key)
  }
  for (const key of ['TOKEN_VALIDATION', 'JWT_ACCESS_TOKEN_DAYS', 'DB_USER', 'LOG_LEVEL', 'IOT_WORKER_ENABLED']) {
    assert.equal(isSensitiveKey(key), false, key)
  }
})

test('Pi 配置归入「智能体 / Pi」组，API Key 按敏感键遮罩但不是引导期键', () => {
  assert.equal(configCenterGroupIdOf('PI_BASE_URL'), 'pi')
  assert.equal(configCenterGroupIdOf('PI_API_KEY'), 'pi')
  assert.equal(configCenterGroupIdOf('PI_MODEL'), 'pi')
  assert.equal(groupLabelOf('PI_MODEL'), '智能体 / Pi')
  assert.equal(isSensitiveKey('PI_API_KEY'), true)
  assert.equal(isBootstrapOnlyKey('PI_API_KEY'), false)
  assert.deepEqual(
    idsOf(groupConfigCenterEntries([
      entry('PI_BASE_URL'),
      entry('PI_API_KEY'),
      entry('PI_MODEL'),
      entry('TUNNEL_AGENT_URL'),
    ])),
    ['pi', 'tunnel'],
  )
})
