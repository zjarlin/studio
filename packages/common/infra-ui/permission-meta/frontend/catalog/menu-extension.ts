// 内置的菜单贡献者：把模板里的 v-meta 解释成一棵「名字树」。
//
// 一句话规则：**页面的全部事实只写在它自己的 `v-meta` 里，没有任何旁路配置文件。**
// - 页面锚点：`{ parentName: '物联网', name: '规则引擎' }` 就是全部 —— 两项。
// - **URL = 文件位置**：`frontend/views/mobile/home/index.vue` 在「移动端」下 → 目录 `/mobile`、
//   页面 `/mobile/home`；`iot/assets/index.vue` 在「物联网」下 → `/iot/assets`。改中文菜单名不改 URL。
// - 要退出侧栏就写 `hidden`；要权限就写 `permission`；`path` / `parent` 是逃生口
//   （历史地址、或文件夹名表达不出想要的 URL 时才写）。
//   字段全集见 `meta-fields.ts` 的 `BUILTIN_META_FIELDS`，扩展可以 `registerMetaField()` 加自己的。
// - 页面 = 模板最外层那个标记（存量页面都写在最外层，所以 `page: true` 也能省）。
// - 按钮不用写 v-meta：`el-button` 的插槽文案就是名字，同元素上的 `v-hasPermi` 就是权限码。
//
// 同一个中文名只能对应一个目录、两条页面推导出同一个 URL，都会直接构建失败而不是静默挑一个 ——
// 那种错误只会在点进菜单、或后端把两条菜单并成一条时才发现。
import path from 'node:path'
import { parse } from 'vue/compiler-sfc'
import {
  META_DIRECTIVE,
  describeNode,
  directivesNamed,
  isComponentTag,
  isTemplateTag,
  readArrayLiteral,
  readLiteral,
  readMarked,
  type AstNode,
  type MarkedHit,
} from '../meta.ts'
import type {
  CatalogContext,
  CatalogExtension,
  CatalogSourceFile,
  MenuDeclaration,
  MenuLayout,
} from './contracts.ts'
import { metaBoolean, metaFields, validateMetaFields } from './meta-fields.ts'
import { readDefineOptions } from './define-options.ts'
import { slugSegment } from './pinyin-slug.ts'

/** 自动采集的按钮：名字来自文案，不占用 v-meta。 */
interface AutoButton {
  /** 按钮上的文案（已折叠空白）。 */
  text: string
  /** `@click` 表达式；同名按钮靠它区分。 */
  click: string
}

/** 扫描阶段的原始声明：字段仍是 v-meta 原文，父子与路径都在 afterScan 统一解析。 */
interface RawNode {
  /** 源文件绝对路径，仅用于报错定位。 */
  file: string
  /** 宿主应用名或页面包名。 */
  packageName: string
  /** 相对所属 views 根目录的路径，例如 `system/menu/index.vue`。 */
  relativePath: string
  /** v-meta 对象字面量里读到的键值。 */
  fields: Record<string, string>
  /** 稳定锚点，即 v-meta:id。 */
  explicitId: string | undefined
  /** 是否位于模板最外层（页面锚点的默认位置）。 */
  atTemplateRoot: boolean
  /** 本地声明为页面。 */
  page: boolean
  /** 本地声明为虚拟目录。 */
  directory: boolean
  /** 页面组件路径（相对 views 根，去掉 .vue）；非页面为空串。 */
  component: string
  /**
   * 页面组件名，也是**路由记录名**：`router.ts` 用它给 `RouteRecord` 起名，
   * 首页识别（`ApplicationHome`）、按名字跳转、KeepAlive 缓存键都依赖它。
   *
   * 推导顺序：`v-meta.componentName`（兼容期）→ 同文件 `defineOptions({ name })` → 组件路径。
   * 非页面（目录 / 按钮）为空串。
   */
  componentName: string
  tag: string
  line: number
  /** 文档序索引，用于同一父级下的排序。 */
  order: number
  permission: string
  auto: AutoButton | undefined
  /**
   * 结构归属页面的键（`包名\0相对路径`）。
   *
   * 只为「页面壳」服务：`<MenuManagement v-meta="{ page: true }" />` 把锚点放在子组件上，
   * 按钮却写在 `MenuManagement.vue` 里，那个文件的 relativePath 不是任何页面，
   * 所以这些按钮需要显式指回壳页面的键，否则会挂不到页面上。
   */
  ownerKey: string | undefined
}

/** 解析后的树节点。 */
interface Draft {
  name: string
  kind: 'page' | 'directory' | 'action'
  raw: RawNode | null
  /** 报错定位。 */
  where: string
  explicitId: string | undefined
  /** 显式绝对路径（目录取配置/`parent`，页面取 `path`）。 */
  explicitPath: string | undefined
  parentName: string | undefined
  parentPath: string | undefined
  /** 结构父级：同一文件里的页面。 */
  structural: Draft | null
  parent: Draft | null
  segment: string
  fullPath: string
  path: string
  metaId: string
  resolved: boolean
}

/** 跨文件状态：扫描顺序不保证，页面可能排在它引用的壳文件之后。 */
interface ScanState {
  /** 被别的页面锚点当成「页面壳」的文件（绝对路径）；这些文件自己的按钮已经挂到别处。 */
  shells: Set<string>
  /** 没有页面锚点、却有权限码的文件：等全部扫完再决定要不要点名（可能只是壳）。 */
  orphans: OrphanCandidate[]
}

interface OrphanCandidate {
  path: string
  relativePath: string
  /** 已格式化的权限码清单，例如 `infra:job:export（<el-button> @65）`。 */
  codes: string[]
}

export function menuCatalogExtension(): CatalogExtension {
  let raws: RawNode[] = []
  let context: CatalogContext | undefined
  let state: ScanState = { shells: new Set(), orphans: [] }
  return {
    name: 'menu',
    provides: ['menu'],
    beforeScan(scanContext) {
      context = scanContext
      raws = []
      state = { shells: new Set(), orphans: [] }
    },
    scanFile(file) {
      if (file.ast === undefined) return
      const scanContext = context
      if (scanContext === undefined) throw new Error('菜单扩展缺少构建上下文')
      raws.push(...collectFile(file, scanContext, state))
    },
    afterScan(draft) {
      const scanContext = context
      if (scanContext === undefined) throw new Error('菜单扩展缺少构建上下文')
      // 只有在「这个文件不是任何页面的壳」时才点名：壳里的按钮已经由页面采集，
      // 再说一遍「不会进菜单目录」就是假警报。
      for (const orphan of state.orphans) {
        if (state.shells.has(orphan.path)) continue
        scanContext.log(
          `[permission-meta] ${orphan.relativePath}: 文件没有页面锚点，${orphan.codes.length} 个权限码不会进菜单目录：` +
            `${orphan.codes.join('、')}；给模板最外层加 v-meta="{ parentName: '…', name: '…' }" 即可`,
        )
      }
      for (const menu of buildMenus(raws, scanContext)) draft.addMenu(menu)
    },
  }
}

