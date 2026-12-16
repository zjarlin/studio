/**
 * 同名契约规格的描述符身份隔离。
 *
 * `grm-db` 按模型名在进程级表里查找描述符。两份目录都叫 `ContractIotProtocol`
 * 时，后加载的那份若继续沿用同名，读写会命中先登记者的列集合。这里不连库，
 * 直接用两个同名、不同表结构的规格证明名称与登记均互不覆盖。
 */
import { describe, expect, test } from 'bun:test'
import {
  descriptorOfModelNamed,
  useModelDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import { modelNameOf } from '../backend/index.ts'
import { descriptorOf } from '../backend/service/contract-catalog.ts'
import { partialSpecOf, specOf } from '../backend/model/contract-spec.ts'

/** 最小规格：同 className，但路径（表名）与列集不同。 */
function specWith(path: string, extraProperty: boolean) {
  const properties = [
    { name: 'id', type: 'string', format: 'int64', identifier: true },
    { name: 'deleted', type: 'integer', format: 'int32', required: true },
    ...(extraProperty
      ? [{ name: 'status', type: 'integer', format: 'int32' }]
      : [{ name: 'name', type: 'string' }]),
  ]
  return specOf(
    partialSpecOf({
      path,
      modelCode: 'iotProtocol',
      className: 'IotProtocol',
      properties,
    }),
    [
      { name: 'id', dataType: 'bigint', nullable: false, default: null, primary: true, generated: false, generatedAlways: false },
      { name: 'deleted', dataType: 'integer', nullable: false, default: '0', primary: false, generated: false, generatedAlways: false },
      extraProperty
        ? { name: 'status', dataType: 'integer', nullable: true, default: null, primary: false, generated: false, generatedAlways: false }
        : { name: 'name', dataType: 'character varying', nullable: true, default: null, primary: false, generated: false, generatedAlways: false },
    ],
  )
}

function descriptorsOf(path: string, extraColumn: boolean): readonly ModelDescriptor[] {
  const spec = specWith(path, extraColumn)
  const columns = [
    { name: 'id', dataType: 'bigint', nullable: false, default: null, primary: true, generated: false, generatedAlways: false },
    { name: 'deleted', dataType: 'integer', nullable: false, default: '0', primary: false, generated: false, generatedAlways: false },
    extraColumn
      ? { name: 'status', dataType: 'integer', nullable: true, default: null, primary: false, generated: false, generatedAlways: false }
      : { name: 'name', dataType: 'character varying', nullable: true, default: null, primary: false, generated: false, generatedAlways: false },
  ]
  return [{ ...descriptorOf(spec, columns), name: modelNameOf(spec) }]
}

describe('同名契约规格的描述符身份', () => {
  test('相同 className、不同列集的规格得到不同模型名，释放任一 owner 后另一份仍正确', () => {
    const first = descriptorsOf('/iot/protocol', false)[0]!
    const second = descriptorsOf('/iot/protocol-alt', true)[0]!

    expect(first.name).not.toBe(second.name)
    expect(first.name.startsWith('ContractIotProtocol@')).toBe(true)
    expect(second.name.startsWith('ContractIotProtocol@')).toBe(true)
    expect(first.tableName).toBe('iot_protocol')
    expect(second.tableName).toBe('iot_protocol_alt')

    const releaseFirst = useModelDescriptors('contract-model-name-first', [first])
    const releaseSecond = useModelDescriptors('contract-model-name-second', [second])
    try {
      expect(descriptorOfModelNamed(first.name)?.columns.name).toBeDefined()
      expect(descriptorOfModelNamed(first.name)?.columns.status).toBeUndefined()
      expect(descriptorOfModelNamed(second.name)?.columns.status).toBeDefined()
      expect(descriptorOfModelNamed(second.name)?.columns.name).toBeUndefined()

      releaseFirst()
      expect(descriptorOfModelNamed(first.name)).toBeUndefined()
      expect(descriptorOfModelNamed(second.name)?.tableName).toBe('iot_protocol_alt')
    } finally {
      releaseFirst()
      releaseSecond()
    }
  })
})
