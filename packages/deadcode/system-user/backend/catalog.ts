/**
 * 菜单目录的纯逻辑半边：校验、稳定编号、字段映射与人工覆盖捕获。
 *
 * 与数据库无关，所以能逐条对照 Kotlin `MenuCatalogTest`
 * （`studio/lib/system/user/src/test/kotlin/.../menu/MenuCatalogTest.kt`）。
 * 失败一律抛 `platformError('validation', …)`，文案与 Kotlin `require` 的
 * message 逐字一致 —— 前端 `MenuManagement.vue` 把这些文案直接弹给用户。
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type { MenuCatalog, MenuDeclaration, MenuRow, MenuValues } from './contract.ts'

/** 声明允许的字段值上限，与 Kotlin `validateCatalog` 的常量一一对应。 */
const MAX_APPLICATION_LENGTH = 100
const MAX_MENUS = 10_000
const MAX_META_ID_LENGTH = 400
/** `[A-Za-z0-9@/_.-]+`：应用标识会进 `system_menu_metadata.id`，不能带分隔符以外的字符。 */
const APPLICATION_PATTERN = /^[A-Za-z0-9@/_.-]+$/
/** 目录 / 页面 / 按钮。 */
const TYPE_DIRECTORY = 1
const TYPE_PAGE = 2
const TYPE_BUTTON = 3

/**
 * `system_menu_metadata.id` 的稳定编号。
 *
 * 取 SHA-256 前 6 字节（48 位）十六进制，取负再减 1：菜单表的历史主键是正数自增，
 * 负号段留给「源码声明出来、还没被人手改过」的菜单。48 位保证落在
 * `Number.MAX_SAFE_INTEGER` 内 —— 用完整 64 位会让前端 `JSON.parse` 丢精度，
 * 而菜单 id 会进 URL 与 `el-tree` 的 `node-key`，丢精度就是「点错节点」。
 *
 * 摘要用 `@noble/hashes` 而不是 `node:crypto`：**本文件要保持运行时中立**。
 * 功能包的后端半边也会被浏览器验收夹具与前端构建图直接加载，届时 `node:crypto`
 * 会被换成一个 **`createHash` 恒为 undefined** 的 polyfill —— 实测症状是
 * `TypeError: createHash2 is not a function`，而更坏的情况是打包器把它静默 stub 掉、
 * 菜单 id 全体算错且不报错。
 * 也不能用 `crypto.subtle`：它是异步的，而建树/认领都在同步函数里算编号。
 *
 * `@noble/hashes` 是纯 JS、无运行时依赖、Node / Bun / 浏览器三边同字节，
 * 且已实测与 `node:crypto` 的 `sha256` 前 6 字节完全一致（见 `catalog.test.ts`）。
 */
export function stableMenuId(identity: string): number {
  const bytes = sha256Bytes(identity)
  let hex = ''
  for (let index = 0; index < 6; index += 1) {
    hex += (bytes[index] ?? 0).toString(16).padStart(2, '0')
  }
  // 48 位十六进制最大 281474976710655，远小于 2^53，不会丢精度。
  return -(Number.parseInt(hex, 16) + 1)
}

function sha256Bytes(value: string): Uint8Array {
  return sha256(new TextEncoder().encode(value))
}

/**
 * 宣告目录的合法性。
 *
 * 顺序与 Kotlin 完全一致：先整体（版本、应用标识、规模、重复项），再逐条，
 * 最后才做成环检测。**顺序是契约**：第一批错误文案会被前端原样弹给用户，
 * 换顺序会让「既有非法版本又有空名称」的载荷报出不同的话。
 */
