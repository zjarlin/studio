import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_WIDGET_SOURCES,
  assetFormFields,
  assetFormWriteBody,
  normalizeFormValues,
  validateFormValues
} from '../frontend/plugins/page-widgets/page-widgets.mjs'

// 组态画布里「产品/设备来源」表单上的标识字段：**由后端按名称派生、落库只读**。
// 这里守三件事，都是「界面上看不出来、但能用」的那一半：
//   1. 字段标了 readonly，且不再出现在必填表里；
//   2. 新建和编辑两种表单都保留只读声明；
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

  test(`${kind}：新建和编辑的标识都是只读字段`, () => {
    for (const mode of ['create', 'edit']) {
      const field = assetFormFields(kind, {}, mode).find((item) => item.key === key)
      assert.equal(field.readonly, true)
      assert.ok(!field.required)
    }
  })

  test(`${kind}：只读标识为空不报必填错，名称仍照旧报`, () => {
    const nameLabel = source.fields.find((field) => field.key === 'name').label
    // 只报名称，不报标识：后者用户改不动，报出来是一条他修不了的红字。
    assert.deepEqual(validateFormValues(kind, { name: '' }), [`${nameLabel}不能为空`])
    // 标识给一个超长值也不报长度：它不由用户决定。
    assert.deepEqual(validateFormValues(kind, { name: '示例', [key]: 'x'.repeat(200) }), [])
  })

  test(`${kind}：只读标识保留在编辑草稿里，不回写接口`, () => {
    const values = normalizeFormValues(kind, { name: '示例', [key]: ' sheBeiMoXing ' })
    assert.equal(values[key], 'sheBeiMoXing')
    assert.ok(!Object.hasOwn(assetFormWriteBody(kind, values, {}, 'edit'), key))
  })
}
