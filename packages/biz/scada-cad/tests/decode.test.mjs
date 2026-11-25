import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeDxf } from '../frontend/graphics/cad-import/decode.mjs'

test('旧 CAD 的 GBK 中文不变成替换符', () => {
  const bytes = Buffer.concat([Buffer.from('9\n$DWGCODEPAGE\n3\nANSI_936\n1\n'), Buffer.from([0xd6, 0xd0, 0xce, 0xc4])])
  assert.match(decodeDxf(bytes), /中文$/)
})
test('UTF-8 与 CAD Unicode 转义均还原，未知编码明确拒绝', () => {
  assert.equal(decodeDxf(Buffer.from('中文 \\U+4E2D\\U+6587')), '中文 中文')
  assert.throws(() => decodeDxf(Uint8Array.of(0xff)), error => error.code === 'encoding')
})
