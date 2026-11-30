import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_WIDGET_SOURCES,
  formCreateRules,
  normalizeFormValues,
  validateFormValues
} from '../frontend/plugins/page-widgets/page-widgets.mjs'

// 组态画布里「产品/设备来源」表单上的标识字段：**由后端按名称派生、落库只读**。
// 这里守三件事，都是「界面上看不出来、但能用」的那一半：
//   1. 字段标了 readonly，且不再出现在必填表里；
//   2. form-create 规则把它渲染成 disabled 控件（写成第二个 `props:` 会被覆盖，
//      症状是「配置了只读却还能改」，构建期毫无提示）；
//   3. 必填/长度校验跳过只读字段 —— 用户改不动的值不该变成他修不了的红字。

for (const kind of ['product', 'device']) {
  const source = PAGE_WIDGET_SOURCES[kind]
  const key = kind === 'product' ? 'productKey' : 'deviceKey'

  test(`${kind}：标识字段只读且不在必填表里`, () => {
    const field = source.fields.find((item) => item.key === key)
    assert.equal(field.readonly, true)
    assert.ok(!source.requiredFields.includes(key))
    // 名称必须仍然必填：标识由它派生，名称为空就没有标识。
    assert.ok(source.requiredFields.includes('name'))
  })

  test(`${kind}：form-create 规则把标识渲染成 disabled，且不挂必填校验`, () => {
    const rule = formCreateRules(kind).find((item) => item.field === key)
    assert.equal(rule.props.disabled, true)
    // 同一份 props 里既有 placeholder 也有 disabled：两条都在，说明没被后者覆盖。
    assert.equal(typeof rule.props.placeholder, 'string')
    assert.equal(rule.validate, undefined)
  })

  test(`${kind}：只读标识为空不报必填错，名称仍照旧报`, () => {
    const nameLabel = source.fields.find((field) => field.key === 'name').label
    // 只报名称，不报标识：后者用户改不动，报出来是一条他修不了的红字。
    assert.deepEqual(validateFormValues(kind, { name: '' }), [`${nameLabel}不能为空`])
    // 标识给一个超长值也不报长度：它不由用户决定。
    assert.deepEqual(validateFormValues(kind, { name: '示例', [key]: 'x'.repeat(200) }), [])
  })

  test(`${kind}：表单值归一化仍把标识原样带出去（只读 ≠ 不提交）`, () => {
    const values = normalizeFormValues(kind, { name: '示例', [key]: ' sheBeiMoXing ' })
    assert.equal(values[key], 'sheBeiMoXing')
  })
}