export function validateCatalog(catalog: MenuCatalog): void {
  if (catalog.schemaVersion !== 1) {
    throw platformError('validation', '不支持的菜单目录版本')
  }
  if (catalog.application.length > MAX_APPLICATION_LENGTH) {
    throw platformError('validation', '应用标识过长')
  }
  if (!APPLICATION_PATTERN.test(catalog.application)) {
    throw platformError('validation', '应用标识无效')
  }
  if (catalog.menus.length > MAX_MENUS) {
    throw platformError('validation', '菜单目录过大')
  }
  if (new Set(catalog.packages).size !== catalog.packages.length) {
    throw platformError('validation', '页面包重复')
  }
  const byId = new Map(catalog.menus.map((menu) => [menu.metaId, menu]))
  if (byId.size !== catalog.menus.length) {
    throw platformError('validation', '菜单稳定标识重复')
  }
  const components = catalog.menus.filter((menu) => menu.type === TYPE_PAGE).map((menu) => menu.component)
  if (new Set(components).size !== components.length) {
    throw platformError('validation', '菜单组件重复')
  }
  const packages = new Set(catalog.packages)
  for (const menu of catalog.menus) {
    validateDeclaration(menu, byId, packages)
  }
  // 成环检测：父链最长不超过节点数，走到底还回不到 null 就是环。
  for (const menu of catalog.menus) {
    let cursor = menu.parentMetaId
    let hops = 0
    while (cursor !== null) {
      hops += 1
      if (hops > catalog.menus.length) {
        throw platformError('validation', `菜单父级成环：${menu.metaId}`)
      }
      // 父级存在性已在上面逐条校验，这里用 `getValue` 语义即可。
      cursor = (byId.get(cursor) as MenuDeclaration).parentMetaId
    }
  }
}

function validateDeclaration(
  menu: MenuDeclaration,
  byId: ReadonlyMap<string, MenuDeclaration>,
  packages: ReadonlySet<string>,
): void {
  if (menu.name.trim().length === 0) {
    throw platformError('validation', '菜单名称为空')
  }
  // 按钮不参与路由，没有 path；目录与页面必须有。
  if (menu.type !== TYPE_BUTTON && menu.path.trim().length === 0) {
    throw platformError('validation', '菜单路径为空')
  }
  if (menu.metaId.length < 1 || menu.metaId.length > MAX_META_ID_LENGTH) {
    throw platformError('validation', '菜单稳定标识无效')
  }
  if (!(menu.type >= 1 && menu.type <= 3)) {
    throw platformError('validation', '菜单类型无效')
  }
  if (menu.type === TYPE_PAGE) {
    if (!packages.has(menu.packageName)) {
      throw platformError('validation', '菜单属于未依赖的页面包')
    }
    if (!menu.metaId.startsWith(`${menu.packageName}:`)) {
      throw platformError('validation', '菜单标识不属于声明的包')
    }
    if (menu.component.trim().length === 0 || menu.component.includes('..')) {
      throw platformError('validation', '菜单组件无效')
    }
  }
  if (menu.type === TYPE_BUTTON) {
    // 按钮挂在页面（或目录）下，路径由父级决定，自己没有路由。
    if (menu.parentMetaId === null) {
      throw platformError('validation', '按钮没有所属菜单')
    }
    if (menu.component.trim().length !== 0) {
      throw platformError('validation', '按钮不应声明组件')
    }
    if (menu.path.length !== 0) {
      throw platformError('validation', '按钮不应声明路径')
    }
  }
  if (menu.parentMetaId !== null) {
    // 目录可以递归嵌套（虚拟父菜单），页面与按钮挂在哪一层都合法；只要求父级存在且不成环。
    if (!byId.has(menu.parentMetaId)) {
      throw platformError('validation', `菜单父级不存在：${menu.parentMetaId}`)
    }
    // 目录的 path 必须相对父目录：它的完整 URL 由父级拼出来。
    // 页面可以写绝对 path：侧栏层级（parentMetaId）与前端路由（path）是两件事。
    // 实测 2026-12-14：「告警中心」/iot/alert-center 是「物联网」/iot 的子目录，
    // 四个流程页作为它的子级仍保留 /iot/alert/record 等绝对路由；若强制页面
    // path 相对目录，只能把路由改成 /iot/alert-center/alert/record，破坏既有地址。
    if (menu.type === TYPE_DIRECTORY && menu.path.startsWith('/')) {
      throw platformError('validation', '子菜单路径必须相对目录')
    }
  } else {
    if (menu.type === TYPE_BUTTON) {
      throw platformError('validation', '按钮必须有父级')
    }
    if (!menu.path.startsWith('/')) {
      throw platformError('validation', '顶层菜单路径必须为绝对路径')
    }
  }
}

