import { describe, expect, test } from "bun:test"

import {
  isJsonContentType,
  isSensitiveKey,
  isTextualContentType,
  LOGGED_HEADERS,
  loggedHeaders,
  REDACTED,
  redact,
  summarizeBody,
} from "../backend/log-redaction.ts"
import { installRequestLog, installRouteLog, logRejectedRequest } from "../backend/route-log.ts"
import { defineHttpPlugin } from "../backend/route-app.ts"
import { status } from "elysia"

/**
 * 脱敏是这条日志的**安全边界**，所以每一条判据都要有正反两侧。
 *
 * 「遮住了 password」只证明了一半 —— 另一半是「没有顺手把 id / name 也遮掉」，
 * 否则日志会退化成一堆 `***`，读者照样查不出问题，而这条日志的意义就在于排查。
 */

describe("敏感键判据", () => {
  test("凭据类键名命中（大小写、下划线、连字符都归一）", () => {
    for (const key of [
      "password",
      "PASSWORD",
      "old_password",
      "userPasswd",
      "pwd",
      "secret",
      "client_secret",
      "token",
      "accessToken",
      "refresh-token",
      "credential",
      "authorization",
      "cookie",
      "captcha",
      "privateKey",
      "api-key",
      "apiKey",
      "accessKeyId",
    ]) {
      expect(isSensitiveKey(key), key).toBe(true)
    }
  })

  test("短凭据名精确命中，但不会连累同前缀的业务词", () => {
    expect(isSensitiveKey("pass")).toBe(true)
    expect(isSensitiveKey("pin")).toBe(true)
    expect(isSensitiveKey("otp")).toBe(true)
    expect(isSensitiveKey("sign")).toBe(true)
    // 反过来：子串规则不能把 `passenger` / `bypass` / `pinName` 一起遮掉。
    expect(isSensitiveKey("passenger")).toBe(false)
    expect(isSensitiveKey("bypass")).toBe(false)
    expect(isSensitiveKey("pinned")).toBe(false)
  })

  test("业务标识不被误遮", () => {
    // `key` 在 SCADA 变量码 / 物模型键 / 字典键里是**业务标识**，遮掉就没法定位。
    for (const key of ["key", "modelKey", "productKey", "deviceKey", "code", "name", "id", "userId", "tenantId"]) {
      expect(isSensitiveKey(key), key).toBe(false)
    }
  })
})

describe("redact 折形状", () => {
  test("敏感键的值被替换，键保留", () => {
    expect(redact({ username: "admin", password: "hunter2" })).toEqual({
      username: "admin",
      password: REDACTED,
    })
  })

  test("嵌套结构与数组同样处理", () => {
    expect(redact({ user: { name: "a", pwd: "x" }, list: [{ token: "t", id: 1 }] })).toEqual({
      user: { name: "a", pwd: REDACTED },
      list: [{ token: REDACTED, id: 1 }],
    })
  })

  test("不改原对象（日志不能污染业务看到的值）", () => {
    const body = { password: "hunter2" }
    redact(body)
    expect(body.password).toBe("hunter2")
  })

  test("长字符串截断并标注原长", () => {
    const long = "x".repeat(400)
    const result = redact(long) as string
    expect(result.startsWith("x".repeat(256))).toBe(true)
    expect(result.endsWith("…(+144)")).toBe(true)
  })

  test("集合有条数上限，超出部分标注条数", () => {
    const list = redact(Array.from({ length: 60 }, (_, index) => index)) as unknown[]
    expect(list).toHaveLength(51)
    expect(list[50]).toBe("…(+10)")

    const record = redact(Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`k${index}`, index])))
    expect(Object.keys(record as object)).toHaveLength(51)
    expect((record as Record<string, unknown>)["…"]).toBe("（其余字段已省略）")
  })

  test("深度上限截断（畸形输入不会把日志写成几千行）", () => {
    let deep: Record<string, unknown> = { leaf: 1 }
    for (let index = 0; index < 20; index += 1) deep = { next: deep }
    const text = JSON.stringify(redact(deep))
    expect(text).toContain('"…"')
    expect(text.length).toBeLessThan(200)
  })

  test("Error 只留 name / message，不带 stack", () => {
    const error = new Error("炸了")
    expect(redact(error)).toEqual({ name: "Error", message: "炸了" })
  })

  test("二进制与特殊类型不抛错", () => {
    expect(redact(new Uint8Array([1, 2, 3]))).toBe("<3 bytes>")
    expect(redact(10n)).toBe("10n")
    expect(redact(Symbol("s"))).toBe("Symbol(s)")
    expect(redact(new Date("2026-12-01T00:00:00.000Z"))).toBe("2026-12-01T00:00:00.000Z")
    expect(redact(null)).toBeNull()
    expect(redact(undefined)).toBeUndefined()
  })

  test("URLSearchParams / FormData 按键判据处理", () => {
    const params = new URLSearchParams("pageNo=1&password=p")
    expect(redact(params)).toEqual({ pageNo: "1", password: REDACTED })
    const form = new FormData()
    form.append("file", "content")
    form.append("token", "t")
    expect(redact(form)).toEqual({ file: "content", token: REDACTED })
  })
})

