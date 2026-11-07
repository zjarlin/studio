// 丰富的图形对象（白皮书 §5.7.1）：图元、控件与图库，用于构成画面。
// 图元：十余种基本图形；控件：数十种基础控件与复杂数据展示控件；图库：30+ 分类、2000+ 素材，
// 含带动画/功能逻辑的图形，仅需关联变量即可使用。内核负责目录、组合与变量绑定校验；纯计算，
// 不接触 DOM、真实资源库与后端。

/** 基本图元：白皮书列出的十余种。 */
export const PRIMITIVES = [
  { code: 'TEXT', label: '文本', geometry: ['x', 'y'] },
  { code: 'LINE', label: '直线', geometry: ['x1', 'y1', 'x2', 'y2'] },
  { code: 'PLUMB', label: '铅垂线', geometry: ['x', 'y1', 'y2'] },
  { code: 'RECT', label: '矩形', geometry: ['x', 'y', 'width', 'height'] },
  { code: 'ROUND_RECT', label: '圆角矩形', geometry: ['x', 'y', 'width', 'height', 'radius'] },
  { code: 'ELLIPSE', label: '椭圆', geometry: ['cx', 'cy', 'rx', 'ry'] },
  { code: 'SECTOR', label: '扇形', geometry: ['cx', 'cy', 'radius', 'startAngle', 'endAngle'] },
  { code: 'POLYGON', label: '多边形', geometry: ['points'] },
  { code: 'POLYLINE', label: '多折线', geometry: ['points'] },
  { code: 'BEZIER', label: '贝塞尔曲线', geometry: ['start', 'controls', 'end'] },
  { code: 'IMAGE', label: '图片', geometry: ['x', 'y', 'width', 'height', 'src'] },
  { code: 'PATH', label: '任意路径', geometry: ['path'] }
]

/** 控件：基础控件与复杂数据展示控件。 */
export const CONTROLS = [
  // 基础控件
  { code: 'EDIT', label: '编辑框', group: 'BASE' },
  { code: 'COMBO', label: '下拉框', group: 'BASE' },
  { code: 'TEXTAREA', label: '多行文本', group: 'BASE' },
  { code: 'TREE', label: '树形控件', group: 'BASE' },
  { code: 'VECTOR_IMAGE', label: '矢量图', group: 'BASE' },
  { code: 'IMAGE_BUTTON', label: '图片按钮', group: 'BASE' },
  { code: 'CHECKBOX', label: '复选框', group: 'BASE' },
  { code: 'RADIO', label: '单选框', group: 'BASE' },
  { code: 'LIST', label: '列表框', group: 'BASE' },
  { code: 'SLIDER', label: '滑块', group: 'BASE' },
  // 复杂数据展示控件
  { code: 'BAIDU_GIS', label: '百度 GIS', group: 'DATA' },
  { code: 'QRCODE', label: '二维码', group: 'DATA' },
  { code: 'PDF', label: 'PDF', group: 'DATA' },
  { code: 'MEDIA', label: '媒体播放', group: 'DATA' },
  { code: 'CAROUSEL', label: '轮播图', group: 'DATA' }
]

/** 图库分类：白皮书称 30 多种分类、2000 余个素材。 */
export const GALLERY_CATEGORIES = [
  '化工', '电力', '水务', '燃气', '石油', '冶金', '建材', '造纸', '制药', '食品',
  '纺织', '汽车', '机械', '电气', '仪表', '阀门', '泵', '风机', '换热', '储罐',
  '管道', '传动', '起重', '运输', '矿山', '环保', '暖通', '消防', '安防', '交通',
  '楼宇', '农业', '医疗', '能源', '其它'
]

const PRIMITIVE_SET = new Map(PRIMITIVES.map((item) => [item.code, item]))
const CONTROL_SET = new Map(CONTROLS.map((item) => [item.code, item]))
const CATEGORY_SET = new Set(GALLERY_CATEGORIES)

/** 图元目录与查询。 */
export function listPrimitives() {
  return PRIMITIVES.map((item) => ({ ...item }))
}

export function describePrimitive(code) {
  const primitive = PRIMITIVE_SET.get(String(code ?? '').toUpperCase())
  return primitive ? { ...primitive } : null
}

/** 控件目录：可按基础/复杂分组筛选。 */
export function listControls(group) {
  if (group === undefined || group === null || group === '') return CONTROLS.map((item) => ({ ...item }))
  const value = String(group).toUpperCase()
  if (!['BASE', 'DATA'].includes(value)) throw new Error(`未知控件分组：${group}`)
  return CONTROLS.filter((item) => item.group === value).map((item) => ({ ...item }))
}