/**
 * 人工覆盖的捕获。
 *
 * `previous` 是旧覆盖，`applied` 是**上次同步后真正生效**的值，`current` 是现在的库值。
 * 只有「当前值 ≠ 上次生效值」的字段才算人工改过；否则每次源码升级都会把
 * 「和旧默认值相同、但与新默认值不同」的字段误判成人工覆盖，用户的显隐设置就永远改不回来。
 *
 * 已存在的覆盖**不因新默认值相等而消失**：把 `previous` 原样并进去，
 * 于是「人工把它改成和源码默认值一样」这种意图也能被记住。
 *
 * `addressChanged` 是「声明地址与当前库行地址不同」：这一行被源码换到了新 URL。
 * 此时旧覆盖里的 `path` 属于旧地址，不能拦住声明的新路径 —— 地址是身份而不是
 * 展示配置，源码改了地址，覆盖里的旧值必须让位。显隐覆盖不在这里动：
 * 「显式隐藏」的收敛在 `decideOverrides()`，它同时知道新旧默认值。
 */
export function captureOverrides(
  previous: MenuValues,
  applied: MenuValues,
  current: MenuValues,
  addressChanged = false,
): MenuValues {
  const overrides: Record<string, string> = { ...previous }
  for (const [key, value] of Object.entries(current)) {
    if (applied[key] !== value) {
      overrides[key] = value
    }
  }
  if (addressChanged) {
    delete overrides.path
  }
  return overrides
}

/**
 * 声明 → 菜单字段。
 *
 * 键顺序与 Kotlin `MenuDeclaration.values()` 的 `linkedMapOf` 一致：`defaults` /
 * `applied` 是会被原样写进 TEXT 列的 JSON，键序影响「同一份声明两次同步是否逐字节相同」
 * 的判据（`unchanged` 比较用的是对象深比较，但落库后的 JSON 文本也会被人读）。
 */
export function declarationValues(menu: MenuDeclaration, parentId: number): Record<string, string> {
  return {
    componentName: menu.componentName,
    name: menu.name,
    component: menu.component,
    path: menu.path,
    parentId: String(parentId),
    icon: menu.icon,
    sort: String(menu.sort),
    type: String(menu.type),
    visible: String(menu.visible),
    keepAlive: String(menu.keepAlive),
    permission: menu.permission,
  }
}

/** 菜单行 → 字段。`null` 的默认值与 Kotlin `values()` 的 `?: 0L` / `?: true` 一一对应。 */
export function menuRowValues(menu: MenuRow): Record<string, string> {
  return {
    componentName: menu.componentName ?? '',
    name: menu.name,
    component: menu.component ?? '',
    path: menu.path ?? '',
    parentId: String(menu.parentId ?? 0),
    icon: menu.icon ?? '',
    sort: String(menu.sort),
    type: String(menu.type),
    // 两个布尔列在库里可以为 NULL（早期种子没写），Kotlin 侧一律当 `true`。
    visible: String(menu.visible ?? true),
    keepAlive: String(menu.keepAlive ?? true),
    permission: menu.permission ?? '',
  }
}

/** 页内身份：`<包名>:<页内身份>` 去掉包名前缀；换包时这一段不变。 */
export function ownKeyOfDeclaration(menu: MenuDeclaration): string {
  const prefix = `${menu.packageName}:`
  return menu.metaId.startsWith(prefix) ? menu.metaId.slice(prefix.length) : menu.metaId
}

/**
 * 元数据行 id 是 `<应用>:<包名>:<页内身份>`；应用标识与 npm 包名都不含 `:`，
 * 所以剥掉前两段就落到页内身份上。
 *
 * 冒号不足两段时**原样返回**，与 Kotlin `substringAfter(':').substringAfter(':')` 一致
 * （`substringAfter` 找不到分隔符就返回整串，不返回空串）。这个差异是实质性的：
 * 返回空串会让「格式不符合预期的历史 id」全部落到同一个 `''` 页内身份上，
 * 于是几条无关的旧元数据行互相认领、互相覆盖，而原样返回至少保持它们彼此不同。
 */
export function ownKeyOfMetadataRow(metadataId: string): string {
  // 逐字照 Kotlin 的 `substringAfter`：**找不到分隔符时返回整串**，不是空串。
  return substringAfter(substringAfter(metadataId, ':'), ':')
}

