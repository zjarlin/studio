import { describe, expect, test } from "bun:test"
import { t } from "elysia"

import {
  defineRouteApp,
  NOT_HANDLED,
  receiveJsonBody,
  receiveTextBody,
  requirePrincipalOf,
  ROUTE_BUSINESS_CODE,
  type RouteApp,
} from "../backend/route-app.ts"
import { isPlatformError, platformError } from "../shared/index.ts"

/**
 * 一个最小的功能包后端：只用一个 `new Elysia()`，没有手写路由表。
 */
function sample(): RouteApp {
  return defineRouteApp("/system/area", (app) =>
    app
      .get("/tree", ({ query }) => [{ id: "1", keyword: query.keyword ?? null }])
      .get("/get-by-ip", ({ query, set }) => {
        set.headers["x-probe"] = "1"
        return query.ip === "0" ? null : { name: "北京市" }
      }, { query: t.Object({ ip: t.String() }) })
      .put("/change-parent", ({ rawBody, request }) => {
        const { nodeId } = receiveJsonBody(rawBody, request.headers.get("content-type"))
        if (nodeId === undefined) throw platformError("validation", "请求参数 nodeId 不能为空")
        return true
      })
      .get("/boom", () => {
        throw new Error("内部炸了")
      }),
  )
}

async function call(
  app: RouteApp,
  path: string,
  init: {
    method?: string
    query?: string
    headers?: Record<string, string>
    body?: string
    /** 原始字节，用于构造「适配器还没解析成功」的形状。 */
    rawBody?: string
  } = {},
): Promise<unknown | typeof NOT_HANDLED> {
  const url = `http://localhost/admin-api${path}${init.query === undefined ? "" : `?${init.query}`}`
  const raw = init.rawBody ?? init.body
  const request = new Request(url, {
    method: init.method ?? "GET",
    ...(init.headers === undefined ? {} : { headers: init.headers }),
    ...(raw === undefined ? {} : { body: raw }),
  })
  // 路由层自己从 `rawBody` 符号读原文，**不**消费请求体流：`defineRouteApp`
  // 已经把原文挂上去（适配器路径上由它挂、这里由 `Request` 自带 body 提供）。
  return app.handle({
    request,
    path,
    query: new URL(request.url).searchParams,
    context: {},
  })
}