function collectFile(file: CatalogSourceFile, context: CatalogContext, state: ScanState): RawNode[] {
  const ast = file.ast
  if (ast === undefined) return []
  interface Rec {
    hit: MarkedHit
    ancestors: Rec[]
    order: number
  }
  const marked: Rec[] = []
  let cursor = 0
  const walk = (node: AstNode, atRoot: boolean, ancestors: Rec[]): void => {
    if (directivesNamed(node, META_DIRECTIVE).length > 0) {
      const hit = readMarked(node)
      hit.atTemplateRoot = atRoot
      if (hit.issues.length > 0) throw new Error(`${file.path}: ${hit.issues.join(', ')}`)
      const rec: Rec = { hit, ancestors, order: cursor }
      cursor += 1
      marked.push(rec)
      // 标记节点是黑盒边界：它自己的子树里的组件不再算「本页的按钮」，
      // 但页面根本身常常就是个壳组件（ContentWrap / el-row），按钮就写在它的插槽里，必须继续往下找。
      descend(node, false, [...ancestors, rec])
      return
    }
    descend(node, atRoot, ancestors)
  }
  const descend = (node: AstNode, atRoot: boolean, ancestors: Rec[]): void => {
    const transparent = isTransparent(node)
    const childRoot = atRoot && transparent
    for (const child of node.children ?? []) walk(child, childRoot, ancestors)
    for (const branch of node.branches ?? []) for (const child of branch) walk(child, childRoot, ancestors)
  }
  descend(ast, true, [])

  // 页面：显式 `page: true` 优先（存量写法）；否则模板最外层第一个标记就是页面。
  // 显式 `directory: true` 的节点不是页面 —— 它可以写在任何一个文件里（含最外层）。
  const isDirectory = (rec: Rec): boolean => rec.hit.fields.directory === 'true'
  const explicitPages = marked.filter((rec) => rec.hit.fields.page === 'true')
  const rootMarked = marked.filter((rec) => rec.hit.atTemplateRoot && !isDirectory(rec) && rec.hit.fields.page !== 'true')
  if (explicitPages.length > 1) {
    throw new Error(
      `${file.path}: 一个 .vue 只能声明一个页面，这里声明了 ${explicitPages.length} 个；` +
        `拆成多个文件，或只保留最外层那个标记`,
    )
  }
  const pageRecord = explicitPages[0] ?? rootMarked[0]
  if (pageRecord === undefined) {
    // 没有页面锚点的文件：组件内部标记属于它自己的实现，不进菜单目录（与 meta-tree 的黑盒一致）。
    // 但纯目录声明（`v-meta="{ directory: true, name: 'X' }"`）没有页面文件也要落地。
    // 这个文件也可能是别人页面锚点指向的「页面壳」，那时它的按钮有人管 —— 结论留到 afterScan。
    const codes = orphanCodes(ast)
    if (codes.length > 0) state.orphans.push({ path: file.path, relativePath: file.relativePath, codes })
    return directoryOnly(file, marked, context)
  }
  const component = file.relativePath.replace(/\.vue$/, '').replaceAll('\\', '/')

  const raws: RawNode[] = []
  const page = rawOf(file, pageRecord, { page: true, component, ownerKey: undefined }, context)
  raws.push(page)

  // 按钮采集要看同一份结论：`button: false` 关掉自动采集（手写 v-meta 的按钮照采）。
  const pageFields = page.fields

  // 组件上的 v-meta 若只包了一个按钮（`<el-dropdown v-meta="{ name: '更多操作' }">`），
  // 它就是那个按钮的命名层：并成一行，不另出一个权限项。
  const wrapper = wrapperMerges(ast, pageRecord.hit.node)
  for (const rec of marked) {
    if (rec === pageRecord) continue
    if (wrapper.consumed.has(rec.hit.node)) continue
    const fields = rec.hit.fields
    if (fields.page === 'true') continue
    const directory = fields.directory === 'true'
    if (!directory && !isComponentTag(rec.hit.node)) {
      // 原生元素上的 v-meta 是「页面就地区块」，归 meta-tree / v-permission-meta 管，不进菜单目录。
      if (fields.name !== undefined && fields.parentName !== undefined) {
        context.log(
          `[permission-meta] ${file.relativePath}: 原生元素 <${rec.hit.node.tag ?? '?'}> 上的 v-meta 不会进菜单目录；` +
            `需要权限项请标在组件上（例如 <Auth v-meta />）`,
        )
      }
      continue
    }
    // el-button 上的 v-meta 交给 `buttonRaws` 当覆盖值读：同一条按钮只允许产出一行。
    // 如果在这里也推一个 action，同一个按钮就会出两行（手写名一次、插槽文案一次），
    // 且两者 metaId 不同，`addMenu` 的重复检测也拦不住。
    if (isButtonTag(rec.hit.node)) continue
    raws.push(rawOf(file, rec, { page: false, directory, component: '', ownerKey: undefined }, context))
  }

  {
    // 本文件里的按钮 + 页面壳（锚点写在子组件上时，按钮在被锚定的那个文件里）。
    // 两批共用同一个 sort 序列：壳里的按钮接在本文件按钮之后，权限管理里的顺序就是「先本页、后壳」。
    // `button: false` 只关掉自动采集：手写 `v-meta` 的按钮是明确意图，照采。
    const explicitOnly = pageFields.button === 'false'
    const own = buttonRaws(file, ast, undefined, context, 0, explicitOnly, wrapper.byButton)
    raws.push(...own)
    const shell = shellTarget(file, pageRecord.hit.node, context)
    if (shell !== undefined) {
      state.shells.add(shell.path)
      const shellAst = templateAstOf(shell.content, shell.path)
      if (shellAst !== undefined) {
        raws.push(
          ...buttonRaws(
            {
              path: shell.path,
              // 日志里要能看出按钮其实写在哪个文件：用 views 根作基准，壳可能不在 views 里（src/workspace）。
              relativePath: relativeFromViews(shell.path, file),
              packageName: file.packageName,
              content: shell.content,
            },
            shellAst,
            `${file.packageName}\u0000${file.relativePath}`,
            context,
            own.length,
            explicitOnly,
            wrapperMerges(shellAst, undefined).byButton,
          ),
        )
      }
    }
  }
  return raws
}

/** 包装组件并进按钮的那一层字段（`<el-dropdown v-meta="{ name: '更多操作' }">`）。 */
interface WrapperMerge {
  fields: Record<string, string>
  explicitId: string | undefined
}

/**
 * 组件上的 `v-meta` 只包了一个按钮时，它就是那个按钮的命名层（`el-dropdown` 的典型写法）：
 * 并成一行，而不是「包装层一个权限项 + 按钮一个权限项」两条。
 *
 * 为什么不无脑合并：包了多个按钮时说不清是给谁的，硬合会把权限码挂到随机一个按钮上 ——
 * 那比多一行更难发现。多个按钮的情况交给 `buttonRaws` 里的点名。
 */
function wrapperMerges(
  ast: AstNode,
  /** 页面锚点自己不是包装层：它整页只有「新增」一个按钮时也不能改名叫页面名。 */
  pageNode: AstNode | undefined,
): {
  byButton: Map<AstNode, WrapperMerge>
  consumed: Set<AstNode>
} {
  const byButton = new Map<AstNode, WrapperMerge>()
  const consumed = new Set<AstNode>()
  const step = (node: AstNode): void => {
    if (
      node !== pageNode &&
      isComponentTag(node) &&
      !isButtonTag(node) &&
      directivesNamed(node, META_DIRECTIVE).length > 0
    ) {
      const button = onlyButton(node)
      const hit = button === undefined ? undefined : readMarked(node)
      if (button !== undefined && hit !== undefined && hit.issues.length === 0) {
        if (hit.fields.page !== 'true' && hit.fields.directory !== 'true') {
          // 嵌套包装（`el-dropdown` 里再来一个受控块）时，里层覆盖外层：文档序从上到下，
          // 后写入的是更靠近按钮的那一层。
          const outer = byButton.get(button)
          byButton.set(button, {
            fields: { ...outer?.fields, ...hit.fields },
            explicitId: hit.explicitId ?? outer?.explicitId,
          })
          consumed.add(node)
        }
      }
    }
    for (const child of node.children ?? []) step(child)
    for (const branch of node.branches ?? []) for (const child of branch) step(child)
  }
  step(ast)
  return { byButton, consumed }
}

/** 子树里唯一那个按钮；不是恰好一个就返回 undefined。 */
function onlyButton(node: AstNode): AstNode | undefined {
  let found: AstNode | undefined
  let count = 0
  const step = (current: AstNode): void => {
    if (isButtonTag(current)) {
      found = current
      count += 1
      return
    }
    for (const child of current.children ?? []) step(child)
    for (const branch of current.branches ?? []) for (const child of branch) step(child)
  }
  step(node)
  return count === 1 ? found : undefined
}

/**
 * 按钮：`el-button` 的插槽文案就是名字，同元素上的 `v-hasPermi` 就是权限码。
 *
 * `ownerKey` 只有页面壳才传：那些按钮不在页面文件里，得显式指回锚点所在的那个文件。
 */
function buttonRaws(
  file: { path: string; relativePath: string; packageName: string; content: string },
  ast: AstNode,
  ownerKey: string | undefined,
  context: CatalogContext,
  startOrder = 0,
  /** 只收手写 `v-meta` 的按钮（页面写了 `button: false`）。 */
  explicitOnly = false,
  /** 包装组件下放的命名（`<el-dropdown v-meta>` 只包一个按钮时并成一行）。 */
  merges: ReadonlyMap<AstNode, WrapperMerge> = new Map(),
): RawNode[] {
  const hits: { node: AstNode; order: number; inherited: string }[] = []
  let cursor = 0
  const walk = (node: AstNode, inherited: string): void => {
    // 与 meta-tree 的黑盒规则不同：按钮本来就写在组件插槽里（ContentWrap / el-table-column），
    // 所以这里对 v-meta 节点照常下钻，否则页面根的插槽里一个按钮都取不到。
    if (isButtonTag(node)) {
      hits.push({ node, order: cursor, inherited })
      cursor += 1
      return
    }
    // 组件上挂着 v-hasPermi、自己不是按钮：运行期它会把整棵子树一起藏起来。
    // 常见写法是包一层 el-dropdown（触发按钮写"更多"），权限码只在包装组件上 ——
    // 这时把权限码下放给里面**唯一**那个 el-button，否则这个权限码永远进不了菜单目录
    // （线上表现是「给了角色也看不见按钮」）。包里有两个以上按钮就说不清是谁的，不猜。
    // `<template v-if="$hasPermi([...])">` 同样是受控区域：模板本身不渲染 DOM，
    // 但它包住的那一个按钮就是这个权限码的入口，同样要下放。
    const own = isComponentTag(node) || isTemplateTag(node) ? permissionOf(node, {}) : ''
    let nextInherited = inherited
    if (own !== '') {
      const buttons = countButtons(node)
      if (buttons === 1) {
        // 唯一按钮：它就是这个受控区域的入口（写了 v-meta 时也并成同一行，不会重复）。
        nextInherited = own
      } else {
        context.log(
          `[permission-meta] ${file.relativePath}:${lineOf(node)}: <${node.tag ?? '?'}> 上有权限码 ` +
            `${own.split('\n').join('、')}，但里面${buttons === 0 ? '没有' : `有 ${buttons} 个`}按钮，` +
            `不会自动进菜单目录；要能授权请给具体按钮写 v-meta="{ name: '…' }"`,
        )
      }
    }
    descend(node, nextInherited)
  }
  const descend = (node: AstNode, inherited: string): void => {
    for (const child of node.children ?? []) walk(child, inherited)
    for (const branch of node.branches ?? []) for (const child of branch) walk(child, inherited)
  }
  descend(ast, '')

  const raws: RawNode[] = []
  const seen = new Set<string>()
  let order = startOrder
  for (const hit of hits) {
    const { text, dynamic } = textContent(hit.node)
    const inherited = merges.get(hit.node)
    const ownOverride = buttonOverride(hit.node, file)
    // 包装组件的 v-meta 是「底层值」，按钮自己的 v-meta 覆盖它（就近优先）。
    const override = {
      fields: { ...inherited?.fields, ...ownOverride.fields },
      explicitId: ownOverride.explicitId ?? inherited?.explicitId,
    }
    const declared = directivesNamed(hit.node, META_DIRECTIVE).length > 0 || inherited !== undefined
    if (explicitOnly && !declared) continue
    if (text === '' && override.fields.name === undefined) {
      context.log(
        `[permission-meta] ${file.relativePath}:${lineOf(hit.node)}: el-button 没有静态文案` +
          `${dynamic ? '（文案是插值表达式）' : '（只有图标）'}，未采集；` +
          `需要权限项请显式写 v-meta="{ parentName: '…', name: '…' }"`,
      )
      continue
    }
    const click = clickOf(hit.node)
    // 手写了 name 的按钮按名字去重：同一个名字的两个入口（工具栏 + 行内）常见且应当分开时，
    // 用户会再用 v-meta:id 或 @click 区分；这里只在「手写名也相同」时合并。
    const key = `${override.fields.name ?? text}|${click}`
    if (seen.has(key)) continue
    seen.add(key)
    order += 1
    raws.push({
      file: file.path,
      packageName: file.packageName,
      relativePath: file.relativePath,
      // 文档序当 sort：按钮在权限管理里按页面上的先后排列，而不是随机顺序。
      // 手写 `order` 时以手写的为准（后端人工排序优先）。
      fields: { order: String(order), ...override.fields },
      explicitId: override.explicitId,
      atTemplateRoot: false,
      page: false,
      directory: false,
      component: '',
      componentName: '',
      tag: hit.node.tag ?? '',
      line: lineOf(hit.node),
      order: hit.order,
      // 自己的 v-hasPermi / v-meta permission 优先；没有就接包装组件下放的权限码。
      permission: permissionOf(hit.node, override.fields) || hit.inherited,
      auto: { text, click },
      ownerKey,
    })
  }
  return raws
}

