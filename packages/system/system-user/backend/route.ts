import { NOT_HANDLED, type LegacyRouteModule, type LegacyRouteRequest } from '@zjarlin/system-api/shared'
import { jsonObjectBody } from '@zjarlin/system-api/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import { requireCatalogInstaller } from './access.ts'
import { menuIdOf } from './parameters.ts'
import type { MenuCatalog, MenuCatalogApi, MenuDeclaration } from './contract.ts'

/**
 * `/system/menu` 的旧协议路由。
 *
 * 这里只装 `MenuCatalogController` 的三个**目录元数据**端点，它们与 Kotlin
 * `SystemMenuController.installEndpoints` 里那三段一一对应。菜单本身的
 * CRUD / `tree` / `breadcrumb` / `change-parent` / `move` 属于同一个 Controller
 * 的另一半，尚未迁移；打过来回 `NOT_HANDLED`，适配器翻成 HTTP 404 `请求地址不存在`
 * （「路由没注册」，与业务 `请求资源不存在` 是两条不同文案），与迁移前完全一致，
 * 不会变成「看起来能点但结果为空」。
 *
 * 为什么不把未迁移端点也注册成「空实现」：`/system/menu/tree` 返回 `[]` 与返回 404
 * 在前端是两种完全不同的故障 —— 前者让侧栏安静地变空、排查时先怀疑数据，
 * 后者立刻指向「端点没实现」。
 */
export function menuRouteModule(catalog: MenuCatalogApi): LegacyRouteModule {
  return {
    routeKey: '/system/menu',
    async handle({ request, context, path, query }: LegacyRouteRequest) {
      if (request.method === 'POST' && path === '/system/menu/metadata/sync') {
        // 鉴权在解析请求体**之前**：非管理员不该触发一次 JSON 解析，
        // 更不该借错误文案差异（`JSON 格式非法` vs `只有平台管理员…`）
        // 判断出「这个端点存在、只是我没权限」之外的任何东西。
        requireCatalogInstaller(context)
        return catalog.synchronize(await catalogBody(request))
      }
      if (request.method === 'GET' && path === '/system/menu/metadata/exists') {
        requireCatalogInstaller(context)
        return catalog.hasDefaults(menuIdOf(query.get('id')))
      }
      if (request.method === 'PUT' && path === '/system/menu/metadata/reset') {
        requireCatalogInstaller(context)
        return catalog.reset(menuIdOf(query.get('id')))
      }
      return NOT_HANDLED
    },
  }
}

/** 声明里每个字段的类型，与 Kotlin `MenuDeclaration` 的属性声明一致。 */
const DECLARATION_TEXT_FIELDS = [
  'metaId', 'packageName', 'name', 'component', 'componentName', 'path', 'icon', 'permission',
] as const
const DECLARATION_NUMBER_FIELDS = ['sort', 'type', 'status'] as const
const DECLARATION_BOOLEAN_FIELDS = ['visible', 'keepAlive', 'alwaysShow'] as const

/**
 * 解析前端构建产物 `virtual:page-catalog` 的载荷。
 *
 * 不直接 `as MenuCatalog`：那个断言在类型上成立、在运行时什么都不检查，
 * 于是 `{"menus": {"0": ...}}` 会一路走到 `validateCatalog` 的
 * `catalog.menus.map(...)` 上炸成 TypeError → 500，而它本该是 400。
 *
 * 文案统一用 `请求体缺失、格式错误或 Content-Type 不受支持`：Kotlin 侧这类形状错误
 * 由 Ktor 包成 `ContentTransformationException`，`PlatformWeb.kt` 把它翻成这一句。
 * 换一句新话会让前端「按文案分类」的地方多出一个无分支的值。
 */
async function catalogBody(request: Request): Promise<MenuCatalog> {
  const body = await jsonObjectBody(request)
  try {
    return parseCatalog(body)
  } catch (error) {
    if (isShapeError(error)) {
      throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
    }
    throw error
  }
}

/** 形状错误的标记：只在 `parseCatalog` 内部抛，出了这个函数一律转成固定文案。 */
class ShapeError extends Error {}

function isShapeError(error: unknown): boolean {
  return error instanceof ShapeError
}

function parseCatalog(body: Readonly<Record<string, unknown>>): MenuCatalog {
  const schemaVersion = body.schemaVersion
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion)) {
    throw new ShapeError('schemaVersion')
  }
  const application = text(body.application)
  const packages = body.packages
  if (!Array.isArray(packages)) {
    throw new ShapeError('packages')
  }
  const menus = body.menus
  if (!Array.isArray(menus)) {
    throw new ShapeError('menus')
  }
  return {
    schemaVersion,
    application,
    packages: packages.map((item) => text(item)),
    menus: menus.map((item) => parseDeclaration(item)),
  }
}

function parseDeclaration(value: unknown): MenuDeclaration {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ShapeError('menus[]')
  }
  const raw = value as Record<string, unknown>
  const declaration: Record<string, unknown> = {}
  for (const field of DECLARATION_TEXT_FIELDS) {
    declaration[field] = text(raw[field])
  }
  for (const field of DECLARATION_NUMBER_FIELDS) {
    declaration[field] = integer(raw[field])
  }
  for (const field of DECLARATION_BOOLEAN_FIELDS) {
    declaration[field] = boolean(raw[field])
  }
  const parent = raw.parentMetaId
  declaration.parentMetaId = parent === undefined || parent === null ? null : text(parent)
  // 字段集合必须与 `MenuDeclaration` 完全一致：漏一个（例如以后给声明加字段）
  // 会让它变成 `undefined` 再被 `String(undefined)` 写进 defaults JSON。
  return declaration as unknown as MenuDeclaration
}

/**
 * 文本字段：接受字符串，也接受标量数字/布尔并转成字符串。
 *
 * 后半条不是宽容，而是**对齐 Jackson**：JVM 侧的 `platformObjectMapper()` 没有关掉
 * `ALLOW_COERCION_OF_SCALARS`，`{"name": 1}` 在 Kotlin 上会读成 `"1"`。这里若只收字符串，
 * 同一份载荷就会出现「JVM 收、TS 拒」的分叉，而这类分叉只会在切换后端的那天才暴露。
 */
function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return String(value)
  throw new ShapeError('text')
}

/** 整数字段：JSON number 必须落在 int32 内；`1.0` 这种「值是整数的小数」照 Kotlin 收下。 */
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ShapeError('integer')
  }
  if (!Number.isInteger(value) || value < -2_147_483_648 || value > 2_147_483_647) {
    throw new ShapeError('integer')
  }
  return value
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') {
    throw new ShapeError('boolean')
  }
  return value
}