/** Kotlin `String.substringAfter(delimiter)`：缺分隔符时返回原串。 */
function substringAfter(value: string, delimiter: string): string {
  const index = value.indexOf(delimiter)
  return index < 0 ? value : value.slice(index + delimiter.length)
}

/**
 * 目录：**完整 URL** 相同，不限旧行挂在根级还是某个目录下。
 *
 * 早期只认根级，是因为同步出来的目录都是顶层。实测 2026-12-14：「告警中心」
 * 是平台种子写在「物联网」/iot 下的子目录（`/iot/alert-center`），源码用
 * `parentName` + `parent` 声明它时会被当成新目录，侧栏于是出现两条同名目录。
 * 目录的身份是 URL（`resolveMenuUrl` 拼出来的完整地址），层级只是摆放位置：
 * 声明在「物联网」下、库行也在「物联网」下时，完整地址相同就该认领同一行。
 * 旧行在别的层级也没关系 —— 认领后父级由声明改回来，URL 不变。
 */
export function matchesLegacyDirectory(
  row: MenuRow,
  declarationUrl: string,
  rowUrl: string,
): boolean {
  return row.type === TYPE_DIRECTORY
    && declarationUrl !== ''
    && rowUrl === declarationUrl
}

/**
 * 页面：component 相同、**且完整 URL 相同**。
 *
 * 只比 component 不够：`scada/published/index` 是参数化页面，被「已发布页面」与 10 条
 * 「（画布）」菜单共用，靠路由末段的画面 code 区分。按 component 认领会让 11 条声明
 * 一起指向同一行，同步直接抛「菜单声明匹配到多个旧菜单」。
 *
 * `views/` 前缀与 `.vue` 后缀不算差异（见 `normalizeComponent`）；URL 的比较由调用方
 * 用 `resolveMenuUrl()` 各自的父级链算好后传进来。
 */
export function matchesLegacyPage(
  menu: MenuDeclaration,
  row: MenuRow,
  declarationUrl: string,
  rowUrl: string,
): boolean {
  return row.type === TYPE_PAGE
    && normalizeComponent(row.component ?? '') === menu.component
    && rowUrl !== ''
    && rowUrl === declarationUrl
}

/**
 * 把「相对路径 + 父级」解析成完整 URL（去掉首尾斜杠）；解析不出来返回空串。
 *
 * 判据与前端 `planMenuRoutes` 的 `resolveMenuPath` 同源：拒绝 `?` `#` `\\`、
 * 带协议的、以及含 `.` / `..` 段的路径；绝对路径原样取用，相对路径拼在父级之后。
 *
 * `lookup` 由调用方按自己的数据源给：声明侧按 `parentMetaId` 查声明表，
 * 库行侧按 `parentId` 查同步前的整表快照。找不到父级（悬空行）或父级链成环时
 * 返回空串 —— 这种残行降级为「认不到」，而不是「认错」。
 */
