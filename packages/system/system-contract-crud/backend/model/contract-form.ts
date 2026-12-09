/**
 * 契约 `properties` → **Avue 表单** option 的纯投影。
 *
 * ## 为什么这条投影必须住在后端
 *
 * 页面要知道「这张表有哪些字段、哪个必填、控件是什么、顺序怎么排」，这些事实
 * 全在 `lowcode_runtime_contract.route_config.properties` 里。让每个页面自己抄一遍
 * `name/email/mobile/status`，等于把契约复制到前端 —— 契约改了（加字段、改必填、
 * 改长度）页面不会跟着变，而症状是「表单项少了 / 还能提交空值」，没有任何报错。
 *
 * 所以这里只做**一次**映射：装配期把契约读成一份窄化的表单契约，本文件再把它
 * 拍成 Avue 认识的 `option.column[]`。前端拿到的是数据，不是判断。
 *
 * 这里刻意不依赖完整的 `ContractCrudSpec`：那份规格只代表「由本包接管 CRUD 的
 * 模型」，而 `iotScadaAsset` 这类真实契约虽然 `enabledOperations` 为空、仍需要
 * 供手写页面读取表单字段。把两件事合成一种类型，会让一次表单查询重新依赖 CRUD 清单。
 *
 * ## 为什么只映射「有把握」的那几位
 *
 * 契约的 `formControl` 是一个开放词表（`input` / `select` / `image-upload` /
 * `json-editor` / `codec-capability-select` …）。Avue 的 `type` 是另一套词表，
 * 两边**没有全序对应**：把 `image-upload` 硬翻成 `upload` 会让一个专有控件悄悄
 * 退化成裸上传框。所以只有确定同义的那几个才设 `type`；其余原值保留在
 * `x-formControl` 上，留给将来的自定义渲染或人工排查 —— 宁可不渲染，也不猜。
 *
 * ## 顺序：契约的 `orderNo` 是升序，Avue 的 `order` 是降序
 *
 * Avue 3.10 对 `option.column` 的排序是 `(b.order || 0) - (a.order || 0)`
 * （`element-plus/form/index2.mjs`）—— **数值大的排前面**。契约的 `orderNo`
 * 语义相反（小的在前，`0` 表示未设置）。直接把 `orderNo` 塞进 `order` 会让
 * `name(10) / email(20) / mobile(30)` 渲染成 `mobile → email → name`。
 *
 * 所以先按 `orderNo` 升序排好（`0` 视为最后，同值保持声明序），再给每列赋
 * **递减**的 `order`（`(n - index) * 10`）。这样 Avue 的降序排序刚好还原成
 * 我们排好的顺序，且跨列留出 10 的间隔方便调用方插列。
 */
import type { ContractProperty } from './contract-spec.ts'

/** 一列在 Avue 表单里的形状（只列本投影会写的键，其余由调用方叠加）。 */
export interface ContractFormColumn extends Record<string, unknown> {
  prop: string
  label: string
  order: number
  type?: string
  maxlength?: number
  showWordLimit?: boolean
  rules?: readonly Record<string, unknown>[]
  addDisabled?: boolean
  editDisabled?: boolean
  dicData?: readonly ContractFormDictionaryItem[]
  /** 多选控件的 Avue 标记；单选或其他控件不写。 */
  multiple?: boolean
  /** 契约原始 `formControl`，仅在无法安全映射时保留，供自定义渲染读取。 */
  'x-formControl'?: string
}

/** 一份可直接喂给 `avue-form` 的 option。 */
export interface ContractFormOption {
  readonly modelCode: string
  readonly displayName: string
  readonly option: { readonly column: readonly ContractFormColumn[] }
}

/**
 * 生成表单所需的契约半边。
 *
 * 刻意不写成 `ContractCrudSpec`：表单只读 `modelCode` / `displayName` /
 * `properties`，而 `/form-option` 还要服务不在本包 CRUD 清单里的真实契约
 * （例如手写资源 `iotScadaAsset`）。把参数收窄还能防止这里顺手用上
 * `columns` / `tenantProperty` 等只有 CRUD 目录才补齐的字段。
 */
export interface ContractFormSpec {
  readonly modelCode: string
  readonly displayName: string
  readonly properties: readonly ContractProperty[]
}

/** 字典查询结果里表单投影真正使用的一项（数据库交回的原文都是字符串）。 */
export interface ContractFormDictionaryEntry {
  readonly label: string
  readonly value: string
}

