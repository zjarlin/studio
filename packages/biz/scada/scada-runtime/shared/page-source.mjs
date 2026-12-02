/**
 * 页面数据来源的解析规则：**纯函数**，不接触网络、Vue 或宿主状态。
 *
 * 这里回答一个问题：**图元配置里那个 `source` 字符串，到底该打到哪个端点。**
 *
 * 背景：早先只有「产品」「设备」两种来源，`sourceOfKind()` 写死成
 * `source === 'device' ? 'device' : 'product'`，于是除这两页之外的所有列表页
 * （用户 / 角色 / 岗位 / 租户 / 公告 / 短信 / 文件……）都没法用图元编排。
 *
 * 现在的口径：
 *   * `product` / `device`   → `iot-*` 专用端点（保留左手树、按产品收窄、分类树等既有语义）
 *   * 其它任意标识            → `runtime-crud/{code}` 通用资源端点
 *
 * 通用资源端点的形状与 `runtime-crud` 契约一致：`page` / `metadata` / `create` /
 * `update` / `delete`，路径参数 `code` 由后端按 `runtime_resource` 登记解析。
 * 这里只负责**判别与拼路径**，鉴权、错误提示仍由宿主完成。
 */

/** 走 `iot-*` 专用端点的来源标识；其余一律按通用资源处理。 */
export const IOT_PAGE_SOURCES = ['product', 'device']

/** 资源标识的形状（与 `runtime-crud` 的 `assertResource` 同一条规则）。 */
const RESOURCE_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/

/**
 * 规范化来源标识。
 *
 * 空串 / 非法字符一律收敛成空串 —— 调用方据此回落到自己的默认值，
 * 而不是让一个坏配置变成一次「打到某个奇怪端点」的请求。
 */
export function normalizePageSource(source) {
  const key = String(source ?? '').trim()
  if (!key) return ''
  // `product` / `device` 是历史标识，形状合法但语义不同，单独放行。
  if (IOT_PAGE_SOURCES.includes(key)) return key
  return RESOURCE_CODE.test(key) ? key : ''
}

/** 这个来源是否走 `iot-*` 专用端点。 */
export function isIotPageSource(source) {
  return IOT_PAGE_SOURCES.includes(String(source ?? '').trim())
}

/**
 * 一页数据的端点描述。
 *
 * `kind: 'iot'` 时 `base` 是 `/iot/product` 这类前缀，拼 `/page`、`/create` 等；
 * `kind: 'resource'` 时 `base` 是 `/runtime-crud/<code>`，方法名一致但段名不同
 * （`delete` 而不是 `/delete`）。两种形状都由本函数产出，调用方不再各自判断。
 */
export function pageSourceEndpoint(source) {
  const key = normalizePageSource(source)
  if (!key) {
    throw new Error('页面控件来源不合法：' + String(source ?? ''))
  }
  if (isIotPageSource(key)) {
    return {
      kind: 'iot',
      code: key,
      page: `/iot/${key}/page`,
      // `iot-*` 没有元数据端点：字段在 `page-widgets.mjs` 里内置，留空让调用方跳过请求。
      metadata: '',
      categories: `/iot/${key}-category/tree`,
      create: `/iot/${key}/create`,
      update: `/iot/${key}/update`,
      remove: `/iot/${key}/delete`
    }
  }
  const base = `/runtime-crud/${encodeURIComponent(key)}`
  return {
    kind: 'resource',
    code: key,
    page: `${base}/page`,
    // 通用资源的列/表单定义只此一家：`option.column` 里有中文名、枚举、必填与只读位。
    metadata: `${base}/metadata`,
    // 通用资源没有「分类树」概念：`categories` 留空字符串，
    // 调用方据此判断「这个来源没有分类维度」，而不是悄悄打一个 404。
    categories: '',
    create: `${base}/create`,
    update: `${base}/update`,
    remove: `${base}/delete`
  }
}

