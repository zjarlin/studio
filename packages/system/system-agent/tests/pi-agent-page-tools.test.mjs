import test from 'node:test'
import assert from 'node:assert/strict'
import { pageServerTools } from '../backend/service/pi-agent-chat-engine.ts'

test('Pi 服务端工具按页面作用域过滤，未声明 pageKeys 时全页面可用', () => {
  const tools = [
    { name: 'global' },
    { name: 'exact', pageKeys: ['/scada'] },
    { name: 'prefix', pageKeys: ['/scada*'] },
    { name: 'other', pageKeys: ['/devices'] },
  ]
  assert.deepEqual(pageServerTools(tools, '/scada').map((tool) => tool.name), ['global', 'exact', 'prefix'])
  assert.deepEqual(pageServerTools(tools, '/scada/editor').map((tool) => tool.name), ['global', 'prefix'])
  assert.deepEqual(pageServerTools(tools, '/devices').map((tool) => tool.name), ['global', 'other'])
})