/** 投影后按契约属性类型归一的字典项，直接进 Avue `dicData`。 */
export interface ContractFormDictionaryItem {
  readonly label: string
  readonly value: string | number | boolean
}

/** `dictionaryCode` → 已排序的数据库原文；查询由服务负责。 */
export type ContractFormDictionaries = ReadonlyMap<string, readonly ContractFormDictionaryEntry[]>

/** 契约控件名 → Avue `type`。键统一大写比较，值原样写进 `type`。 */
const CONTROL_TYPES: Readonly<Record<string, string>> = {
  INPUT: 'input',
  TEXTAREA: 'textarea',
  SELECT: 'select',
  MULTI_SELECT: 'select',
  SWITCH: 'switch',
  INPUT_NUMBER: 'number',
  DATETIME: 'datetime',
  DATE: 'date',
  TIME: 'time',
  RADIO: 'radio',
  CHECKBOX: 'checkbox',
}

/** 已经就是 Avue 词表的小写写法：原样通过。 */
const PASSTHROUGH_TYPES: ReadonlySet<string> = new Set(Object.values(CONTROL_TYPES))

/** 选值类控件：必填文案说「请选择」，触发时机是 `change`。 */
const CHOICE_TYPES: ReadonlySet<string> = new Set([
  'select', 'radio', 'switch', 'date', 'datetime', 'time', 'checkbox',
])

/** 文本类控件：`maxlength` 与字数提示只对它们有意义。 */
const TEXT_TYPES: ReadonlySet<string> = new Set(['input', 'textarea'])

/**
 * 把一份规格投影成表单 option。
 *
 * 只取 `formVisible === true` 的属性：`id` / 审计字段 / `tenantId` / `deleted`
 * 在契约里都是 `formVisible: false`，它们由后端在写路径补齐，不该出现在表单上
 * （放上去用户能改，而 `createWritable: false` 又会被静默丢弃）。
 */
export function formOptionOf(
  spec: ContractFormSpec,
  dictionaries: ContractFormDictionaries = new Map(),
): ContractFormOption {
  const visible = orderedPropertiesOf(spec.properties)
  const total = visible.length
  const column = visible.map((property, index) => ({
    ...columnOf(property, dictionaries),
    // Avue 按 `order` **降序**排；这里给递减值以还原 orderNo 升序（见文件头）。
    order: (total - index) * 10,
  }))
  return {
    modelCode: spec.modelCode,
    displayName: spec.displayName,
    option: { column },
  }
}

/**
 * 按契约 `orderNo` 升序，`0`（未设置）排最后，同值保持声明序。
 *
 * `Array.prototype.sort` 在 ES2019 之后是稳定排序，所以同值项不需要额外的
 * 序号字段。`0` 排最后而不是最前：契约里 `status` 的 `orderNo` 就是 `0`，
 * 而在 JVM 的表单上它排在业务字段之后。
 */
function orderedPropertiesOf(properties: readonly ContractProperty[]): readonly ContractProperty[] {
  const weight = (property: ContractProperty): number =>
    property.orderNo === 0 ? Number.POSITIVE_INFINITY : property.orderNo
  return properties
    .filter((property) => property.formVisible)
    .sort((left, right) => weight(left) - weight(right))
}

/** 单个属性 → 一列（`order` 先占位 0，由调用方按排好的顺序统一覆盖）。 */
function columnOf(
  property: ContractProperty,
  dictionaries: ContractFormDictionaries,
): ContractFormColumn {
  const label = labelOf(property)
  const control = normalizedControlOf(property.formControl)
  const type = avueTypeOf(control)
  const column: ContractFormColumn = { prop: property.name, label, order: 0 }
  if (type !== null) {
    column.type = type
    if (control === 'MULTI_SELECT') {
      column.multiple = true
    }
    if (TEXT_TYPES.has(type)) {
      column.showWordLimit = true
    }
  } else if (property.formControl !== null && property.formControl.trim() !== '') {
    // 未知控件：不设 `type`（Avue 回落到 input），但把原值留下，别让信息在投影里丢掉。
    column['x-formControl'] = property.formControl
  }
  if (property.maxLength !== null) {
    column.maxlength = property.maxLength
  }
  const choices = dictionaryOf(property, dictionaries)
  if (choices !== undefined) {
    column.dicData = choices
  }
  if (property.required) {
    // 多选控件的底层类型也是 select；是否需要说「请选择」看归一后的契约控件。
    const choice = control === 'MULTI_SELECT' || (type !== null && CHOICE_TYPES.has(type))
    column.rules = [{
      required: true,
      message: `${choice ? '请选择' : '请输入'}${label}`,
      trigger: choice ? 'change' : 'blur',
    }]
  }
  if (!property.createWritable) {
    column.addDisabled = true
  }
  if (!property.updateWritable) {
    column.editDisabled = true
  }
  return column
}

