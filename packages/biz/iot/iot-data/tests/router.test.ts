import { describe, expect, test } from 'bun:test'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createIotDataRoute, registerIotDataRoute } from '../frontend/standalone/router.ts'

const component = defineComponent({ render: () => null })

describe('iot-data 路由', () => {
  test('缺省 path / name / title', () => {
    const record = createIotDataRoute({ component })
    expect(record.path).toBe('/iot/device-data')
    expect(record.name).toBe('IotDeviceData')
    expect((record.meta as Record<string, unknown>).title).toBe('设备遥测数据')
  })

  test('注册、解析、注销都走同一份路由表', () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [] })
    const unregister = registerIotDataRoute(router, { component, path: '/telemetry' })
    expect(router.hasRoute('IotDeviceData')).toBe(true)
    expect(router.resolve('/telemetry').matched.length).toBe(1)
    unregister()
    expect(router.hasRoute('IotDeviceData')).toBe(false)
  })

  test('同名路由重复注册只保留一条', () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [] })
    registerIotDataRoute(router, { component, path: '/a' })
    const unregister = registerIotDataRoute(router, { component, path: '/b' })
    expect(router.resolve('/a').matched.length).toBe(0)
    expect(router.resolve('/b').matched.length).toBe(1)
    unregister()
  })
})