describe("Elysia 路由层", () => {
  test("路由表由实现推导，含前缀与匿名标注", () => {
    const app = defineRouteApp("/system/area", (elysia) =>
      elysia
        .get("/tree", () => [], { detail: { anonymous: true } })
        .put("/move", () => true),
    )
    expect(app.routeKey).toBe("/system/area")
    expect(app.routes).toEqual([
      { method: "GET", path: "/system/area/tree", anonymous: true },
      { method: "PUT", path: "/system/area/move" },
    ])
  })

  test("命中返回裸负载，不套信封（信封归适配器）", async () => {
    const app = sample()
    expect(await call(app, "/system/area/tree")).toEqual([{ id: "1", keyword: null }])
    expect(await call(app, "/system/area/tree", { query: "keyword=ab" })).toEqual([
      { id: "1", keyword: "ab" },
    ])
  })

  test("业务返回值 null 原样透出，不被当成「没命中」", async () => {
    const app = sample()
    expect(await call(app, "/system/area/get-by-ip", { query: "ip=0" })).toBeNull()
    expect(await call(app, "/system/area/get-by-ip", { query: "ip=11" })).toEqual({ name: "北京市" })
  })

  test("处理器设置响应头不被吞掉时仍返回负载", async () => {
    const app = sample()
    expect(await call(app, "/system/area/get-by-ip", { query: "ip=11" })).toEqual({ name: "北京市" })
  })

  test("平台错误还原成 {kind,status} 形状，适配器据此映射", async () => {
    const app = sample()
    try {
      await call(app, "/system/area/change-parent", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        rawBody: "{}",
      })
      throw new Error("预期抛错但没有")
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      if (isPlatformError(error)) {
        expect(error.kind).toBe("validation")
        expect(error.status).toBe(400)
        expect(error.message).toBe("请求参数 nodeId 不能为空")
      }
    }
  })

  test("Elysia 校验失败翻成 validation 400，不是 500", async () => {
    const app = sample()
    try {
      await call(app, "/system/area/get-by-ip")
      throw new Error("预期抛错但没有")
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      if (isPlatformError(error)) {
        expect(error.status).toBe(400)
        // 报文带字段名，用户能看到是哪个参数错了
        expect(error.message).toContain("ip")
      }
    }
  })

  test("未知异常是 500，且不泄漏内部细节以外的东西", async () => {
    const app = sample()
    try {
      await call(app, "/system/area/boom")
      throw new Error("预期抛错但没有")
    } catch (error) {
      expect(isPlatformError(error)).toBe(false)
      expect((error as { status?: number }).status).toBe(500)
    }
  })

  test("未命中的路径交回 NOT_HANDLED，让适配器判 404 / 405", async () => {
    const app = sample()
    expect(await call(app, "/system/area/page")).toBe(NOT_HANDLED)
    // 方法不对也是 NOT_HANDLED：适配器按声明表知道 `/tree` 只挂 GET，
    // 于是能给出旧协议要求的 405 空体，而不是 Elysia 的 404。
    expect(await call(app, "/system/area/tree", { method: "POST" })).toBe(NOT_HANDLED)
    expect(await call(app, "/system/area/tree", { method: "HEAD" })).toBe(NOT_HANDLED)
  })

  test("长 origin 不影响命中（不依赖 Elysia 的 url 取路径偏移）", async () => {
    const app = sample()
    // 回归：Elysia 内部 `url.indexOf('/', 11)`，`http://x` 这种短 origin 会取错路径。
    // 本层重造 URL，所以外部传什么 origin 都一样。
    for (const origin of ["http://x", "http://a.b", "tauri://localhost", "file:///app"]) {
      const request = new Request(`${origin}/admin-api/system/area/tree`)
      const result = await app.handle({
        request,
        path: "/system/area/tree",
        query: new URL(request.url).searchParams,
        context: {},
      })
      expect(result).toEqual([{ id: "1", keyword: null }])
    }
  })

  test("routeKey 必须是以 / 开头的绝对路径", () => {
    expect(() => defineRouteApp("system/area", (app) => app)).toThrow(/routeKey/)
    expect(() => defineRouteApp("/", (app) => app)).toThrow(/routeKey/)
  })
})

/**
 * 请求体：**两种**旧协议判据，各自由处理器显式选择。
 *
 * 这一层不替处理器解析请求体（Elysia 的 `body` 恒为 `undefined`，见
 * `forwardedRequest` 注释），所以「坏 JSON 回哪句话」不再是一个基础设施行为，
 * 而是每个端点选择哪条判据的结果。这里逐条钉住两条判据本身。
 */
