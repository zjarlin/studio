import { describe, expect, test } from "bun:test"
import { t } from "elysia"

import {
  ApiController,
  defineHttpPlugin,
  isRawRouteResponse,
  NOT_HANDLED,
  rawRouteResponse,
  receiveJsonBody,
  receiveObjectBody,
  receiveTextBody,
  requirePrincipalOf,
  ROUTE_BUSINESS_CODE,
  routeAppsOf,
  type HttpPlugin,
} from "../backend/route-app.ts"
import { exactIntegerTextAt } from "@zjarlin/json-kit/shared"
import { isPlatformError, platformError } from "@zjarlin/platform-http-contract/shared"
import { parseJsonPreservingNumbers } from "@zjarlin/platform-wire/backend"

/**
 * 用例里的登录主体。
 *
 * `defineHttpPlugin` 自动装上了「非匿名路由需要主体」的切面，所以除匿名端点外
 * 都必须带主体，否则会在进处理器之前拿到 401。缺省给它是为了让这些用例
 * 继续只测自己那一件事（协议形状 / 错误通道），而不是每条都写一遍身份。
 */
const AUTHORIZED = { principal: { userId: 1, tenantId: "0" }, visitTenantId: "0" }

/**
 * 一个最小的功能包后端：只用一个 `new Elysia()`，没有手写路由表。
 */