/**
 * 资产声明的写路径（`config.writePath`）。
 *
 * ## 为什么写路径由**资产**声明，而不是登记表声明
 *
 * 通用表（`runtime_resource` 登记的那批）有的能直接写，有的不能：
 * `/system/user` 的 `create` 要算密码摘要、要补 `userType`；`/system/dept` 的
 * `update` 要维护 `leaf_flag`；`/system/tenant` 的写会连带改六张表。
 * 这类表**已经有**带不变量的业务端点，让 `runtime-crud` 再写一遍就是第二条写路径 ——
 * 两条各自漂移，而漂移的症状是「从画布上改了一下，叶子标记就不对了」。
 *
 * 所以：**读**一律走 `runtime-crud`（它本来就是只读投影），**写**由资产说清打到哪。
 * 登记表因此不需要多一种写语义，`runtime-crud` 的契约一个字都不用改。
 *
 * ## 形状
 *
 * ```json
 * "writePath": { "create": "/system/post/create", "update": "/system/post/update",
 *                "remove": "/system/post/delete?id={id}" }
 * ```
 *
 * 三种键都可缺省：缺省的那个动作仍走 `runtime-crud/<code>/{create,update,delete}`。
 * `{id}` 是唯一占位符，按 `encodeURIComponent` 替换（主键会进 URL，不能原样拼）。
 *
 * ## 只认站内绝对路径
 *
 * 值必须是 `/` 开头的路径：协议相对（`//evil`）、带 scheme（`http://…`）一律拒。
 * 这不是安全边界（请求仍由宿主发），而是**配置错误要当场说清** —— 一个写成
 * `http://…` 的写路径会让宿主的鉴权头与租户头都悄悄丢掉，症状是「保存 401」。
 */
const WRITE_PATH_ACTIONS = ['create', 'update', 'remove']

/**
 * 动作的默认方法。
 *
 * 与既有业务端点逐条对齐（`/system/post`、`/system/user`、`/system/tenant` 四族
 * 都是这个形状）：新建 `POST`、更新 `PUT`、删除 `DELETE`。写路径要别的动词时
 * 把值写成对象显式给 `method` —— 从路径猜方法只对既定约定成立，而猜错的表现是 405，
 * 文案里不会有「你该写 PUT」。
 */
const WRITE_PATH_METHODS = { create: 'POST', update: 'PUT', remove: 'DELETE' }

/**
 * 写路径声明归一化。
 *
 * 两种写法都认：
 *   * 字符串 —— `/system/post/create`，方法按 {@link WRITE_PATH_METHODS} 取默认值；
 *   * 对象 —— `{ "path": "/system/post/upsert", "method": "POST" }`，方法显式给。
 */
export function normalizeWritePath(raw) {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const result = {}
  for (const action of WRITE_PATH_ACTIONS) {
    const entry = raw[action]
    const path = String(
      entry !== null && typeof entry === 'object' ? entry.path ?? '' : entry ?? ''
    ).trim()
    if (!path) {
      continue
    }
    // `//host` 与 `scheme:` 都不是站内路径：静默接受会让宿主丢掉鉴权头与租户头。
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
      continue
    }
    const declaredMethod = entry !== null && typeof entry === 'object' ? entry.method : undefined
    const method = String(declaredMethod ?? WRITE_PATH_METHODS[action]).trim().toUpperCase()
    // 只认宿主 `RequestClient` 真有的动词（`post` / `put` / `delete`）：
    // 放 PATCH 进来会让 `send()` 掉进 post 分支，症状是「保存了但改的是新建语义」。
    if (!['POST', 'PUT', 'DELETE'].includes(method)) {
      // 不猜：写路径的动词只有这四个，给别的值说明声明写错了。
      continue
    }
    result[action] = { path, method }
  }
  return Object.keys(result).length ? result : undefined
}

/**
 * 某个动作这一次该打的路径。
 *
 * 返回 `undefined` 表示「这个动作没有自定义写路径，按来源默认端点走」——
 * 调用方据此选择 `create` / `update` / `remove`，不需要自己再判一次来源种类。
 */
export function pageSourceWritePath(config, action, id) {
  const entry = normalizeWritePath(config?.writePath)?.[action]
  if (entry === undefined) {
    return undefined
  }
  if (!entry.path.includes('{id}')) {
    return { path: entry.path, method: entry.method }
  }
  if (id === undefined || id === null || id === '') {
    // 声明了 `{id}` 却没给主键：与其拼出 `?id=`（后端回「缺少主键」，
    // 用户看不出是自己漏选了一行），不如当场说清。
    throw new Error('写路径需要主键，但这次请求没有带上它')
  }
  return { path: entry.path.replaceAll('{id}', encodeURIComponent(String(id))), method: entry.method }
}

/** 来源是否具备分类维度（筛选栏的分类下拉该不该出现）。 */
export function pageSourceHasCategories(source) {
  return isIotPageSource(source)
}

/**
 * 表格行归一化时用的主键字段。
 *
 * 通用资源的行主键来自 `runtime_resource.definition` 的 `id`（常见是 `id` 或 `code`），
 * 图元配置可以显式给 `rowKey` 覆盖。这里给出默认值，避免每个调用点各写一遍。
 */
export function pageSourceRowKey(source, configured) {
  const key = String(configured ?? '').trim()
  if (key) return key
  return isIotPageSource(source) ? 'id' : 'id'
}
