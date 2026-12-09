/**
 * 契约 `properties` → Avue 表单 option 的**纯投影**用例。
 *
 * ## 守什么
 *
 * 这一层没有 SQL、没有 HTTP，唯一的风险是「映射错了但不报错」：
 *
 * | 映射 | 错了的症状 |
 * | --- | --- |
 * | `formVisible` 过滤 | 表单上多出 `id` / `deleted`，用户能改，提交又被静默丢弃 |
 * | `orderNo` → `order` 方向 | 字段顺序整个反过来（Avue 按 `order` **降序**排） |
 * | `required` → `rules` | 空表单能提交，后端才报错 |
 * | `createWritable` / `updateWritable` | 只读字段可编辑 |
 * | 未知 `formControl` | 专有控件被硬翻成 `upload` / `input`，悄悄退化 |
 *
 * 所以每一条都逐项断言，而不是「抽查一个字段」。
 */
import { describe, expect, test } from 'bun:test'
import { formOptionOf, type ContractFormSpec, type ContractProperty } from '../backend/index.ts'

/** 造一个属性；只写关心的键，其余给「契约缺省」值。 */
function propertyOf(overrides: Partial<ContractProperty> & Pick<ContractProperty, 'name'>): ContractProperty {
  return {
    type: 'string',
    format: null,
    required: false,
    identifier: false,
    createWritable: true,
    updateWritable: true,
    dictionaryCode: null,
    referenceTarget: null,
    referenceProperty: null,
    arrayItemType: null,
    label: null,
    orderNo: 0,
    formVisible: true,
    formControl: null,
    maxLength: null,
    enumValues: [],
    ...overrides,
  }
}

/** 表单规格只需要 `modelCode` / `displayName` / `properties`。 */
function specOf(properties: readonly ContractProperty[]): ContractFormSpec {
  return { modelCode: 'iotPushRecipient', displayName: '推送人', properties }
}

describe('formOptionOf：只投影表单上看得见的那几位', () => {
  test('formVisible=false 的属性一个都不进 option', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'id', formVisible: false, label: '主键。' }),
      propertyOf({ name: 'name', label: '姓名', formControl: 'input', maxLength: 100 }),
      propertyOf({ name: 'deleted', formVisible: false, label: '逻辑删除标识。' }),
    ]))
    expect(option.option.column.map((column) => column.prop)).toEqual(['name'])
  })

  test('orderNo 升序（0 排最后），order 递减 —— 与 Avue 的降序排序相消', () => {
    const option = formOptionOf(specOf([
      // 声明序故意打乱：status 在契约里就是排在最前、orderNo=0 的那一个。
      propertyOf({ name: 'status', label: '状态。', type: 'integer', orderNo: 0 }),
      propertyOf({ name: 'mobile', label: '手机号', orderNo: 30 }),
      propertyOf({ name: 'name', label: '姓名', orderNo: 10 }),
      propertyOf({ name: 'email', label: '邮箱', orderNo: 20 }),
    ]))
    const columns = option.option.column
    expect(columns.map((column) => column.prop)).toEqual(['name', 'email', 'mobile', 'status'])
    expect(columns.map((column) => column.order)).toEqual([40, 30, 20, 10])
    // 模拟 Avue 的排序：`(b.order || 0) - (a.order || 0)`，顺序必须还是排好的那份。
    const avueOrder = [...columns].sort((left, right) => (right.order || 0) - (left.order || 0))
    expect(avueOrder.map((column) => column.prop)).toEqual(['name', 'email', 'mobile', 'status'])
  })

  test('同 orderNo 保持声明序（稳定排序，不靠额外字段）', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'first', orderNo: 10 }),
      propertyOf({ name: 'second', orderNo: 10 }),
      propertyOf({ name: 'third', orderNo: 5 }),
    ]))
    expect(option.option.column.map((column) => column.prop)).toEqual(['third', 'first', 'second'])
  })

  test('label 去掉尾部句号；没有 label 时回落到属性名', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'status', label: '状态。', type: 'integer', orderNo: 10 }),
      propertyOf({ name: 'remark', label: null, orderNo: 20 }),
    ]))
    expect(option.option.column.map((column) => column.label)).toEqual(['状态', 'remark'])
  })
})