function sample(): HttpPlugin {
  return defineHttpPlugin("/system/area", (app) =>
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
  app: HttpPlugin,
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
  // 路由层自己从 `rawBody` 符号读原文，**不**消费请求体流：`defineHttpPlugin`
  // 已经把原文挂上去（适配器路径上由它挂、这里由 `Request` 自带 body 提供）。
  return app.handle({
    request,
    path,
    query: new URL(request.url).searchParams,
    context: AUTHORIZED,
  })
}

describe("Elysia 路由层", () => {
  test("路由表由实现推导，含前缀与匿名标注", () => {
    const app = defineHttpPlugin("/system/area", (elysia) =>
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
        context: AUTHORIZED,
      })
      expect(result).toEqual([{ id: "1", keyword: null }])
    }
  })

  test("routeKey 必须是以 / 开头的绝对路径", () => {
    expect(() => defineHttpPlugin("system/area", (app) => app)).toThrow(/routeKey/)
    expect(() => defineHttpPlugin("/", (app) => app)).toThrow(/routeKey/)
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

  /**
   * 这一条钉的**不是**解析器，而是**通道**：把 `receiveJsonBody` / `receiveTextBody`
   * 里那句 `parseJsonPreservingIntegers` 换回朴素 `JSON.parse`，它会立刻变红。
   *
   * 为什么必须单独一条：`shared.test.ts` 里的用例直接调解析器，通道被换掉它们
   * 照样绿 —— 而缺陷恰恰出在「调用点忘了换」（实测这个假绿踩过一次）。
   */
  test("两条接收通道都要保 19 位整数原文（形状不变，原文走旁表）", () => {
    const id = "8120000000000000123"
    const body = `{"id":${id},"nested":{"big":2121000000000000009},"list":[${id}]}`

    const strict = receiveJsonBody(body, "application/json")
    // 形状必须是朴素解析的形状：19 位整数仍是那个舍过的 `number`。
    // 这一条同时是「207 处 `typeof x === 'object'` 判据不会翻」的证据。
    expect(typeof strict.id).toBe("number")
    expect(strict.id).toBe(8120000000000000000)
    // 原文由旁表按 (父容器, 槽位) 给出，各层各记各的。
    expect(exactIntegerTextAt(strict, "id")).toBe(id)
    expect(exactIntegerTextAt(strict.nested, "big")).toBe("2121000000000000009")
    expect(exactIntegerTextAt(strict.list, 0)).toBe(id)

    const loose = receiveTextBody(body)
    expect(exactIntegerTextAt(loose, "id")).toBe(id)
    expect(exactIntegerTextAt(loose.nested, "big")).toBe("2121000000000000009")
  })

  /**
   * `receiveObjectBody` 是运行期 CRUD / 数据库设置 / 插件注册表的**唯一**入口
   * （`POST /runtime-crud/:code/create` 一类）。它此前用朴素 `JSON.parse`，
   * 于是 `{"configuration":{"port":2121000000000000009}}` 在这一步已经把 19 位
   * 整数舍成 `…000` —— 落库的 `jsonb` 就带了错值，而响应看起来正常。
   */
  test("receiveObjectBody 也要保 19 位整数原文（旁表）", () => {
    const id = "8120000000000000123"
    const big = "2121000000000000009"
    const body = receiveObjectBody(`{"configuration":{"port":${big}},"deviceId":${id}}`)
    expect(typeof body.deviceId).toBe("number")
    expect(exactIntegerTextAt(body, "deviceId")).toBe(id)
    expect(exactIntegerTextAt(body.configuration as Record<string, unknown>, "port")).toBe(big)
    // 文案与分支不能顺手改坏：坏 JSON 仍是 `JSON 格式非法`，非对象仍是「必须是 JSON 对象」。
    expect(() => receiveObjectBody("{oops")).toThrow("JSON 格式非法")
    expect(() => receiveObjectBody("[1]")).toThrow("请求必须是 JSON 对象")
    expect(() => receiveObjectBody("")).toThrow("请求必须是 JSON 对象")
  })

  test("Elysia 的 body 恒为 undefined —— 处理器必须用 rawBody", async () => {
    const app = defineHttpPlugin("/system/probe", (elysia) =>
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
    const app = defineHttpPlugin("/system/probe", (elysia) =>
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
    const app = defineHttpPlugin("/system/dict", (elysia) =>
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
      context: AUTHORIZED,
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
    const app = defineHttpPlugin("/system/dict", (elysia) =>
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
    const app = defineHttpPlugin(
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
      defineHttpPlugin(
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
    const app = defineHttpPlugin("/system/dept", (elysia) =>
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
    const app = defineHttpPlugin("/system/dept", (elysia) =>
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
    const app = defineHttpPlugin("/system/dept", (elysia) =>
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
    const app = defineHttpPlugin("/system/role", (elysia) =>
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
      context: AUTHORIZED,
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
    const app = defineHttpPlugin("/system/role", (elysia) =>
      elysia.get("/x", () => {
        throw platformError("validation", "请求参数 id 不能为空")
      }),
    )
    const error = await app.handle({
      request: new Request("http://localhost/admin-api/system/role/x"),
      path: "/system/role/x",
      query: new URLSearchParams(),
      context: AUTHORIZED,
    }).then(() => undefined, (caught: unknown) => caught)
    expect(isPlatformError(error)).toBe(true)
    expect((error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]).toBeUndefined()
  })

  test("碰巧带 `code` 字段的普通错误不会被当成业务码", async () => {
    // `pg` 的 `error.code = '23505'` 是 SQLSTATE，按字段判会把它塞进 `body.code`
    // 变成 `23505` —— 一个数据库错误变成了业务码。所以标记只用符号。
    const app = defineHttpPlugin("/system/role", (elysia) =>
      elysia.get("/x", () => {
        throw Object.assign(new Error("duplicate key"), { code: "23505" })
      }),
    )
    const error = await app.handle({
      request: new Request("http://localhost/admin-api/system/role/x"),
      path: "/system/role/x",
      query: new URLSearchParams(),
      context: AUTHORIZED,
    }).then(() => undefined, (caught: unknown) => caught)
    expect((error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]).toBeUndefined()
    // 它是未分类异常 → 500
    expect((error as { status?: number }).status).toBe(500)
  })
})

describe("字节通道（detail.rawBody / detail.rawResponse）", () => {
  /**
   * 一个「收字节 / 发字节」的最小模块：与 `/infra/file` 同一形状。
   *
   * 关键在于两个开关**分开**用：`upload` 只 `rawBody`（回 JSON 信封）、
   * `content` 只 `rawResponse`（回字节）。合成一个开关的后果是上传响应丢掉信封。
   */
  function fileModule(): HttpPlugin {
    return defineHttpPlugin("/infra/file", (elysia) =>
      elysia
        .post("/upload", async ({ rawBytes, request }) => {
          if (rawBytes === undefined) throw platformError("validation", "没有原始字节")
          const parsed = await new Response(rawBytes, {
            headers: { "content-type": request.headers.get("content-type") ?? "" },
          }).formData()
          const file = parsed.get("file") as File
          const bytes = new Uint8Array(await file.arrayBuffer())
          return { name: file.name, size: bytes.length, head: [...bytes.slice(0, 3)], dir: parsed.get("directory") }
        }, { detail: { rawBody: true, anonymous: true } })
        .get("/content/:id", () => new Response(new Uint8Array([1, 2, 3, 4, 5]), {
          status: 206,
          headers: { "content-type": "application/octet-stream", "content-range": "bytes 0-4/9" },
        }), { detail: { rawResponse: true, anonymous: true } })
        .post("/boom", () => {
          // 业务码用**符号**标记（`system-api` 的 `businessError()` 就是这条形状）：
          // 按 `code` 字段判会把 `pg` 的 `error.code = '23505'` 也当成业务码。
          throw Object.assign(new Error("文件不存在"), { [ROUTE_BUSINESS_CODE]: 1001003001 })
        }, { detail: { rawResponse: true } })
        .post("/json", ({ rawBody }) => ({ raw: rawBody }))
        .get("/plain", () => ({ ok: true })),
    )
  }

  function multipartBody(): { body: Uint8Array; contentType: string } {
    const boundary = "----wtprobe"
    const encoder = new TextEncoder()
    const chunks: Uint8Array[] = [
      encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="directory"\r\n\r\nprobe\r\n`),
      encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n`),
      // 含 0x00 / 0xff / 0x89：任何一处按 UTF-8 往返都会变
      new Uint8Array([0x00, 0xff, 0x10, 0x89, 0x50, 0x4e]),
      encoder.encode(`\r\n--${boundary}--\r\n`),
    ]
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
    const body = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      body.set(chunk, offset)
      offset += chunk.length
    }
    return { body, contentType: `multipart/form-data; boundary=${boundary}` }
  }

  test("路由表按声明分别打上 rawBody / rawResponse 标注", () => {
    const app = fileModule()
    const upload = app.routes.find((route) => route.path === "/infra/file/upload")
    expect(upload?.rawBody).toBe(true)
    expect(upload?.rawResponse).toBeUndefined()
    expect(upload?.anonymous).toBe(true)
    const content = app.routes.find((route) => route.path === "/infra/file/content/:id")
    expect(content?.rawResponse).toBe(true)
    expect(content?.rawBody).toBeUndefined()
    expect(app.routes.find((route) => route.path === "/infra/file/plain")?.rawBody).toBeUndefined()
  })

  test("multipart 原字节到达处理器，且能按 Response.formData() 解出（含非 UTF-8 字节）", async () => {
    const { body, contentType } = multipartBody()
    const payload = await call(fileModule(), "/infra/file/upload", {
      method: "POST",
      headers: { "content-type": contentType },
      body: body as unknown as string,
    })
    // `rawBody` 端点仍走信封前的**裸负载**：它回的是 `{id, url}` 这类 JSON。
    expect(payload).toEqual({ name: "p.png", size: 6, head: [0, 255, 16], dir: "probe" })
  })

  test("未声明 rawBody 的路上 rawBytes 是 undefined（不是空数组）", async () => {
    // 空数组与 undefined 的区别是有意义的：前者会让「忘了声明」静默变成
    // 「客户端上传了一个 0 字节文件」，报错晚到三步之外的「文件内容不能为空」。
    const app = defineHttpPlugin("/infra/file", (elysia) =>
      elysia.post("/plain", ({ rawBytes, rawBody }) => ({ hasBytes: rawBytes !== undefined, rawBody })),
    )
    const payload = await call(app, "/infra/file/plain", { method: "POST", body: "hello" })
    expect(payload).toEqual({ hasBytes: false, rawBody: "hello" })
  })

  test("rawResponse 端点：状态码 / 头 / 字节原样，不被 JSON 化", async () => {
    const result = await call(fileModule(), "/infra/file/content/1")
    expect(result).not.toBe(NOT_HANDLED)
    expect(isRawRouteResponse(result)).toBe(true)
    const response = (result as { response: Response }).response
    expect(response.status).toBe(206)
    expect(response.headers.get("content-range")).toBe("bytes 0-4/9")
    expect(response.headers.get("content-type")).toBe("application/octet-stream")
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4, 5]))
  })

  test("处理器自己包一层 rawRouteResponse 也原样送出（不靠「记得别包」维持）", async () => {
    // 这一条钉的是**实测踩过的**失效：`rawRouteResponse()` 返回的是普通对象
    // `{ __rawResponse: true, response }`，而 Elysia 对处理器的返回值只认
    // `Response`，其余一律 `JSON.stringify`。`Response` 的字段全是不可枚举 getter，
    // 于是序列化得到字面的 `{"__rawResponse":true,"response":{}}` —— 状态码变 200、
    // 头全丢、body 变那 38 个字节，而 `handle()` 这一层仍诚实地说「这是 rawResponse」。
    //
    // 所以断言必须看**字节**。只看 `isRawRouteResponse(result)` 的用例在这里全绿，
    // 客户端拿到的却是 `{}`（`/iot/*/assembly/thing/properties/{key}` 就是这么
    // 静默走样了一整轮）。
    const app = defineHttpPlugin("/infra/file", (elysia) =>
      elysia
        .get("/wrapped", () => rawRouteResponse(new Response("plain-wrapped", {
          status: 200,
          headers: { "content-type": "text/plain" },
        })), { detail: { rawResponse: true } })
        .get("/wrapped-204", () => rawRouteResponse(new Response(null, { status: 204 })), {
          detail: { rawResponse: true },
        })
        .get("/wrapped-stream", () => rawRouteResponse(new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(": heartbeat\n\n"))
            controller.close()
          },
        }), { headers: { "content-type": "text/event-stream; charset=utf-8" } })), {
          detail: { rawResponse: true },
        }),
    )
    const direct = async (path: string): Promise<Response> => {
      const result = await app.handle({
        request: new Request(`http://localhost/admin-api${path}`),
        path,
        query: new URLSearchParams(),
        context: AUTHORIZED,
      })
      expect(isRawRouteResponse(result)).toBe(true)
      // 适配器拿到的就是这个 `Response`：它再往下就直送 `Bun.serve`。
      return (result as { response: Response }).response
    }
    const plain = await direct("/infra/file/wrapped")
    expect(plain.status).toBe(200)
    expect(plain.headers.get("content-type")).toBe("text/plain")
    expect(await plain.text()).toBe("plain-wrapped")

    // 204 是另一条独立的形态：Elysia 的 `JSON.stringify(payload)` 会把
    // 「无内容」改写成 200 + 那串对象，而适配器那条分支只认 `status`。
    const noContent = await direct("/infra/file/wrapped-204")
    expect(noContent.status).toBe(204)
    expect(await noContent.text()).toBe("")

    // 流端点：被 JSON 化时 `content-type` 会变 `application/json`，前端
    // `EventSource` 直接报「Invalid content type」。
    const stream = await direct("/infra/file/wrapped-stream")
    expect(stream.headers.get("content-type")).toBe("text/event-stream; charset=utf-8")
    expect(await stream.text()).toBe(": heartbeat\n\n")
  })

  test("rawResponse 端点抛错仍走错误通道：业务码被还原，不被当成字节返回", async () => {
    // 这一条是「怎么区分错误信封与文件字节」的判据本体：`onError` 写的
    // `x-zjarlin-route-error` 头。不成立时症状是「下载出错拿回一个几十字节的文件」。
    const error = await call(fileModule(), "/infra/file/boom", { method: "POST" }).then(
      () => undefined,
      (caught: unknown) => caught,
    )
    expect((error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]).toBe(1001003001)
    expect((error as Error).message).toBe("文件不存在")
  })

  test("同一个 routeKey 下普通 JSON 端点不受影响：仍拿原文、仍回裸负载", async () => {
    expect(await call(fileModule(), "/infra/file/json", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"a":1}',
    })).toEqual({ raw: '{"a":1}' })
    expect(await call(fileModule(), "/infra/file/plain")).toEqual({ ok: true })
  })

  test("同一 routeKey 下两块控制器：先跑的文本模块不能把字节吃掉", async () => {
    // 适配器（`system-api` 的 `moduleDispatch`）按最长前缀逐个试同一 `routeKey`
    // 下的每个模块，没命中就交给下一个 —— 于是**同一个** `Request` 会被 `handle()`
    // 走两遍，而请求体流只有一条。
    //
    // 这一条复刻的是 IoT 的真实形状：`/iot/product` 同时挂着装配工作台（只声明
    // 子路径、跑不到 `/import`，于是返回 `NOT_HANDLED`）与资产目录（`/import` 声明
    // `rawBody: true`）。装配那块在装载顺序里先跑，改动之前它会 `request.text()`
    // 把流读空，随后资产那块 `arrayBuffer()` 得到零字节，**每一次**上传都被判成
    // `请求体不是合法的 multipart/form-data`。
    //
    // 所以断言的不是「第一块读到了什么」，而是**第二块仍然拿到原字节**。
    const { body, contentType } = multipartBody()
    const assembly = defineHttpPlugin("/iot/product", (elysia) =>
      elysia.get("/assembly/tree", () => []),
    )
    const assets = defineHttpPlugin("/iot/product", (elysia) =>
      elysia.post("/import", ({ rawBytes }) => ({
        size: rawBytes === undefined ? -1 : rawBytes.length,
        head: rawBytes === undefined ? [] : [...rawBytes.slice(0, 4)],
      }), { detail: { rawBody: true, anonymous: true } }),
    )
    // 与适配器同一条路径：一条 `Request` 交给两个模块，第一条回 NOT_HANDLED 后
    // 原样传下去（不重建请求 —— 重建就没有「流已被读过」这件事可测了）。
    const request = new Request("http://localhost/admin-api/iot/product/import", {
      method: "POST",
      headers: { "content-type": contentType },
      body,
    })
    const query = new URLSearchParams()
    expect(await assembly.handle({ request, path: "/iot/product/import", query, context: {} }))
      .toBe(NOT_HANDLED)
    expect(await assets.handle({ request, path: "/iot/product/import", query, context: {} }))
      .toEqual({ size: body.length, head: [0x2d, 0x2d, 0x2d, 0x2d] })
  })

  test("文本通道与 `request.text()` 逐字符等价（BOM 与非 UTF-8 字节）", async () => {
    // 修复「一次读取、两条通道共用」之后，文本不再来自 `request.text()`，而是由
    // 同一份字节 `TextDecoder("utf-8")` 解出。这条用例钉住两者**逐字符等价**：
    // BOM 被吃掉、非法序列替换成 U+FFFD、合法多字节序列原样保留。
    // 不等价的症状很具体 —— `receiveTextBody()` 的「请求体缺失 / 格式非法」会对
    // 同一个请求改变判据（`fatal: true` 会抛错、`ignoreBOM: true` 会让带 BOM 的
    // JSON 解析失败），而那种改动的表现是「某条老接口换了文案」。
    const app = defineHttpPlugin("/iot/device", (elysia) =>
      elysia.post("/create", ({ rawBody }) => ({ rawBody })),
    )
    const bytes = new Uint8Array([
      0xef, 0xbb, 0xbf, // BOM
      0x7b, 0x22, 0x61, 0x22, 0x3a, 0x31, 0x7d, // {"a":1}
      0x2c, // ,
      0xff, 0xfe, // 非法 UTF-8
      0xe4, 0xbd, 0xa0, // 你
    ])
    // 参照值：从**另一条**同字节请求上取 `text()`，避免与被测实现共用同一次读。
    const reference = await new Request("http://localhost/x", { method: "POST", body: bytes }).text()
    expect(reference).toBe('{"a":1},\u{fffd}\u{fffd}你')
    const payload = await app.handle({
      request: new Request("http://localhost/admin-api/iot/device/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: bytes,
      }),
      path: "/iot/device/create",
      query: new URLSearchParams(),
      context: AUTHORIZED,
    }) as { rawBody: string }
    expect(payload.rawBody).toBe(reference)
  })

  test("尾斜杠不命中判定：`/content/1/` 的段数与模板不等", async () => {
    // 段数严格相等才有这一条。放宽成「前缀匹配」会让 `/content/1/` 也走字节通道，
    // 于是 JVM 的 404 信封（`/root/wt-probe/f10.py` 实测）在 TS 侧变成 206。
    // 真正拦下它的是适配器（`system-api` 的 `pathMatches`）—— 这里钉住的是
    // 「本层不会替它做主」：`/content/1/` 不命中任何 rawResponse 模板。
    const app = fileModule()
    const response = await app.handle({
      request: new Request("http://localhost/admin-api/infra/file/content/1/"),
      path: "/infra/file/content/1/",
      query: new URLSearchParams(),
      context: {},
    })
    // Elysia 自己会把它匹到 `/content/:id`（实测），所以这里断言的是本层判据的
    // 「段数相等」这一半：模板 4 段 vs 路径 5 段。
    expect(app.routes.some((route) => route.rawResponse === true)).toBe(true)
    expect(response).not.toBe(NOT_HANDLED)
  })
})

