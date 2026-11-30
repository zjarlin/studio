// 图元分类词典与两级分组（纯数据 + 纯函数，零 Vue、零 i18n、零 HTTP）。
//
// 为什么放在 kernel：`category` 与 `equipmentType` 是**图元定义的一部分**
// （`validateSymbolDefinition` 已经在校验这两个字段），而中文名要同时被画布调色板
// （`scada-editor`）、图元工坊（`scada-symbols`）与工作台左列（`scada-ui`）使用。
// 这三个包都依赖 kernel，谁都不该反向依赖另一个 —— 早先中文映射只存在于
// `scada-editor/frontend/graphics/messages.ts`（local scope 的 vue-i18n），
// 于是图元工坊里 579 张卡片的副标题一直是原始键 `treatment / valves / machines / vessels`。
//
// 这里只给**键与默认中文**：需要英文或用户自定义文案的宿主在查表后自行覆盖，
// `groupSymbols()` 的 `categoryLabel` / `equipmentLabel` 选项就是那个覆盖口。

/**
 * 分类键 → 中文名。
 *
 * 键集合来自 `canvas-kernel` 的 `SYMBOL_CATEGORIES`，外加两个历史键：
 * `page` 是「页面」类图元（库里现存一条 `category: '页面'`），`fbd` 是功能块图元。
 * 中文键（如库里那条 `页面`）原样透传，不在这里列 —— 见 `categoryLabel()`。
 */
export const SYMBOL_CATEGORY_LABELS = {
  treatment: '处理设备',
  machines: '泵与传动',
  vessels: '容器',
  valves: '阀门',
  instruments: '仪表',
  pipes: '管件',
  page: '页面',
  fbd: 'FBD'
}

/**
 * 分类的固定展示顺序。
 *
 * 不按名称排：`instruments`（102 条）与 `pipes`（98 条）按拼音会排在 `treatment` 前面，
 * 而自来水/污水专业的读图习惯是「先工艺设备、再机电、再管路仪表」。没列出的分类
 * （宿主自定义的）排在后面，按名称本地化排序。
 */
export const SYMBOL_CATEGORY_ORDER = [
  'treatment',
  'machines',
  'vessels',
  'valves',
  'instruments',
  'pipes',
  'page',
  'fbd'
]

/**
 * 设备族（`equipmentType`）→ 中文名。
 *
 * 与 `canvas-kernel` 的 `EQUIPMENT_TYPES` 是同一份名单：那份名单管「能不能声明」，
 * 这份管「怎么读」。两边不一致时以 `EQUIPMENT_TYPES` 为准，这里漏掉只会退回原始键。
 */
export const EQUIPMENT_TYPE_LABELS = {
  basin: '池体',
  'circular-basin': '圆池',
  tank: '储罐',
  pump: '泵',
  blower: '风机与压缩机',
  mixer: '搅拌',
  scraper: '输送与脱水',
  motor: '电机与传动',
  valve: '阀门',
  filter: '过滤与分离',
  'heat-exchanger': '换热',
  'cooling-tower': '冷却塔'
}

/**
 * 「分类 + 设备族」的组合名。
 *
 * 同一个 `equipmentType` 在不同分类下的内容可能完全不同：`tank` 在 `vessels` 下是
 * 78 个储罐，在 `treatment` 下却是加药撬、臭氧发生器、反渗透撬这类**成套装置**，
 * 在 `machines` 下又变成液压站、回转窑、蒸汽锅炉。只按设备族翻译会让这三组
 * 共用「储罐」这个明显错的标题，所以这里逐条给它们自己的名字。
 */
export const EQUIPMENT_GROUP_LABELS = {
  'treatment/tank': '罐与成套装置',
  'treatment/filter': '过滤与生化',
  'treatment/mixer': '搅拌与曝气',
  'treatment/scraper': '污泥处理',
  'treatment/blower': '燃烧与压缩',
  'treatment/heat-exchanger': '换热与蒸发',
  'machines/tank': '热工与液压',
  'machines/filter': '分离与除尘',
  'vessels/filter': '过滤罐'
}

const text = (value) => (typeof value === 'string' ? value.trim() : '')

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/**
 * 分类中文名；未收录的键原样返回。
 *
 * 原样返回是刻意的：用户可以在图元编辑器里把分类改成任意字符串（`maxlength: 40`），
 * 那类分类没有词典可查，显示原文比显示「未知分类」更有用。空串退回 `fallback`。
 */
export function categoryLabel(key, fallback = '') {
  const value = text(key)
  if (!value) return fallback
  return SYMBOL_CATEGORY_LABELS[value] ?? SYMBOL_CATEGORY_LABELS[value.toLowerCase()] ?? value
}

/** 设备族中文名；`category` 给定时优先取「分类 + 设备族」的组合名。 */
export function equipmentLabel(equipment, category = '', fallback = '') {
  const value = text(equipment)
  if (!value) return fallback
  const combined = EQUIPMENT_GROUP_LABELS[`${text(category).toLowerCase()}/${value}`]
  if (combined) return combined
  return EQUIPMENT_TYPE_LABELS[value] ?? value
}

