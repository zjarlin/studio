import { expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBridge } from '@zjarlin/cordis-ext/frontend'
import { IOT_DEVICE_SERVICE_TOKEN } from '../../shared/index.ts'
import '../di.ts'

test('只装载功能入口就能通过共享 token 解析唯一设备单例', async () => {
  const root = new Context()
  const fiber = await root.plugin(InversifyBridge)
  try {
    const service = root.di.get(IOT_DEVICE_SERVICE_TOKEN)
    expect(root.di.getAll(IOT_DEVICE_SERVICE_TOKEN)).toHaveLength(1)
    expect(root.di.get(IOT_DEVICE_SERVICE_TOKEN)).toBe(service)
    expect(typeof service.getIotDevice).toBe('function')
  } finally {
    await fiber.dispose()
  }
})
