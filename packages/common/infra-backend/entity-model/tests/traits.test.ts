import { describe, expect, test } from "bun:test"

import {
  descriptorOf,
  entityFromDescriptor,
  columnNameOf,
  traitsOf,
  defineEntity,
} from "../backend/define.ts"
import { SYSTEM_ENTITIES, SYSTEM_ENTITY_TRAITS } from "../backend/entities.ts"
import {
  AUDIT_STAFF,
  BASE_AUDIT,
  BASE_ENTITY,
  CREATE_TIME,
  LOGICAL_DELETED,
  SNOWFLAKE_ID,
  TENANT,
  UPDATE_TIME,
  allTraits,
} from "../backend/traits.ts"

/**
 * 列能力（trait）与 descriptor 的用例。
 *
 * 这一组**不连数据库**：要证明的是「模型是纯数据、能往返」这件结构性事实，
 * 而方言差异由 `entity-model.test.ts` 的真库夹具负责。混在一起只会让
 * 「结构退化了」和「某方言上精度丢了」变成同一条红灯。
 */

describe("列名推导", () => {
  test("驼峰转蛇形覆盖本域 151 列里的 150 列", () => {
    expect(columnNameOf("createTime")).toBe("create_time")
    expect(columnNameOf("leafFlag")).toBe("leaf_flag")
    expect(columnNameOf("menuId")).toBe("menu_id")
    expect(columnNameOf("dataScopeDeptIds")).toBe("data_scope_dept_ids")
    expect(columnNameOf("id")).toBe("id")
  })

  test("唯一例外：SystemConfig.key → config_key 靠显式 name 覆盖", () => {
    // 若哪天有人「顺手统一」把显式 name 删掉，这个断言会告诉他：真库列名是 config_key。
    expect(SYSTEM_ENTITIES.find((e) => e.name === "SystemConfig")
      ?.columns.key).toEqual({ type: "varchar", name: "config_key" })
  })
})

describe("trait 组合", () => {
  test("登记表里每个 trait 的 code 唯一", () => {
    const codes = allTraits().map((trait) => trait.code)
    expect(new Set(codes).size).toBe(codes.length)
  })

  test("同一列被两个 trait 声明时导入即抛错（而不是静默二选一）", () => {
    // 两个都声明 createTime：谁赢取决于 trait 顺序，这正是要拦住的「顺序即正确性」。
    const duplicate = { code: "createTime" as const, label: "重复", columns: CREATE_TIME.columns }
    expect(() => defineEntity("X", "x", [CREATE_TIME, duplicate], {})).toThrow(/多个 trait/)
  })

  test("自有列与 trait 列重名时抛错", () => {
    expect(() => defineEntity("X", "x", [CREATE_TIME], { createTime: { type: "varchar", nullable: true } }))
      .toThrow(/与 trait 列重名/)
  })

  test("descriptor 无法表达的列选项会抛错（防止有人绕过 defineEntity 手写实体）", () => {
    // 形状逐字是 EntityDefinition（`{ name, tableName, columns }`），不是 TypeORM 的
    // `EntitySchema`（那个多一层 `options`）。`transformer` 是外部声明最可能夹带的
    // 一个键：它看着能跑，但 descriptor 里没有位置 —— 静默丢掉就是「编辑器里那列
    // 看着在、落库时少一个转换」。
    const definition = {
      name: "X",
      tableName: "x",
      columns: { n: { type: "varchar", transformer: { to: (v: unknown) => v, from: (v: unknown) => v } } },
    }
    expect(() => descriptorOf(definition as never)).toThrow(/无法表达/)
  })

  test("未知列类型会抛错（descriptor 的类型词表就是五个）", () => {
    const definition = { name: "X", tableName: "x", columns: { n: { type: "text", name: "n" } } }
    expect(() => descriptorOf(definition as never)).toThrow(/不是本域的可序列化类型/)
  })
})

