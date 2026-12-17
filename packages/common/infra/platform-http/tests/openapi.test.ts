import { describe, expect, test } from "bun:test"
import { t } from "elysia"

import {
  openApiDocumentOf,
  openApiPathOf,
  openApiTextOf,
  pathParametersOf,
} from "../backend/openapi.ts"
import { defineHttpPlugin } from "../backend/route-app.ts"
import type { HttpPlugin, RouteSpec } from "../backend/route-app.ts"

const INFO = { title: "测试应用", version: "1.0.0" }

/** 直接给路由表（用例里比读 Elysia 的注册结果更直观）。 */
function documentOf(routes: readonly RouteSpec[], reserved: readonly RouteSpec[] = []) {
  return openApiDocumentOf({ routes, reserved, info: INFO })
}

describe("路径参数化", () => {
  test("Elysia 的 :name 与 Kotlin 的 {name} 都收敛成 OpenAPI 的 {name}", () => {
    expect(openApiPathOf("/system/area/:id")).toBe("/system/area/{id}")
    expect(openApiPathOf("/iot/scada-asset/pages/{code}/history")).toBe(
      "/iot/scada-asset/pages/{code}/history",
    )
    // 已经是花括号的不二次包装：`{{code}}` 在接口库那边是运行时占位符。
    expect(openApiPathOf("/a/{{code}}")).toBe("/a/{{code}}")
  })

  test("可选段 :name? 收敛成 {name}，不声称「可以不传」", () => {
    expect(openApiPathOf("/tenant/:id?/detail")).toBe("/tenant/{id}/detail")
  })

  test("路径参数去重且保持出现顺序", () => {
    expect(pathParametersOf("/a/:id/b/:code/c/:id")).toEqual(["id", "code"])
    expect(pathParametersOf("/a/b")).toEqual([])
  })
})

describe("操作投影", () => {
  test("路径参数自动成为 required 的 path 参数，同名声明带上类型", () => {
    const document = documentOf([
      {
        method: "GET",
        path: "/iot/scada-asset/pages/:code",
        summary: "读取发布页面",
        input: { params: { type: "object", required: ["code"], properties: { code: { type: "string" } } } },
      },
    ])
    const operation = document.paths["/iot/scada-asset/pages/{code}"]?.get
    expect(operation?.summary).toBe("读取发布页面")
    expect(operation?.parameters).toEqual([
      { name: "code", in: "path", required: true, schema: { type: "string" } },
    ])
  })

  test("没声明 schema 的路径参数退化成字符串，不编造类型", () => {
    const operation = documentOf([{ method: "GET", path: "/a/:id" }]).paths["/a/{id}"]?.get
    expect(operation?.parameters).toEqual([
      { name: "id", in: "path", required: true, schema: { type: "string" } },
    ])
  })

  test("query 与 headers 变成参数，平台自管请求头被排除", () => {
    const operation = documentOf([
      {
        method: "GET",
        path: "/system/post/page",
        input: {
          query: {
            type: "object",
            required: ["pageNo"],
            properties: { pageNo: { type: "number" }, keyword: { type: "string" } },
          },
          headers: {
            type: "object",
            properties: {
              authorization: { type: "string" },
              "tenant-id": { type: "string" },
              "visit-tenant-id": { type: "string" },
              "scada-project-id": { type: "string" },
              "x-trace": { type: "string" },
            },
          },
        },
      },
    ]).paths["/system/post/page"]?.get
    expect(operation?.parameters).toEqual([
      { name: "pageNo", in: "query", required: true, schema: { type: "number" } },
      { name: "keyword", in: "query", required: false, schema: { type: "string" } },
      { name: "x-trace", in: "header", required: false, schema: { type: "string" } },
    ])
  })

  test("请求体只在真的声明过 body 时出现", () => {
    const withBody = documentOf([
      {
        method: "POST",
        path: "/system/post/create",
        input: { body: { type: "object", required: ["name"], properties: { name: { type: "string" } } } },
      },
    ]).paths["/system/post/create"]?.post
    expect(withBody?.requestBody).toEqual({
      required: false,
      content: {
        "application/json": {
          schema: { type: "object", required: ["name"], properties: { name: { type: "string" } } },
        },
      },
    })
    const withoutBody = documentOf([{ method: "POST", path: "/system/post/delete" }]).paths[
      "/system/post/delete"
    ]?.post
    expect(withoutBody?.requestBody).toBeUndefined()
  })

  test("匿名端点 security 为空数组，其余引用 bearer 方案", () => {
    const document = documentOf([
      { method: "GET", path: "/system/auth/captcha", anonymous: true },
      { method: "GET", path: "/system/post/page" },
    ])
    expect(document.paths["/system/auth/captcha"]?.get?.security).toEqual([])
    expect(document.paths["/system/post/page"]?.get?.security).toEqual([{ bearer: [] }])
    expect(document.components?.securitySchemes).toEqual({
      bearer: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "旧协议的访问令牌：`Authorization: Bearer <accessToken>`",
      },
    })
  })

  test("响应只有信封形状；rawResponse 端点标 x-envelope:false 并给字节", () => {
    const document = documentOf([
      { method: "GET", path: "/system/post/page" },
      { method: "GET", path: "/infra/file/content/:id", rawResponse: true, anonymous: true },
    ])
    const envelope = document.paths["/system/post/page"]?.get
    expect(Object.keys(envelope?.responses ?? {})).toEqual(["200"])
    expect(envelope?.responses["200"]).toMatchObject({ description: expect.stringContaining("信封") })
    expect(envelope?.["x-envelope"]).toBeUndefined()

    const file = document.paths["/infra/file/content/{id}"]?.get
    expect(file?.["x-envelope"]).toBe(false)
    expect(file?.responses["200"]).toMatchObject({
      content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } },
    })
  })

  test("预留端点标注 x-reserved，并只声称 404", () => {
    const document = documentOf(
      [{ method: "GET", path: "/system/dict-data/page" }],
      [{ method: "POST", path: "/system/dict-data/create" }],
    )
    const reserved = document.paths["/system/dict-data/create"]?.post
    expect(reserved?.["x-reserved"]).toBe(true)
    expect(Object.keys(reserved?.responses ?? {})).toEqual(["404"])
    // 已实现那条不受影响。
    expect(document.paths["/system/dict-data/page"]?.get?.["x-reserved"]).toBeUndefined()
  })

  test("没有元数据也能出文档：默认 tag 取前两段，summary 不出现", () => {
    const operation = documentOf([{ method: "GET", path: "/system/area/tree" }]).paths[
      "/system/area/tree"
    ]?.get
    expect(operation?.operationId).toBe("get_system_area_tree")
    expect(operation?.tags).toEqual(["system/area"])
    expect(operation?.summary).toBeUndefined()
    expect(operation?.description).toBeUndefined()
    expect(operation?.deprecated).toBeUndefined()
  })

  test("显式 tags 覆盖默认分组；deprecated 原样透传", () => {
    const operation = documentOf([
      { method: "GET", path: "/system/area/tree", tags: ["组态", "字典"], deprecated: true },
    ]).paths["/system/area/tree"]?.get
    expect(operation?.tags).toEqual(["组态", "字典"])
    expect(operation?.deprecated).toBe(true)
  })
})

