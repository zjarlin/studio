/**
 * 契约表单 option 的**前端纯逻辑**：把后端下发的 `option.column[]` 收成一份
 * 可以直接喂给 `avue-form` 的 `tableOption`，并提供不改入参的叠加工具。
 *
 * ## 为什么是纯 `.mjs`
 *
 * 这一层要被三条路径共用：
 *
 * 1. `MetadataForm.vue`（真挂载 Avue）；
 * 2. 业务页面在渲染前叠加自己的规则（`RecipientForm` 的跨字段校验、字典覆盖）；
 * 3. `node --test` —— 不需要浏览器就能验证「叠加不污染元数据」「内置按钮被关掉」
 *    这些不变量。
 *
 * 顺着这条线，本文件**不 import Vue、不 import Avue**：它只是对象与数组。
 *
 * ## 为什么每次都要深拷贝
 *
 * 后端下发的 option 会被同一个页面反复打开（每次 `open()` 一次）。直接改它会让
 * 第二次打开带着上一次的改动（比如某个字段被临时禁用），而这类「第一次正常、
 * 第二次怪」的缺陷最难查。所以所有导出函数都返回**新对象**，入参保持不变。
 */

/**
 * 深拷贝 option。
 *
 * 不能用 `structuredClone`：option 的 `rules` 里会有**函数**（跨字段 validator）
 * 与 **RegExp**（手机号 pattern），两者都会被 `structuredClone` 直接拒绝
 * （`DataCloneError`）。所以这里手写一份：普通对象与数组递归复制，函数 / RegExp /
 * Date 原样带走 —— 它们本来就该是共享引用。
 */
function clone(value) {
  if (value === null || typeof value !== 'object') {
    return value
  }
  if (value instanceof RegExp || value instanceof Date) {
    return value
  }
  if (Array.isArray(value)) {
    return value.map(clone)
  }
  const result = {}
  for (const [key, item] of Object.entries(value)) {
    result[key] = clone(item)
  }
  return result
}

/** 取一列；找不到给 undefined（调用方自己决定报错还是忽略）。 */
function columnOf(option, prop) {
  return columnListOf(option).find((column) => column?.prop === prop)
}

function columnListOf(option) {
  const column = option?.option?.column ?? option?.column
  return Array.isArray(column) ? column : []
}

/**
 * 把后端下发的表单 option 收成 Avue `tableOption`。
 *
 * - `menuBtn` / `submitBtn` / `emptyBtn` 一律关掉：按钮由宿主页面画（抽屉的
 *   取消 / 确定），Avue 自带的按钮会在表单底部多出一排，且提交语义与宿主不同。
 * - `boxType` 决定 `addDisabled` / `editDisabled` 哪一位生效（Avue 源码
 *   `vaildDisabled`），所以创建态与编辑态必须传对。
 * - `size` 显式给 `default`：`Avue Form` 会读 `this.$AVUE.formSize`，而
 *   `$AVUE` 只有在 `installRuntimeCrud(app)` 之后才存在。显式给值让「模块先于
 *   安装装配」的宿主也不会在计算属性里读到 `undefined`。
 */
export function formTableOptionOf(option, mode) {
  const source = clone(option ?? {})
  const table = clone(source.option ?? source)
  return {
    ...table,
    size: table.size ?? 'default',
    labelPosition: table.labelPosition ?? 'top',
    labelWidth: table.labelWidth ?? '120px',
    span: table.span ?? 24,
    boxType: mode === 'create' ? 'add' : 'edit',
    menuBtn: false,
    submitBtn: false,
    emptyBtn: false,
  }
}

/**
 * 覆盖一列的若干键（`patch` 里给了 `rules` 就是**替换**，没给则保留原规则）。
 *
 * 用在「契约元数据是基线、页面只改自己关心的一两位」的场景：比如把 `status`
 * 从默认 input 改成单选并挂字典，同时保留契约给的必填规则。
 */
export function withColumnPatch(option, prop, patch) {
  const next = clone(option ?? {})
  const target = columnOf(next, prop)
  if (target !== undefined) {
    Object.assign(target, patch)
  }
  return next
}

/**
 * 给一列**追加**规则（跨字段校验用）。
 *
 * 与 `withColumnPatch` 的区别只在 `rules`：这里把新规则接在契约规则之后，
 * 而不是替换 —— 「姓名必填」是契约给的，「手机号或邮箱至少一项」是页面加的，
 * 两条都必须生效。
 */
export function withRules(option, prop, rules) {
  const next = clone(option ?? {})
  const target = columnOf(next, prop)
  if (target !== undefined) {
    const current = Array.isArray(target.rules) ? target.rules : []
    target.rules = [...current, ...rules]
  }
  return next
}

/** 列出全部列（只读视图，供页面按 `prop` 派生下拉项等）。 */
export function columnsOf(option) {
  return columnListOf(option)
}

/**
 * 从调用方给的插槽名里挑出**真正会整列替换**的那几个。
 *
 * Avue 的 `avue-form` 判断整列替换读的是 `$slots[column.prop]`（见
 * `element-plus/form/index3.js` 里 `_ctx.$slots[column.prop]` 的三目）；
 * `<prop>-type`（`getSlotName(item, 'T')`）是**传给内置控件**的默认插槽 ——
 * 数字列走 `el-input-number`，它没有声明这个插槽，写 `#parentId-type` 会被静默丢弃，
 * 症状是「树没出现，渲染成了一个数字框」。所以这里只认列 `prop` 本身。
 */
export function columnSlotNamesOf(option, slotNames) {
  const props = new Set(
    columnListOf(option)
      .map((column) => String(column?.prop ?? ''))
      .filter(Boolean)
  )
  return [...slotNames].filter((name) => props.has(name))
}