describe("请求体摘要", () => {
  test("JSON 正文先解析再脱敏（键名判据才不会失效）", () => {
    expect(summarizeBody('{"username":"admin","password":"hunter2"}', "application/json")).toEqual({
      username: "admin",
      password: REDACTED,
    })
  })

  test("`+json` 后缀也按 JSON 处理", () => {
    expect(summarizeBody('{"secret":"s"}', "application/td+json")).toEqual({ secret: REDACTED })
  })

  test("坏 JSON 仍交回脱敏后的原文（那是排查「谁发坏了」的唯一线索）", () => {
    expect(summarizeBody('{"password": ', "application/json")).toBe('{"password": ')
  })

  test("二进制正文只给字节数与 content-type", () => {
    const summary = summarizeBody("----boundary", "multipart/form-data; boundary=x")
    expect(summary).toBe("<12 bytes, multipart/form-data; boundary=x>")
  })

  test("没有正文时不产出摘要", () => {
    expect(summarizeBody(undefined, null)).toBeUndefined()
    expect(summarizeBody("", "application/json")).toBeUndefined()
  })

  test("content-type 判据去参数、归一大小写", () => {
    expect(isJsonContentType("Application/JSON; charset=utf-8")).toBe(true)
    expect(isJsonContentType("application/x-www-form-urlencoded")).toBe(false)
    expect(isTextualContentType("TEXT/plain; charset=utf-8")).toBe(true)
    expect(isTextualContentType("application/octet-stream")).toBe(false)
    // 缺 content-type 时按文本处理：旧协议里不少端点靠 `receiveText()` 而不看头。
    expect(isTextualContentType(null)).toBe(true)
  })
})

describe("请求头白名单", () => {
  test("只记白名单里的头，凭据头与指纹头都不进日志", () => {
    const headers = new Headers({
      "content-type": "application/json",
      "user-agent": "Mozilla/5.0",
      authorization: "Bearer secret",
      cookie: "session=abc",
      "x-custom-large": "x".repeat(5000),
    })
    const logged = loggedHeaders(headers)
    expect(Object.keys(logged).sort()).toEqual(["content-type", "user-agent"])
  })

  test("空值不写进结果（`present` 与 `absent` 在日志里该同形）", () => {
    expect(loggedHeaders(new Headers({ origin: "" }))).toEqual({})
  })

  test("租户头要记：跨租户代访问的越权排障全靠这一格", () => {
    // `tenant-id` / `visit-tenant-id` 不敏感（只是号码），而缺了它们的代价是
    // 「同一个用户在两套租户下的请求在日志里同形」—— 那正是排查越权时要分清的事。
    const logged = loggedHeaders(new Headers({ "tenant-id": "2002", "visit-tenant-id": "1" }))
    expect(logged).toEqual({ "tenant-id": "2002", "visit-tenant-id": "1" })
  })

  test("白名单本身不含任何凭据头", () => {
    for (const name of LOGGED_HEADERS) {
      expect(isSensitiveKey(name), name).toBe(false)
    }
  })
})

