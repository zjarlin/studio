/**
 * 契约表单投影 —— **真 SQLite 迁移链**上跑一遍（系统管理域 10 张 + notifyTemplate + 3 张 IoT）。
 *
 * `system-form-contracts.test.ts` 读的是迁移文件本身（不连库），守的是「仓库里的
 * 字面量写对了」。这一份补另一半：迁移真的执行之后，`lowcode_runtime_contract` 里的
 * 那一行能被 `formOptionOf()` 投影成非空表单 —— 中间任何一环（镜像、转写、键序）
 * 断了都会在这里红。
 *
 * 期望值是**排序后**的字段表：契约里的 `orderNo` 升序，`0` 排最后。所以这里写的是
 * 用户看到的上到下顺序，而不是 `properties` 的声明顺序。
 */
import { describe, expect, test } from 'bun:test'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { adaptSqlJsDatabase, migrateSqlite } from '@zjarlin/flyway-ts/backend'
import type { MigrationBundle } from '@zjarlin/flyway-ts/backend/types'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import { formOptionOf } from '../backend/index.ts'

const TARGETS = [
  'post','systemRole','systemDept','systemMenu','systemUser','tenant','tenantPackage',
  'smsChannel','smsTemplate','notice','notifyTemplate',
  'iotDeviceCategory','iotProductCategory','iotAlertConfig',
] as const

function toProp(raw: Record<string, unknown>) {
  return {
    name: raw.name as string, type: raw.type as string, format: (raw.format ?? null) as string | null,
    required: raw.required === true, identifier: raw.identifier === true,
    createWritable: raw.createWritable !== false, updateWritable: raw.updateWritable !== false,
    dictionaryCode: (raw.dictionaryCode ?? null) as string | null,
    referenceTarget: null, referenceProperty: null, arrayItemType: (raw.arrayItemType ?? null) as string | null,
    label: (raw.label ?? null) as string | null, orderNo: (raw.orderNo as number) ?? 0,
    formVisible: raw.formVisible === true, formControl: (raw.formControl ?? null) as string | null,
    maxLength: (raw.maxLength ?? null) as number | null, enumValues: (raw.enumValues ?? []) as readonly string[],
  }
}

describe('契约表单投影（真 SQLite 迁移链，系统域 + IoT + 站内信模板）', () => {
  test('每张表都能投影出非空表单，且字段/标签/必填符合预期', async () => {
    const raw = createMemoryDatabase()
    await migrateSqlite(adaptSqlJsDatabase(raw) as never, MIGRATION_BUNDLES.sqlite as MigrationBundle)
    const exec = (sql: string) => (raw as unknown as { exec(s: string): { values: unknown[][] }[] }).exec(sql)
    const expectFields: Record<typeof TARGETS[number], string[]> = {
      post: ['code','name','sort','status','remark'],
      systemRole: ['name','code','sort','status','remark'],
      systemDept: ['parentId','name','sort','personInChargeId','phone','email','status'],
      systemMenu: ['parentId','name','type','path','component','componentName','permission','sort','visible','icon','keepAlive'],
      systemUser: ['nickname','deptIds','mobile','email','username','password','sex','postIds','remark'],
      tenant: ['name','tenantPackageId','contactName','contactMobile','accountCount','expireTime','websites','status'],
      tenantPackage: ['name','menuIds','status','remark'],
      smsChannel: ['signature','code','status','remark','apiKey','apiSecret','callbackUrl'],
      smsTemplate: ['channelId','type','code','name','content','status','apiTemplateId','remark'],
      notice: ['title','messageType','level','publishStatus','publisherDept','publishedTime','content','roleIds'],
      notifyTemplate: ['code','name','content','status','remark'],
      iotDeviceCategory: ['name','namespace'],
      iotProductCategory: ['name','namespace','sort'],
      iotAlertConfig: ['name','level','status','sceneRuleIds','pushRecipientIds','receiveTypes','smsTemplateCode','mailTemplateCode','notifyTemplateCode','description'],
    }
    for (const code of TARGETS) {
      const rows = exec(`select route_config from lowcode_runtime_contract where contract_key = 'MODEL:${code}'`)
      const value = rows[0]?.values?.[0]?.[0]
      const route = typeof value === 'string' ? JSON.parse(value) : value
      const option = formOptionOf({
        modelCode: code, displayName: route.displayName ?? code,
        properties: (route.properties as Record<string, unknown>[]).map(toProp),
      })
      const props = option.option.column.map((c) => c.prop)
      expect({ code, props }).toEqual({ code, props: expectFields[code] })
      expect(option.option.column.every((c) => typeof c.label === 'string' && c.label.length > 0)).toBe(true)
      // 查询条件也要有 label：列表页的筛选行按它渲染，缺一条就是「查询条件变回参数名」。
      // 空数组（分类表没有 queryFields）按 `every` 语义视为通过。
      const queryFields = (route.queryFields ?? []) as Record<string, unknown>[]
      expect({
        code,
        labelled: queryFields.every((f) => typeof f.label === 'string' && String(f.label).trim() !== ''),
      }).toEqual({ code, labelled: true })
    }
  }, 120_000)
})