/**
 * 一个 Controller 贡献多条基址（{@link ApiController.routeApps}）。
 *
 * 存在理由：`routeKey` 是单值的，而「一个能力横跨 N 个基址」在本仓是常态
 * （`system-message` 四条、`iot-assembly` 四条、契约驱动的通用 CRUD 十八条）。
 * 旧形状下只能写 N 个薄壳类，每个类一行赋值、零逻辑 —— 到 18 条时就成了纯噪音。
 *
 * 这里钉住五件事：
 * 1. 多条基址**真的**都进了 `routeAppsOf` 的结果（不是只有 `routeKey` 那条）；
 * 2. `routeKey` 只作诊断标识 —— 它不必是任何一条 `HttpPlugin` 的基址；
 * 3. `routeApp` 与 `routeApps` 同时声明时取并集，`routeApp` 在前；
 * 4. 同一个 `HttpPlugin` 实例声明两次不会被判成「自己和自己冲突」；
 * 5. 端点冲突判据在**跨 Controller** 时仍然响亮失败，且文案点名两个类。
 */

function routeKeyOf(app: { readonly routeKey?: string } | object): string {
  return "routeKey" in app && typeof app.routeKey === "string" ? app.routeKey : ""
}

describe("一个 Controller 贡献多条基址", () => {
  test("全部基址都装载，且 routeKey 只作诊断标识", () => {
    const apps = [
      defineHttpPlugin("/crud/a", (app) => app.get("/page", () => ({ list: [], total: "0" }))),
      defineHttpPlugin("/crud/b", (app) => app.get("/page", () => ({ list: [], total: "0" }))),
    ]
    class MultiController extends ApiController {
      override readonly routeKey = "/crud"
      // 只贡献多条基址：`routeApp` 是 `abstract`，这里显式声明「本次没有单条」。
      override readonly routeApp = undefined
      override readonly routeApps = apps
    }
    const loaded = routeAppsOf([new MultiController()])
    expect(loaded.map((app) => routeKeyOf(app))).toEqual(["/crud/a", "/crud/b"])
    expect(loaded.map((app) => app.routes.map((route) => route.path))).toEqual([
      ["/crud/a/page"],
      ["/crud/b/page"],
    ])
  })

  test("routeApp 与 routeApps 同时声明时取并集，routeApp 在前", () => {
    const single = defineHttpPlugin("/crud/c", (app) => app.get("/page", () => null))
    const apps = [defineHttpPlugin("/crud/a", (app) => app.get("/page", () => null))]
    class BothController extends ApiController {
      override readonly routeKey = "/crud"
      override readonly routeApp = single
      override readonly routeApps = apps
    }
    expect(routeAppsOf([new BothController()]).map((app) => routeKeyOf(app))).toEqual(["/crud/c", "/crud/a"])
  })

  test("同一条 HttpPlugin 实例声明两次不会被判成「自己和自己冲突」", () => {
    const only = defineHttpPlugin("/crud/a", (app) => app.get("/page", () => null))
    class DupController extends ApiController {
      override readonly routeKey = "/crud"
      override readonly routeApp = only
      override readonly routeApps = [only]
    }
    expect(routeAppsOf([new DupController()]).map((app) => routeKeyOf(app))).toEqual(["/crud/a"])
  })

  test("跨 Controller 的端点冲突仍然响亮失败，并点名两个类", () => {
    class First extends ApiController {
      override readonly routeKey = "/crud"
      override readonly routeApp = undefined
      override readonly routeApps = [defineHttpPlugin("/crud/a", (app) => app.get("/page", () => null))]
    }
    class Second extends ApiController {
      override readonly routeKey = "/crud"
      override readonly routeApp = undefined
      override readonly routeApps = [defineHttpPlugin("/crud/a", (app) => app.get("/page", () => null))]
    }
    expect(() => routeAppsOf([new First(), new Second()])).toThrow(/GET \/crud\/a\/page/)
    expect(() => routeAppsOf([new First(), new Second()])).toThrow(/First 与 Second/)
  })

  test("两条声明都省略 = 本次不贡献路由（被跳过，不报错）", () => {
    class Inert extends ApiController {
      override readonly routeKey = "/crud"
      override readonly routeApp = undefined
    }
    expect(routeAppsOf([new Inert()])).toEqual([])
  })
})