/**
 * `el-button` 上的 `v-meta` 是**覆盖值**，不是第二条声明。
 *
 * 这就是「按钮连 v-meta 都省掉」的逃生舱：插值文案 / 纯图标按钮读不出名字时，
 * 写 `v-meta="{ name: '…' }"` 即可；其余字段（`parentName` / `permission` / `order` / `hidden`）
 * 与页面上的写法完全一致。`page` / `directory` 在按钮上没有意义 —— 直接报错，而不是悄悄忽略。
 */
function buttonOverride(
  node: AstNode,
  file: { path: string; relativePath: string },
): { fields: Record<string, string>; explicitId: string | undefined } {
  if (directivesNamed(node, META_DIRECTIVE).length === 0) return { fields: {}, explicitId: undefined }
  const hit = readMarked(node)
  const where = `${file.relativePath}:${lineOf(node)}`
  if (hit.issues.length > 0) throw new Error(`${where}: ${hit.issues.join(', ')}`)
  if (hit.fields.page !== undefined || hit.fields.directory !== undefined) {
    throw new Error(`${where}: el-button 上的 v-meta 只用来覆盖按钮字段，不能声明 page / directory（它本身已经是按钮）`)
  }
  return { fields: hit.fields, explicitId: hit.explicitId }
}

/**
 * 页面壳：锚点写在 `<MenuManagement v-meta="{ page: true }" />` 这样的组件上。
 *
 * 只认**相对路径**导入的 `.vue`（全仓 5 个壳都是这种），别名导入（`@ui-kit/...`）
 * 与异步组件不猜 —— 猜错会把别人的按钮挂到这一页，比漏采危险。
 */
function shellTarget(
  file: CatalogSourceFile,
  pageNode: AstNode,
  context: CatalogContext,
): { path: string; content: string } | undefined {
  if (!isComponentTag(pageNode)) return undefined
  // 只有「自己不含任何内容」的锚点才可能是壳：`<MenuManagement v-meta="{ page: true }" />`。
  // 带插槽的 `<ContentWrap v-meta="{ page: true }"> … </ContentWrap>` 里，按钮就在本文件，
  // 去解析 ContentWrap 的来源既没有意义（它是 ui-kit 组件）也会产生一堆误报。
  if ((pageNode.children?.length ?? 0) > 0 || (pageNode.branches?.length ?? 0) > 0) return undefined
  const tag = pageNode.tag ?? ''
  const specifier = importOf(file.content, tag)
  if (specifier === undefined) return undefined
  if (!specifier.startsWith('.')) {
    context.log(
      `[permission-meta] ${file.relativePath}: 页面锚点 <${tag}> 来自别名 ${specifier}，不做跨包解析；` +
        `这一页的按钮不会自动采集（需要时用 v-meta 显式标注）`,
    )
    return undefined
  }
  const absolute = path.resolve(path.dirname(file.path), specifier)
  if (absolute === file.path) return undefined
  const content = context.readSource(absolute)
  if (content === undefined) {
    context.log(`[permission-meta] ${file.relativePath}: 读不到页面壳 ${absolute}，这一页的按钮不会自动采集`)
    return undefined
  }
  if (/(?:^|\s)v-meta\s*=\s*"[^"]*page\s*:\s*true/.test(content)) {
    // 壳自己也声明了页面：它已经是独立菜单，不再当别人的按钮来源，避免同一批按钮挂两处。
    context.log(
      `[permission-meta] ${file.relativePath}: 页面锚点 <${tag}> 指向的 ${absolute} 自己也声明了页面；` +
        `跳过跨文件按钮采集`,
    )
    return undefined
  }
  return { path: absolute, content }
}

/** 从 SFC 里找 `import X from './Y.vue'`（含命名导入）并返回 specifier。 */
function importOf(content: string, name: string): string | undefined {
  for (const match of content.matchAll(/import\s+([A-Za-z_$][\w$]*)\s*(?:,\s*\{[^}]*\})?\s+from\s*['"]([^'"]+)['"]/g)) {
    if (match[1] === name) return match[2]
  }
  for (const match of content.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    const names = (match[1] ?? '').split(',').map((part) => part.trim().split(/\s+as\s+/))
    if (names.some((pair) => (pair[1] ?? pair[0]) === name)) return match[2]
  }
  return undefined
}

function templateAstOf(content: string, filename: string): AstNode | undefined {
  const parsed = parse(content, { filename })
  if (parsed.errors.length > 0) {
    throw new Error(`${filename}: ${parsed.errors.join(', ')}`)
  }
  return parsed.descriptor.template?.ast as AstNode | undefined
}

/**
 * 路由记录名。三步推导，缺一不可：
 *
 * 1. `v-meta.componentName` —— **兼容期**写法，读到就告警；
 * 2. 同文件 `defineOptions({ name })` —— Vue 自己的组件名，本来就有；
 * 3. 组件路径 PascalCase（`Repair/faultList/index` → `RepairFaultList`）—— 兜底。
 *
 * 为什么能省：路由记录的 `name` 与组件名是同一个字符串，抄两遍只会抄错 ——
 * 抄错不会报错，只会在 `<router-link :to="{ name }">`、首页识别处静默失效。
 * 之所以把路径推导放在最后而不是替代 `defineOptions`：`defineOptions` 是人写下的意图
 * （`RepairFaultList` 这种缩写不是机械转换能还原的），路径推导只保证「总得有个名字」。
 *
 * 显式 `componentName` 与 `defineOptions` 打架时直接构建失败 —— 否则运行期用哪个是运气问题。
 */
function componentNameOfPage(
  file: CatalogSourceFile,
  fields: Record<string, string>,
  component: string,
  context: CatalogContext,
): string {
  const declared = fields.componentName
  const named = defineOptionsNameOf(file.content)
  if (declared !== undefined && declared !== '') {
    context.log(
      `[permission-meta] ${file.relativePath}: v-meta.componentName 已不再需要（由 defineOptions / 组件路径推导）；` +
        `请删掉这一项，当前值是「${declared}」`,
    )
    if (named !== undefined && named !== declared) {
      throw new Error(
        `${file.path}: v-meta.componentName 是「${declared}」，但同文件 defineOptions({ name }) 是「${named}」；` +
          `两者必须一致，或者删掉 componentName 交给它推导`,
      )
    }
    return declared
  }
  return named ?? componentNameFromPath(component)
}

/**
 * 组件路径 → 路由名：逐段 PascalCase，去掉结尾的 `index`。
 *
 * `Repair/faultList/index` → `RepairFaultList`，`scada/screen/index` → `ScadaScreen`。
 * 段内重复的词去一次（`Repair/repair-task` → `RepairTask`），否则同一段里写两遍前缀
 * （目录名「维修」+ 文件「维修任务」）会得到 `RepairRepairTask` 这种没人愿意按名字跳转的名字。
 * 路径本身已经是 ASCII（中文目录会先转拼音），所以这里不需要处理多音字。
 */
function componentNameFromPath(component: string): string {
  const segments = component.replace(/\/index$/, '').split('/').filter((part) => part !== '')
  const words: string[] = []
  for (const segment of segments) {
    const tokens = segment.split(/[^A-Za-z0-9]+/).filter((token) => token !== '')
    // 相邻两段共用一个词根（`Repair` + `repair-task`）：只保留前一段的，后一段去掉重复词。
    if (tokens.length > 1 && words.length > 0 && tokens[0]?.toLowerCase() === words.at(-1)?.toLowerCase()) {
      tokens.shift()
    }
    for (const token of tokens) words.push(token)
  }
  return words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join('')
}

/**
 * 读 `defineOptions({ name: '…' })` 的静态字符串名；读不到（没有 defineOptions / 值是表达式）返回 undefined。
 *
 * 与页面形状字段共用 `readDefineOptions()`：两处各写一份括号配对，`inheritAttrs` 之类
 * 嵌套对象一出现就会在其中一处提前截断，症状是「组件名有时能读到、有时不能」。
 */
