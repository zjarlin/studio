/** 左侧清单每页条数：一屏大约放得下 12 条（每条两行 + 分类标签），留出分页条后取 12。 */
export const MODEL_PAGE_SIZE = 12

/**
 * 模型素材目录的纯函数部分：不碰 `import.meta.glob`，也不读磁盘。
 *
 * 拆开的原因是测试：`node --test` 里没有 Vite 的 glob 与 `?raw` 加载器，
 * 把这两样留在同一文件会让「目录怎么拼」这条最容易被改坏的规则无法验证。
 * 浏览器侧的装配见 `models.catalog.mjs`。
 */

/** 人类可读分类名。素材包只给英文 `cat`，中文标签在这里补齐。 */
export const CATEGORY_LABELS = {
  pump: '泵',
  valve: '阀门',
  pipe: '管道与管件',
  tank: '罐体容器',
  heat: '换热与加热',
  motor: '电机与传动',
  fan: '风机与通风',
  meter: '仪表与传感',
  conveyor: '输送与上料',
  device: '其它设备',
  schematic: '工艺流程示意'
}

/**
 * glob 键归一到素材包相对路径（`glb/<cat>/<slug>.glb`），用来和清单的 `glb` 字段对齐。
 *
 * 键的字面形状取决于谁来解析这条 glob，两种都真实存在：
 * - 宿主 Vite：别名先被解析成文件系统路径，键是相对导入者的路径，
 *   形如 `../studio/…/scada-resource/glb/pump/x.glb`；
 * - 单测与只配了别名的构建：键还带着别名，形如 `@scada-resource/glb/pump/x.glb`。
 *
 * 所以不能只剥前缀：按 `/glb/` 这一段切，两种写法自然收敛到同一结果，
 * 也顺带吃掉别名前缀里可能出现的任何目录名。切不到 `glb` 段时退回文件名，
 * 宁可让这个条目归到未分类，也不要让 `split` 出来的一堆路径段当分类标签。
 */
export function relativePathOf(moduleKey) {
  const segments = String(moduleKey ?? '').split('/')
  // 取最后一个 `glb` 段：素材包自己的目录名也可能叫 glb，靠后那个才是根。
  const root = segments.lastIndexOf('glb')
  if (root >= 0) return segments.slice(root).join('/')
  return segments.pop() ?? ''
}

/** 去扩展名的文件名，作为没有清单条目时的兜底名称与搜索键。 */
export const slugOf = (moduleKey) => (String(moduleKey ?? '').split('/').pop() ?? '').replace(/\.glb$/i, '')

/**
 * 生成模型条目。
 *
 * 按 `path` 而不是按 URL 去重：素材里存在逐字节相同的文件
 * （`meter/flowmeter.glb` 与 `meter/electromagnetic-flowmeter.glb`），
 * 它们是不同素材名、各有清单条目，合并会让其中一个从列表里消失。
 */
export function buildModelCatalog({ urls, targets = [], labels = CATEGORY_LABELS }) {
  const byPath = new Map(targets.filter((item) => item?.glb).map((item) => [item.glb, item]))
  const models = []
  for (const [moduleKey, url] of Object.entries(urls ?? {})) {
    const path = relativePathOf(moduleKey)
    const slug = slugOf(moduleKey)
    if (!slug || typeof url !== 'string' || !url) continue
    const target = byPath.get(path)
    const segments = path.split('/')
    // `glb/<cat>/<slug>.glb`；少于三段（或压根不是 `glb/` 开头）按未分类处理。
    const cat = segments[0] === 'glb' && segments.length >= 3 ? segments[1] : ''
    models.push({
      /** 稳定标识：素材包内相对路径，与清单 `glb` 字段同形，不随构建哈希变化。 */
      id: path,
      slug,
      cat,
      category: labels[cat] ?? cat ?? '未分类',
      name: target?.name ?? slug,
      /** 有清单条目说明它是「正式素材」，没有的是磁盘上的临时产物。 */
      listed: Boolean(target),
      url
    })
  }
  models.sort((left, right) => {
    if (left.cat !== right.cat) return left.cat.localeCompare(right.cat)
    return left.name.localeCompare(right.name, 'zh-Hans-CN')
  })
  return models
}

/** 分类汇总，供筛选使用；顺序按出现顺序（`models` 已按 cat 排序）。 */
export function groupModels(models) {
  const groups = []
  const seen = new Map()
  for (const model of models ?? []) {
    let group = seen.get(model.cat)
    if (!group) {
      group = { cat: model.cat, label: model.category, models: [] }
      seen.set(model.cat, group)
      groups.push(group)
    }
    group.models.push(model)
  }
  return groups
}

/** 按关键字与分类筛选；关键字同时匹配名称与文件名（英文名更好打）。 */
export function filterModels(models, { keyword = '', cat = '' } = {}) {
  const needle = keyword.trim().toLowerCase()
  return (models ?? []).filter((model) => {
    if (cat && model.cat !== cat) return false
    if (!needle) return true
    return model.name.toLowerCase().includes(needle) || model.slug.toLowerCase().includes(needle)
  })
}

/**
 * 左侧清单的分页切片。
 *
 * 模型素材有 99 条（每个模型两行名称 + 分类标签，一屏只放得下 12 条左右）：
 * 不分页时这一列是四千多像素高，整页被它撑长，右侧三维视口跟着滚出视口。
 * 分页把「共多少、在第几屏」写在栏底，和右侧卡片矩阵的分页条是同一个心智模型。
 *
 * 边界落在**筛选后的列表**上（`filterModels` 的输出），所以改关键字/分类后
 * 页码要回到第 1 页由调用方负责 —— 这里只保证「给的页码越界时收敛，不返回空白页」。
 */
export function pageModels(models, page, size = MODEL_PAGE_SIZE) {
  const list = Array.isArray(models) ? models : []
  const perPage = Number.isInteger(size) && size > 0 ? size : MODEL_PAGE_SIZE
  const total = list.length
  const pageCount = Math.max(1, Math.ceil(total / perPage))
  const wanted = Number.isFinite(page) ? Math.trunc(page) : 1
  const current = Math.min(Math.max(1, wanted), pageCount)
  const start = (current - 1) * perPage
  return {
    items: list.slice(start, start + perPage),
    page: current,
    pageCount,
    total,
    /** 本页第一条在整个列表里的序号（1 起）；空列表为 0。 */
    start: total === 0 ? 0 : start + 1,
    end: Math.min(start + perPage, total)
  }
}

/** 某条素材所在的页序号（1 起）；不在列表里为 0。 */
export function pageOfModel(models, id, size = MODEL_PAGE_SIZE) {
  const list = Array.isArray(models) ? models : []
  const index = list.findIndex((model) => model.id === id)
  if (index < 0) return 0
  const perPage = Number.isInteger(size) && size > 0 ? size : MODEL_PAGE_SIZE
  return Math.floor(index / perPage) + 1
}
