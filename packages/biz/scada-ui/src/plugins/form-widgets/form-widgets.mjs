// 运行态表单图元的数据契约：只做纯计算，不引用 Vue 与宿主状态。
// 表单结构就是一段 form-create 规则 JSON（`config.schema`），值不进画面文档，
// 而是由宿主在运行态按图元 id 存进 formStore —— 发布快照里没有用户输入。

export const FORM_WIDGET_SYMBOLS = {
  dynamicForm: 'dynamic-form'
}

export const FORM_WIDGET_CODES = Object.values(FORM_WIDGET_SYMBOLS)

/** 单份表单的字段数上限：与属性面板列表上限同一量级，避免图纸被写出失控体量。 */
export const FORM_SCHEMA_LIMIT = 200

/** 字段名规则与 runtime-state.mjs 的 FORM_KEY 第二段一致，两侧必须同源。 */
const FIELD = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/

/**
 * 校验并归一化表单结构：`config.schema` 是 form-create 的规则数组。
 *
 * 只保留契约要求的两个必填项（`type`、`field`），其余键原样透传：
 * form-create 的 `props` / `options` / `validate` 都要能落进图纸，
 * 逐字段白名单会把真实表单结构裁坏。
 */
export function formSchemaRules(schema) {
  if (schema == null) return []
  if (!Array.isArray(schema)) throw new Error('表单结构必须是规则数组')
  if (schema.length > FORM_SCHEMA_LIMIT) {
    throw new Error(`表单字段数超过上限 ${FORM_SCHEMA_LIMIT}`)
  }
  return schema.map((rule, index) => {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      throw new Error(`第 ${index + 1} 个表单字段必须是对象`)
    }
    const type = typeof rule.type === 'string' ? rule.type.trim() : ''
    if (!type || type.length > 40) {
      throw new Error(`第 ${index + 1} 个表单字段缺少控件类型`)
    }
    if (typeof rule.field !== 'string' || !FIELD.test(rule.field)) {
      throw new Error(`第 ${index + 1} 个表单字段的字段名不合法`)
    }
    return { ...rule, type }
  })
}

/** 表单里会被提交的字段名：显隐条件写 `<图元 id>#<字段名>` 时以此为准。 */
export function formSchemaFields(schema) {
  return formSchemaRules(schema).map((rule) => rule.field)
}

/** 提交按钮文案：显式关掉提交时返回空串，由宿主决定「不渲染提交」。 */
export function formSubmitText(config) {
  if (config?.showSubmit === false) return ''
  const text = typeof config?.submitText === 'string' ? config.submitText.trim() : ''
  return text || '提交'
}

export const FORM_WIDGET_DEFINITIONS = [
  {
    code: FORM_WIDGET_SYMBOLS.dynamicForm,
    name: '动态表单',
    category: '表单',
    // 420×320 足够放 3 行「标签在上」的输入框；字段多了靠页面层滚动，不靠缩放。
    width: 420,
    height: 320,
    ports: [],
    // 静态零件：没有注册组件的宿主、缩略图与 SVG 导出都按这张草图绘制。
    parts: [
      { id: 'frame', d: 'M 2 2 H 418 V 318 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      {
        id: 'fields',
        d: 'M 16 56 H 404 M 16 128 H 404 M 16 200 H 404',
        fill: 'none',
        stroke: 'outline',
        strokeWidth: 1
      },
      { id: 'submit', d: 'M 320 252 H 404 V 288 H 320 Z', fill: 'none', stroke: 'outline', strokeWidth: 1 }
    ]
  }
]