describe('formOptionOf：控件、长度与校验', () => {
  test('已确认同义的 formControl 才映射 type，文本类加字数提示', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'a', formControl: 'INPUT', orderNo: 10 }),
      propertyOf({ name: 'b', formControl: 'textarea', orderNo: 20 }),
      propertyOf({ name: 'c', formControl: 'select', orderNo: 30 }),
      propertyOf({ name: 'd', formControl: 'switch', orderNo: 40 }),
      propertyOf({ name: 'e', formControl: 'INPUT_NUMBER', orderNo: 50 }),
    ]))
    expect(option.option.column.map((column) => column.type)).toEqual([
      'input', 'textarea', 'select', 'switch', 'number',
    ])
    expect(option.option.column[0]?.showWordLimit).toBe(true)
    expect(option.option.column[1]?.showWordLimit).toBe(true)
    expect(option.option.column[2]?.showWordLimit).toBeUndefined()
  })

  test('未知 formControl 不设 type，原值留在 x-formControl 上', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'avatar', formControl: 'image-upload', label: '头像', orderNo: 10 }),
      propertyOf({ name: 'config', formControl: 'json-editor', label: '配置', orderNo: 20 }),
    ]))
    expect(option.option.column[0]?.type).toBeUndefined()
    expect(option.option.column[0]?.['x-formControl']).toBe('image-upload')
    expect(option.option.column[1]?.type).toBeUndefined()
    expect(option.option.column[1]?.['x-formControl']).toBe('json-editor')
  })

  test('maxLength → maxlength；没有就不写（不拿 0 / null 冒充长度）', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'name', maxLength: 100, orderNo: 10 }),
      propertyOf({ name: 'mobile', maxLength: null, orderNo: 20 }),
    ]))
    expect(option.option.column[0]?.maxlength).toBe(100)
    expect(option.option.column[1]?.maxlength).toBeUndefined()
  })

  test('required → rules；选值类说「请选择」，文本类说「请输入」', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'name', label: '姓名', required: true, orderNo: 10 }),
      propertyOf({ name: 'status', label: '状态。', type: 'integer', required: true, formControl: 'radio', orderNo: 20 }),
    ]))
    expect(option.option.column[0]?.rules).toEqual([
      { required: true, message: '请输入姓名', trigger: 'blur' },
    ])
    expect(option.option.column[1]?.rules).toEqual([
      { required: true, message: '请选择状态', trigger: 'change' },
    ])
  })

  test('不可创建 / 不可更新的属性分别落在 addDisabled / editDisabled', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'code', createWritable: false, orderNo: 10 }),
      propertyOf({ name: 'snapshot', updateWritable: false, orderNo: 20 }),
    ]))
    expect(option.option.column[0]?.addDisabled).toBe(true)
    expect(option.option.column[0]?.editDisabled).toBeUndefined()
    expect(option.option.column[1]?.addDisabled).toBeUndefined()
    expect(option.option.column[1]?.editDisabled).toBe(true)
  })

  test('enumValues → dicData；整数列的枚举值必须是 number', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'status', type: 'integer', enumValues: ['0', '1'], orderNo: 10 }),
      propertyOf({ name: 'mode', type: 'string', enumValues: ['ACTIVE', 'CLOSED'], orderNo: 20 }),
    ]))
    expect(option.option.column[0]?.dicData).toEqual([
      { label: '0', value: 0 },
      { label: '1', value: 1 },
    ])
    expect(option.option.column[1]?.dicData).toEqual([
      { label: 'ACTIVE', value: 'ACTIVE' },
      { label: 'CLOSED', value: 'CLOSED' },
    ])
  })
})