function defineOptionsNameOf(content: string): string | undefined {
  const name = readDefineOptions(content).name
  return name === undefined || name === '' ? undefined : name
}

/** 以「当前文件的 views 根」为基准算相对路径（`file.path` 去掉 `file.relativePath` 的前缀）。 */
function relativeFromViews(absolute: string, owner: CatalogSourceFile): string {
  const suffix = `${path.sep}${owner.relativePath}`.replaceAll('/', path.sep)
  const viewsRoot = owner.path.endsWith(suffix) ? owner.path.slice(0, -suffix.length) : path.dirname(owner.path)
  return path.relative(viewsRoot, absolute).replaceAll('\\', '/')
}

/**
 * 收集一个文件里「有权限码的按钮 / 组件」，用于「整页都进不了目录」的点名。
 *
 * 只收真正的权限码：纯展示组件（没有 `v-hasPermi`）保持安静。
 */
function orphanCodes(ast: AstNode): string[] {
  const codes: string[] = []
  const walk = (node: AstNode): void => {
    // 迁移后权限门是 `v-if="$hasPermi(...)"`，不再是同元素上的指令 —— 这里只看「采到什么码」，
    // 不预先按指令名筛，否则 v-if / <Auth> 写法的孤儿权限码就静默不点名了。
    const code = isButtonTag(node) || isComponentTag(node) ? permissionOf(node, {}) : ''
    if (code !== '') {
      codes.push(`${code.split('\n').join('+')}（<${node.tag ?? '?'}> @${lineOf(node)}）`)
      return
    }
    for (const child of node.children ?? []) walk(child)
    for (const branch of node.branches ?? []) for (const child of branch) walk(child)
  }
  walk(ast)
  return codes
}

/** 文件里只有目录声明、没有页面锚点：目录照样进树（它可以给别的页面当虚拟父级）。 */
function directoryOnly(
  file: CatalogSourceFile,
  marked: readonly { hit: MarkedHit; order: number }[],
  context: CatalogContext,
): RawNode[] {
  return marked
    .filter((rec) => rec.hit.fields.directory === 'true')
    .map((rec) => rawOf(file, rec, { page: false, directory: true, component: '', ownerKey: undefined }, context))
}

/**
 * 页面形状字段：正式位置是同文件的 `defineOptions({ … })`。
 *
 * 判据是「谁最该知道这件事」：`layout` / `mobileFooter` / `keepAlive` 描述组件本身
 * 渲染成什么样、会不会被缓存 —— 任何拿到组件的代码（`<component :is>`、单测、Storybook）
 * 都该能直接读到，而不是先跑一遍菜单采集。`v-meta` 保留它们只为存量页面不被打断。
 *
 * 名单不在这里硬编码：读 `meta-fields.ts` 上标的 `componentOwned: true`。采集器、`define-options.ts`
 * 读哪些键、`feature-package-check` 的门禁共用同一个标记，加新字段时只改注册表一行 ——
 * 少一处就漏一种写法（`defineOptions` 里的值采不到，或 `v-meta` 里的旧写法没人报）。
 */
function componentOwnedFields(): string[] {
  const registry = metaFields()
  return registry
    .names()
    .filter((name) => registry.get(name)?.componentOwned === true)
    .sort()
}

/**
 * 把 `defineOptions` 里的页面形状字段并进声明。
 *
 * 三条规则：
 * 1. 组件选项**优先**：两边都写且不一致时构建失败 —— 与 `componentName` 同一口径，
 *    否则运行期用哪个全靠运气，而症状是「页面挂在错的壳里」。
 * 2. 只写在 `v-meta` 里：值照采（存量工程不打断），但点名劝迁。
 * 3. 都没写：不产出该键，让下游按自己的缺省值处理（`layout` → `admin`、底栏关闭、缓存开）。
 */
function applyComponentOptions(
  file: CatalogSourceFile,
  hit: MarkedHit,
  fields: Record<string, string>,
  context: CatalogContext,
): void {
  const options = readDefineOptions(file.content)
  const where = `${file.path}:${lineOf(hit.node)}`
  for (const key of componentOwnedFields()) {
    const fromMeta = fields[key]
    const fromOptions = options[key]
    if (fromOptions !== undefined) {
      validateComponentOption(key, fromOptions, where)
      if (fromMeta !== undefined && fromMeta !== fromOptions) {
        throw new Error(
          `${where}: v-meta 的 \`${key}\` 是「${fromMeta}」，同文件 defineOptions 里是「${fromOptions}」；` +
            `两者必须一致，或者删掉 v-meta 里那一项交给组件选项`,
        )
      }
      fields[key] = fromOptions
      if (fromMeta !== undefined) {
        context.log(
          `[permission-meta] ${file.relativePath}:${lineOf(hit.node)}: v-meta 的 ${key} 已由同文件 ` +
            `defineOptions 提供，请删掉 v-meta 里那一项`,
        )
      }
      continue
    }
    if (fromMeta !== undefined) {
      context.log(
        `[permission-meta] ${file.relativePath}:${lineOf(hit.node)}: v-meta 的 ${key} 描述的是组件自己的形状，` +
          `请移到同文件 defineOptions({ ${key}: … })；当前值「${fromMeta}」仍会被采集`,
      )
    }
  }
}

/** 组件选项的值也走同一张字段表的类型 / 枚举校验，只是报错文案指向 `defineOptions`。 */
function validateComponentOption(key: string, value: string, where: string): void {
  const spec = metaFields().get(key)
  if (spec === undefined) return
  if (spec.type === 'boolean' && value !== 'true' && value !== 'false') {
    throw new Error(
      `${where}: defineOptions 的 \`${key}\` 是布尔字段，只能写 true / false，当前是 ${JSON.stringify(value)}`,
    )
  }
  if (spec.values !== undefined && !spec.values.includes(value)) {
    throw new Error(
      `${where}: defineOptions 的 \`${key}\` 只能写 ${spec.values.map((item) => `'${item}'`).join(' / ')}，` +
        `当前是 ${JSON.stringify(value)}`,
    )
  }
}

/**
 * `icon` / `order` 的归属告警：这两项以后端菜单配置为准，v-meta 里写着只会让人以为前端说了算。
 *
 * 只告警不改行为 —— 本地没有后端时首扫仍需要这两个默认值，删掉会让新菜单丢图标、排到最前。
 */
function warnBackendOwnedField(
  file: CatalogSourceFile,
  hit: MarkedHit,
  fields: Record<string, string>,
  key: 'order' | 'icon',
  what: string,
  context: CatalogContext,
): void {
  const value = fields[key]
  if (value === undefined) return
  context.log(
    `[permission-meta] ${file.relativePath}:${lineOf(hit.node)}: v-meta 的 ${key} 以后端菜单配置为准（管理员界面的` +
      `${what}），建议删掉；当前值「${value}」仍会被采集`,
  )
}

/**
 * 把一个标记变成原始声明。
 *
 * 字段全部来自 `v-meta` 本身 —— 没有旁路配置文件，也就没有「配置与模板冲突听谁的」这个问题。
 * 字段集合由 `meta-fields.ts` 的注册表决定：登记过的按类型校验，未登记的按字符串透传。
 */
function rawOf(
  file: CatalogSourceFile,
  rec: { hit: MarkedHit; order: number },
  flags: {
    page: boolean
    directory?: boolean
    component: string
    ownerKey: string | undefined
  },
  context: CatalogContext,
): RawNode {
  const fields = { ...rec.hit.fields }
  const kind = flags.page ? 'page' : flags.directory === true ? 'directory' : 'action'
  const where = `${file.path}:${lineOf(rec.hit.node)}`
  validateMetaFields(fields, where, kind, () => describeNode(rec.hit.node))
  // 页面形状（选壳 / 底栏 / 缓存）的正式位置是同文件 `defineOptions`：组件自己长什么样，
  // 该由组件选项回答。`v-meta` 只留「它在菜单树里的位置与身份」（父级 / URL / 权限 / 显隐）。
  if (flags.page) applyComponentOptions(file, rec.hit, fields, context)
  if (fields.order !== undefined) {
    const sort = Number(fields.order)
    if (!Number.isSafeInteger(sort)) {
      throw new Error(`${where}: order 必须是整数，当前是 ${JSON.stringify(fields.order)}`)
    }
  }
  // icon / order 是「后端菜单配置」的事：`system_menu_metadata.overrides` 能覆盖，管理员界面有排序与图标选择器，
  // 侧栏还能拖拽排序。写在 v-meta 里只在「库里还没有这条菜单」的首扫有效，之后一律以后端为准 ——
  // 两处都能改，改错了没人知道哪边赢，所以这里劝删。值照旧采集，不打断存量工程。
  warnBackendOwnedField(file, rec.hit, fields, 'order', '排序', context)
  warnBackendOwnedField(file, rec.hit, fields, 'icon', '图标', context)
  if (fields.path !== undefined && !fields.path.startsWith('/')) {
    throw new Error(
      `${where}: v-meta 的 path 必须是绝对 path（以 / 开头）；不写就按文件位置推导`,
    )
  }
  if (fields.parent !== undefined && !fields.parent.startsWith('/')) {
    throw new Error(
      `${where}: v-meta 的 parent 是目录的绝对 URL（以 / 开头）；` +
        `想按中文名找父级请写 parentName，例如 parentName: '巡检管理'`,
    )
  }
  if (fields.parentName !== undefined && fields.parentName.includes('/')) {
    throw new Error(
      `${where}: parentName 是另一个节点的中文名（如 '巡检管理'），不是路径；` +
        `目录 URL 取页面所在的文件夹名，想换成别的地址才写 parent: '/inspection'`,
    )
  }
  const name = fields.name
  if (flags.page && name === undefined) {
    throw new Error(`${file.path}:${lineOf(rec.hit.node)}: 页面 v-meta 必须声明 name（菜单显示名；URL 来自文件位置）`)
  }
  if (flags.directory && name === undefined) {
    throw new Error(`${file.path}:${lineOf(rec.hit.node)}: 目录 v-meta 必须声明 name`)
  }
  const permission = permissionOf(rec.hit.node, fields)
  const componentName = flags.page ? componentNameOfPage(file, fields, flags.component, context) : ''
  return {
    file: file.path,
    packageName: file.packageName,
    relativePath: file.relativePath,
    fields,
    explicitId: rec.hit.explicitId,
    atTemplateRoot: rec.hit.atTemplateRoot,
    page: flags.page,
    directory: flags.directory === true,
    component: flags.component,
    componentName,
    tag: rec.hit.node.tag ?? '',
    line: lineOf(rec.hit.node),
    order: rec.order,
    permission,
    auto: undefined,
    ownerKey: flags.ownerKey,
  }
}

