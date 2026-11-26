/**
 * 构造器 → SQL 的逐字断言。
 *
 * 每条用例都抄自**真实调用点**（注释里给了出处），因为垫片的正确性判据就是
 * 「它替下来的那条链原本会生成什么」。凭空造形状测不出「join 在 select 之后才写」
 * 这类顺序问题。
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { defineEntity } from '@zjarlin/entity-model/backend'
import { LegacyDb } from '../backend/manager.ts'
import { repoOf } from '../backend/repo.ts'
import { useEntityShapes } from '../backend/registry.ts'
import { FakeDb } from './_fake.ts'

/** 三张 iot 表的**最小**声明：只留用例里出现过的列。 */
const IotComponentInstance = defineEntity('IotComponentInstance', 'iot_component_instance', [], {
  id: { type: 'bigint', primary: true },
  catalogId: { type: 'bigint' },
  componentKey: { type: 'varchar' },
  instanceKey: { type: 'varchar' },
  tenantId: { type: 'integer' },
  updateTime: { type: 'varchar' },
})

const BaseNodeRelation = defineEntity('BaseNodeRelation', 'base_node_relation', [], {
  id: { type: 'bigint', primary: true },
  fromNodeId: { type: 'bigint' },
  toNodeId: { type: 'bigint' },
  relation: { type: 'varchar' },
})

const IotInteractionBinding = defineEntity('IotInteractionBinding', 'iot_interaction_binding', [], {
  id: { type: 'bigint', primary: true },
  readAddress: { type: 'varchar' },
  offsetValue: { type: 'double precision' },
})

const disposers: (() => void)[] = []
function register(): void {
  disposers.push(useEntityShapes([IotComponentInstance, BaseNodeRelation, IotInteractionBinding]))
}

afterEach(() => {
  while (disposers.length > 0) disposers.pop()?.()
})

function dbOf(dialect: 'postgres' | 'sqlite' = 'postgres'): { fake: FakeDb; db: LegacyDb } {
  const fake = new FakeDb(dialect)
  return { fake, db: new LegacyDb(fake.ports) }
}

describe('读构造器', () => {
  test('select 在前、join 在后：join 的别名也要能翻译（assembly-view-service）', async () => {
    register()
    const { fake, db } = dbOf()
    await repoOf(db.manager(), 'BaseNodeRelation')
      .createQueryBuilder('r')
      .select([])
      // 这一行写的时候 `b` 还没 join —— 翻译必须推迟到 compile()。
      .addSelect('b.readAddress', 'read_address')
      .addSelect('b.offsetValue', 'offset_value')
      .innerJoin('IotInteractionBinding', 'b', 'b.id = r.fromNodeId')
      .where("r.relation = 'INTERACTION'")
      .andWhere('CAST(r.toNodeId AS TEXT) IN (:...ids)', { ids: ['1', '2'] })
      .getRawMany()

    expect(fake.last.text).toBe(
      'SELECT b.read_address AS read_address, b.offset_value AS offset_value'
      + ' FROM "base_node_relation" r'
      + ' INNER JOIN "iot_interaction_binding" b ON b.id = r.from_node_id'
      + " WHERE r.relation = 'INTERACTION' AND CAST(r.to_node_id AS TEXT) IN ($1, $2)",
    )
    expect(fake.last.params).toEqual(['1', '2'])
  })

  test('order / limit / offset 按 SQL 顺序拼在末尾（binding-page-service）', async () => {
    register()
    const { fake, db } = dbOf()
    await repoOf(db.manager(), 'IotComponentInstance')
      .createQueryBuilder('c')
      .select([])
      .addSelect('CAST(c.id AS TEXT)', 'id')
      .orderBy('c.id', 'DESC')
      .limit(10)
      .offset(20)
      .getRawMany()

    expect(fake.last.text).toBe(
      'SELECT CAST(c.id AS TEXT) AS id FROM "iot_component_instance" c ORDER BY c.id DESC LIMIT 10 OFFSET 20',
    )
  })

  test('getCount() 不带投影、order、limit（telemetry-query-service）', async () => {
    register()
    const { fake, db } = dbOf()
    fake.rows = [{ c: 7 }]
    const total = await repoOf(db.manager(), 'IotComponentInstance')
      .createQueryBuilder('c')
      .select([])
      .addSelect('CAST(c.id AS TEXT)', 'id')
      .where('c.tenantId = :tenantId', { tenantId: 3 })
      .orderBy('c.id', 'DESC')
      .limit(10)
      .offset(20)
      .getCount()

    expect(total).toBe(7)
    expect(fake.last.text).toBe(
      'SELECT COUNT(*) AS c FROM "iot_component_instance" c WHERE c.tenant_id = $1',
    )
    expect(fake.last.params).toEqual([3])
  })

  test('sql.js：占位符是 ?，参数按出现顺序（同一命名参数出现两次也各占一位）', async () => {
    register()
    const { fake, db } = dbOf('sqlite')
    await repoOf(db.manager(), 'IotComponentInstance')
      .createQueryBuilder('c')
      .select([])
      .addSelect('c.id', 'id')
      .where('c.tenantId = :tenantId OR c.catalogId = :tenantId', { tenantId: 3 })
      .getRawMany()

    expect(fake.last.text).toBe(
      'SELECT c.id AS id FROM "iot_component_instance" c WHERE c.tenant_id = ? OR c.catalog_id = ?',
    )
    expect(fake.last.params).toEqual([3, 3])
  })

  test('没有 select 时投影成字面量 1（语句仍要合法）', async () => {
    register()
    const { fake, db } = dbOf()
    await repoOf(db.manager(), 'IotComponentInstance').createQueryBuilder('c').getRawMany()
    expect(fake.last.text).toBe('SELECT 1 FROM "iot_component_instance" c')
  })
})

