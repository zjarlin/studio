import { expect, test } from 'bun:test'
import { manifestOperationName, operationHintOf } from '../backend/system/operation-hint.ts'

test('插件操作名头按编码解码，并从未过滤的响应里剥离', async () => {
  const encoded = Response.json({ ok: true }, { headers: { 'x-std-operation': encodeURIComponent('保存设备') } })
  const hint = operationHintOf(encoded)!
  expect(hint.action).toBe('保存设备')
  expect(hint.response.headers.get('x-std-operation')).toBeNull()
  expect(hint.response.status).toBe(200)
  expect(await hint.response.json()).toEqual({ ok: true })

  const plain = operationHintOf(Response.json({}, { headers: { 'x-std-operation': 'Save device' } }))!
  expect(plain.action).toBe('Save device')
  expect(plain.response.headers.get('x-std-operation')).toBeNull()
})

test('跳过标记与无标记分开：跳过不写日志，无标记走清单或中文兜底', () => {
  const skipped = operationHintOf(Response.json({}, { headers: { 'x-std-operation': '-' } }))!
  expect(skipped.action).toBeUndefined()
  expect(skipped.response.headers.get('x-std-operation')).toBeNull()
  expect(operationHintOf(Response.json({}))).toBeUndefined()
})

test('204 等无响应体的状态重建后仍不带 body', () => {
  const hint = operationHintOf(new Response(null, { status: 204, headers: { 'x-std-operation': encodeURIComponent('删除设备') } }))!
  expect(hint.action).toBe('删除设备')
  expect(hint.response.status).toBe(204)
  expect(hint.response.body).toBeNull()
})

test('清单操作名只匹配精确请求', () => {
  const actions = [{ name: '编辑设备与采集开关', requests: ['PUT /iot/scada-asset/device', 'DELETE /iot/scada-asset/device'] }]
  expect(manifestOperationName(actions, 'PUT /iot/scada-asset/device')).toBe('编辑设备与采集开关')
  expect(manifestOperationName(actions, 'PUT /iot/scada-asset/devices')).toBeUndefined()
  expect(manifestOperationName(actions, 'GET /iot/scada-asset/device')).toBeUndefined()
  expect(manifestOperationName(undefined, 'PUT /iot/scada-asset/device')).toBeUndefined()
})
