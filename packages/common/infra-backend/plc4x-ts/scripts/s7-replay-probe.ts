/** 一次性验收脚本：用平台真实映射（connectionOptionsOf）连回放从站，逐点读数并试写。 */
import { Context } from '@deepseek-ai/cordis'
import { Plc4x } from '../backend/index.ts'
import type { PlcTag } from '../shared/index.ts'
import { connectionOptionsOf } from '@zjarlin/iot-driver-ui/backend/mapping'

/** 一次性探针：点位表直接按 `PlcTag` 的类型写，避免 `dataType: string` 与契约的类型联合打架。 */
const POINTS: Array<[string, string, PlcTag["dataType"], 'read' | 'write' | 'readwrite']> = [
  ['I0.0', 'I0.0', 'bool', 'read'],
  ['I0.1', 'I0.1', 'bool', 'read'],
  ['I0.2', 'I0.2', 'bool', 'read'],
  ['I0.3', 'I0.3', 'bool', 'read'],
  ['I0.4', 'I0.4', 'bool', 'read'],
  ['I0.5', 'I0.5', 'bool', 'read'],
  ['M0.0', 'M0.0', 'bool', 'read'],
  ['M0.1', 'M0.1', 'bool', 'read'],
  ['M0.2', 'M0.2', 'bool', 'write'],
  ['M0.3', 'M0.3', 'bool', 'read'],
  ['M0.4', 'M0.4', 'bool', 'read'],
  ['M10', 'M10', 'int16', 'read'],
  ['Q0.0', 'Q0.0', 'bool', 'read'],
  ['Q0.1', 'Q0.1', 'bool', 'read'],
  ['Q0.2', 'Q0.2', 'bool', 'read'],
  ['Q0.3', 'Q0.3', 'bool', 'read'],
  ['Q0.4', 'Q0.4', 'bool', 'read'],
  ['Q0.5', 'Q0.5', 'bool', 'read'],
  ['Q0.6', 'Q0.6', 'bool', 'read'],
  ['Q0.7', 'Q0.7', 'bool', 'read'],
]

const ctx = new Context()
const scope = ctx.isolate('probe')
await scope.plugin(Plc4x, { enabled: [], timeoutMs: 3000 })
const plc = scope.get('plc')!
const tags: PlcTag[] = POINTS.map(([id, address, dataType, access]) => ({ id, address, dataType, access }))
const options = connectionOptionsOf({
  name: 's7-replay',
  driverId: 'plc4x:siemens-s7-200smart',
  protocolCode: 'siemens-s7-200smart',
  connectionString: 'siemens-s7-200smart:tcp://127.0.0.1:1102?rack=0&slot=1',
  timeoutMillis: 3000,
})
const conn = plc.create({ ...options, tags } as never)
console.log('uri   ', conn.uri)
console.log('state ', conn.state, '->', await conn.connect().then(() => conn.state))
let bad = 0
for (const tag of tags) {
  const sample = await conn.read(tag.id)
  if (sample.quality !== 'good') bad += 1
  console.log(tag.id.padEnd(4), sample.quality.padEnd(4), String(sample.value).padStart(6), sample.error ?? '')
}
console.log(`read ${tags.length - bad}/${tags.length} good`)
const before = await conn.read('M0.0')
const w = await conn.write('M0.2', true)
console.log('write M0.2 ->', w.quality, w.error ?? '')
console.log('read  M0.2 ->', (await conn.read('M0.2')).value)
console.log('read  M0.0 ->', (await conn.read('M0.0')).value, `(写 M0.2 前是 ${before.value}，不该被改)`)
await conn.close()