describe('写构造器', () => {
  test('update + set + where（assembly-write-service 的 archiveNode）', async () => {
    register()
    const { fake, db } = dbOf()
    fake.rowCount = 1
    const result = await repoOf(db.manager(), 'IotComponentInstance')
      .createQueryBuilder()
      .update()
      .set({ instanceKey: 'k2', updateTime: '2026-01-01 00:00:00' })
      .where('CAST(id AS TEXT) = :id', { id: '9' })
      .execute()

    expect(result.affected).toBe(1)
    expect(fake.last.text).toBe(
      'UPDATE "iot_component_instance" SET "instance_key" = $1, "update_time" = $2 WHERE CAST(id AS TEXT) = $3',
    )
    expect(fake.last.params).toEqual(['k2', '2026-01-01 00:00:00', '9'])
  })

  test('delete + 多个 andWhere，字面量与裸列名混用（asset-write 的删边）', async () => {
    register()
    const { fake, db } = dbOf()
    await repoOf(db.manager(), 'BaseNodeRelation')
      .createQueryBuilder()
      .delete()
      .where("relation = 'PRODUCT'")
      .andWhere('to_node_id IN (:...ids)', { ids: ['1', '2'] })
      .execute()

    expect(fake.last.text).toBe(
      'DELETE FROM "base_node_relation" WHERE relation = \'PRODUCT\' AND to_node_id IN ($1, $2)',
    )
  })

  test('set() 里的 undefined 是「这一列不动」，不是写 NULL', async () => {
    register()
    const { fake, db } = dbOf()
    await repoOf(db.manager(), 'IotComponentInstance')
      .createQueryBuilder()
      .update()
      .set({ instanceKey: undefined, tenantId: null })
      .where('id = :id', { id: '1' })
      .execute()

    expect(fake.last.text).toBe('UPDATE "iot_component_instance" SET "tenant_id" = $1 WHERE id = $2')
    expect(fake.last.params).toEqual([null, '1'])
  })

  test('set() 全是 undefined 时响亮失败（TypeORM 会生成 SET 让库报语法错）', async () => {
    register()
    const { db } = dbOf()
    const builder = repoOf(db.manager(), 'IotComponentInstance')
      .createQueryBuilder()
      .update()
      .set({ instanceKey: undefined })
      .where('id = :id', { id: '1' })
    await expect(builder.execute()).rejects.toThrow('没有任何 set() 字段')
  })
})

describe('repoOf 的增删改', () => {
  test('insert：属性名键翻成列名，参数按列序绑定', async () => {
    register()
    const { fake, db } = dbOf()
    await repoOf(db.manager(), 'IotComponentInstance').insert({
      id: '10',
      catalogId: '20',
      componentKey: 'pump',
    })

    expect(fake.last.text).toBe(
      'INSERT INTO "iot_component_instance" ("id", "catalog_id", "component_key") VALUES ($1, $2, $3)',
    )
    expect(fake.last.params).toEqual(['10', '20', 'pump'])
  })

  test('update(criteria, patch)：条件与 set 共用参数表但键名不冲突', async () => {
    register()
    const { fake, db } = dbOf()
    fake.rowCount = 1
    const affected = await repoOf(db.manager(), 'IotComponentInstance')
      .update({ id: '1' }, { componentKey: 'k', updateTime: 't' })

    expect(affected.affected).toBe(1)
    expect(fake.last.text).toBe(
      'UPDATE "iot_component_instance" SET "component_key" = $1, "update_time" = $2 WHERE "id" = $3',
    )
    expect(fake.last.params).toEqual(['k', 't', '1'])
  })

  test('delete({ id: In([...]) })：展开成 IN 参数', async () => {
    register()
    const { fake, db } = dbOf()
    fake.rowCount = 2
    const removed = await repoOf(db.manager(), 'IotComponentInstance').delete({
      id: { __tsGrmIn: true, values: ['1', '2'] },
    })

    expect(removed.affected).toBe(2)
    expect(fake.last.text).toBe('DELETE FROM "iot_component_instance" WHERE "id" IN ($1, $2)')
  })

  test('In([]) 响亮失败：删 0 行不该走这条路径', async () => {
    register()
    const { db } = dbOf()
    await expect(repoOf(db.manager(), 'IotComponentInstance').delete({
      id: { __tsGrmIn: true, values: [] },
    })).rejects.toThrow('空数组')
  })
})

describe('事务', () => {
  test('回调里的 manager 与池上的 manager 都指向同一条连接', async () => {
    register()
    const { fake, db } = dbOf()
    await db.transaction(async (session) => {
      await repoOf(session.manager(), 'IotComponentInstance')
        .createQueryBuilder('c')
        .select([])
        .addSelect('c.id', 'id')
        .getRawMany()
      await session.query('SELECT 1', [])
    })
    expect(fake.statements).toHaveLength(2)
    expect(fake.statements[1]?.text).toBe('SELECT 1')
  })
})