/** 标签去尾句号（契约把 `label` 写成「状态。」这种句子），缺省回落到属性名。 */
function labelOf(property: ContractProperty): string {
  const text = property.label ?? property.name
  return text.replace(/[。.]$/, '')
}

/** 先去掉契约里大小写/空白的噪声，后续判据只看归一后的值。 */
function normalizedControlOf(control: string | null): string | null {
  if (control === null) {
    return null
  }
  const text = control.trim()
  if (text === '') {
    return null
  }
  // 映射表统一用大写键，而 `control === 'MULTI_SELECT'` 这种判据只看归一值。
  // 小写 `input` 归一成 `INPUT` 后同样由映射表转回 Avue 的 `input`。
  // 连字符控件名（`multi-select`）也必须归一成映射表使用的下划线写法。
  return text.toUpperCase().replaceAll('-', '_')
}

/** 归一后的契约控件 → Avue `type`；无法确定同义时给 `null`（不写 `type`）。 */
function avueTypeOf(control: string | null): string | null {
  return control === null ? null : CONTROL_TYPES[control] ?? null
}

/**
 * `enumValues` / `dictionaryCode` → `dicData`。
 *
 * 字典码优先：运行期字典能在不改契约的情况下调整可选值，而内联枚举是契约自带的
 * 固定约束。字典码存在但当前没有可用项时返回空数组，保留「控件仍应渲染成选择器」
 * 的事实；没有字典查询结果时才回落到 `enumValues`。
 *
 * 契约里的值统一是文本，而真实属性的类型仍在：`integer` 的选项必须给数字
 * `value`，否则 Avue 用 `===` 比较时，库里的 `3` 与字典里的 `"3"` 不会选中。
 */
function dictionaryOf(
  property: ContractProperty,
  dictionaries: ContractFormDictionaries,
): readonly ContractFormDictionaryItem[] | undefined {
  if (property.dictionaryCode !== null) {
    const items = dictionaries.get(property.dictionaryCode)
    if (items !== undefined) {
      return items.map((item) => ({
        label: item.label,
        value: dictionaryValueOf(property, item.value),
      }))
    }
  }
  if (property.enumValues.length > 0) {
    return property.enumValues.map((value) => ({
      label: value,
      value: enumValueOf(property, value),
    }))
  }
  return undefined
}

/**
 * 字典里的十进制文本按契约属性类型归一。
 *
 * 数组属性看 `arrayItemType`，例如 `receiveTypes` 的字典项是整数。编号类值只接受
 * 安全整数，超出范围时保留十进制文本，避免把无法精确表示的编号静默舍入。
 * 布尔字典的文本只认 `true` / `1`，与旧协议的回显取值一致。
 */
function dictionaryValueOf(
  property: ContractProperty,
  raw: string,
): string | number | boolean {
  const itemType = property.type === 'array' ? property.arrayItemType : property.type
  if (itemType === 'boolean') {
    return raw === 'true' || raw === '1'
  }
  if (itemType !== 'integer' && itemType !== 'number') {
    return raw
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
    return raw
  }
  const value = Number(raw)
  if (itemType === 'integer' && !Number.isSafeInteger(value)) {
    return raw
  }
  return value
}

/**
 * 契约内联枚举文本转成 Avue 选项值。
 *
 * 旧投影只把整数列的「看起来像整数」文本转成 number；小数与布尔列保持文本。
 * 这个口径不能和运行期字典共用：字典值来自数据库、字段类型仍按契约归一，
 * 而内联枚举要维持既有 JVM 响应形状。
 */
function enumValueOf(property: ContractProperty, text: string): string | number {
  if (property.type === 'integer' && /^-?\d+$/.test(text)) {
    const value = Number(text)
    if (Number.isSafeInteger(value)) {
      return value
    }
  }
  return text
}
