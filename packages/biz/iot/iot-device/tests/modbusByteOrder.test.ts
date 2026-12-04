import { expect, test } from 'bun:test'
import { byteOrderOf, parseProtocolAddress, renderProtocolAddress } from '../frontend/views/iot/assembly/modbus/protocolAddress.ts'

test('存量四字母字节序可解析', () => {
  const text = "holding-register:1231:REAL{unit-id: 1, byte-order: 'ABCD'}"
  const parsed = parseProtocolAddress('modbus-tcp', 'plc4x:modbus-tcp', text)
  expect(parsed).toEqual({
    kind: 'modbus', area: 'holding-register', offset: 1230, array: false, count: 1,
    dataType: 'REAL', stringLength: 20, unitId: 1, byteOrder: 'BIG_ENDIAN',
  })
  // 写回时用平台记法，仍是同一个字节序
  expect(renderProtocolAddress(parsed!, 'plc4x:modbus-tcp')).toBe(
    "holding-register:1231:REAL{unit-id: 1, byte-order: 'BIG_ENDIAN'}",
  )
})

test('两种字节序写法都归一到平台记法', () => {
  expect(byteOrderOf('ABCD')).toBe('BIG_ENDIAN')
  expect(byteOrderOf('BIG_ENDIAN')).toBe('BIG_ENDIAN')
  expect(byteOrderOf('cdab')).toBe('LITTLE_ENDIAN_BYTE_SWAP')
  expect(byteOrderOf('LITTLE_ENDIAN_BYTE_SWAP')).toBe('LITTLE_ENDIAN_BYTE_SWAP')
  expect(byteOrderOf('nonsense')).toBeUndefined()
})