export function describeControl(code) {
  const control = CONTROL_SET.get(String(code ?? '').toUpperCase())
  return control ? { ...control } : null
}

/**
 * 定义图库素材：可含动画/功能逻辑，仅需关联变量即可使用。
 * @param input { code, name, category, primitives?, animations?, bindings?, logic? }
 */
export function defineGalleryItem(input) {
  const code = requireText(input?.code, '图库素材缺少编码')
  const category = requireText(input?.category, '图库素材缺少分类')
  if (!CATEGORY_SET.has(category)) throw new Error(`未知图库分类：${input?.category}`)
  const primitives = (input?.primitives ?? []).map((item) => {
    const primitive = describePrimitive(item?.primitive)
    if (!primitive) throw new Error(`未知图元：${item?.primitive}`)
    return { primitive: primitive.code, geometry: item?.geometry ?? {} }
  })
  if (primitives.length === 0) throw new Error('图库素材至少需要一个图元')
  return {
    code,
    name: input?.name ?? code,
    category,
    primitives,
    // 动画：如旋转/闪烁，仅需关联变量即可驱动。
    animations: (input?.animations ?? []).map((animation) => normalizeAnimation(animation)),
    // 变量绑定：素材使用时只需指定这些变量。
    bindings: (input?.bindings ?? []).map((item) => requireText(item, '图库绑定名不合法')),
    // 功能逻辑：如按变量切换外观。
    logic: input?.logic ?? null
  }
}

function normalizeAnimation(animation) {
  const code = requireText(animation?.kind, '动画缺少类型').toUpperCase()
  if (!['ROTATE', 'BLINK', 'MOVE', 'SCALE', 'COLOR'].includes(code)) throw new Error(`未知图库动画：${animation?.kind}`)
  const trigger = animation?.trigger ?? null
  if (trigger !== null && typeof trigger !== 'string') throw new Error('动画触发变量名必须是字符串')
  return { kind: code, trigger }
}

/** 图库注册表：内置素材 + 自定义素材，按分类检索，仅需关联变量即可用。 */
export function createGallery(builtin = []) {
  const items = new Map()
  for (const item of builtin) {
    const entry = defineGalleryItem(item)
    items.set(entry.code, entry)
  }
  return {
    define(item) {
      const entry = defineGalleryItem(item)
      if (items.has(entry.code)) throw new Error(`图库素材已存在：${entry.code}`)
      items.set(entry.code, entry)
      return entry.code
    },
    get(code) {
      return items.get(String(code ?? '')) ?? null
    },
    byCategory(category) {
      return [...items.values()].filter((item) => item.category === String(category)).map(summarize)
    },
    list() {
      return [...items.values()].map(summarize)
    },
    /** 图库统计：素材总数与分类数。 */
    summary() {
      const byCategory = {}
      for (const item of items.values()) byCategory[item.category] = (byCategory[item.category] ?? 0) + 1
      return { total: items.size, categories: Object.keys(byCategory).length, byCategory }
    },
    /** 实例化：把素材的变量绑定替换为具体变量，返回可直接使用的图形对象。 */
    instantiate(code, bindings) {
      const item = items.get(String(code ?? ''))
      if (!item) throw new Error(`图库素材不存在：${code}`)
      const supplied = bindings ?? {}
      const unknown = Object.keys(supplied).filter((key) => !item.bindings.includes(key))
      if (unknown.length > 0) throw new Error(`未声明的图库绑定：${unknown.sort().join(', ')}`)
      const missing = item.bindings.filter((name) => supplied[name] === undefined)
      if (missing.length > 0) throw new Error(`缺少图库绑定：${missing.join(', ')}`)
      return { code: item.code, category: item.category, bindings: { ...supplied }, animations: item.animations.map((animation) => ({ ...animation })) }
    }
  }
}

function summarize(item) {
  return { code: item.code, name: item.name, category: item.category, primitives: item.primitives.length, animations: item.animations.map((animation) => animation.kind), bindings: [...item.bindings] }
}

/** 目录摘要：图元/控件/图库分类的数量。 */
export function catalogSummary() {
  return {
    primitives: PRIMITIVES.length,
    controls: CONTROLS.length,
    baseControls: CONTROLS.filter((item) => item.group === 'BASE').length,
    dataControls: CONTROLS.filter((item) => item.group === 'DATA').length,
    galleryCategories: GALLERY_CATEGORIES.length
  }
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