// ---------------------------------------------------------------------------
// 名字树：解析父级 / 路径 / 身份
// ---------------------------------------------------------------------------

function buildMenus(raws: readonly RawNode[], context: CatalogContext): MenuDeclaration[] {
  const slugCache = new Map<string, string>()
  const slugOf = (text: string, what: string): string => {
    const known = slugCache.get(text)
    if (known !== undefined) return known
    const slug = slugSegment(text, { root: context.root, what })
    slugCache.set(text, slug)
    return slug
  }

  const drafts: Draft[] = []
  /** 含解析期新建的虚拟目录：输出与 resolve 都走这一份。 */
  const all: Draft[] = []
  const pageOfFile = new Map<string, Draft>()
  for (const raw of raws) {
    const name = nameOf(raw)
    if (name === undefined) {
      if (raw.auto !== undefined) continue
      throw new Error(`${raw.file}:${raw.line}: 无法确定节点名字；请在 v-meta 里写 name`)
    }
    const draft: Draft = {
      name,
      kind: raw.page ? 'page' : raw.directory ? 'directory' : 'action',
      raw,
      where: `${raw.file}:${raw.line}`,
      explicitId: raw.explicitId,
      explicitPath: undefined,
      parentName: raw.fields.parentName ?? raw.fields.group,
      parentPath: raw.fields.parent,
      structural: null,
      parent: null,
      segment: '',
      fullPath: '',
      path: '',
      metaId: '',
      resolved: false,
    }
    if (raw.fields.path !== undefined) draft.explicitPath = raw.fields.path
    drafts.push(draft)
    all.push(draft)
    if (raw.page) {
      const known = pageOfFile.get(raw.packageName + '\u0000' + raw.relativePath)
      if (known !== undefined) throw new Error(`${draft.where}: 同一个文件声明了多个页面`)
      pageOfFile.set(raw.packageName + '\u0000' + raw.relativePath, draft)
    }
  }
  for (const draft of drafts) {
    const raw = draft.raw
    if (raw === null || raw.page) continue
    // 页面壳采集到的按钮：归属锚点所在的那个文件，而不是按钮自己所在的文件。
    const key = raw.ownerKey ?? `${raw.packageName}\u0000${raw.relativePath}`
    draft.structural = pageOfFile.get(key) ?? null
  }

  // 中文名索引：只有页面的名字能当路径来源，目录本身也可以被引用。
  const byName = new Map<string, Draft[]>()
  const indexName = (draft: Draft): void => {
    const list = byName.get(draft.name)
    if (list === undefined) byName.set(draft.name, [draft])
    else if (!list.includes(draft)) list.push(draft)
  }
  for (const draft of drafts) if (draft.kind !== 'action') indexName(draft)

  // 预先登记「显式路径 + 中文名」的对应关系：这样目录的拼音默认值永远不会顶掉人写的 /Repair。
  const dirByName = new Map<string, Draft>()
  const dirByPath = new Map<string, Draft>()
  const registerDir = (draft: Draft): void => {
    if (draft.kind !== 'directory') throw new Error(`${draft.where}: 「${draft.name}」已经是页面，不能再当成目录`)
    const byNameKnown = dirByName.get(draft.name)
    if (byNameKnown !== undefined && byNameKnown !== draft) {
      throw new Error(`${draft.where}: 目录声明冲突：「${draft.name}」已经声明过，同一个中文名只能对应一个目录`)
    }
    dirByName.set(draft.name, draft)
    indexName(draft)
  }
  /**
   * 目录 URL 的显式来源：同一目录下任意页面写的 `parent`（`{ parentName: '巡检管理', parent: '/inspection' }`）。
   *
   * 只在目录真的被页面引用时才查表 —— 表本身不建目录，
   * 否则「装了却没页面」的目录会往侧栏里塞一个点不开的空节点。
   *
   * 同一中文名被两页写成不同 URL 是配置错误：静默挑一个会让「点进菜单」和「直链」指向不同页面，
   * 所以这里在采集期直接失败，并点名两个文件。
   */
  const declaredDirPaths = new Map<string, { path: string; where: string }>()
  for (const raw of raws) {
    const dirName = raw.fields.parentName ?? raw.fields.group
    const dirPath = raw.fields.parent
    if (dirName === undefined || dirPath === undefined) continue
    const known = declaredDirPaths.get(dirName)
    if (known !== undefined && known.path !== dirPath) {
      throw new Error(
        `目录「${dirName}」的 URL 冲突：${known.where} 写的是 ${known.path}，` +
          `${raw.file}:${raw.line} 写的是 ${dirPath}；同一个中文名只能对应一个目录`,
      )
    }
    if (known === undefined) {
      declaredDirPaths.set(dirName, { path: dirPath, where: `${raw.file}:${raw.line}` })
    }
  }
  const declaredDirPath = (name: string): string | undefined => declaredDirPaths.get(name)?.path

  /**
   * 目录 URL 的**约定**来源：文件位置。
   *
   * 以前只写 `parentName` 时目录取中文名拼音（`移动端` → `/yi-dong-duan`），于是「URL 跟着
   * 中文名走」—— 改一次菜单名就换一个目录，`system_menu` 里的旧行认领不到、角色授权失效。
   * 想在源码里钉住它，就得在某一页多写一行 `parent: '/m'`，还得记住「只写一处」的规矩。
   *
   * 现在与页面同一条规则：**URL 就是文件位置**。`frontend/views/mobile/home/index.vue`
   * 的目录是 `mobile/` → `/mobile`，页面是 `home` → `/mobile/home`。于是页面只需要
   * `{ name, parentName }` 两项，`parent` 退化成「确实无法用目录结构表达」时的逃生口。
   *
   * 深度怎么定：目录必须是**每一页的上级**，所以取「最浅那一页的文件夹链减一层」。
   * `Repair/faultList/index.vue` 的文件夹是 `['Repair','faultList']`，页面自己占掉最后一段，
   * 剩下的 `['Repair']` 就是目录；`iot/alert/config/index.vue` 与 `iot/assets/index.vue`
   * 同属「物联网」时，最浅的是 `['iot','assets']`，目录就是 `['iot']`。
   *
   * 页面直接躺在根下（`docs/index.vue`）时减完没有前缀 —— 那时确实没有文件夹能表达目录，
   * 退回中文名拼音；显式 `parent` 永远优先于这条约定。
   */
  const dirFolders = new Map<string, string[][]>()
  for (const raw of raws) {
    if (!raw.page) continue
    const dirName = raw.fields.parentName ?? raw.fields.group
    // 有 `parent` 的目录由父级拼，深度不由文件夹决定，不参与推导。
    if (dirName === undefined || raw.fields.parent !== undefined) continue
    const folder = raw.component.split('/').filter((part) => part !== '').slice(0, -1)
    const known = dirFolders.get(dirName)
    if (known === undefined) dirFolders.set(dirName, [folder])
    else known.push(folder)
  }
  const folderDirPath = (name: string): string | undefined => {
    const folders = dirFolders.get(name)
    if (folders === undefined) return undefined
    // 目录必须是每一页的严格上级：最浅那页的文件夹链减一层。
    const depth = Math.min(...folders.map((folder) => folder.length)) - 1
    if (depth <= 0) return undefined
    const prefix = folders.find((folder) => folder.length === depth + 1)!.slice(0, depth)
    // 深度已经保证「每一页都更深」，再核一遍前缀相同，避免把两棵不相干的树并成一个目录。
    const shared = folders.every((folder) => prefix.every((part, index) => folder[index] === part))
    if (!shared) return undefined
    return `/${prefix.map((part) => slugOf(part, '目录路径（文件夹名）')).join('/')}`
  }

  /** 目录 URL 的上一级：`/iot/alert-center` → `/iot`；没有上一级时返回 undefined。 */
  const parentPathOf = (value: string): string | undefined => {
    const normalized = trimSlash(value)
    const index = normalized.lastIndexOf('/')
    return index <= 0 ? undefined : normalized.slice(0, index)
  }

  const createDirectory = (name: string, where: string, explicitPath?: string): Draft => {
    // 优先级：显式 `parent` / 目录 `path` > 文件夹位置（约定）> 中文名拼音（兜底）。
    const pinned = explicitPath ?? declaredDirPath(name) ?? folderDirPath(name)
    const known = dirByName.get(name)
    if (known !== undefined) {
      if (pinned !== undefined) pinDirectory(known, pinned)
      return known
    }
    const created: Draft = {
      name,
      kind: 'directory',
      raw: null,
      where,
      explicitId: undefined,
      explicitPath: pinned,
      parentName: undefined,
      parentPath: undefined,
      structural: null,
      parent: null,
      segment: '',
      fullPath: '',
      path: '',
      metaId: '',
      resolved: false,
    }
    registerDir(created)
    all.push(created)
    if (pinned !== undefined) dirByPath.set(pinned, created)
    return created
  }
  const pinDirectory = (draft: Draft, path: string): void => {
    if (draft.explicitPath !== undefined && draft.explicitPath !== path) {
      throw new Error(
        `${draft.where}: 目录声明冲突：「${draft.name}」已经有路径 ${draft.explicitPath}，这里又写了 ${path}；` +
          `同一个中文名只能对应一个目录`,
      )
    }
    const owner = dirByPath.get(path)
    if (owner !== undefined && owner !== draft) {
      throw new Error(
        `${draft.where}: 目录声明冲突：路径 ${path} 已经叫「${owner.name}」，这里又写了「${draft.name}」；` +
          `一个目录只能有一个中文名`,
      )
    }
    draft.explicitPath = path
    dirByPath.set(path, draft)
  }

  // 显式声明为目录的节点先登记自己：它们可能正是别的页面 parentName 的目标，
  // 不能被下面的「预创建」当成同名的新目录（否则会报「目录声明冲突」）。
  const explicitDirectories = drafts.filter(
    (draft) => draft.kind === 'directory' && draft.raw !== null,
  )
  for (const draft of explicitDirectories) registerDir(draft)
  // 目录自己的显式 path（`v-meta="{ directory: true, name: 'X', path: '/Y' }"`）；
  // 与页面上写的 parent 指向不同 URL 时 pinDirectory 会报冲突，不会静默挑一个。
  for (const draft of explicitDirectories) {
    const pinned = draft.explicitPath ?? declaredDirPath(draft.name)
    if (pinned !== undefined) pinDirectory(draft, pinned)
  }

  // 再把「URL 来自文件夹位置」与「由页面的 parent 钉住」的目录登记出来。
  // 目录的父级按 URL 前缀认（见 resolveParent）；如果父目录等到解析阶段才懒创建，
  // 子目录（实测：种子里的「告警中心」/iot/alert-center）就找不到「物联网」/iot，
  // 于是又被当成根级目录、侧栏少一层。目录本身仍按需创建，这里只是把登记顺序提前。
  const explicitDirNames = new Set<string>()
  for (const draft of drafts) {
    if (draft.kind === 'action') continue
    if (draft.parentPath !== undefined && draft.parentName !== undefined) {
      explicitDirNames.add(draft.parentName)
    }
  }
  const explicitNodeNames = new Set(explicitDirectories.map((draft) => draft.name))
  for (const name of new Set([...dirFolders.keys(), ...explicitDirNames])) {
    // 同名的是页面（parentName 指向页面）或已显式声明的目录时，不要另造目录。
    const candidates = byName.get(name) ?? []
    if (candidates.some((draft) => draft.kind === 'page') || explicitNodeNames.has(name)) continue
    createDirectory(name, `目录「${name}」（URL 来源：文件夹位置或页面的 parent）`)
  }

  // 第一遍：人写下 `parent` + 中文名 的目录全部登记，避免被拼音默认值抢先。
  for (const draft of drafts) {
    if (draft.kind === 'action') continue
    const path = draft.parentPath
    const name = draft.parentName
    if (path === undefined || name === undefined) continue
    createDirectory(name, draft.where, path)
  }
  const resolving = new Set<Draft>()
  const fullPathOf = (draft: Draft): string => resolve(draft).fullPath

  const lookupByName = (name: string, self: Draft, where: string): Draft | null => {
    const candidates = (byName.get(name) ?? []).filter((draft) => draft !== self && draft.kind !== 'action')
    if (candidates.length === 0) return null
    if (candidates.length === 1) return candidates[0] ?? null
    const directories = candidates.filter((draft) => draft.kind === 'directory')
    if (directories.length === 1) return directories[0] ?? null
    throw new Error(
      `${where}: parentName「${name}」匹配到多个节点（${candidates.map((draft) => describeDraft(draft)).join('、')}）；` +
        `请给它们改成不同的中文名，或让其中一页按 \`path\` 显式落到别的目录`,
    )
  }
  const resolveParent = (draft: Draft): Draft | null => {
    if (draft.parentPath !== undefined) {
      const dir = dirByPath.get(draft.parentPath)
      if (dir === undefined) {
        if (draft.parentName !== undefined) return createDirectory(draft.parentName, draft.where, draft.parentPath)
        throw new Error(
          `${draft.where}: 目录 ${draft.parentPath} 还没有中文名；` +
            `在该目录下任意页面写 parentName 指向一个中文目录名，或给这个节点补上 parentName`,
        )
      }
      if (draft.parentName !== undefined && dir.name !== draft.parentName) {
        throw new Error(
          `${draft.where}: 目录声明冲突：${draft.parentPath} 已经叫「${dir.name}」，这里又写了「${draft.parentName}」`,
        )
      }
      return dir
    }
    if (draft.parentName !== undefined) {
      const target = lookupByName(draft.parentName, draft, draft.where)
      if (target !== null) return target
      return createDirectory(draft.parentName, draft.where)
    }
    // 合成目录（只由页面的 `parentName` + `parent` 产生）没有自己的 parentName：
    // 它的 URL 已经写死在 parent 里，若前缀正好是另一个目录的 URL，就挂到那个目录下。
    // 侧栏层级与 URL 是两件事 —— `/iot/alert-center` 仍是完整路由，同时可以是
    // 「物联网」/iot 的子目录；不这样认，同步会把种子里的子目录当成新建的根级目录。
    if (draft.kind === 'directory' && draft.raw === null && draft.explicitPath !== undefined) {
      const parentPath = parentPathOf(draft.explicitPath)
      const parent = parentPath === undefined ? undefined : dirByPath.get(parentPath)
      if (parent !== undefined) return parent
    }
    return draft.structural
  }
  function resolve(draft: Draft): Draft {
    if (draft.resolved) return draft
    if (resolving.has(draft)) {
      throw new Error(`${draft.where}: 菜单父级成环（${describeDraft(draft)} 最终指向自己）`)
    }
    resolving.add(draft)
    const parent = resolveParent(draft)
    draft.parent = parent
    const raw = draft.raw
    if (draft.kind === 'action' && raw !== null) {
      // 按钮路径不参与路由；它挂在哪一页由父级决定。
      const page = draft.structural ?? parent
      draft.segment = ''
      draft.path = ''
      draft.fullPath = page === null ? '' : fullPathOf(page)
      draft.metaId = actionMetaId(draft, page, slugOf)
      draft.resolved = true
      resolving.delete(draft)
      return draft
    }
    const parentPath = parent === null ? undefined : fullPathOf(parent)
    // 页面写绝对 path 时，路由不必落在父目录 URL 之下。侧栏层级与路由前缀是两件事：
    // 种子里的「告警中心」是 `/iot/alert-center`，四个流程页的路由仍是 `/iot/alert/record`
    // 等独立地址；把页面 URL 强行拼进目录只会改掉已有路由（2026-12-14 实测侧栏还多出
    // 一个 `/gao-jing-zhong-xin` 的同名目录）。目录自己的 path 仍必须落在父目录之下。
    let absolutePagePath = false
    if (draft.explicitPath !== undefined) {
      const explicit = draft.explicitPath
      if (parentPath === undefined) {
        // 没有父级时，显式 path 就是完整 URL（页面与顶层目录同一口径）。
        draft.fullPath = trimSlash(explicit)
      } else {
        const prefix = trimSlash(parentPath)
        const outsideParent = explicit !== prefix && !explicit.startsWith(`${prefix}/`)
        absolutePagePath = draft.kind === 'page' && outsideParent
        if (outsideParent && !absolutePagePath) {
          throw new Error(
            `${draft.where}: 目录路径 ${explicit} 不在父目录 ${prefix} 之下；` +
              `目录的 path 要么省掉、要么写成 ${prefix}/… 或只写最后一段` +
              `（页面可以写目录之外的绝对路由，侧栏层级与路由前缀是两件事）`,
          )
        }
        // 目录的显式路径是完整路径，页面写的是完整路径（存量写法），两种都收。
        draft.fullPath = trimSlash(explicit)
      }
    } else {
      // 目录按中文名取拼音；页面按文件位置取段 —— 名字会改，URL 不该跟着改。
      const segment =
        draft.kind === 'directory'
          ? slugOf(draft.name, '目录名（parentName）')
          : pageSegment(draft, parentPath, slugOf)
      draft.fullPath = parentPath === undefined ? `/${segment}` : `${trimSlash(parentPath)}/${segment}`
    }
    // 段 = fullPath 去掉父前缀后的剩余部分：显式多段 path（/system/dict/data/:type）不能只留 :type。
    draft.segment =
      parentPath === undefined || absolutePagePath
        ? draft.fullPath.replace(/^\/+/, '')
        : trimSlash(draft.fullPath).slice(trimSlash(parentPath).length + 1)
    if (draft.kind === 'directory') {
      const owner = dirByPath.get(draft.fullPath)
      if (owner !== undefined && owner !== draft) {
        throw new Error(
          `${draft.where}: 目录声明冲突：「${draft.name}」推导出的目录路径 ${draft.fullPath} 已被「${owner.name}」占用；` +
            `给其中一个显式写 path（或 parent），让两个目录的 URL 分开`,
        )
      }
      dirByPath.set(draft.fullPath, draft)
      draft.path = parentPath === undefined ? draft.fullPath : draft.segment
      draft.metaId = `directory:${draft.fullPath}`
    } else {
      draft.path = parentPath === undefined || absolutePagePath ? draft.fullPath : draft.segment
      draft.metaId = pageMetaId(draft, slugOf)
    }
    draft.resolved = true
    resolving.delete(draft)
    return draft
  }
  // 用索引循环：解析过程中可能新建虚拟目录，它们也要轮到。
  for (let index = 0; index < all.length; index += 1) resolve(all[index]!)
  disambiguateActions(all.filter((draft) => draft.kind === 'action'), context)

  // 同一父级下不能两条页面落到同一个 URL。
  const seenPaths = new Map<string, Draft>()
  // 路由名必须唯一：`router.push({ name })` 命中第一条，重名时点「查看详情」会跳到另一页。
  // vue-router 只在 addRoute 时 warn，构建期先说清楚是哪个文件。
  const seenComponentNames = new Map<string, Draft>()
  const seenIds = new Map<string, MenuDeclaration>()
  const menus: MenuDeclaration[] = []
  for (const draft of all) {
    const parentMetaId = draft.parent === null ? null : draft.parent.metaId
    if (draft.kind !== 'action' && draft.fullPath !== '') {
      const previous = seenPaths.get(draft.fullPath)
      if (previous !== undefined) {
        throw new Error(
          `页面路径重复：${describeDraft(previous)} 与 ${describeDraft(draft)} 都指向 ${draft.fullPath}；` +
            `给其中一个显式写 path，或把文件改名区分`,
        )
      }
      seenPaths.set(draft.fullPath, draft)
    }
    if (draft.kind === 'page' && draft.raw !== null && draft.raw.componentName !== '') {
      const name = draft.raw.componentName
      const owner = seenComponentNames.get(name)
      if (owner !== undefined) {
        throw new Error(
          `页面组件名重复：${describeDraft(owner)} 与 ${describeDraft(draft)} 都推导出「${name}」；` +
            `路由名必须唯一（否则 router.push({ name }) 会跳到另一页），请给其中一个写 defineOptions({ name: '…' })`,
        )
      }
      seenComponentNames.set(name, draft)
    }
    const menu = toDeclaration(draft, parentMetaId)
    const duplicate = seenIds.get(menu.metaId)
    if (duplicate !== undefined) {
      if (sameContent(duplicate, menu)) continue
      throw new Error(
        `菜单标识重复：${describeDraft(draft)} 与已有声明 ${menu.metaId} 冲突（内容不同）；` +
          `给其中一个显式写 v-meta:id`,
      )
    }
    seenIds.set(menu.metaId, menu)
    menus.push(menu)
  }
  return menus
}

