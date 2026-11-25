import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FORM_SCHEMA_LIMIT,
  FORM_WIDGET_CODES,
  FORM_WIDGET_DEFINITIONS,
  FORM_WIDGET_SYMBOLS,
  formSchemaFields,
  formSchemaRules,
  formSubmitText
} from '../frontend/plugins/form-widgets/form-widgets.mjs'

// 表单结构是作者手写进图纸的 JSON：这里只守住「能保存、能被显隐条件引用」两条底线，
// 不做 form-create 语义校验（那属于控件自己）。字段名规则必须与 runtime-state.mjs
// 的 FORM_KEY 第二段一致，否则条件写得出来、求值时永远取不到值。

const rule = (extra = {}) => ({ type: 'input', field: 'name', ...extra })

test('缺省结构是空数组：新拖入的图元还没填 schema 也不能报错', () => {
  assert.deepEqual(formSchemaRules(undefined), [])
  assert.deepEqual(formSchemaRules(null), [])
  assert.deepEqual(formSchemaRules([]), [])
})

test('规则数组原样透传 props / options / validate，只补 type 与 field 校验', () => {
  const input = [
    rule({ title: '名称', validate: [{ required: true }], options: [{ label: 'A', value: 'a' }] }),
    { type: ' datePicker ', field: 'day' }
  ]
  const rules = formSchemaRules(input)
  assert.equal(rules[0].validate[0].required, true)
  assert.deepEqual(rules[0].options, [{ label: 'A', value: 'a' }])
  // type 去空白：作者常从表单生成器里粘出带空格的值。
  assert.equal(rules[1].type, 'datePicker')
  // 不认识的键也不丢：schema 的扩展权归 form-create，不归这里的白名单。
  assert.equal(rules[0].title, '名称')
})

test('非数组结构直接报错，不静默退化成空表单', () => {
  assert.throws(() => formSchemaRules({ type: 'input', field: 'name' }), /规则数组/)
})

test('字段数超过上限报错，上限本身可用', () => {
  const rules = Array.from({ length: FORM_SCHEMA_LIMIT }, (_, index) =>
    rule({ field: 'field_' + index })
  )
  assert.equal(formSchemaRules(rules).length, FORM_SCHEMA_LIMIT)
  assert.throws(() => formSchemaRules([...rules, rule({ field: 'overflow' })]), /上限/)
})

test('缺控件类型、类型过长、字段名不合法都报错并带序号', () => {
  assert.throws(() => formSchemaRules([{ field: 'name' }]), /第 1 个表单字段缺少控件类型/)
  assert.throws(() => formSchemaRules([rule({ type: 'x'.repeat(41) })]), /第 1 个表单字段缺少控件类型/)
  assert.throws(() => formSchemaRules([rule(), rule({ field: '1name' })]), /第 2 个表单字段的字段名不合法/)
  assert.throws(() => formSchemaRules([rule({ field: 'a b' })]), /字段名不合法/)
  assert.throws(() => formSchemaRules(['input']), /第 1 个表单字段必须是对象/)
})

test('字段名允许中文 id 场景下的点号与连字符，长度上限 64', () => {
  assert.deepEqual(formSchemaFields([rule({ field: 'a.b-c_1' })]), ['a.b-c_1'])
  assert.throws(() => formSchemaRules([rule({ field: 'a'.repeat(65) })]), /字段名不合法/)
})

test('formSchemaFields 与校验共用同一份规则，顺序即提交顺序', () => {
  assert.deepEqual(
    formSchemaFields([
      rule({ field: 'name' }),
      rule({ field: 'age', type: 'number' })
    ]),
    ['name', 'age']
  )
})

test('提交文案：显式关掉提交时为空串，留空回落到「提交」', () => {
  assert.equal(formSubmitText({ showSubmit: false, submitText: '保存' }), '')
  assert.equal(formSubmitText({ showSubmit: false }), '')
  assert.equal(formSubmitText({ submitText: '   ' }), '提交')
  assert.equal(formSubmitText({}), '提交')
  assert.equal(formSubmitText(undefined), '提交')
  assert.equal(formSubmitText({ submitText: ' 保存 ' }), '保存')
})

test('图元定义与代码表同源：一个 code 一条定义，几何与草图齐备', () => {
  assert.deepEqual(FORM_WIDGET_CODES, [FORM_WIDGET_SYMBOLS.dynamicForm])
  assert.equal(FORM_WIDGET_DEFINITIONS.length, 1)
  const [definition] = FORM_WIDGET_DEFINITIONS
  assert.equal(definition.code, FORM_WIDGET_SYMBOLS.dynamicForm)
  assert.ok(definition.width > 0 && definition.height > 0)
  // 没有注册组件的宿主、缩略图与 SVG 导出只能靠 parts，缺了就是空白图元。
  assert.ok(Array.isArray(definition.parts) && definition.parts.length > 0)
  assert.deepEqual(definition.ports, [])
})