describe("请求体判据（两条旧协议路径）", () => {
  test("receiveJsonBody：坏 JSON 与空体都给固定那一句，不是 `JSON 格式非法`", () => {
    const json = "application/json"
    for (const raw of ["not-json", "", "   ", "null", "[1,2]", "123", '"s"', "true"]) {
      try {
        receiveJsonBody(raw, json)
        throw new Error(`预期抛错但没有：${JSON.stringify(raw)}`)
      } catch (error) {
        expect(isPlatformError(error)).toBe(true)
        if (isPlatformError(error)) {
          expect(error.status).toBe(400)
          // 逐字对齐 `PlatformWeb.kt` 的 `respondRequestBodyError()`。
          expect(error.message).toBe("请求体缺失、格式错误或 Content-Type 不受支持")
        }
      }
    }
  })

  test("receiveJsonBody：Content-Type 必须是 application/json，参数段与大小写容忍", () => {
    const body = '{"a":1}'
    expect(receiveJsonBody(body, "application/json")).toEqual({ a: 1 })
    expect(receiveJsonBody(body, "application/json;charset=UTF-8")).toEqual({ a: 1 })
    expect(receiveJsonBody(body, "APPLICATION/JSON")).toEqual({ a: 1 })
    for (const contentType of [null, "text/plain", "text/json", "application/vnd.api+json",
      "application/x-www-form-urlencoded", "multipart/form-data"]) {
      expect(() => receiveJsonBody(body, contentType)).toThrow(
        "请求体缺失、格式错误或 Content-Type 不受支持",
      )
    }
  })

  test("receiveTextBody：不看 Content-Type，空体与 null 是「不带条件」", () => {
    expect(receiveTextBody("")).toEqual({})
    expect(receiveTextBody("   ")).toEqual({})
    expect(receiveTextBody("null")).toEqual({})
    expect(receiveTextBody('{"a":1}')).toEqual({ a: 1 })
    // 与严格那条相反：这两句才是 `receiveText()` 路径的文案。
    expect(() => receiveTextBody("not-json")).toThrow("JSON 格式非法")
    expect(() => receiveTextBody("[1,2]")).toThrow("请求必须是 JSON 对象")
    expect(() => receiveTextBody("123")).toThrow("请求必须是 JSON 对象")
  })

  test("两条判据对同一个请求给出不同结果（不能合并成一条）", () => {
    const body = '{"a":1}'
    // 体是好的、头不对：严格那条 400，宽容那条照收。
    expect(() => receiveJsonBody(body, "text/plain")).toThrow()
    expect(receiveTextBody(body)).toEqual({ a: 1 })
    // 空体：严格那条 400，宽容那条「不带条件」。
    expect(() => receiveJsonBody("", "application/json")).toThrow()
    expect(receiveTextBody("")).toEqual({})
  })

  test("Elysia 的 body 恒为 undefined —— 处理器必须用 rawBody", async () => {
    const app = defineRouteApp("/system/probe", (elysia) =>
      elysia.put("/x", ({ body, rawBody }) => ({ body, rawBody })),
    )
    expect(await call(app, "/system/probe/x", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: '{"a":1}',
    })).toEqual({ body: undefined, rawBody: '{"a":1}' })
  })

  test("坏 JSON 不再在进入处理器之前被 Elysia 拦下", async () => {
    // 这是本轮修掉的缺陷本身：Elysia 会先抛 `JSON Parse error`，
    // 被归成 `JSON 格式非法`，把 `receive<T>()` 的文案串成了 `receiveText()` 的。
    const app = defineRouteApp("/system/probe", (elysia) =>
      elysia.put("/x", ({ rawBody }) => ({ rawBody })),
    )
    expect(await call(app, "/system/probe/x", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "not-json",
    })).toEqual({ rawBody: "not-json" })
  })
})

describe("查询串语义", () => {
  test("处理器拿到的 request.url 保留重复键与未重新编码的查询串", async () => {
    const app = defineRouteApp("/system/dict", (elysia) =>
      elysia.get("/page", ({ request }) => {
        const sp = new URL(request.url).searchParams
        return { all: sp.getAll("a"), first: sp.get("a"), raw: new URL(request.url).search }
      }),
    )
    const request = new Request("http://localhost/admin-api/system/dict/page?a=1&a=2&k=%E4%B8%9C+%E5%9F%8E")
    const result = await app.handle({
      request,
      path: "/system/dict/page",
      query: new URL(request.url).searchParams,
      context: {},
    })
    expect(result).toEqual({
      all: ["1", "2"],
      first: "1",
      // `+` 保持为 `+`（不是 `%20`）：旧协议对重复键与编码都敏感，
      // 转发一份被重新编码的串等于悄悄改掉客户端发来的东西。
      raw: "?a=1&a=2&k=%E4%B8%9C+%E5%9F%8E",
    })
  })

  test("重复键能被 old protocol 的 legacySingleParameter 识别为 400", async () => {
    const app = defineRouteApp("/system/dict", (elysia) =>
      elysia.get("/page", ({ request }) => {
        const sp = new URL(request.url).searchParams
        if (sp.getAll("pageNo").length > 1) {
          throw platformError("validation", "请求参数 pageNo 格式错误")
        }
        return { ok: true }
      }),
    )
    try {
      await call(app, "/system/dict/page", { query: "pageNo=2&pageNo=1" })
      throw new Error("预期抛错但没有")
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      if (isPlatformError(error)) expect(error.status).toBe(400)
    }
  })
})