describe('formOptionOf：字典与多选', () => {
  test('dictionaryCode 读字典快照；整数列的值转成 number', () => {
    const dictionaries = new Map([
      ['iot_alert_level', [
        { label: 'INFO', value: '1' },
        { label: 'WARN', value: '3' },
      ]],
    ])
    const option = formOptionOf(specOf([
      propertyOf({
        name: 'level',
        label: '告警级别。',
        type: 'integer',
        required: true,
        dictionaryCode: 'iot_alert_level',
        formControl: 'select',
        orderNo: 10,
      }),
    ]), dictionaries)
    expect(option.option.column[0]?.dicData).toEqual([
      { label: 'INFO', value: 1 },
      { label: 'WARN', value: 3 },
    ])
  })

  test('multi-select 映射成 select + multiple，必填文案仍是「请选择」', () => {
    const dictionaries = new Map([
      ['iot_alert_receive_type', [
        { label: '短信', value: '1' },
        { label: '邮箱', value: '2' },
      ]],
    ])
    const option = formOptionOf(specOf([
      propertyOf({
        name: 'receiveTypes',
        label: '接收方式。',
        type: 'array',
        arrayItemType: 'integer',
        required: true,
        dictionaryCode: 'iot_alert_receive_type',
        formControl: 'multi-select',
        orderNo: 10,
      }),
    ]), dictionaries)
    const column = option.option.column[0]
    expect(column?.type).toBe('select')
    expect(column?.multiple).toBe(true)
    expect(column?.['x-formControl']).toBeUndefined()
    expect(column?.rules).toEqual([
      { required: true, message: '请选择接收方式', trigger: 'change' },
    ])
    expect(column?.dicData).toEqual([
      { label: '短信', value: 1 },
      { label: '邮箱', value: 2 },
    ])
  })

  test('没有字典快照时 enumValues 仍可用，未知字典码不出 dicData', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'mode', enumValues: ['A', 'B'], dictionaryCode: 'unused', orderNo: 10 }),
      propertyOf({ name: 'level', type: 'integer', dictionaryCode: 'missing', formControl: 'select', orderNo: 20 }),
    ]))
    expect(option.option.column[0]?.dicData).toEqual([
      { label: 'A', value: 'A' },
      { label: 'B', value: 'B' },
    ])
    expect(option.option.column[1]?.dicData).toBeUndefined()
  })
})

describe('formOptionOf：多选与运行期字典', () => {
  test('字典码优先于 enumValues；字典为空时输出空 dicData', () => {
    const property = propertyOf({
      name: 'level',
      label: '告警级别',
      type: 'integer',
      dictionaryCode: 'iot_alert_level',
      enumValues: ['99'],
      orderNo: 10,
    })
    const withDictionary = formOptionOf(
      specOf([property]),
      new Map([['iot_alert_level', [{ value: '3', label: '警告' }]]]),
    )
    expect(withDictionary.option.column[0]?.dicData).toEqual([{ label: '警告', value: 3 }])

    const empty = formOptionOf(specOf([property]), new Map([['iot_alert_level', []]]))
    expect(empty.option.column[0]?.dicData).toEqual([])
  })

  test('布尔字典值按契约类型归一，超安全整数文本不会被 Number() 舍入', () => {
    const option = formOptionOf(
      specOf([
        propertyOf({ name: 'enabled', type: 'boolean', dictionaryCode: 'enabled', orderNo: 10 }),
        propertyOf({ name: 'bigId', type: 'integer', dictionaryCode: 'big_id', orderNo: 20 }),
      ]),
      new Map([
        ['enabled', [{ value: 'true', label: '启用' }, { value: '0', label: '停用' }]],
        ['big_id', [{ value: '9007199254740993', label: '超安全整数' }]],
      ]),
    )
    expect(option.option.column[0]?.dicData).toEqual([
      { label: '启用', value: true },
      { label: '停用', value: false },
    ])
    expect(option.option.column[1]?.dicData).toEqual([
      { label: '超安全整数', value: '9007199254740993' },
    ])
  })
})

describe('formOptionOf：真契约里的 iotPushRecipient', () => {
  test('status 的 orderNo=0 排在业务字段之后，label 是「状态」而不是「状态。」', () => {
    const option = formOptionOf(specOf([
      propertyOf({ name: 'status', label: '状态。', type: 'integer', required: true, orderNo: 0 }),
      propertyOf({ name: 'name', label: '姓名', required: true, formControl: 'input', maxLength: 100, orderNo: 10 }),
      propertyOf({ name: 'email', label: '邮箱', formControl: 'input', maxLength: 100, orderNo: 20 }),
      propertyOf({ name: 'mobile', label: '手机号', formControl: 'input', maxLength: 32, orderNo: 30 }),
    ]))
    expect(option.modelCode).toBe('iotPushRecipient')
    expect(option.displayName).toBe('推送人')
    expect(option.option.column.map((column) => [column.prop, column.label])).toEqual([
      ['name', '姓名'],
      ['email', '邮箱'],
      ['mobile', '手机号'],
      ['status', '状态'],
    ])
    // email / mobile 在契约里都是 `required: false`：跨字段规则是页面的事，投影不替它编。
    expect(option.option.column[1]?.rules).toBeUndefined()
    expect(option.option.column[2]?.rules).toBeUndefined()
  })
})