/** 分类顺序号：词典里列出的按 `SYMBOL_CATEGORY_ORDER`，其余排到最后。 */
function categoryRank(key) {
  const index = SYMBOL_CATEGORY_ORDER.indexOf(text(key).toLowerCase())
  return index < 0 ? SYMBOL_CATEGORY_ORDER.length : index
}

/** 设备族顺序号：没列出的排在已列出的之后（按名称兜底，见 `compareLabels`）。 */
const EQUIPMENT_RANK = Object.keys(EQUIPMENT_TYPE_LABELS)
function equipmentRank(key) {
  const value = text(key)
  // 没有设备族的条目（「其他」这一格）永远排在最后：它是兜底，不是一族。
  if (!value) return EQUIPMENT_RANK.length + 1
  const index = EQUIPMENT_RANK.indexOf(value)
  return index < 0 ? EQUIPMENT_RANK.length : index
}

const compareLabels = (left, right) => left.localeCompare(right, 'zh-Hans-CN')

/**
 * 图元清单 → 两级分组。
 *
 * 输入只需 `category` 与 `equipmentType` 两个字段，其余字段原样带在 `items` 里返回，
 * 所以调用方（工坊的卡片列表、工作台左列的分栏）可以共用一个结果，不必各拍一次平。
 *
 * `groups` 只在该分类**真的能分**时给出：至少两个非空设备族。只有一个设备族时
 * 多插一层「阀门 › 阀门」纯属噪音，不如在分类下直接铺开 —— 这也是 `groups: []`
 * 的含义（平铺），不是「没有子族」。
 *
 * 排序：分类按 `SYMBOL_CATEGORY_ORDER`；子族按条数从多到少（同数时按设备族声明顺序、
 * 再按中文名）；未收录的键都排在后面，保证同一份数据每次渲染顺序一致。
 */
export function groupSymbols(items, options = {}) {
  const categoryOf = typeof options.categoryLabel === 'function' ? options.categoryLabel : categoryLabel
  const equipmentOf =
    typeof options.equipmentLabel === 'function' ? options.equipmentLabel : equipmentLabel
  // 分类里总有个别条目没声明设备族（比如 treatment 下 1 条没有 equipmentType）。
  // 一旦这个分类分了子族，它们必须有落脚处，否则 `flattenGroups` 会把它们漏掉。
  const otherLabel = typeof options.otherLabel === 'string' ? options.otherLabel : '其他'
  const list = Array.isArray(items) ? items : []
  const categories = new Map()
  for (const item of list) {
    const key = text(item?.category)
    if (!categories.has(key)) {
      categories.set(key, { key, label: categoryOf(key, key), items: [], groups: new Map() })
    }
    const category = categories.get(key)
    category.items.push(item)
    // 图元定义里这个字段叫 `equipmentType`；调用方也可以先拍平成 `equipment`。
    const equipment = text(item?.equipment ?? item?.equipmentType)
    if (!category.groups.has(equipment)) {
      category.groups.set(equipment, {
        key: equipment,
        label: equipmentOf(equipment, key, equipment),
        items: []
      })
    }
    category.groups.get(equipment).items.push(item)
  }
  const groups = [...categories.values()]
    .map((category) => {
      // 子族顺序按条数从多到少：同一分类里「占多数的是什么」才是读者要找的那一格。
      // 条数相同的再按设备族声明顺序、最后按中文名，保证同一份数据每次渲染顺序一致。
      // 没有设备族的那一格（`key === ''`，「其他」）无论多少条都压到最后：它是兜底，不是一族。
      const children = [...category.groups.values()].sort(
        (left, right) =>
          Number(!left.key) - Number(!right.key) ||
          right.items.length - left.items.length ||
          equipmentRank(left.key) - equipmentRank(right.key) ||
          compareLabels(left.label, right.label)
      )
      return {
        key: category.key,
        label: category.label,
        count: category.items.length,
        items: category.items,
        // 只有 0 或 1 个子族时不给中间层：一层的分类名已经说明了一切。
        groups:
          children.length > 1
            ? children.map((child) => ({
                ...child,
                label: child.key ? child.label : otherLabel,
                count: child.items.length
              }))
            : []
      }
    })
    .sort(
      (left, right) =>
        categoryRank(left.key) - categoryRank(right.key) || compareLabels(left.label, right.label)
    )
  return groups
}

/** 条目属于哪一级：给「按分类 + 设备族」拍平成一层清单的调用方（左列分栏）用。 */
export function flattenGroups(groups) {
  const flat = []
  for (const group of Array.isArray(groups) ? groups : []) {
    if (!group.groups.length) {
      for (const item of group.items) {
        flat.push({ ...item, categoryLabel: group.label, group: '', groupLabel: '' })
      }
      continue
    }
    for (const child of group.groups) {
      for (const item of child.items) {
        flat.push({ ...item, categoryLabel: group.label, group: child.key, groupLabel: child.label })
      }
    }
  }
  return flat
}

/** 分组是否真的分了子族（工坊用来决定要不要画小节，以及摘要里怎么说）。 */
export const hasSubgroups = (groups) =>
  (Array.isArray(groups) ? groups : []).some((group) => group.groups.length > 0)

export { isPlainObject }
