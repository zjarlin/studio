import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  areaIdOf,
  buildAreaBreadcrumb,
  buildAreaTree,
  validateParentChange,
  type AreaNode,
} from '../backend/index.ts'

/**
 * 这三条与 Kotlin `AreaTreeTest` 是同一组断言，逐条对照：
 * 建树保留祖先链、叶子标记、面包屑根到节点、父级变更的四条文案。
 */
function node(id: number, parentId: number | null, name: string): AreaNode {
  return {
    id: String(id),
    name,
    type: 1,
    parentId: parentId === null ? null : String(parentId),
    leafFlag: true,
    children: [],
  }
}

const CATALOG: readonly AreaNode[] = [
  node(0, null, '全球'),
  node(1, 0, '中国'),
  node(11, 1, '北京市'),
  node(1101, 11, '东城区'),
  node(2, 0, '蒙古'),
]

describe('地区树', () => {
  test('建树保留层级并把叶子标出来', () => {
    const tree = buildAreaTree(CATALOG)
    // 只留一个根：`id = 0` 是真实节点（全球）时，`parent_id = 0` 是普通父级，
    // 不再按 Kotlin 的「0 = 无父级」再判一次根，否则每个国家都会重复出现在顶层。
    expect(tree.map((item) => item.id)).toEqual(['0'])
    expect(tree[0]?.children.map((item) => item.id)).toEqual(['1', '2'])
    expect(tree[0]?.leafFlag).toBe(false)
    expect(tree[0]?.children[0]?.children[0]?.children[0]?.id).toBe('1101')
    expect(tree[0]?.children[0]?.children[0]?.children[0]?.leafFlag).toBe(true)
  })

  test('keyword 命中时保留整条祖先链', () => {
    const filtered = buildAreaTree(CATALOG, '东城')
    expect(filtered.map((item) => item.id)).toEqual(['0'])
    const chain = filtered[0]?.children[0]?.children[0]?.children
    expect(chain?.map((item) => item.id)).toEqual(['1101'])
  })

  test('keyword 大小写不敏感，且不匹配任何节点时得到空树', () => {
    const mixed = [node(1, null, "Xi'an"), node(2, 1, 'Beitun')]
    expect(buildAreaTree(mixed, "xi'a").map((item) => item.id)).toEqual(['1'])
    expect(buildAreaTree(mixed, 'zzz')).toEqual([])
  })

  test('父节点不在集合里的节点当根，不静默丢行', () => {
    const orphan = [node(5, 999, '孤儿区')]
    expect(buildAreaTree(orphan).map((item) => item.id)).toEqual(['5'])
  })

  test('表里没有 0 号节点时，parentId=0 仍是「无父级」的老语义', () => {
    const withoutZero = [node(1, 0, '中国'), node(11, 1, '北京市')]
    const tree = buildAreaTree(withoutZero)
    expect(tree.map((item) => item.id)).toEqual(['1'])
    expect(tree[0]?.children.map((item) => item.id)).toEqual(['11'])
  })

  test('0 号节点在场时不重复列国家：顶层只有全球，国家都在它下面', () => {
    const tree = buildAreaTree(CATALOG)
    const flat: string[] = []
    const walk = (nodes: readonly AreaNode[]): void => {
      for (const item of nodes) {
        flat.push(item.id)
        walk(item.children)
      }
    }
    walk(tree)
    expect(flat).toEqual(['0', '1', '11', '1101', '2'])
    expect(new Set(flat).size).toBe(flat.length)
  })
})

describe('面包屑', () => {
  test('根到选中节点，文案用 " / " 连接', () => {
    const nodes = buildAreaBreadcrumb(CATALOG, 11)
    expect(nodes.map((item) => item.id)).toEqual(['0', '1', '11'])
    expect(nodes.map((item) => item.name).join(' / ')).toBe('全球 / 中国 / 北京市')
  })

  test('节点不存在得到空链而不是抛错', () => {
    expect(buildAreaBreadcrumb(CATALOG, 424242)).toEqual([])
  })

  test('父链成环时不死循环', () => {
    const cyclic = [node(1, 2, 'A'), node(2, 1, 'B')]
    expect(buildAreaBreadcrumb(cyclic, 1).map((item) => item.id)).toEqual(['2', '1'])
  })
})

describe('父级变更校验', () => {
  const message = (fn: () => void): string => {
    try {
      fn()
    } catch (error) {
      if (isPlatformError(error)) return error.message
      throw error
    }
    throw new Error('预期抛错但没有')
  }

  test('缺失节点、自指、子节点当父、以及合法改挂', () => {
    expect(message(() => validateParentChange(CATALOG, 999, 0))).toBe('树节点不存在: 999')
    expect(message(() => validateParentChange(CATALOG, 1, 1))).toBe('不能设置自己为父节点')
    expect(message(() => validateParentChange(CATALOG, 0, 1101))).toBe('不能设置自己的子节点为父节点')
    expect(message(() => validateParentChange(CATALOG, 11, 5))).toBe('树节点不存在: 5')
    expect(() => validateParentChange(CATALOG, 11, 0)).not.toThrow()
    expect(() => validateParentChange(CATALOG, 1101, 1)).not.toThrow()
  })
})

describe('请求编号校验', () => {
  const message = (fn: () => void): string => {
    try {
      fn()
    } catch (error) {
      if (isPlatformError(error)) return error.message
      throw error
    }
    throw new Error('预期抛错但没有')
  }

  test('缺失与非法分属两条文案', () => {
    expect(message(() => areaIdOf('', 'ip'))).toBe('请求参数 ip 不能为空')
    expect(message(() => areaIdOf(null, 'nodeId'))).toBe('请求参数 nodeId 不能为空')
    expect(message(() => areaIdOf('abc', 'ip'))).toBe('请求参数 ip 格式错误')
    expect(message(() => areaIdOf('1.5', 'nodeId'))).toBe('请求参数 nodeId 格式错误')
  })

  test('32 位边界：越界是格式错误，不是 500', () => {
    expect(areaIdOf('2147483647', 'nodeId')).toBe(2147483647)
    expect(areaIdOf('-2147483648', 'nodeId')).toBe(-2147483648)
    expect(message(() => areaIdOf('2147483648', 'nodeId'))).toBe('请求参数 nodeId 格式错误')
    expect(message(() => areaIdOf('9223372036854775807', 'nodeId'))).toBe('请求参数 nodeId 格式错误')
  })

  test('前后空白按未规范化处理，不静默接受', () => {
    expect(areaIdOf(' 1101 ', 'nodeId')).toBe(1101)
  })
})
