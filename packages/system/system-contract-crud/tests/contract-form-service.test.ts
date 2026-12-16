/**
 * `ContractFormService` 的**字典批量读取**接线。
 *
 * 纯投影用例 `contract-form.test.ts` 直接喂字典快照，真库用例
 * `contract-form-controller.test.ts` 验证查询结果，但两者都看不出「一份表单有多个
 * 字典码时查了几次库」。逐字段查询在结果上完全一样，只会把一次请求放大成多轮 SQL。
 * 这里用只实现 `queries()` 的假数据库把调用次数钉成断言。
 */
import { describe, expect, test } from 'bun:test'
import type { Db, FieldFilter, QueryPort } from '@zjarlin/tgm-ext/backend'
import {
  ContractCatalogHolder,
  ContractFormService,
  bindContractCatalog,
  type ContractFormSpec,
} from '../backend/index.ts'
import type { ContractProperty } from '../backend/model/contract-spec.ts'

type ContractFormDb = Pick<Db, 'queries'>

/** 一份带两个不同字典码、一个重复字典码及一个隐藏字段的最小表单契约。 */
const SPEC: ContractFormSpec = {
  modelCode: 'probeForm',
  displayName: '字典探针',
  properties: [
    propertyOf('level', 'iot_alert_level', true),
    propertyOf('receiveTypes', 'iot_alert_receive_type', true),
    propertyOf('levelEcho', 'iot_alert_level', true),
    propertyOf('hiddenLevel', 'hidden_dictionary', false),
  ],
}

function propertyOf(name: string, dictionaryCode: string, formVisible: boolean): ContractProperty {
  return {
    name,
    type: name === 'receiveTypes' ? 'array' : 'integer',
    format: null,
    required: false,
    identifier: false,
    createWritable: true,
    updateWritable: true,
    dictionaryCode,
    referenceTarget: null,
    referenceProperty: null,
    arrayItemType: name === 'receiveTypes' ? 'integer' : null,
    label: name,
    orderNo: 10,
    formVisible,
    formControl: name === 'receiveTypes' ? 'multi-select' : 'select',
    maxLength: null,
    enumValues: [],
  }
}

/** 字典查询的假库：只交付字典表两列，并记录每一次 `queries()` 与 `list()`。 */
function dictionaryDb(): {
  readonly db: { queries<Row>(model: string, properties: readonly string[]): QueryPort<Row> }
  readonly reads: Array<{ readonly model: string; readonly properties: readonly string[]; readonly filters: readonly FieldFilter[] }>
} {
  const reads: Array<{ readonly model: string; readonly properties: readonly string[]; readonly filters: readonly FieldFilter[] }> = []
  const db = {
    // 假库按调用方声明的行类型交付；字典服务请求的是三列只读快照，不需要完整 Db。
    queries<Row>(model: string, properties: readonly string[]): QueryPort<Row> {
      const rows = [
        { dictType: 'iot_alert_level', value: '1', label: '提示' },
        { dictType: 'iot_alert_level', value: '3', label: '警告' },
        { dictType: 'iot_alert_receive_type', value: '1', label: '短信' },
        { dictType: 'iot_alert_receive_type', value: '2', label: '邮件' },
        { dictType: 'hidden_dictionary', value: '9', label: '不该被查' },
      ] as Row[]
      const port: QueryPort<Row> = {
        list: async (options) => {
          reads.push({ model, properties, filters: options?.filters ?? [] })
          return rows
        },
        count: async () => rows.length,
        range: async () => rows,
        page: async () => ({ rows, totalRowCount: rows.length }),
      }
      return port
    },
  }
  return { db, reads }
}

describe('ContractFormService：一份表单只查一次字典表', () => {
  test('重复字典码去重、隐藏字段不查，两个码合并成一次 oneOf 查询', async () => {
    const { db, reads } = dictionaryDb()
    const unbind = bindContractCatalog({
      catalog: new Map(),
      formCatalog: new Map([[SPEC.modelCode, SPEC]]),
      descriptors: [],
      skipped: [],
      operations: [],
    })
    try {
      const service = new ContractFormService(db, ContractCatalogHolder.fromCurrent())
      const option = await service.formOption(SPEC.modelCode)

      expect(reads).toHaveLength(1)
      expect(reads[0]?.model).toBe('DictData')
      expect(reads[0]?.properties).toEqual(['dictType', 'value', 'label'])
      expect(reads[0]?.filters).toContainEqual({
        kind: 'oneOf',
        property: 'dictType',
        value: ['iot_alert_level', 'iot_alert_receive_type'],
      })
      expect(reads[0]?.filters).not.toContainEqual({
        kind: 'oneOf',
        property: 'dictType',
        value: ['hidden_dictionary'],
      })
      expect(option.option.column.map((column) => column.prop)).toEqual([
        'level',
        'receiveTypes',
        'levelEcho',
      ])
    } finally {
      unbind()
    }
  })

  test('缺模型码与未知模型在访问字典之前就按 400 / 404 失败', async () => {
    const { db, reads } = dictionaryDb()
    const unbind = bindContractCatalog({
      catalog: new Map(),
      formCatalog: new Map([[SPEC.modelCode, SPEC]]),
      descriptors: [],
      skipped: [],
      operations: [],
    })
    try {
      const service = new ContractFormService(db, ContractCatalogHolder.fromCurrent())
      await expect(service.formOption('   ')).rejects.toThrow('缺少模型编码')
      await expect(service.formOption('missing')).rejects.toThrow('契约模型 missing 不存在')
      expect(reads).toHaveLength(0)
    } finally {
      unbind()
    }
  })
})