describe("文档整体", () => {
  test("operationId 重名时确定性地加后缀", () => {
    const document = documentOf([
      { method: "GET", path: "/a/b" },
      { method: "GET", path: "/a/b/" },
    ])
    const ids = Object.values(document.paths).flatMap((methods) =>
      Object.values(methods).map((operation) => operation.operationId),
    )
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(["get_a_b", "get_a_b_2"])
  })

  test("文档只含 REST 方法；HEAD 不进文档（由 GET 派生）", () => {
    const document = documentOf([
      { method: "GET", path: "/a/b" },
      { method: "HEAD", path: "/a/b" },
      { method: "WS", path: "/a/socket" },
    ])
    expect(Object.keys(document.paths["/a/b"] ?? {})).toEqual(["get"])
  })

  test("internal 路由不发布（文档端点自己不该出现在文档里）", () => {
    const document = documentOf([
      { method: "GET", path: "/a/b" },
      { method: "GET", path: "/studio/api/openapi/v3/api-docs", internal: true, anonymous: true },
    ])
    expect(document.paths["/studio/api/openapi/v3/api-docs"]).toBeUndefined()
    expect(Object.keys(document.paths)).toEqual(["/a/b"])
  })

  test("同一 {路径, 方法} 撞车时只留一条（参数化后的模板可能重复）", () => {
    const document = documentOf([
      { method: "GET", path: "/a/:id" },
      { method: "GET", path: "/a/{id}" },
    ])
    expect(Object.keys(document.paths)).toEqual(["/a/{id}"])
    expect(Object.keys(document.paths["/a/{id}"] ?? {})).toEqual(["get"])
  })

  test("两次生成逐字节相同（接口库增量同步的前提）", () => {
    const routes: RouteSpec[] = [
      { method: "POST", path: "/system/post/page" },
      { method: "GET", path: "/system/area/tree", anonymous: true, tags: ["组态"] },
      { method: "DELETE", path: "/system/post/delete" },
    ]
    const options = { routes, info: INFO, servers: [{ url: "/admin-api" }] }
    expect(openApiTextOf(options)).toBe(openApiTextOf(options))
    // 顺序也不取决于入参顺序。
    expect(openApiTextOf({ ...options, routes: [...routes].reverse() })).toBe(
      openApiTextOf(options),
    )
  })

  test("paths 与 methods 键序固定：路径字典序 + GET/POST/PUT/PATCH/DELETE/HEAD", () => {
    const document = documentOf([
      { method: "DELETE", path: "/b" },
      { method: "POST", path: "/a" },
      { method: "GET", path: "/a" },
    ])
    expect(Object.keys(document.paths)).toEqual(["/a", "/b"])
    expect(Object.keys(document.paths["/a"] ?? {})).toEqual(["get", "post"])
  })

  test("servers 与 tags 只在有值时出现；tags 已去重排序", () => {
    const bare = documentOf([{ method: "GET", path: "/b/x" }])
    expect(bare.servers).toBeUndefined()
    expect(bare.tags).toEqual([{ name: "b/x" }])

    const withServers = openApiDocumentOf({
      routes: [
        { method: "GET", path: "/b/x" },
        { method: "GET", path: "/a/x", tags: ["组态"] },
      ],
      info: INFO,
      servers: [{ url: "/admin-api", description: "同源管理端前缀" }],
    })
    expect(withServers.servers).toEqual([{ url: "/admin-api", description: "同源管理端前缀" }])
    expect(withServers.tags).toEqual([{ name: "a/x" }, { name: "b/x" }])
  })
})