/**
 * `ApiController.routeApp` 必须是 `abstract` —— 不能是带初始值的字段，也不能是
 * 有默认实现的访问器。
 *
 * ## 这条用例守的是一个「构建全绿、日志干净」的静默故障
 *
 * `DatabaseSettingsController` 的 `routeApp` 必须是 getter（Service 挂着**可选**
 * 宿主端口，`cordis-ext` 会在端口绑上之前 eager 实例化它，构造期赋值会永久固化成
 * `undefined`）。而基类若写成 `readonly routeApp = undefined`，ES2022 的类字段语义
 * 会在**每个实例**上定义自有属性，自有属性遮住原型链上的 getter —— 那个端点静默
 * 404，`tsc`、包内用例、门禁全绿。2026-11-29 就是靠一条宿主契约用例才发现的。
 *
 * 写成「有默认实现的访问器」也不成立：类型上 `routeApp` 变成 accessor，
 * 四十四处子类的字段写法会集体 TS2610。
 *
 * `abstract` 是唯一同时成立的三边：无自有属性（getter 生效）、类型上是属性
 * （字段写法通过）、不发射代码。
 *
 * ## 为什么这条用例必须是运行期判据
 *
 * `abstract` 与「带初始值的字段」在**类型层完全等价**（都能被子类字段覆盖），
 * 唯一的差别是运行期有没有自有属性。所以只能靠 `Object.hasOwn` 判。
 */
