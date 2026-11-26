import { afterEach, describe, expect, test } from 'bun:test'
import { defineEntity } from '@zjarlin/entity-model/backend'
import { shapeOf } from '../backend/entity.ts'
import { useEntityShapes } from '../backend/registry.ts'
import { aliasOf, translateAliased, translateBare, type AliasMap } from '../backend/sql.ts'

/** 一份手工别名表（不依赖宿主注册，`shapeOf` 会回落到本包登记表 / snake_case 推导）。 */
function aliasesOf(entries: Readonly<Record<string, string>>): AliasMap {
  const map: AliasMap = new Map()
  for (const [alias, entity] of Object.entries(entries)) aliasOf(map, alias, entity)
  return map
}

describe('translateAliased：alias.prop → alias.column', () => {
  test('已知别名的驼峰属性翻成蛇形列名', () => {
    const map = aliasesOf({ c: 'IotComponentInstance' })
    expect(translateAliased('CAST(c.catalogId AS TEXT)', map)).toBe('CAST(c.catalog_id AS TEXT)')
  })

  test('属性名与列名同形时结果不变', () => {
    const map = aliasesOf({ n: 'IotNode' })
    expect(translateAliased('n.id = :id', map)).toBe('n.id = :id')
  })

  test('未登记的别名原样保留（调用方已经写成列名）', () => {
    const map = aliasesOf({ n: 'IotNode' })
    expect(translateAliased('m.device_id = n.id', map)).toBe('m.device_id = n.id')
  })

  test('字符串字面量里的内容一个字都不动', () => {
    const map = aliasesOf({ c: 'IotComponentInstance', r: 'BaseNodeRelation' })
    expect(translateAliased("r.relation = 'COMPONENT_CONNECTION' AND c.componentKey = 'x'", map))
      .toBe("r.relation = 'COMPONENT_CONNECTION' AND c.component_key = 'x'")
  })

  test('::type 里的标识符不动', () => {
    const map = aliasesOf({ t: 'IotAggregateTelemetry' })
    expect(translateAliased('t.value::numeric', map)).toBe('t.value::numeric')
  })

  test('列注释里的 alias.prop 不动', () => {
    const map = aliasesOf({ c: 'IotComponentInstance' })
    expect(translateAliased('c.id -- see c.componentKey\n', map)).toBe('c.id -- see c.componentKey\n')
  })

  test('数字字面量里的点不会被当成属性访问', () => {
    const map = aliasesOf({ c: 'IotComponentInstance' })
    expect(translateAliased('c.scale * 1.5', map)).toBe('c.scale * 1.5')
  })
})

describe('translateBare：update/delete 里的裸列名', () => {
  const disposers: (() => void)[] = []
  afterEach(() => {
    // 登记表是进程级单例：用例之间必须还原，否则「没登记」的用例会被上一条污染。
    while (disposers.length > 0) disposers.pop()?.()
  })

  const Shape = defineEntity('IotComponentCatalog', 'iot_component_catalog', [], {
    id: { type: 'bigint', primary: true },
    componentKey: { type: 'varchar' },
    updateTime: { type: 'varchar' },
  })

  test('驼峰属性名翻成列名', () => {
    disposers.push(useEntityShapes([Shape]))
    expect(translateBare('updateTime = :now', [shapeOf('IotComponentCatalog')]))
      .toBe('update_time = :now')
  })

  test('SQL 关键字与函数名不动', () => {
    disposers.push(useEntityShapes([Shape]))
    expect(translateBare("CAST(id AS TEXT) = :id AND componentKey = :key", [shapeOf('IotComponentCatalog')]))
      .toBe("CAST(id AS TEXT) = :id AND component_key = :key")
  })

  test('已经写成列名的不动', () => {
    disposers.push(useEntityShapes([Shape]))
    expect(translateBare('CAST(from_node_id AS TEXT) = :from', [shapeOf('IotComponentCatalog')]))
      .toBe('CAST(from_node_id AS TEXT) = :from')
  })

  test('没有登记的实体：整段原样返回（宁可漏翻，不改错）', () => {
    expect(translateBare('ownerId = :owner', [shapeOf('Unregistered')])).toBe('ownerId = :owner')
  })
})
