// 文档目录的**元数据**与纯函数：登记了哪些 README、怎么分组、文档里的相对链接怎么解析。
//
// 只放数据与纯函数，不碰 `import.meta.glob` —— 那样才能用 `node --test` 直接跑。
// 真正的 glob（README 原文与截图 URL）在 `doc-sources.ts`，页面与它同切片，不跨包复用。

/**
 * 文档清单。
 *
 * `doc` 是相对 `studio/packages/common/components` 的路径，也是站内文档的标识
 * （`?doc=finder/README.md`）。顺序就是侧栏顺序：能力底座在前，业务耦合高的在后。
 *
 * 只登记**包自己的** README：`frontend/composition/README.md` 这类子模块说明读者从组件库入口
 * 找不到它们，所以不登记。图元夹具早已搬出源码树（现居 `migrations/fixtures/`），这里不再需要排除。
 */
export const DOC_MODEL = [
  {
    doc: 'ui-foundation/README.md',
    package: 'ui-foundation',
    packageLabel: 'ui-foundation · 纯函数与类型',
    packageSummary: '与组件像素无关的断言、id、JSON、分页、颜色、CSS 变量、时间格式化与通用类型。',
    title: '包说明',
    summary: '为什么单独成包、按职责分组的目录、最小使用与边界。'
  },
  {
    doc: 'icon-rail/README.md',
    package: 'icon-rail',
    packageLabel: 'icon-rail · 竖向图标导轨',
    packageSummary: '根级切换：一列等宽按钮只有一项选中，图标与文字由插槽决定。',
    title: '组件说明',
    summary: 'props / 事件 / 插槽表，键盘漫游与三种形态截图。'
  },
  {
    doc: 'finder/README.md',
    package: 'finder',
    packageLabel: 'finder · 分栏浏览',
    packageSummary: 'macOS Finder 式分栏：选中路径即数据，只认 id / label / children。',
    title: '组件说明',
    summary: '为什么不用卡片矩阵、空目录、键盘、与 IconRail 组合、样式令牌。'
  },
  {
    doc: 'canvas-kernel/README.md',
    package: 'canvas-kernel',
    packageLabel: 'canvas-kernel · 画布内核',
    packageSummary: 'LeaferJS 画布生命周期、图元插件契约与模板 / HTML 图元编译器。',
    title: '包说明',
    summary: '图元模板语法、运行态求值、HTML 图元的两条渲染路径与体积边界。'
  },
  {
    doc: 'large-screen-cockpit/README.md',
    package: 'large-screen-cockpit',
    packageLabel: 'large-screen-cockpit · 驾驶舱槽位',
    packageSummary: '首屏「画哪一份画面」的选择与呈现器 SPI；不实现任何画面渲染。',
    title: '包说明',
    summary: '一分钟接入、呈现器怎么写才可装卸、三种首屏状态与偏好存储。'
  },
  {
    doc: 'large-screen-cockpit/frontend/components/cockpit-panel/README.md',
    package: 'large-screen-cockpit',
    packageLabel: 'large-screen-cockpit · 驾驶舱槽位',
    packageSummary: '首屏「画哪一份画面」的选择与呈现器 SPI；不实现任何画面渲染。',
    title: 'CockpitPanel',
    summary: '首屏面板：按偏好选呈现器，canvas / fallback / empty 三种状态。'
  },
  {
    doc: 'large-screen-cockpit/frontend/components/cockpit-settings/README.md',
    package: 'large-screen-cockpit',
    packageLabel: 'large-screen-cockpit · 驾驶舱槽位',
    packageSummary: '首屏「画哪一份画面」的选择与呈现器 SPI；不实现任何画面渲染。',
    title: 'CockpitSettings',
    summary: '设置中心里的「驾驶舱」页签：列画面、选画面、恢复默认。'
  },
  {
    doc: 'online-openapi/README.md',
    package: 'online-openapi',
    packageLabel: 'online-openapi · 接口资产',
    packageSummary: '接口资产的编辑、OpenAPI / curl 导入与在线取值；包内不发 HTTP。',
    title: '包说明',
    summary: '入口清单、端口注入方向、永不重复建接口的同步规则。'
  },
  {
    doc: 'mobile-components/okm-nav-bar/README.md',
    package: 'mobile-components',
    packageLabel: 'mobile-components · 移动端通用件',
    packageSummary: '只服务移动壳页面的通用组件，Vant 由宿主全局注册。',
    title: 'OkmNavBar',
    summary: '移动端导航栏：标题、返回键与默认返回行为。'
  }
]