export function resolveMenuUrl(
  path: string,
  parentKey: string | number | null,
  lookup: (key: string | number) => { readonly path: string | null; readonly parent: string | number | null } | undefined,
): string {
  const resolve = (
    currentPath: string,
    currentParent: string | number | null,
    visited: ReadonlySet<string | number>,
  ): string => {
    if (!currentPath) return ''
    if (/[?#\\]/.test(currentPath) || currentPath.includes('://')) return ''
    if (currentPath.split('/').some((part) => part === '..' || part === '.')) return ''
    if (currentPath.startsWith('/')) return trimSlashes(currentPath)
    if (currentParent === null || visited.has(currentParent)) return ''
    const parent = lookup(currentParent)
    if (parent === undefined) return ''
    const parentUrl = resolve(parent.path ?? '', parent.parent, new Set([...visited, currentParent]))
    if (parentUrl === '') return ''
    return trimSlashes(`${parentUrl}/${currentPath}`)
  }
  return resolve(path, parentKey, new Set())
}

/**
 * 同步前整表快照里某条库行的完整 URL。
 *
 * 库行的父级边是 `parent_id`（不是 `parentMetaId`），所以这里按 id 查快照，
 * 而 `parentId = 0` / `null` 都当根级（与 `declarationValues` 落库时一致）。
 * 悬空父级与成环都返回空串 —— 这种残行降级为「认不到地址」，不会被当成同址而误删。
 */
export function menuRowUrl(row: MenuRow, existing: ReadonlyMap<number, MenuRow>): string {
  return resolveMenuUrl(row.path ?? '', row.parentId ?? null, (parentId) => {
    const parent = existing.get(Number(parentId))
    return parent === undefined ? undefined : { path: parent.path, parent: parent.parentId ?? null }
  })
}

/**
 * 没有元数据行的按钮（早期种子数据）：同名 + 同权限码 + **同一父级**。
 *
 * 必须带上父级：全站有 35 个页面各有一个「重置」，不限定父级就会一次命中几十行。
 */
export function matchesSeededButton(menu: MenuDeclaration, row: MenuRow, parentId: number): boolean {
  return row.type === TYPE_BUTTON
    && (row.parentId ?? 0) === parentId
    && row.name === menu.name
    && (row.permission ?? '') === menu.permission
}

/**
 * 组件路径的规范形：去掉查询串、`.vue` 后缀、开头的斜杠与 `views/` 前缀。
 *
 * 这三件事都由**历史数据**逼出来，不是洁癖：种子与旧客户端写入过
 * `views/system/menu/index.vue`、`/system/menu/index`、`system/menu/index?x=1` 三种写法，
 * 而声明侧永远是 `system/menu/index`。少归一化一种，那一行就永远认不回来，
 * 每次同步都会按新编号再插一行重复菜单。
 *
 * 导出而不是私有：`service.ts` 的重复行清理要用同一份规则，
 * 两处各写一遍就会在某个边界（例如大写 `.VUE`）上分叉。
 */
export function normalizeComponent(value: string): string {
  let text = value
  const query = text.indexOf('?')
  if (query >= 0) text = text.slice(0, query)
  if (text.endsWith('.vue')) text = text.slice(0, -'.vue'.length)
  text = text.replace(/^\/+/, '')
  if (text.startsWith('views/')) text = text.slice('views/'.length)
  return text
}

/**
 * URL 的末段：`/scada/post-page` → `post-page`，`published` → `published`。
 *
 * 只用于「同一个组件挂了多个页面」时把声明与旧行分开（见 {@link legacyMenusOf}）。
 * 空路径返回空串 —— 两个都空串的页面会被判成同一页，调用方据此报冲突，不会静默选一个。
 */
export function lastSegmentOf(path: string): string {
  const trimmed = trimSlashes(path)
  const index = trimmed.lastIndexOf('/')
  return index < 0 ? trimmed : trimmed.slice(index + 1)
}

/** 去掉首尾斜杠。`/items` 与 `items/` 是同一个 URL，种子与声明各写过一种。 */
export function trimSlashes(value: string): string {
  return value.replace(/^\/+/, '').replace(/\/+$/, '')
}

/**
 * 弱认领只在**唯一**命中时才算数。
 *
 * 撞多行说明这几行分不出谁是谁（同名的另一个包、同页两个文案一样的按钮），
 * 这时宁可当新菜单，也不能让整批同步抛 400 —— 一条认不准的按钮不该拖垮全部菜单。
 * 强特征（目录 URL、页面 component）撞多行仍是错误，走调用方的 `legacy.length <= 1` 判定。
 */
export function uniqueOrNone<TRow>(candidates: readonly TRow[]): readonly TRow[] {
  return candidates.length === 1 ? candidates : []
}

/**
 * 找出这条声明可能对应的旧菜单行。
 *
 * 每一类都先用「强特征」精确认领，认不到再退回弱特征；弱特征一旦被拿来当首选，
 * 「换个包」这种本该无感的操作就会误命中别人的行。
 *
 * | 类型 | 首选 | 兜底 |
 * | --- | --- | --- |
 * | 目录 | 完整 URL 相同（不限层级） | 无（URL 就是目录的身份） |
 * | 页面 | component 唯一命中时直接认；共用组件时 component + 完整 URL | 页内身份相同（包内路径改过、但写了 `v-meta:id`） |
 * | 按钮 | 页内身份相同 | 文案 + 权限码 + **同一父级**（早期种子数据没有元数据行） |
 *
 * 页面为什么必须再比一次 URL：`scada/published/index` 这一个组件挂了十个画布页
 * （`/scada/<画面 code>`，由 `V20261222` / `V20261224` 建）。只比 component 会在
 * **首次同步**（库里还没有任何 metadata 行）时一次认领十行，`legacy.length > 1`
 * 直接 400 —— 整个菜单目录装不进来，症状是登录后侧栏一条菜单都没有。
 * 生产库躲过这一条只是因为那十行早就有各自的 metadata 行（`state` 命中在前），
 * 空库重建（新环境、桌面端首启、本地探针库）必然踩到。
 *
 * 比对的是 URL 末段而不是整条路径：画布页的末段就是稳定标识（`ScadaPublishedPage`
 * 取路由末段作画面 code），目录搬家长度不变；而 `parentId` 此时还在解析中，
 * 不能用「同一父级」当判据。
 */
export function legacyMenusOf(
  menu: MenuDeclaration,
  existing: ReadonlyMap<number, MenuRow>,
  ownKeyByMenuId: ReadonlyMap<number, string>,
  parentId: number,
  declarationUrl: string,
): readonly MenuRow[] {
  const ownKey = ownKeyOfDeclaration(menu)
  const rows = [...existing.values()]
  /** 库行的完整 URL：父级按**同步前的整表快照**解析，悬空/成环时为空串。 */
  const rowUrlOf = (row: MenuRow): string => menuRowUrl(row, existing)
  if (menu.type === TYPE_DIRECTORY) {
    return rows.filter((row) => matchesLegacyDirectory(row, declarationUrl, rowUrlOf(row)))
  }
  if (menu.type === TYPE_PAGE) {
    // 显式隐藏（`v-meta hidden: true`）的页面：先在库里按**声明的完整地址**找行。
    //
    // 这是「显式关闭的菜单不许在重启/重新同步后复活」的第一道判据：种子、旧版本
    // 同步或手工建过的行可能组件名已经对不上（或同一个组件挂了多个地址），
    // 但**地址**是页面的用户契约 —— 同一地址上的行就是这一页的落点。
    // 认领它之后，`decideOverrides()` 第三支不会把旧行的 `visible: true` 记成人工覆盖
    // （见那里的注释），显隐按声明的 `false` 收敛。
    //
    // 只对隐藏页面生效：可见页面的认领仍按 component（换包、改组件名都发生过，
    // 地址可能只是被种子挂错了位置，判据见下面的单组件捷径）。
    if (menu.visible === false && declarationUrl !== '') {
      const sameAddress = rows.filter((row) => row.type === TYPE_PAGE
        && rowUrlOf(row) === declarationUrl)
      if (sameAddress.length > 0) return sameAddress
    }
    const sameComponent = rows.filter((row) => row.type === TYPE_PAGE
      && normalizeComponent(row.component ?? '') === menu.component)
    // 组件在本次构建里唯一（页面表按 component 建索引），所以「全库只有一行用这个组件」
    // 时它就是同一页 —— 地址对不上只说明这一行挂在历史位置：实测形态是种子把页面藏在
    // `菜单目录` 组行下面（`/infra/log/api-access-log`），或组行自己占着声明地址
    // （`/infra/file/file` 之于 `/infra/file`）。认领它、地址由同步改回来，侧栏才不会
    // 多出第二条指向同一组件的入口。
    if (sameComponent.length === 1) return sameComponent
    // 多行共用组件 = 参数化页面的兄弟路由（见 `matchesLegacyPage`）：只有**地址**能把它们
    // 分开，所以按「component + 完整 URL」两条一起比。解析不出声明地址时无从比对，
    // 宁可当新菜单，也不能整批 400。
    if (declarationUrl === '') return []
    const strong = sameComponent.filter((row) => matchesLegacyPage(menu, row, declarationUrl, rowUrlOf(row)))
    if (strong.length > 0) return strong
    return uniqueOrNone(rows.filter((row) => ownKeyByMenuId.get(row.id) === ownKey))
  }
  // 按钮的页内身份 `<页面>#btn-<文案>` 只在包内唯一，跨包的两个 `index` 页会撞，
  // 所以再叠一次父级；父级已是解析出来的 menu_id，等价于「同一页」。
  const samePage = rows.filter((row) => ownKeyByMenuId.get(row.id) === ownKey && (row.parentId ?? 0) === parentId)
  if (samePage.length > 0) return samePage
  return uniqueOrNone(rows.filter((row) => matchesSeededButton(menu, row, parentId)))
}