function nameOf(raw: RawNode): string | undefined {
  const declared = raw.fields.name
  if (declared !== undefined && declared !== '') return declared
  if (raw.auto !== undefined) return raw.auto.text
  // 裸标记的组件用它自己的标签名兜底（<BizAddBtn v-meta />），至少不会两页撞同一个名字。
  if (raw.tag !== '') return raw.tag
  return undefined
}

/** 页面身份：显式 id > 组件路径（`iot/alert/config/index` → `iot-alert-config`）> 名字拼音。 */
/**
 * 页面路径段：取文件位置，不取中文名。
 *
 * 三条理由：① 中文名会改（「故障上报记录」→「故障记录」），URL 不该跟着改；
 * ② 文件位置天然唯一，不会「两个模块都叫巡检路线」直接构建失败；③ 存量 40 个页面全由
 * 文件位置推导，这样零漂移。
 *
 * 规则：按**段数**剥掉父目录（不比对字符串，因为父目录名可能是拼音）——
 * `Repair/` + `faultList` → `faultList`，`iot/` + `plugin/detail` → `plugin/detail`，
 * `iot/alert/` + `config` → `config`。至少留一段，所以挂在虚拟目录（拼音）下的
 * `a/index.vue` 仍然叫 `a`。中文文件名逐段转拼音，ASCII 原样保留。
 */