/** 包分组的顺序：同一包的文档连续出现，按 `DOC_MODEL` 首次出现的顺序。 */
export function packageGroups(model = DOC_MODEL) {
  const groups = []
  const index = new Map()
  for (const entry of model) {
    let group = index.get(entry.package)
    if (group === undefined) {
      group = {
        id: entry.package,
        label: entry.packageLabel,
        summary: entry.packageSummary,
        docs: []
      }
      index.set(entry.package, group)
      groups.push(group)
    }
    group.docs.push({ id: entry.doc, label: entry.title, summary: entry.summary })
  }
  return groups
}

/** 分栏浏览的节点：根层是包，第二层是文档。只认 `id` / `label` / `children`。 */
export function finderItems(model = DOC_MODEL) {
  return packageGroups(model).map((group) => ({
    id: group.id,
    label: group.label,
    children: group.docs.map((doc) => ({ id: doc.id, label: doc.label }))
  }))
}

/** 按文档标识取登记项；未收录返回 `undefined`。 */
export function docEntry(docId, model = DOC_MODEL) {
  return model.find((entry) => entry.doc === docId)
}

/** 包的文档数：总览卡片与标题栏统计共用一份口径。 */
export function countOf(model = DOC_MODEL) {
  return { packages: packageGroups(model).length, docs: model.length }
}

/** POSIX 风格归一化：去掉 `.`，消掉 `..`，前导 `..` 保留（越界即越出文档根）。 */
export function normalizePath(path) {
  const out = []
  for (const segment of String(path).split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (out.length === 0) out.push('..')
      else if (out[out.length - 1] === '..') out.push('..')
      else out.pop()
      continue
    }
    out.push(segment)
  }
  return out.join('/')
}

/** 以文档所在目录为基准解析相对路径；外链与锚点原样返回。 */
export function resolveRelative(docId, href) {
  const target = String(href ?? '').trim()
  if (target === '' || target.startsWith('#')) return target
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target
  const dir = docId.includes('/') ? docId.slice(0, docId.lastIndexOf('/')) : ''
  const [pathPart, hash = ''] = target.split('#')
  const [cleanPath, query = ''] = pathPart.split('?')
  const resolved = normalizePath(dir ? `${dir}/${cleanPath}` : cleanPath)
  return [resolved, query ? `?${query}` : '', hash ? `#${hash}` : ''].join('')
}

/**
 * 文档里的链接分类。
 *
 * - `doc`：指向站内已登记的 README，点击后切换文档（保留 hash 作为页内锚点）；
 * - `external`：http(s) / mailto，新窗口打开；
 * - `asset`：指向仓内文件但不是站内文档（源码、目录、未登记的 README）——
 *   站内没有源码浏览器，渲染成一个不可点的代码样式片段并附上路径；
 * - `anchor`：页内锚点。
 *
 * 判据只读「登记表 + 归一化路径」，所以未登记的相对链接不会悄悄变成 404 链接。
 */
export function classifyHref(docId, href, model = DOC_MODEL) {
  const target = String(href ?? '').trim()
  if (target.startsWith('#')) return { kind: 'anchor', hash: target.slice(1) }
  if (/^(?:https?:|mailto:)/i.test(target)) return { kind: 'external', href: target }
  if (!target) return { kind: 'asset', path: '' }
  const resolved = resolveRelative(docId, target)
  const [path, hash = ''] = resolved.split('#')
  const docIds = new Set(model.map((entry) => entry.doc))
  if (docIds.has(path)) return { kind: 'doc', doc: path, hash }
  return { kind: 'asset', path }
}

/**
 * 图片地址：README 里的 `./docs/x.png` 解析成相对 `common/components` 的键，
 * 由调用方去 glob 出来的资源表里查真实 URL。查不到就返回 `undefined`，页面回落成 alt 文本。
 */
export function resolveImageKey(docId, src, images = {}) {
  const target = String(src ?? '').trim()
  if (!target) return undefined
  if (/^(?:https?:|data:)/i.test(target)) return target
  const resolved = resolveRelative(docId, target)
  return Object.hasOwn(images, resolved) ? images[resolved] : undefined
}