describe("预留路由（已声明但未实现）", () => {
  test("reserved 进入 routes，但 handle 仍回 NOT_HANDLED", async () => {
    const app = defineRouteApp(
      "/system/dict-data",
      (elysia) => elysia.get("/page", () => []),
      [
        { method: "POST", path: "/system/dict-data/create" },
        { method: "GET", path: "/system/dict-data/export-excel" },
      ],
    )
    expect(app.routes).toEqual([
      { method: "GET", path: "/system/dict-data/page" },
      { method: "POST", path: "/system/dict-data/create" },
      { method: "GET", path: "/system/dict-data/export-excel" },
    ])
    // 声明在表里 ≠ 有实现：匿名探测靠这条区分「路由存在」与「路由不存在」。
    expect(await call(app, "/system/dict-data/create", { method: "POST" })).toBe(NOT_HANDLED)
    expect(await call(app, "/system/dict-data/export-excel")).toBe(NOT_HANDLED)
  })

  test("已实现的路由不能再列进 reserved（改完忘了删预留项要当场报）", () => {
    expect(() =>
      defineRouteApp(
        "/system/dict-data",
        (elysia) => elysia.get("/page", () => []),
        [{ method: "GET", path: "/system/dict-data/page" }],
      ),
    ).toThrow(/reserved/)
  })
})

describe("鉴权与请求体解析的次序", () => {
  /**
   * 这一组记录**Elysia 的硬约束**，而不是「期望行为」：
   * 请求体解析固定在 `beforeHandle` 之前，所以路由内部拿不到「先鉴权、后解析」。
   *
   * 后果是安全相关的：无令牌 + 坏 JSON 在 JVM 上是 401，若交给 Elysia 解析就会
   * 变成 400 —— 错误文案因此泄露「这个端点存在」。这正是鉴权必须留在适配器
   * （它天然在分发之前）的原因。
   *
   * 本轮的进一步修复让这件事不再依赖「外层先解析」：路由层**根本不转发请求体
   * 字节**，原字节只挂在符号上。于是「Elysia 在处理器之前解析请求体」这条
   * 通道被整条切断，鉴权与解析的先后不再需要靠调用方守纪律。
   */

  test("处理器完全不碰请求体流，鉴权可先于一切", async () => {
    let rawSeen: string | undefined
    const app = defineRouteApp("/system/dept", (elysia) =>
      elysia.put("/create", ({ rawBody }) => {
        requirePrincipalOf({ principal: null })
        rawSeen = rawBody
        return { ok: true }
      }),
    )
    const request = new Request("http://localhost/admin-api/system/dept/create", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: '{"name":"x"}',
    })
    await expect(app.handle({
      request,
      path: "/system/dept/create",
      query: new URL(request.url).searchParams,
      context: { principal: null },
    })).rejects.toMatchObject({ kind: "authentication", status: 401 })
    // 鉴权先抛，处理器里那两句都没跑到。
    expect(rawSeen).toBeUndefined()
  })

  test("有主体时拿到原字节，且它能按任一条判据解析", async () => {
    const app = defineRouteApp("/system/dept", (elysia) =>
      elysia.put("/create", ({ rawBody, request }) => {
        const principal = requirePrincipalOf({ principal: { userId: 7 } })
        return {
          userId: principal.userId,
          body: receiveJsonBody(rawBody, request.headers.get("content-type")),
        }
      }),
    )
    const request = new Request("http://localhost/admin-api/system/dept/create", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: '{"name":"x"}',
    })
    expect(await app.handle({
      request,
      path: "/system/dept/create",
      query: new URL(request.url).searchParams,
      context: { principal: { userId: 7 } },
    })).toEqual({ userId: 7, body: { name: "x" } })
  })

  test("坏 JSON + 无令牌只可能是 401：坏体不再被提前解析成 400", async () => {
    const app = defineRouteApp("/system/dept", (elysia) =>
      elysia.put("/create", ({ rawBody }) => {
        requirePrincipalOf({ principal: null })
        return { rawBody }
      }),
    )
    // 旧实现这条会得到 `validation/400 JSON 格式非法`（Elysia 抢在处理器之前解析），
    // 与 JVM 的 401 相反 —— 而这正是「错误文案泄露端点存在」的形态。
    await expect(call(app, "/system/dept/create", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      rawBody: "not-json",
    })).rejects.toMatchObject({ kind: "authentication", status: 401 })
  })
})