function pageSegment(
  draft: Draft,
  parentPath: string | undefined,
  slugOf: (text: string, what: string) => string,
): string {
  const raw = draft.raw
  if (raw === null) throw new Error(`${draft.where}: 内部错误：页面缺少原始声明`)
  const chain = raw.relativePath.replace(/\.vue$/, '').replace(/\/index$/, '')
  const chainParts = chain.split('/').filter((part) => part !== '')
  const parentParts =
    parentPath === undefined ? [] : trimSlash(parentPath).split('/').filter((part) => part !== '')
  const drop = Math.min(parentParts.length, chainParts.length - 1)
  return chainParts
    .slice(drop)
    .map((part) => slugOf(part, '页面路径'))
    .join('/')
}

function pageMetaId(draft: Draft, slugOf: (text: string, what: string) => string): string {
  const raw = draft.raw
  if (raw === null) throw new Error(`${draft.where}: 内部错误：页面缺少原始声明`)
  const own = draft.explicitId ?? idFromComponent(raw.component) ?? slugOf(draft.name, '页面标识')
  return `${raw.packageName}:${own}`
}

/**
 * 按钮身份：显式 id > `<页面>#btn-<文案拼音>`。
 *
 * **不用权限码做身份**：一个 API 权限常被多个按钮共用（列表页的「删除」与「批量删除」
 * 都是 `DELETE:/x/**`），拿它当 id 会把两个按钮并成一个。权限码是按钮的属性，不是它的名字。
 *
 * 同一页里同名按钮（两个 tab 各有一个「编辑」）由 `disambiguateActions` 追加 `@click` 片段。
 */
function actionMetaId(draft: Draft, page: Draft | null, slugOf: (text: string, what: string) => string): string {
  const raw = draft.raw
  if (raw === null) throw new Error(`${draft.where}: 内部错误：按钮缺少原始声明`)
  if (draft.explicitId !== undefined) return `${raw.packageName}:${draft.explicitId}`
  const host = draft.structural ?? (page !== null && page.kind === 'page' ? page : null)
  if (host === null) throw new Error(`${draft.where}: 按钮「${draft.name}」没有所属页面，无法推导标识；请显式写 v-meta:id`)
  const hostId = host.metaId.includes(':') ? host.metaId.slice(host.metaId.indexOf(':') + 1) : host.metaId
  return `${raw.packageName}:${hostId}#btn-${slugOf(draft.name, '按钮标识')}`
}

/** 把 `@click` 表达式压成 id 片段：`openForm('update', row.id)` → `openform-update-row-id`。 */
function clickSlug(click: string): string {
  return click.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()
}

/**
 * 同一页面下同名按钮补上 `@click` 片段（`#btn-bian-ji--openform-update`）。
 *
 * 先分组再改名，所以结果与文件里的先后顺序无关 —— 加一个同名按钮不会让已有按钮的 id 漂移，
 * 后端那边的人工覆盖与角色授权才不会丢。`@click` 也撞的（文案与行为完全一样）在采集期就被
 * 当成同一个按钮去重了，这里只会剩下读不出 `@click` 的情况，按文档序补序号并在日志里点名。
 */
function disambiguateActions(actions: Draft[], context: CatalogContext): void {
  const groups = new Map<string, Draft[]>()
  for (const action of actions) {
    if (action.explicitId !== undefined) continue
    const list = groups.get(action.metaId)
    if (list === undefined) groups.set(action.metaId, [action])
    else list.push(action)
  }
  for (const [base, group] of groups) {
    if (group.length < 2) continue
    const used = new Set<string>()
    let index = 0
    for (const action of group) {
      const click = clickSlug(action.raw?.auto?.click ?? '')
      let id = click === '' ? `${base}-${index + 1}` : `${base}--${click}`
      if (used.has(id)) {
        index += 1
        id = `${base}-${index}`
      }
      used.add(id)
      action.metaId = id
      if (click === '') {
        context.log(
          `[permission-meta] ${action.where}: 按钮「${action.name}」在同一页里重名且读不到 @click，` +
            `按文档序取 ${id.split('#')[1]}；建议给它显式写 v-meta:id`,
        )
      }
    }
  }
}

function toDeclaration(draft: Draft, parentMetaId: string | null): MenuDeclaration {
  const raw = draft.raw
  if (raw === null) {
    // 虚拟目录：没有源文件，只保留名字与路径。
    return {
      metaId: draft.metaId,
      packageName: '',
      name: draft.name,
      component: '',
      componentName: '',
      path: draft.path,
      parentMetaId,
      icon: '',
      sort: 0,
      type: 1,
      visible: true,
      keepAlive: true,
      permission: '',
      layout: 'admin',
      mobileScreen: false,
    }
  }
  const fields = raw.fields
  const mobileFooter = metaBoolean(fields, 'mobileFooter')
  return {
    metaId: draft.metaId,
    packageName: raw.packageName,
    name: draft.name,
    component: raw.component,
    componentName: raw.componentName,
    path: draft.path,
    parentMetaId,
    icon: fields.icon ?? '',
    sort: Number(fields.order ?? '0'),
    type: draft.kind === 'page' ? 2 : draft.kind === 'directory' ? 1 : 3,
    // `hidden` 是**建菜单时的默认值**，直通 `visible`（`system_menu.status` 已删）。
    // 建成之后导航栏显示由管理员在视图管理里改 `visible`，同步不能再拿这里的值覆盖它。
    // 旧的 `disabled` 写的是那个不存在的第二列，语义与 `hidden` 完全重叠
    // （都是「不进侧栏」），所以一并退役 —— 保留它只会让人以为还有「停用但仍显示」。
    visible: fields.hidden !== 'true',
    keepAlive: fields.keepAlive !== 'false',
    permission: raw.permission,
    // 选壳只对页面有意义：目录/按钮恒为 `admin`（它们没有自己的视口）。
    //
    // `mobileScreen: true` 是 `layout: 'mobile'` 的旧写法，两者等价；新页面写 `layout`。
    // 这里把旧写法归一到 `layout` 上，下游（路由 `meta` / 选壳）就只剩一个判据，
    // 不会出现「一处读 mobileScreen、一处读 layout」的双真相。
    layout: pageLayout(fields, draft.kind),
    mobileScreen: pageLayout(fields, draft.kind) === 'mobile',
    // 移动壳底栏：只对移动页有意义，非移动页一律不带这个字段（与选壳同一判据）。
    // 未声明时**不写** `undefined`，让「没声明」与「显式 false」在契约里可区分。
    ...(pageLayout(fields, draft.kind) === 'mobile' && mobileFooter !== undefined
      ? { mobileFooter }
      : {}),
  }
}

