import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateActivation } from '../../../infra/cordis-ext/frontend/index.ts'
import { DEVTOOLS_ACTIVATION } from '../frontend/activation.ts'

const context = { profile: 'production', config: {}, roles: ['super_admin'] }

test('DevTools 默认只对 super_admin 开放，可配置关掉或用角色名单调整', () => {
  assert.equal(evaluateActivation(DEVTOOLS_ACTIVATION, context), true)
  assert.equal(evaluateActivation(DEVTOOLS_ACTIVATION, { ...context, roles: ['operator'] }), false)
  assert.equal(evaluateActivation(DEVTOOLS_ACTIVATION, { ...context, roles: undefined }), false)
  assert.equal(evaluateActivation(DEVTOOLS_ACTIVATION, { ...context, roles: undefined, demo: true }), true)
  assert.equal(evaluateActivation(DEVTOOLS_ACTIVATION, {
    ...context, config: { devtools: { enabled: false } },
  }), false)
  assert.equal(evaluateActivation(DEVTOOLS_ACTIVATION, {
    ...context, roles: ['operator'], config: { devtools: { roles: ['operator'] } },
  }), true)
})
