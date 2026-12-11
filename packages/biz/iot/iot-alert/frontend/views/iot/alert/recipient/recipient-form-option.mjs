/**
 * 告警接收人表单的**业务叠加**：在契约投影之上只改真正属于这个页面的那几位。
 *
 * ## 为什么不把这几条写回契约
 *
 * 契约是「这一列是什么」的事实来源：`name` 必填、`mobile` 最多 32 字、`status`
 * 是整数 —— 这些已经由 `/system/contract/form-option` 给出。而
 * 「手机号和邮箱至少填一项」「状态用 1/0 两个单选按钮 + 数据字典文案」
 * 是**页面语义**，契约里没有也不该有（其他页面用同一张表时未必是同一套交互）。
 *
 * 所以本文件只做增量：`withColumnPatch` 覆盖个别键，`withRules` 追加跨字段规则。
 * 入参（后端下发的 option）一行不改，第二次打开还是干净的契约投影。
 *
 * ## 为什么是 `.mjs`
 *
 * 这几条规则是纯数据变换，不需要 Vue 与浏览器就能验证 —— `node --test` 直接跑
 * `tests/recipient-form-option.test.mjs`，而不用为一条「至少填一项」起浏览器。
 */
import {
  withColumnPatch,
  withRules,
} from '@zjarlin/runtime-crud-ui/form-option.mjs'

/** 同一个字段同时出现在手机号与邮箱上，任一侧失焦 / 改值都要重算另一侧。 */
const CONTACT_TRIGGER = ['blur', 'change']

/** 手机号格式：大陆 11 位。与旧的 `el-form` 规则逐字相同，不趁重构改口径。 */
const MOBILE_PATTERN = /^1[3-9]\d{9}$/

/**
 * 手机号或邮箱至少填一项。
 *
 * 参数形状来自 async-validator 的 `rule.validator(rule, value, callback, source)`：
 * 第四参 `source` 就是整份表单模型。**必须用 `source` 而不是闭包里的某个 ref** ——
 * Avue 每次校验都传当前 `form`，闭包会读到打开表单那一刻的旧值。
 *
 * 返回 `true` / `Error`（async-validator 两者都认），不用 callback：
 * 这样这个 validator 在 `node --test` 里也能直接调，不必构造回调。
 */
function contactValidator(_rule, _value, _callback, source) {
  const row = source ?? {}
  const mobile = typeof row.mobile === 'string' ? row.mobile.trim() : ''
  const email = typeof row.email === 'string' ? row.email.trim() : ''
  if (mobile !== '' || email !== '') {
    return true
  }
  return new Error('手机号和邮箱至少填写一项')
}

/**
 * 契约投影 + 接收人页面语义。
 *
 * @param option `/system/contract/form-option?modelCode=iotPushRecipient` 的 `option`
 * @param statusOptions `getIntDictOptions(DICT_TYPE.COMMON_STATUS)` 的结果
 */
export function recipientFormOptionOf(option, statusOptions) {
  // 字典是异步加载的；空表时用与 `common_status` 一致的两项兜底，而不是渲染空单选。
  const statusDic = statusOptions.length > 0
    ? statusOptions.map((item) => ({ label: item.label, value: item.value }))
    : [{ label: '启用', value: 1 }, { label: '停用', value: 0 }]

  let next = withColumnPatch(option, 'name', {
    placeholder: '请输入接收人姓名',
    rules: [{ required: true, message: '请输入接收人姓名', trigger: 'blur' }],
  })

  next = withColumnPatch(next, 'mobile', {
    placeholder: '选填，手机号或邮箱至少填写一项',
    maxlength: 32,
  })
  next = withRules(next, 'mobile', [
    { validator: contactValidator, trigger: CONTACT_TRIGGER },
    { pattern: MOBILE_PATTERN, message: '请输入正确的手机号码', trigger: 'blur' },
  ])

  next = withColumnPatch(next, 'email', {
    // 契约只说「字符串」，这里保留旧表单的 `<input type="email">`（Avue 的 input
    // 组件在 `type === 'email'` 时会把原生 `type` 设成 email）。
    type: 'email',
    placeholder: '选填，手机号或邮箱至少填写一项',
    maxlength: 100,
  })
  next = withRules(next, 'email', [
    { validator: contactValidator, trigger: CONTACT_TRIGGER },
    { type: 'email', message: '请输入正确的邮箱地址', trigger: CONTACT_TRIGGER },
  ])

  // 契约里 status 的 `formControl` 是 null（默认 input），文案是「请输入状态」。
  // 这里整体替换成交互：单选按钮 + 字典文案 + 「请选择」。
  next = withColumnPatch(next, 'status', {
    type: 'radio',
    button: true,
    border: true,
    dicData: statusDic,
    rules: [{ required: true, message: '请选择状态', trigger: 'change' }],
  })

  return next
}