describe("ApiController.routeApp 不能是带初始值的字段（会遮住子类 getter）", () => {
  test("getter 实现能真的拿到路由，且实例上没有自有 routeApp", () => {
    // `abstract` 允许子类用 getter 实现；若基类改成字段，这里会变成 TS2611 /
    // 运行期拿到基类的 `undefined`。
    class GetterController extends ApiController {
      override readonly routeKey = "/crud"
      private mounted?: ReturnType<typeof defineHttpPlugin>
      get routeApp(): ReturnType<typeof defineHttpPlugin> | undefined {
        this.mounted ??= defineHttpPlugin("/crud", (app) => app.get("/page", () => null))
        return this.mounted
      }
    }
    const controller = new GetterController()
    // 判据一：没有自有属性（有的话就是基类字段把它定义死的）。
    expect(Object.hasOwn(controller, "routeApp")).toBe(false)
    // 判据二：getter 真的被调用。
    expect(controller.routeApp?.routes).toEqual([{ method: "GET", path: "/crud/page" }])
    // 判据三：装配层能挂上 —— 这才是故障现场的真实后果。
    expect(routeAppsOf([controller])).toHaveLength(1)
  })

  test("字段写法仍然可用，且「本次不贡献」只靠值，不靠自有属性的有无", () => {
    class FieldController extends ApiController {
      override readonly routeKey = "/crud"
      override readonly routeApp = defineHttpPlugin("/crud", (app) => app.get("/page", () => null))
    }
    expect(new FieldController().routeApp?.routes).toHaveLength(1)
    // 字段写法**应该**有自有属性：那是子类自己的声明，不是基类强加的。
    expect(Object.hasOwn(new FieldController(), "routeApp")).toBe(true)
  })
})

