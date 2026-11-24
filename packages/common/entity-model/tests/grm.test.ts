import { describe, expect, test } from "bun:test"

import {
  Area,
  descriptorOf,
  grmModelOf,
  grmModelsOf,
  grmModelOfDescriptor,
  Post,
  SystemConfig,
  SystemUser,
  SYSTEM_ENTITIES,
} from "../backend/index.ts"

/**
 * `EntityDefinition → ts-grm 纯数据模型` 的投影验收。
 *
 * ## 这一组守的是什么
 *
 * 迁移把「129 张表的列声明」当成唯一真相。若投影这一步算错一列，症状**不是编译
 * 错误**，而是某个端点在真库上少一个字段或报 `42703 column … does not exist` ——
 * 那种缺陷只有真库能发现，而真库跑不了 129 个端点。所以这里在**声明层**就把
 * 三条最容易错的规则钉死：
 *
 * 1. trait 列要**展开**回 `columns`（ts-grm 没有 trait 概念，不展开就少四列）；
 * 2. 列名用 `descriptorOf` 反推出的那个（`SystemConfig.key → config_key`，
 *    按属性名推会得到 `key` —— 保留字，且库里没有这一列）；
 * 3. 列序与 `defineEntity` 的展开序一致（列序进 `INSERT` 的字节序）。
 */
describe("EntityDefinition → ts-grm 模型描述", () => {
  test("trait 列被展开：Post 的 10 列全部在，且与 EntityDefinition 的列集合逐字相同", () => {
    const grm = grmModelOf(Post)
    const declared = Object.keys(Post.columns)

    expect(grm.name).toBe("Post")
    expect(grm.tableName).toBe("system_post")
    // 展开后属性集合必须与声明的属性集合**完全相等**：多一列是凭空造字段，
    // 少一列是静默丢字段，两种都不能只靠端点用例发现。
    expect(Object.keys(grm.columns).sort()).toEqual(declared.sort())
    // trait 的四列确实是展开来的（`descriptorOf` 只把它们折叠成 `traits` 名，
    // 不展开的话这里一个都不会出现）。
    for (const prop of ["id", "createTime", "updateTime", "updater", "creator"]) {
      expect(grm.columns[prop]).toBeDefined()
    }
  })

  test("列名取 descriptor 反推值：SystemConfig.key 是 config_key，不是 key", () => {
    const grm = grmModelOf(SystemConfig)
    // 这条是本仓**唯一**一条属性名推不出列名的例外，所以它值得单独断言：
    // 按 `snakeCase("key")` 会得到 `key`，那是保留字且库里没有这一列。
    expect(grm.columns.key?.name).toBe("config_key")
    expect(grm.columns.key?.type).toBe("varchar")
  })

  test("列名与列类型逐列等于实体的声明（全量对拍）", () => {
    for (const entity of SYSTEM_ENTITIES) {
      const grm = grmModelOf(entity)
      for (const [prop, options] of Object.entries(entity.columns)) {
        if (options === undefined) continue
        const column = grm.columns[prop]
        expect(column).toBeDefined()
        // `name` 在 `defineEntity` 里已经算好并写死，两边必须逐字相同。
        expect(column?.name).toBe(options.name)
        // 主键与可空是**行为**字段：错了会写错行或撞 NOT NULL，不只是少个键。
        expect(column?.primary === true).toBe(options.primary === true)
        expect(column?.nullable === true).toBe((options.nullable ?? false) === true)
      }
    }
  })

  test("列序与声明的键序一致（决定 INSERT 的列序）", () => {
    for (const entity of SYSTEM_ENTITIES) {
      const grm = grmModelOf(entity)
      expect(Object.keys(grm.columns)).toEqual(Object.keys(entity.columns))
    }
  })

  test("表名逐个等于声明的 tableName（SystemUser 是 system_users，复数）", () => {
    for (const entity of SYSTEM_ENTITIES) {
      const grm = grmModelOf(entity)
      expect(grm.tableName).toBe(entity.tableName)
    }
    // 复数那一张单独点名：按模型名推导会给 `system_user`，是一条真实的坑。
    expect(grmModelOf(SystemUser).tableName).toBe("system_users")
  })

  test("没有审计 trait 的表不会被硬塞进去（Area 只有四列）", () => {
    const grm = grmModelOf(Area)
    expect(Object.keys(grm.columns).sort()).toEqual(["id", "name", "parentId", "type"])
    // 声明了 `create_time` 就会有人在 select 里带上它，然后在真库上撞 no such column。
    expect(grm.columns.createTime).toBeUndefined()
  })

  test("descriptor 入口与 definition 入口给出同一份结果", () => {
    for (const entity of SYSTEM_ENTITIES) {
      expect(grmModelOfDescriptor(descriptorOf(entity))).toEqual(grmModelOf(entity))
    }
  })

  test("grmModelsOf 与逐个投影结果相同", () => {
    expect(grmModelsOf(SYSTEM_ENTITIES)).toEqual(SYSTEM_ENTITIES.map((entity) => grmModelOf(entity)))
  })
})