/**
 * 页面的壳：`layout` 优先，`mobileScreen` 是它的旧写法。
 *
 * 目录与按钮没有自己的视口（它们不渲染页面），一律 `admin` —— 即便有人在目录锚点上
 * 写了 `layout`，那也是配置错误，不该让一个目录拥有「渲染在哪个壳」的属性。
 */
function pageLayout(fields: Record<string, string>, kind: Draft['kind']): MenuLayout {
  if (kind !== 'page') return 'admin'
  const declared = fields.layout
  if (declared === 'mobile' || declared === 'fullscreen' || declared === 'admin') return declared
  return metaBoolean(fields, 'mobileScreen') === true ? 'mobile' : 'admin'
}

function sameContent(left: MenuDeclaration, right: MenuDeclaration): boolean {
  return (
    left.name === right.name &&
    left.path === right.path &&
    left.parentMetaId === right.parentMetaId &&
    left.permission === right.permission
  )
}

function describeDraft(draft: Draft): string {
  return `「${draft.name}」(${draft.metaId === '' ? draft.where : draft.metaId})`
}

function idFromComponent(component: string): string | undefined {
  const trimmed = component.replace(/\/index$/, '')
  if (trimmed === '') return undefined
  const slug = trimmed.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug === '' ? undefined : slug
}

function trimSlash(value: string): string {
  const trimmed = value.replace(/\/+$/, '')
  return trimmed === '' ? '/' : trimmed
}

// ---------------------------------------------------------------------------
// 模板读取
// ---------------------------------------------------------------------------

/** `el-button` / `ElButton`（含 el-button-group 里的那些）。 */
function isButtonTag(node: AstNode): boolean {
  const tag = (node.tag ?? '').replace(/[-_]/g, '').toLowerCase()
  return tag === 'elbutton'
}

/** 子树里的按钮数量：包装组件上的权限码只有在「唯一按钮」时才敢下放。 */
function countButtons(node: AstNode): number {
  let count = 0
  const step = (current: AstNode): void => {
    if (isButtonTag(current)) {
      count += 1
      return
    }
    for (const child of current.children ?? []) step(child)
    for (const branch of current.branches ?? []) for (const child of branch) step(child)
  }
  step(node)
  return count
}

/** `<template>` 与 v-if/v-for 这类不渲染真实 DOM 的节点：不影响「最外层」判定。 */
function isTransparent(node: AstNode): boolean {
  return node.type !== 1 || isTemplateTag(node)
}

/** 按钮文案：只取静态文本；含插值就标记为动态（名字不能猜）。 */
function textContent(node: AstNode): { text: string; dynamic: boolean } {
  let text = ''
  let dynamic = false
  const step = (current: AstNode): void => {
    if (current.type === 2) {
      text += current.content ?? ''
      return
    }
    if (current.type === 5) {
      dynamic = true
      return
    }
    if (current.type === 3) return // 注释
    for (const child of current.children ?? []) step(child)
    for (const branch of current.branches ?? []) for (const child of branch) step(child)
  }
  step(node)
  return { text: text.replace(/\s+/g, ' ').trim(), dynamic }
}

function clickOf(node: AstNode): string {
  const directive = (node.props ?? []).find(
    (prop) => prop.type === 7 && prop.name === 'on' && prop.arg?.content === 'click',
  )
  return (directive?.exp?.content ?? '').replace(/\s+/g, ' ').trim()
}

/** `<Auth permi="a:b:c">` / `<Auth :permi="['a:b:c']">` 的权限码。 */
function permiAttrOf(node: AstNode): string[] {
  const found: string[] = []
  for (const prop of node.props ?? []) {
    if (prop.type === 6 && prop.name === 'permi') {
      // 普通属性：值在 `value.content` 里（`AstProp` 只声明了本仓用到的字段，这里就地补窄类型）。
      const value = (prop as { value?: { content?: string } | null }).value
      if (typeof value?.content === 'string' && value.content !== '') found.push(value.content)
      continue
    }
    if (prop.type !== 7 || prop.name !== 'bind' || prop.arg?.content !== 'permi') continue
    // 绑定属性：字符串字面量按单条码收，数组字面量按多条收；变量实参读不出来就不猜。
    const one = readLiteral(prop.exp?.content)
    if (one !== undefined) {
      found.push(one)
      continue
    }
    const many = readArrayLiteral(prop.exp?.content)
    if (many !== undefined) found.push(...many)
  }
  return found
}

/**
 * `v-if` / `v-else-if` 上的权限门：`v-if="$hasPermi(['a:b:c'])"` 就是按钮的权限码。
 *
 * 只认**整条**表达式能读出确切语义的情形，读不出来就返回空（宁可不采集，也不猜错码）：
 * - `$hasPermi([...])` 单独成条 → 那几条码；
 * - `a && $hasPermi([...])` → 业务条件忽略，只取权限那几条；
 * - 出现 `||`、`!`、变量实参等无法静态判定的写法 → 整条放弃。
 */
function ifGuardOf(node: AstNode): string[] {
  const guard = (node.props ?? []).find(
    (prop) => prop.type === 7 && (prop.name === 'if' || prop.name === 'else-if'),
  )
  const source = guard?.exp?.content
  if (source === undefined) return []
  const codes: string[] = []
  for (const part of splitConjuncts(source)) {
    const list = guardCodesOf(part)
    if (list === undefined) return []
    codes.push(...list)
  }
  return codes
}

/** 按顶层 `&&` 切开：括号里、字符串里的 `&&` 不算。 */
function splitConjuncts(source: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote = ''
  let from = 0
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]
    if (quote !== '') {
      if (char === '\\') i += 1
      else if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '(' || char === '[' || char === '{') {
      depth += 1
      continue
    }
    if (char === ')' || char === ']' || char === '}') {
      depth -= 1
      continue
    }
    if (depth === 0 && char === '&' && source[i + 1] === '&') {
      parts.push(source.slice(from, i))
      i += 1
      from = i + 1
    }
  }
  parts.push(source.slice(from))
  return parts.map((part) => part.trim()).filter((part) => part !== '')
}

/**
 * 一个 `&&` 片段的权限码：
 * - 纯 `$hasPermi([...])` → 那几条；
 * - 纯 `$hasRole([...])` → 空（角色不进权限码）；
 * - 不含权限函数（`ok` / `row.status === 1`）→ 空：业务条件不影响「按钮需要什么权限」；
 * - 其余（`||`、`!`、变量实参）→ `undefined`，整条门放弃。
 */
function guardCodesOf(part: string): string[] | undefined {
  let text = part.trim()
  while (text.startsWith('(') && text.endsWith(')') && balanced(text.slice(1, -1))) {
    text = text.slice(1, -1).trim()
  }
  const permi = /^\$hasPermi\(\s*(\[[\s\S]*\])\s*\)$/.exec(text)
  if (permi !== null) return readArrayLiteral(permi[1]) ?? undefined
  if (/^\$hasRole\(\s*\[[\s\S]*\]\s*\)$/.test(text)) return []
  if (!text.includes('$hasPermi') && !text.includes('$hasRole')) return []
  return undefined
}

function balanced(text: string): boolean {
  let depth = 0
  let quote = ''
  for (const char of text) {
    if (quote !== '') {
      if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '(') depth += 1
    else if (char === ')') {
      depth -= 1
      if (depth < 0) return false
    }
  }
  return depth === 0 && quote === ''
}

/**
 * 权限码：`v-meta` 里的 `permission` 优先，其次是同元素的权限门 ——
 * `<Auth permi>` 属性、`v-if="$hasPermi([...])"`、存量 `v-hasPermi="['a','b']"`。
 *
 * 多条权限码用换行拼接 —— 后端 `normalizedPermissions` 就是按行拆的，一个按钮可以要求多个权限码。
 * 只收静态字面量：读不出来的表达式不猜，按钮照常采集、但不带权限码。
 */
function permissionOf(node: AstNode, fields: Record<string, string>): string {
  const declared = fields.permission
  if (declared !== undefined && declared !== '') return declared
  const codes: string[] = []
  const seen = new Set<string>()
  const add = (list: readonly string[]): void => {
    for (const code of list) {
      if (code === '' || seen.has(code)) continue
      seen.add(code)
      codes.push(code)
    }
  }
  add(permiAttrOf(node))
  // 存量指令：编译期已降级成 v-if，两条同时存在时按「都要满足」并集采集。
  const directive = directivesNamed(node, 'hasPermi')[0]
  if (directive !== undefined) add(readArrayLiteral(directive.exp?.content) ?? [])
  add(ifGuardOf(node))
  return codes.join('\n')
}

function lineOf(node: AstNode): number {
  return node.loc?.start.line ?? 0
}
