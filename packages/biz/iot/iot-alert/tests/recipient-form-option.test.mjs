import test from 'node:test'
import assert from 'node:assert/strict'
import { recipientFormOptionOf } from '../frontend/views/iot/alert/recipient/recipient-form-option.mjs'

/** 与 `/system/contract/form-option?modelCode=iotPushRecipient` 的 `option` 同形。 */
const contractOption = () => ({
  column: [
    { prop: 'name', label: '姓名', type: 'input', maxlength: 100, order: 40, rules: [{ required: true, message: '请输入姓名', trigger: 'blur' }] },
    { prop: 'email', label: '邮箱', type: 'input', maxlength: 100, order: 30 },
    { prop: 'mobile', label: '手机号', type: 'input', maxlength: 32, order: 20 },
    { prop: 'status', label: '状态', order: 10, rules: [{ required: true, message: '请输入状态', trigger: 'blur' }] },
  ],
})

const statusOptions = [
  { label: '开启', value: 1 },
  { label: '关闭', value: 0 },
]

const columnOf = (option, prop) => option.column.find((column) => column.prop === prop)

test('name：覆盖成接收人页面文案，必填规则保留', () => {
  const option = recipientFormOptionOf(contractOption(), statusOptions)
  const name = columnOf(option, 'name')
  assert.equal(name.placeholder, '请输入接收人姓名')
  assert.deepEqual(name.rules, [{ required: true, message: '请输入接收人姓名', trigger: 'blur' }])
})

test('status：改成按钮式单选，字典文案来自 common_status', () => {
  const option = recipientFormOptionOf(contractOption(), statusOptions)
  const status = columnOf(option, 'status')
  assert.equal(status.type, 'radio')
  assert.equal(status.button, true)
  assert.equal(status.border, true)
  assert.deepEqual(status.dicData, [
    { label: '开启', value: 1 },
    { label: '关闭', value: 0 },
  ])
  assert.deepEqual(status.rules, [{ required: true, message: '请选择状态', trigger: 'change' }])
})

test('status：字典尚未加载时回落到启用 / 停用两项', () => {
  const option = recipientFormOptionOf(contractOption(), [])
  assert.deepEqual(columnOf(option, 'status').dicData, [
    { label: '启用', value: 1 },
    { label: '停用', value: 0 },
  ])
})

test('mobile / email：格式规则与「至少填一项」都在，且互不覆盖', () => {
  const option = recipientFormOptionOf(contractOption(), statusOptions)
  const mobile = columnOf(option, 'mobile')
  const email = columnOf(option, 'email')
  assert.equal(mobile.rules.length, 2)
  assert.ok(mobile.rules[0].validator)
  assert.ok(mobile.rules[1].pattern instanceof RegExp)
  assert.equal(email.type, 'email')
  assert.equal(email.rules.length, 2)
  assert.ok(email.rules[0].validator)
  assert.equal(email.rules[1].type, 'email')
})

test('「手机号和邮箱至少填写一项」：两侧任一非空即通过，都为空白才报错', () => {
  const option = recipientFormOptionOf(contractOption(), statusOptions)
  const validator = columnOf(option, 'mobile').rules[0].validator
  // 都空 → Error
  const empty = validator({}, '', () => {}, { mobile: '  ', email: '' })
  assert.ok(empty instanceof Error)
  assert.equal(empty.message, '手机号和邮箱至少填写一项')
  // 手机号非空 → 通过
  assert.equal(validator({}, '', () => {}, { mobile: '13800000000', email: '' }), true)
  // 邮箱非空 → 通过
  assert.equal(validator({}, '', () => {}, { mobile: '', email: 'a@b.c' }), true)
})

test('不改入参：两次叠加互不污染', () => {
  const source = contractOption()
  const snapshot = JSON.stringify(source)
  const first = recipientFormOptionOf(source, statusOptions)
  columnOf(first, 'name').label = '被改过'
  assert.equal(JSON.stringify(source), snapshot)
  assert.equal(columnOf(recipientFormOptionOf(source, statusOptions), 'name').label, '姓名')
})
