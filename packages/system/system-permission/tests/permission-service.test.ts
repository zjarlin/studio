import test from 'node:test'
import assert from 'node:assert/strict'
import { createHostPermissionService } from '../frontend/permission-service.ts'

test('中性权限能力通过判定函数回答权限码，并给出只读快照', () => {
    const service = createHostPermissionService(
        { checkPermi: (codes) => codes.includes('scada:operate') },
        () => ({ roles: ['operator'], permissions: ['scada:operate'] }),
        () => false
    )
    assert.equal(service.can('scada:operate'), true)
    assert.equal(service.can('scada:delete'), false)
    assert.deepEqual(service.snapshot(), {
        roles: ['operator'],
        permissions: ['scada:operate']
    })
})

test('演示与管理员快照暴露通配权限，登出后为空', () => {
    const admin = createHostPermissionService(
        { checkPermi: () => true },
        () => ({ roles: ['admin'], permissions: [] }),
        () => false
    )
    assert.deepEqual(admin.snapshot().permissions, ['*:*:*'])
    const signedOut = createHostPermissionService(
        { checkPermi: () => true },
        () => ({ signedOut: true, roles: ['admin'], permissions: ['*:*:*'] }),
        () => true
    )
    assert.deepEqual(signedOut.snapshot(), { permissions: [], roles: [] })
})