describe("端到端：请求日志不漏凭据、不记响应正文", () => {
  test("POST 登录：password / captcha 被遮，token 响应不回显", async () => {
    const entries: { phase: string; fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      const app = defineHttpPlugin("/probe", (elysia) =>
        elysia.post("/login", () => ({ token: "issued-secret-token" }), { detail: { anonymous: true } }),
      )
      const request = new Request("http://localhost/probe/login", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer abc" },
        body: JSON.stringify({ username: "admin", password: "hunter2", captcha: "1234" }),
      })
      await app.handle({ request, path: "/probe/login", query: new URL(request.url).searchParams, context: {} })

      const request_entry = entries.find((entry) => entry.phase === "request")
      expect(request_entry?.fields.body).toEqual({
        username: "admin",
        password: REDACTED,
        captcha: REDACTED,
      })
      // 响应侧一个字节的业务内容都不该出现。
      const serialized = JSON.stringify(entries)
      expect(serialized).not.toContain("issued-secret-token")
      expect(serialized).not.toContain("hunter2")
      expect(serialized).not.toContain("Bearer abc")
    } finally {
      release()
    }
  })

  test("二进制上传：正文只留字节数", async () => {
    const entries: { phase: string; fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      const app = defineHttpPlugin("/probe", (elysia) =>
        elysia.post("/upload", () => true, { detail: { anonymous: true } }),
      )
      const request = new Request("http://localhost/probe/upload", {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x" },
        body: "----x",
      })
      await app.handle({ request, path: "/probe/upload", query: new URL(request.url).searchParams, context: {} })
      const request_entry = entries.find((entry) => entry.phase === "request")
      expect(String(request_entry?.fields.body)).toContain("bytes, multipart/form-data")
    } finally {
      release()
    }
  })

  test("失败请求记 error 而不是 response，成功请求记 response", async () => {
    const entries: { phase: string; fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      const app = defineHttpPlugin("/probe", (elysia) =>
        elysia
          .get("/ok", () => ({ ok: 1 }), { detail: { anonymous: true } })
          .get("/bad", () => {
            throw Object.assign(new Error("参数不合法"), { kind: "validation", status: 400 })
          }, { detail: { anonymous: true } }),
      )
      for (const path of ["/probe/ok", "/probe/bad"]) {
        entries.length = 0
        const request = new Request(`http://localhost${path}`)
        try {
          await app.handle({ request, path, query: new URL(request.url).searchParams, context: {} })
        } catch {
          // 平台把错误重新抛给适配器，这里只关心日志产出了什么。
        }
        // 第一条恒为 request，第二条才是结果 —— 这条顺序本身就是「两行一条请求」的形态。
        expect(entries.map((entry) => entry.phase)).toEqual([
          "request",
          path.endsWith("ok") ? "response" : "error",
        ])
        for (const entry of entries) expect(entry.fields.path).toBe(path)
      }
    } finally {
      release()
    }
  })

  test("状态码取自三种来源：Response / status() / set.status", async () => {
    const entries: { phase: string; fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      const app = defineHttpPlugin("/probe", (elysia) =>
        elysia
          .get("/bytes", () => new Response("x", { status: 206 }), { detail: { anonymous: true, rawResponse: true } })
          .get("/missing", () => status(404, { nope: 1 }), { detail: { anonymous: true } })
          .get("/created", ({ set }) => {
            set.status = 201
            return { created: true }
          }, { detail: { anonymous: true } }),
      )
      for (const [path, expected] of [["/probe/bytes", 206], ["/probe/missing", 404], ["/probe/created", 201]] as const) {
        entries.length = 0
        const request = new Request(`http://localhost${path}`)
        await app.handle({ request, path, query: new URL(request.url).searchParams, context: {} })
        const result = entries.find((entry) => entry.phase !== "request")
        expect(result?.fields.status, path).toBe(expected)
      }
    } finally {
      release()
    }
  })

  test("本模块不认的路径不产生日志（交给真正处理它的模块）", async () => {
    const entries: unknown[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      const app = defineHttpPlugin("/probe", (elysia) =>
        elysia.get("/known", () => true, { detail: { anonymous: true } }),
      )
      const request = new Request("http://localhost/probe/nope")
      const result = await app.handle({ request, path: "/probe/nope", query: new URL(request.url).searchParams, context: {} })
      expect(result).not.toBeInstanceOf(Response)
      expect(entries).toEqual([])
    } finally {
      release()
    }
  })

  test("`enabled: false` 时一条都不产出（禁用不该有序列化成本）", async () => {
    const entries: unknown[] = []
    const release = installRequestLog({ enabled: false, log: (entry) => entries.push(entry) })
    try {
      const app = defineHttpPlugin("/probe", (elysia) =>
        elysia.get("/ok", () => ({ ok: 1 }), { detail: { anonymous: true } }),
      )
      const request = new Request("http://localhost/probe/ok")
      await app.handle({ request, path: "/probe/ok", query: new URL(request.url).searchParams, context: {} })
      expect(entries).toEqual([])
    } finally {
      release()
    }
  })

  test("HEAD 重派后日志仍记客户端原本的方法", async () => {
    const entries: { fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      const app = defineHttpPlugin("/probe", (elysia) =>
        elysia.get("/page", () => ({ items: [] }), { detail: { anonymous: true } }),
      )
      // 适配器把 HEAD 重派成 GET，并把**原始方法**作为入参交给 `HttpPlugin.handle`，
      // 由它挂到转发请求的符号上 —— 走的是 `originalMethod` 这条路，不是请求头。
      const forwarded = new Request("http://localhost/probe/page", { method: "GET" })
      await app.handle({
        request: forwarded,
        path: "/probe/page",
        query: new URL(forwarded.url).searchParams,
        context: {},
        originalMethod: "HEAD",
      })
      expect(entries.map((entry) => entry.fields.method)).toEqual(["HEAD", "HEAD"])
    } finally {
      release()
    }
  })
})