describe("审计字段可组合：不再是一份固定的 BaseEntity", () => {
  test("22 张表的能力分布：不是「都有审计」也不是「都没有」", () => {
    const withAudit = SYSTEM_ENTITIES.filter((entity) =>
      BASE_AUDIT.every((trait) => trait.code in Object.fromEntries(
        traitsOf(entity.columns).map((found) => [found.code, true]),
      )))
    // 实测：只有 13 张业务表是全审计（BASE_AUDIT 的四个 trait 一个不少）；
    // Area / MenuMetadata / LowcodeRuntimeContract / RuntimeResource / 四张映射表都没有。
    // 第 9 张是 `StoredFile`（`infra_file`）：它有 create_time / update_time / updater /
    // creator，但**没有** deleted —— 与 `SystemConfig` 同一个形态。
    // 第 10~13 张是四张 SMS 表（`system_sms_{channel,template,log,code}`）：PG DDL 里
    // 四张都是 `create_time + update_time + updater + creator`，且**都没有** `deleted`
    // （`V1000.1839662834__model_jimmer_generated.sql` 的建表语句）。
    expect(withAudit.length).toBe(13)
    expect(SYSTEM_ENTITY_TRAITS.Area).toEqual([])
    expect(SYSTEM_ENTITY_TRAITS.RoleMenuMapping).toEqual([])
  })

  test("只要创建时间不要更新时间：一个自定义 trait 序列就够了", () => {
    const OnlyCreated = defineEntity("OnlyCreated", "only_created", [SNOWFLAKE_ID, CREATE_TIME], {
      name: { type: "varchar" },
    })
    const props = Object.keys(OnlyCreated.columns)
    expect(props).toContain("createTime")
    expect(props).not.toContain("updateTime")
    expect(props).not.toContain("creator")
    expect(props).not.toContain("deleted")
    // 反推也要如实：不能因为「通常成对出现」就补上 updateTime。
    expect(traitsOf(OnlyCreated.columns).map((t) => t.code)).toEqual(["id", "createTime"])
  })

  test("只要主键：复合主键映射表就是这种形态", () => {
    const mapping = SYSTEM_ENTITIES.find((e) => e.name === "SystemUserRole")
    expect(Object.keys(mapping?.columns ?? {}).sort()).toEqual(["roleId", "userId"])
  })

  test("逻辑删除：列和读侧过滤谓词绑在同一个 trait 上", () => {
    expect(LOGICAL_DELETED.readFilter).toBe("deleted <> 1")
    // 用这个 trait 的两张表都能从列反推出它 —— 于是「要不要过滤」不再是靠记忆。
    for (const name of ["DictData", "DictType"]) {
      expect(SYSTEM_ENTITY_TRAITS[name]?.map((t) => t.code)).toContain("logicalDeleted")
    }
    // infra_config 没有这一列，反推结果里也不能出现。
    expect(SYSTEM_ENTITY_TRAITS.SystemConfig?.map((t) => t.code)).not.toContain("logicalDeleted")
  })

  test("租户只有四张表有，反推不会多给", () => {
    const tenanted = Object.entries(SYSTEM_ENTITY_TRAITS)
      .filter(([, traits]) => traits.some((t) => t.code === "tenant"))
      .map(([name]) => name)
    // 第四张是 `AuthSmsCode`（`system_sms_code`）：它是 SMS 域里**唯一**带
    // `tenant_id` 的表 —— 渠道 / 模板 / 日志三张的 PG DDL 都没有那一列，所以
    // 它们不挂 `TENANT`（挂了任何 `select()` 都会撞 `no such column`）。
    expect(tenanted.sort()).toEqual(["AuthSmsCode", "SystemDept", "SystemRole", "SystemUser"])
    expect(TENANT.columns.tenantId).toEqual({ type: "bigint", nullable: true })
  })

  test("操作人是 bigint 列而不是关联（本仓不声明 relations）", () => {
    expect(AUDIT_STAFF.columns.creator).toEqual({ type: "bigint", nullable: true })
    expect(Object.keys(AUDIT_STAFF.columns)).toEqual(["updater", "creator"])
  })
})

describe("descriptor 往返", () => {
  test("22 张表逐张：descriptor 是纯 JSON，往返后列集合逐字相等", () => {
    for (const entity of SYSTEM_ENTITIES) {
      const descriptor = descriptorOf(entity)
      // 1) 纯数据：JSON 往返不掉信息（TypeORM 的 `EntitySchema` 上做不到 —— 它带
      //    @instanceof 与函数位，所以那个形状不能存进 `runtime_resource.definition`）。
      const roundTrippedJson = JSON.parse(JSON.stringify(descriptor))
      expect(roundTrippedJson).toEqual(descriptor)

      // 2) 同一份 descriptor 重建实体，列集合与原来逐字相等。
      const rebuilt = entityFromDescriptor(roundTrippedJson)
      expect(rebuilt.name).toBe(entity.name)
      expect(rebuilt.tableName).toBe(entity.tableName)
      expect(rebuilt.columns).toEqual(entity.columns)
    }
  })

  test("descriptor 里没有函数：每列只有 type/name/primary/nullable/default", () => {
    const descriptor = descriptorOf(SYSTEM_ENTITIES[0]!)
    for (const spec of Object.values(descriptor.columns)) {
      for (const value of Object.values(spec)) {
        expect(typeof value).not.toBe("function")
      }
    }
  })

  test("trait 列不出现在自有列里（否则改 trait 会被自有列覆盖）", () => {
    const descriptor = descriptorOf(SYSTEM_ENTITIES.find((e) => e.name === "SystemDept")!)
    // 顺序 = allTraits() 的登记顺序，与 defineEntity 的展开顺序（BASE_AUDIT 再 TENANT）不同：
    // 反查回答的是「有哪些能力」，不是「当初怎么排的」。
    expect(descriptor.traits).toEqual(["id", "createTime", "updateTime", "auditStaff", "tenant"])
    expect(Object.keys(descriptor.columns)).not.toContain("createTime")
    expect(Object.keys(descriptor.columns)).not.toContain("tenantId")
    expect(Object.keys(descriptor.columns)).toContain("leafFlag")
  })

  test("引用了未登记的 trait 时抛错（不静默少列）", () => {
    expect(() => entityFromDescriptor({
      name: "X", tableName: "x", traits: ["nope" as never], columns: {},
    })).toThrow(/未登记的 trait/)
  })
})

describe("trait 常量本身", () => {
  test("BASE_ENTITY 与 BASE_AUDIT 是纯序列，不是「基类」", () => {
    expect(BASE_ENTITY.map((t) => t.code)).toEqual(["id", "createTime", "updateTime"])
    expect(BASE_AUDIT.map((t) => t.code)).toEqual(["id", "createTime", "updateTime", "auditStaff"])
  })

  test("每个 trait 都是可 JSON 化的纯数据（含 readFilter 字符串）", () => {
    for (const trait of allTraits()) {
      const json = JSON.parse(JSON.stringify(trait))
      expect(json).toEqual(trait)
      expect(typeof trait.label).toBe("string")
      expect(trait.label.length).toBeGreaterThan(0)
    }
  })
})