describe("从真实的 Elysia 注册结果读元数据", () => {
  function app(): HttpPlugin {
    return defineHttpPlugin(
      "/system/area",
      (elysia) =>
        elysia
          .get("/tree", () => [], {
            query: t.Object({ keyword: t.Optional(t.String()) }),
            detail: { summary: "区域树", tags: ["组态"], anonymous: true },
          })
          .post("/create", () => true, {
            body: t.Object({ name: t.String(), parentId: t.Optional(t.Number()) }),
            detail: { description: "新建区域", deprecated: true },
          })
          .get("/internal", () => true, { detail: { internal: true } }),
      [{ method: "PUT", path: "/system/area/move" }],
    )
  }

  test("TypeBox 的 query/body 被 `routesOf` 读成 JSON Schema", () => {
    const specs = app().routes
    const tree = specs.find((spec) => spec.path === "/system/area/tree")
    expect(tree?.input).toEqual({
      query: { type: "object", properties: { keyword: { type: "string" } } },
    })
    const create = specs.find((spec) => spec.path === "/system/area/create")
    expect(create?.input?.body).toEqual({
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" }, parentId: { type: "number" } },
    })
  })

  test("summary / description / tags / deprecated / internal 原样进入 RouteSpec", () => {
    const specs = app().routes
    expect(specs.find((spec) => spec.path === "/system/area/tree")).toEqual({
      method: "GET",
      path: "/system/area/tree",
      anonymous: true,
      summary: "区域树",
      tags: ["组态"],
      input: { query: { type: "object", properties: { keyword: { type: "string" } } } },
    })
    expect(specs.find((spec) => spec.path === "/system/area/create")).toMatchObject({
      description: "新建区域",
      deprecated: true,
    })
    expect(specs.find((spec) => spec.path === "/system/area/internal")?.internal).toBe(true)
  })

  test("`routeApp.reserved` 单独留一份，`routes` 仍是「实现 + 预留」的合并结果", () => {
    const routeApp = app()
    expect(routeApp.reserved).toEqual([{ method: "PUT", path: "/system/area/move" }])
    expect(routeApp.routes.map((spec) => `${spec.method} ${spec.path}`)).toContain(
      "PUT /system/area/move",
    )
  })

  test("宿主把 `apps` 直接交给投影：预留项自动标 x-reserved，internal 不发布", () => {
    const document = openApiDocumentOf({ apps: [app()], info: INFO })
    expect(Object.keys(document.paths).sort()).toEqual([
      "/system/area/create",
      "/system/area/move",
      "/system/area/tree",
    ])
    expect(document.paths["/system/area/move"]?.put?.["x-reserved"]).toBe(true)
    expect(document.paths["/system/area/tree"]?.get?.security).toEqual([])
    expect(document.paths["/system/area/create"]?.post?.requestBody).toMatchObject({
      content: { "application/json": { schema: { type: "object", required: ["name"] } } },
    })
  })
})