describe("业务码错误穿透 Elysia", () => {
  /**
   * 旧协议除了四类平台错误，还有一类「HTTP 恒 200、`body.code` 是具体业务码」
   * 的错误（Kotlin `BusinessException`）。它由 `system-api` 的
   * `LegacyBusinessError` 承载，身份靠 `instanceof` 判。
   *
   * 穿过 Elysia 时对象必然被序列化，`instanceof` 一定失效 —— 若不显式带标记，
   * 这一路只能还原成通用 `Error`，业务码就会被归一成 500「服务器内部错误」。
   * 实测过：`PUT /system/role/update {id:1}` 从 `200/1002002005` 变成 `200/500`。
   */
  function businessError(code: number, message: string): Error {
    return Object.assign(new Error(message), { [ROUTE_BUSINESS_CODE]: code })
  }

  test("带业务码标记的错误被还原成同码同文案，且不带 kind/status", async () => {
    const app = defineRouteApp("/system/role", (elysia) =>
      elysia.put("/update", () => {
        throw businessError(1002002005, "超级管理员角色不允许修改")
      }),
    )
    const error = await app.handle({
      request: new Request("http://localhost/admin-api/system/role/update", {
        method: "PUT", headers: { "content-type": "application/json" },
      }),
      path: "/system/role/update",
      query: new URLSearchParams(),
      context: {},
    }).then(() => undefined, (caught: unknown) => caught)

    expect(error).toBeInstanceOf(Error)
    // 关键是符号还在：`system-api` 的 `errorResponse` 靠它重建 `LegacyBusinessError`
    // 并按 `body.code` 输出；丢了就只剩一句 500。
    expect((error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]).toBe(1002002005)
    expect((error as Error).message).toBe("超级管理员角色不允许修改")
    // 业务码错误**不是**平台错误：`kind` / `status` 都不该有，否则适配器会
    // 把它当 400/500 输出，前端就分不出「超管不可改」和「服务崩了」。
    expect(isPlatformError(error)).toBe(false)
    expect((error as { kind?: unknown }).kind).toBeUndefined()
  })

  test("业务码先于平台错误判定（同一对象上两者不会同时存在，但顺序必须固定）", async () => {
    // 平台错误没有业务码标记 → 走平台分支
    const app = defineRouteApp("/system/role", (elysia) =>
      elysia.get("/x", () => {
        throw platformError("validation", "请求参数 id 不能为空")
      }),
    )
    const error = await app.handle({
      request: new Request("http://localhost/admin-api/system/role/x"),
      path: "/system/role/x",
      query: new URLSearchParams(),
      context: {},
    }).then(() => undefined, (caught: unknown) => caught)
    expect(isPlatformError(error)).toBe(true)
    expect((error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]).toBeUndefined()
  })

  test("碰巧带 `code` 字段的普通错误不会被当成业务码", async () => {
    // `pg` 的 `error.code = '23505'` 是 SQLSTATE，按字段判会把它塞进 `body.code`
    // 变成 `23505` —— 一个数据库错误变成了业务码。所以标记只用符号。
    const app = defineRouteApp("/system/role", (elysia) =>
      elysia.get("/x", () => {
        throw Object.assign(new Error("duplicate key"), { code: "23505" })
      }),
    )
    const error = await app.handle({
      request: new Request("http://localhost/admin-api/system/role/x"),
      path: "/system/role/x",
      query: new URLSearchParams(),
      context: {},
    }).then(() => undefined, (caught: unknown) => caught)
    expect((error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]).toBeUndefined()
    // 它是未分类异常 → 500
    expect((error as { status?: number }).status).toBe(500)
  })
})
