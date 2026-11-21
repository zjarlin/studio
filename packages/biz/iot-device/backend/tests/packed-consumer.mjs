import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { Context } from '@deepseek-ai/cordis'
import { ACQUISITION } from '@zjarlin/iot-device-ui/shared'
import { localAcquisition } from '@zjarlin/iot-device-ui/backend/local'
import { grpcAcquisition } from '@zjarlin/iot-device-ui/backend/remote'

assert.throws(() => import.meta.resolve('vue'), { code: 'ERR_MODULE_NOT_FOUND' })
assert.equal(typeof grpcAcquisition, 'function')
const sockets = new Set()
const server = createServer((socket) => {
  sockets.add(socket)
  socket.once('close', () => sockets.delete(socket))
  let data = Buffer.alloc(0)
  socket.on('data', (chunk) => {
    data = Buffer.concat([data, chunk])
    if (data.length < 12) return
    assert.deepEqual([...data.subarray(2)], [0, 0, 0, 6, 1, 3, 0, 0, 0, 1])
    socket.write(Buffer.from([data[0], data[1], 0, 0, 0, 5, 1, 3, 2, 0x12, 0x34]))
    data = Buffer.alloc(0)
  })
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const ctx = new Context()
try {
  const fiber = await ctx.plugin(localAcquisition, { devices: { demo: {
    driver: 'modbus-tcp', host: '127.0.0.1', port: server.address().port, station: 1,
    tags: [{ id: 'level', address: 'holding:0', dataType: 'uint16' }],
  } } })
  try {
    const result = await ctx.get(ACQUISITION).readPoint({ deviceId: 'demo', tagId: 'level' })
    assert.equal(result.quality, 'good', result.error?.message)
    assert.equal(result.value, 0x1234)
    assert.equal(result.tagId, 'level')
    assert.ok(Number.isFinite(Date.parse(result.timestamp)))
  } finally { await fiber.dispose() }
  assert.equal(ctx.get(ACQUISITION), undefined)
} finally {
  for (const socket of sockets) socket.destroy()
  await new Promise((resolve) => server.close(resolve))
}
