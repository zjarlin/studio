import test from 'node:test'
import assert from 'node:assert/strict'
import { columnSlotNamesOf, columnsOf, formTableOptionOf, withColumnPatch, withRules } from '../frontend/form-option.mjs'

/** 与 `/system/contract/form-option` 的响应同形。 */
const contractOption = () => ({
  option: {
    column: [
      { prop: 'name', label: '姓名', type: 'input', maxlength: 100, order: 40, rules: [{ required: true, message: '请输入姓名', trigger: 'blur' }] },
      { prop: 'email', label: '邮箱', type: 'input', maxlength: 100, order: 30 },
      { prop: 'mobile', label: '手机号', type: 'input', maxlength: 32, order: 20 },
      { prop: 'status', label: '状态', order: 10, rules: [{ required: true, message: '请输入状态', trigger: 'blur' }] },
    ],
  },
})

test('formTableOptionOf：关掉内置按钮，按 mode 选 boxType', () => {
  const create = formTableOptionOf(contractOption(), 'create')
  assert.equal(create.menuBtn, false)
  assert.equal(create.submitBtn, false)
  assert.equal(create.emptyBtn, false)
  assert.equal(create.boxType, 'add')
  assert.equal(create.size, 'default')
  assert.equal(create.labelPosition, 'top')
  assert.equal(create.span, 24)

  const update = formTableOptionOf(contractOption(), 'update')
  assert.equal(update.boxType, 'edit')
})

test('formTableOptionOf：列从 option.option.column 取出，原样保留 order/rules', () => {
  const table = formTableOptionOf(contractOption(), 'create')
  assert.deepEqual(table.column.map((column) => column.prop), ['name', 'email', 'mobile', 'status'])
  assert.deepEqual(table.column.map((column) => column.order), [40, 30, 20, 10])
  assert.equal(table.column[0].rules.length, 1)
})

test('formTableOptionOf：不改入参（两次调用互不影响）', () => {
  const source = contractOption()
  const snapshot = JSON.stringify(source)
  const first = formTableOptionOf(source, 'create')
  first.column[0].label = '被改过'
  assert.equal(JSON.stringify(source), snapshot)
  assert.equal(formTableOptionOf(source, 'create').column[0].label, '姓名')
})

test('withColumnPatch：rules 里的函数与 RegExp 能穿过深拷贝', () => {
  const validate = () => {}
  const pattern = /^1[3-9]\d{9}$/
  const next = withColumnPatch(contractOption(), 'mobile', {
    rules: [{ validator: validate, trigger: ['blur', 'change'] }, { pattern, message: '手机号格式不对' }],
  })
  const mobile = columnsOf(next).find((column) => column.prop === 'mobile')
  assert.equal(mobile.rules[0].validator, validate)
  assert.ok(mobile.rules[1].pattern instanceof RegExp)
  assert.equal(mobile.rules[1].pattern.source, pattern.source)
  // 交给 MetadataForm 的 tableOption 也要能穿过同一份拷贝。
  const table = formTableOptionOf(next, 'create')
  assert.equal(table.column.find((column) => column.prop === 'mobile').rules[0].validator, validate)
})

test('withColumnPatch：替换 rules、合并其它键，且不改入参', () => {
  const source = contractOption()
  const next = withColumnPatch(source, 'status', {
    type: 'radio',
    border: true,
    dicData: [{ label: '启用', value: 1 }, { label: '停用', value: 0 }],
    rules: [{ required: true, message: '请选择状态', trigger: 'change' }],
  })
  const status = columnsOf(next).find((column) => column.prop === 'status')
  assert.equal(status.type, 'radio')
  assert.equal(status.border, true)
  assert.deepEqual(status.dicData, [{ label: '启用', value: 1 }, { label: '停用', value: 0 }])
  assert.deepEqual(status.rules, [{ required: true, message: '请选择状态', trigger: 'change' }])
  // 入参未动：原 status 仍然是契约投影。
  assert.equal(columnsOf(source).find((column) => column.prop === 'status').type, undefined)
})

test('withColumnPatch：没给 rules 时保留契约规则', () => {
  const next = withColumnPatch(contractOption(), 'name', { placeholder: '请输入接收人姓名' })
  const name = columnsOf(next).find((column) => column.prop === 'name')
  assert.equal(name.placeholder, '请输入接收人姓名')
  assert.deepEqual(name.rules, [{ required: true, message: '请输入姓名', trigger: 'blur' }])
})

test('withRules：追加而不是替换', () => {
  const next = withRules(contractOption(), 'name', [{ min: 2, message: '至少两个字' }])
  const name = columnsOf(next).find((column) => column.prop === 'name')
  assert.equal(name.rules.length, 2)
  assert.equal(name.rules[1].message, '至少两个字')
  // 无 rules 的列也能追加。
  const email = withRules(contractOption(), 'email', [{ type: 'email', message: '邮箱格式不对' }])
  assert.equal(columnsOf(email).find((column) => column.prop === 'email').rules.length, 1)
})

test('withColumnPatch / withRules：属性不存在时是 no-op，不凭空造列', () => {
  const next = withColumnPatch(contractOption(), 'nope', { type: 'select' })
  assert.equal(columnsOf(next).length, 4)
  assert.equal(columnsOf(next).some((column) => column.prop === 'nope'), false)
})

test('columnSlotNamesOf：只有与列 prop 同名的插槽会整列替换', () => {
  // Avue 的整列替换判据是 `$slots[column.prop]`；`-type` 只是内置控件的默认插槽。
  // 这条钉住「页面写了 #parentId 才生效、写 #parentId-type 不生效」。
  assert.deepEqual(
    columnSlotNamesOf(contractOption(), ['parentId', 'parentId-type', 'name', 'content']),
    ['name']
  )
})

test('columnSlotNamesOf：兼容直接给 column 列表的 option 形状', () => {
  assert.deepEqual(
    columnSlotNamesOf({ column: [{ prop: 'menuIds' }] }, ['menuIds', 'other']),
    ['menuIds']
  )
  assert.deepEqual(columnSlotNamesOf({}, ['menuIds']), [])
})