// `installRouteLog` 只被 `defineHttpPlugin` 调用；这里引用一次，让「导出的接线函数」
// 与被测路径之间的关系在类型上可见（少写一个 import 会让 tree-shaking 报未使用）。
void installRouteLog

describe("适配器层：没进路由的请求也要有日志", () => {
  /**
   * 这一组测的是**另一条通道**：鉴权失败 / 404 / 405 / 坏租户头都在进 Elysia
   * 之前就被拒了，上面那三条钩子一个都不会触发。不补这一层，这几类请求在日志里
   * 完全不存在 —— 而它们正是「为什么 401」「这个地址是不是没迁」要回答的问题。
   */
  test("鉴权失败记两条：请求 + 失败，且带 layer=adapter", () => {
    const entries: { phase: string; message: string; fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      logRejectedRequest({
        request: new Request("http://localhost/admin-api/system/dept/list?pageNo=1"),
        // 适配器传的是剥掉 `API_PREFIX` 之后的路径 —— 与路由层记的 `path` 同形，
        // 否则「按 path 分组数请求」会得到两批互不相交的键。
        path: "/system/dept/list",
        status: 200,
        kind: "authentication",
        reason: "未登录或令牌已失效",
        durationMs: 2,
        clientIp: "172.16.1.1",
      })
      expect(entries.map((entry) => entry.phase)).toEqual(["request", "error"])
      expect(entries[0]?.message).toBe("[Request] [GET] /system/dept/list")
      expect(entries[1]?.message).toBe("[Response] [GET] /system/dept/list 失败")
      expect(entries[0]?.fields).toMatchObject({
        // 有 `routeKey` = 进了某个功能包；`adapter` = 连路由都没进。两种性质要能一眼分开。
        layer: "adapter",
        method: "GET",
        path: "/system/dept/list",
        query: { pageNo: "1" },
        clientIp: "172.16.1.1",
      })
      // 原始 URL 另存一格（只在两者不同时出现）：排查「前缀对不对」就看它。
      expect(entries[0]?.fields.requestPath).toBe("/admin-api/system/dept/list")
      expect(entries[1]?.fields).toMatchObject({
        layer: "adapter",
        status: 200,
        errorKind: "authentication",
        errorMessage: "未登录或令牌已失效",
        durationMs: 2,
      })
      // 请求行没有 `routeKey`：这一格缺席本身就是「没匹配到任何模块」的证据。
      expect(entries[0]?.fields.routeKey).toBeUndefined()
      expect(entries[1]?.fields.routeKey).toBeUndefined()
    } finally {
      release()
    }
  })

  test("没有主体时不写 userId / tenantId（匿名请求与「查不出是谁」要能分开）", () => {
    const entries: { fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      logRejectedRequest({
        request: new Request("http://localhost/admin-api/nope"),
        status: 404,
        kind: "routeMiss",
        reason: "请求地址不存在",
      })
      expect(entries[0]?.fields.userId).toBeUndefined()
      expect(entries[0]?.fields.tenantId).toBeUndefined()
    } finally {
      release()
    }
  })

  test("匿名请求仍记访问租户：租户头是排障线索，不是身份", () => {
    const entries: { fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      logRejectedRequest({
        request: new Request("http://localhost/admin-api/nope"),
        status: 404,
        kind: "routeMiss",
        context: { principal: null, visitTenantId: "9223372036854775807" },
      })
      expect(entries[0]?.fields.userId).toBeUndefined()
      // 19 位租户号保持原文：日志若先转 number 会指向另一个合法租户。
      expect(entries[0]?.fields.tenantId).toBe("9223372036854775807")
    } finally {
      release()
    }
  })

  test("有主体时记 userId / tenantId（跨租户越权排障的第一格）", () => {
    const entries: { fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      logRejectedRequest({
        request: new Request("http://localhost/admin-api/system/dept/list"),
        status: 403,
        kind: "permission",
        context: { principal: { userId: 7, tenantId: "2002" } },
      })
      expect(entries[0]?.fields).toMatchObject({ userId: 7, tenantId: "2002" })
    } finally {
      release()
    }
  })

  test("不被允许的头一个字节都不进日志：凭据头同样不记", () => {
    const entries: { fields: Record<string, unknown> }[] = []
    const release = installRequestLog({ enabled: true, log: (entry) => entries.push(entry) })
    try {
      logRejectedRequest({
        request: new Request("http://localhost/admin-api/nope", {
          headers: { authorization: "Bearer abc", cookie: "a=b", "tenant-id": "2002" },
        }),
        status: 404,
        kind: "routeMiss",
      })
      expect(entries[0]?.fields.headers).toEqual({ "tenant-id": "2002" })
      expect(JSON.stringify(entries)).not.toContain("Bearer abc")
    } finally {
      release()
    }
  })

  test("`enabled: false` 时这条通道也一条都不产出", () => {
    const entries: unknown[] = []
    const release = installRequestLog({ enabled: false, log: (entry) => entries.push(entry) })
    try {
      logRejectedRequest({
        request: new Request("http://localhost/admin-api/system/dept/list"),
        status: 200,
        kind: "authentication",
      })
      expect(entries).toEqual([])
    } finally {
      release()
    }
  })

  test("没装出口时是 no-op（不抛错、不产出）", () => {
    // 宿主没装出口就是「不记录」：这条通道没有第二个开关。
    expect(() => logRejectedRequest({
      request: new Request("http://localhost/admin-api/system/dept/list"),
      status: 404,
      kind: "routeMiss",
    })).not.toThrow()
  })
})
