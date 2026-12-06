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
  test("30 张表的能力分布：不是「都有审计」也不是「都没有」", () => {
    const withAudit = SYSTEM_ENTITIES.filter((entity) =>
      BASE_AUDIT.every((trait) => trait.code in Object.fromEntries(
        traitsOf(entity.columns).map((found) => [found.code, true]),
      )))
    // 实测：30 张表里 20 张是全审计（`BASE_AUDIT` 的五个 trait 一个不少 ——
    // `id` + `createTime` + `updateTime` + `updater` + `creator`）；
    // Area / MenuMetadata / LowcodeRuntimeContract / RuntimeResource / 四张映射表 /
    // NoticeScope 都没有。
    //
    // ## 这个数字为什么要跟着实体清单涨
    //
    // `BASE_AUDIT` **不含** `LOGICAL_DELETED`（见 `traits.ts` 的 `BASE_AUDIT` 定义），
    // 所以「有没有 `deleted`」不影响本计数 —— `StoredFile` 与四张 SMS 表
    // 就是这种形态：五个 trait 齐、但没有 `deleted`。
    //
    // 四张日志表是（`system_operate_log` / `system_login_log` /
    // `infra_api_access_log` / `infra_api_error_log`）。它们的列集合**不是**照最初
    // 的建表语句抄的：迁移链里 `V1004__logger_joined_inheritance.sql` 把公共列搬进了
    // `system_log_record`（JOINED 继承），随后 `V20260716_153000__undo_logger_joined_inheritance.sql`
    // 又把那 12 列加回每张子表并 `DROP TABLE "system_log_record"`，末态是**扁平**的
    // 五 trait + `deleted`。真库实测（`okm252`，`127.0.0.1:55432`，跑完整条 422 条
    // PG 迁移链）四张表的 `deleted` 都是 `integer`、`tenant_id` 都是 `bigint`。
    //
    // 于是「加实体就要改这个数字」不是脆弱，而是**故意的**：它逼着新增声明的人
    // 去看一眼真表到底有哪些列。上面那段落差（JOINED → undo）正是这条断言抓到过的
    // 一类真实漂移 —— 只按 `CREATE TABLE` 字面量抄会漏掉 `deleted` / `tenant_id`。
    //
    // `system/message` 的三张是（`Notice` / `UserMessage` /
    // `NotifyTemplate`）：真库实测四张表里只有 `system_notice_scope` 不齐
    // 五 trait —— 它的 `creator` / `updater` 是 `varchar(64)`、`create_time` /
    // `update_time` 是 `NOT NULL`，一个都套不上 `AUDIT_STAFF` / `UPDATE_TIME`
    // （见 `entities.ts` 的 `NoticeScope` 注释）。
    // OAuth2 的三个描述符已随 `system-oauth2` 功能包退役（第一百零九轮）。
    // 历史 `system_oauth2_*` 表仍然保留，但 `db.selects()` 不再有对应实体，
    // 所以本计数从 23 降回 20；保留计数断言是为了让实体清单的增删都必须
    // 解释清楚：新增一条审计实体就要重数真库列，删除一条也要说明退役范围。
    expect(withAudit.length).toBe(20)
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

  test("租户只有这十张表有，反推不会多给", () => {
    const tenanted = Object.entries(SYSTEM_ENTITY_TRAITS)
      .filter(([, traits]) => traits.some((t) => t.code === "tenant"))
      .map(([name]) => name)
    // `AuthSmsCode`（`system_sms_code`）是 SMS 域里**唯一**带
    // `tenant_id` 的表 —— 渠道 / 模板 / 日志三张的 PG DDL 都没有那一列，所以
    // 它们不挂 `TENANT`（挂了任何 `select()` 都会撞 `no such column`）。
    //
    // 后四张（`ApiAccessLog` / `ApiErrorLog` / `LoginLog` / `OperateLog`）的
    // `tenant_id` 是**迁移链末态**给的，不是建表语句：`V1004` 把 `tenant_id` 搬进
    // `system_log_record` 并从子表删掉，`V20260716_153000` 撤销继承时又
    // `ADD COLUMN IF NOT EXISTS tenant_id BIGINT` 加回每张子表。只看 `V1004` 之后
    // 的形状会把它们判成「无租户」，于是日志端点少一层隔离而**不会报错** ——
    // 这正是这条反向断言（「反推不会多给」）必须同时守住两个方向的原因。
    expect(tenanted.sort()).toEqual([
      "ApiAccessLog", "ApiErrorLog", "AuthSmsCode", "LoginLog", "Notice", "OperateLog",
      "SystemDept", "SystemRole", "SystemUser", "UserMessage",
    ])
    // OAuth2 的三个描述符已随功能包退役，历史表仍保留；原先的
    // `OAuth2AccessToken` / `OAuth2RefreshToken` 不再出现在这份清单里。
    // `system_notice_scope.tenant_id` 是 `BIGINT NOT NULL DEFAULT 0`，而 `TENANT`
    // 声明的是**可空** bigint —— 所以它挂不了这个 trait，`tenantId` 留在自有列里。
    // 写成「反推不会多给」的第二个方向：真库有这一列也不代表该反推出这个能力。
    expect(SYSTEM_ENTITY_TRAITS.NoticeScope?.map((t) => t.code)).not.toContain("tenant")
    expect(TENANT.columns.tenantId).toEqual({ type: "bigint", nullable: true })
  })

  test("操作人是 bigint 列而不是关联（本仓不声明 relations）", () => {
    expect(AUDIT_STAFF.columns.creator).toEqual({ type: "bigint", nullable: true })
    expect(Object.keys(AUDIT_STAFF.columns)).toEqual(["updater", "creator"])
  })
})

describe("descriptor 往返", () => {
  test("30 张表逐张：descriptor 是纯 JSON，往返后列集合逐字相等", () => {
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
