// 接口资产标识派生契约。两条路径语义不同，必须分开钉：
//   1. 新建：按名称派生（中文转拼音），落库后服务端拒改；
//   2. 导入：仍按源文档的 operationId（重导入要对得上同一批资产）；
//   3. 上限是后端 `PLAIN_CODE` 的 80 位，不是物模型的 128。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { API_CODE_MAX_LENGTH, apiCodeFromName } from '../frontend/api-code.mjs'
import { openApiOperations, parseOpenApiDocument } from '../frontend/openapi.mjs'

test('中文名称派生成 camelCase 拼音', () => {
  assert.equal(apiCodeFromName('告警回调', []), 'gaoJingHuiTiao')
  assert.equal(apiCodeFromName('设备清单', []), 'sheBeiQingDan')
})

test('重名依次加序号', () => {
  assert.equal(apiCodeFromName('告警回调', ['gaoJingHuiTiao']), 'gaoJingHuiTiao2')
  assert.equal(
    apiCodeFromName('告警回调', ['gaoJingHuiTiao', 'gaoJingHuiTiao2']),
    'gaoJingHuiTiao3'
  )
})

test('上限是 80 位而不是 128', () => {
  assert.equal(API_CODE_MAX_LENGTH, 80)
  const code = apiCodeFromName('水'.repeat(80), [])
  assert.ok(code.length <= 80, `派生结果 ${code.length} 位超过后端上限：${code}`)
  assert.ok(/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(code), `派生结果不符合 PLAIN_CODE：${code}`)
})

test('转写不出字母数字时返回空串，由调用方报「请填写名称」', () => {
  assert.equal(apiCodeFromName('', []), '')
  assert.equal(apiCodeFromName('※※※', []), '')
})

test('OpenAPI 导入仍按 operationId 定标识，不跟随名称', () => {
  // 这条是「两条路径不合并」的证据：同一份文档导入两次必须得到同一批 code，
  // 否则第二次导入会把第一次的资产当成新接口（或撞成 `_2`）。
  const document = parseOpenApiDocument(
    JSON.stringify({
      openapi: '3.0.0',
      paths: {
        '/alarms': {
          post: { operationId: 'createAlarm', summary: '上报告警' },
          get: { operationId: 'listAlarms', summary: '告警列表' }
        }
      }
    })
  )
  const first = openApiOperations(document, { baseUrl: '' }).map((draft) => draft.code)
  const second = openApiOperations(document, { baseUrl: '' }).map((draft) => draft.code)
  // 顺序由 `METHODS` 枚举决定（get 在 post 之前），不依赖文档键序。
  assert.deepEqual([...first].sort(), ['createAlarm', 'listAlarms'])
  assert.deepEqual(second, first, '同一份文档两次导入必须得到同一批标识（含次序）')
})