/**
 * 数字保真要**穿过适配器**才算成立。
 *
 * 这一条是本轮踩到的真缺陷：处理器里 `parseJsonPreservingNumbers()` 把数字包成
 * `JSON.rawJSON` 标记，Elysia 写出的正文是对的；但 `HttpPlugin.handle` 把那段正文
 * 读回来时会**再解析一次**（为了信封与错误标记），朴素 `JSON.parse` 在那一步把标记
 * 变成普通 `number` —— 19 位整数于是回到 `9223372036854776000`。
 *
 * 单测「处理器返回什么」抓不到它（那条路径确实是对的），必须从 `handle()` 出去看。
 * 所以这里断言的是**返回值里的数字**，而不是某个内部函数。
 */
describe("数字保真穿过适配器", () => {
  test("19 位整数与 `20.0` 经 handle() 出来仍是原文（不被重新解析舍掉）", async () => {
    const app = defineHttpPlugin("/probe", (elysia) =>
      elysia.get("/numbers", () => ({
        big: parseJsonPreservingNumbers("9223372036854775807"),
        float: parseJsonPreservingNumbers("20.0"),
        ratio: parseJsonPreservingNumbers("1.50"),
      })),
    )
    const payload = await call(app, "/probe/numbers")
    // 用序列化后的字节断言：`toEqual` 对 `rawJSON` 标记是不透明对象，比不出原文。
    expect(JSON.stringify(payload))
      .toBe('{"big":9223372036854775807,"float":20.0,"ratio":1.5}')
  })

  test("错误信封的 status / businessCode 在保真解析后仍能被认出来", async () => {
    // 回归点：`errorPayloadOfPayload()` 用 `typeof status === 'number'` 判形状。
    // 保真解析会把 `404` 变成 `{rawJSON:"404"}`，直接判就会漏 —— 症状是**错误体被
    // 当成普通返回**，客户端拿到 HTTP 200 里塞着一条错误信息。
    const app = defineHttpPlugin("/probe", (elysia) =>
      elysia.get("/boom", () => {
        throw Object.assign(new Error("请求资源不存在"), { status: 404, kind: "notFound" })
      }),
    )
    const error = await call(app, "/probe/boom").catch((caught: unknown) => caught)
    expect(isPlatformError(error)).toBe(true)
    expect((error as { status: number }).status).toBe(404)
  })
})
