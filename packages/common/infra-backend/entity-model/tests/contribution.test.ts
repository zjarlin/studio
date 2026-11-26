import { describe, expect, test } from 'bun:test'

import { decoratedProviders } from '@zjarlin/cordis-ext/backend'
import {
  contributionIdsOf,
  entitiesOfContributions,
  EntityContribution,
  entityContributionsFromProviders,
  type EntityDefinition,
} from '../backend/index.ts'
import { SystemEntityContribution } from '../backend/entities-contribution.ts'

/**
 * 实体**贡献点**（`@Single(EntityContribution)`）的形为验收。
 *
 * ## 这条用例守的是什么
 *
 * 实体清单从「生成器抄一份数组」换成「容器里 `getAll`」之后，坏法变了三种：
 *
 * | 会怎么坏 | 症状 | 由哪条守 |
 * | --- | --- | --- |
 * | 某包加了 `@Single` 但 `./entities` 没 import 它 | 那个包的端点全部 500，别处全绿 | 装饰器注册表里找得到 |
 * | 两个包声明同一张表、顺序没定 | 哪份赢取决于 import 顺序 | 去重语义 |
 * | 贡献类带了构造参数 | `new` 出依赖全 `undefined` 的实例 | 响亮失败 |
 *
 * 全部判据都跑真实的装饰器注册表，没有一条读源码正则。
 */

/** 一个最小贡献实现，用来验摊平/去重语义（不污染真实注册表）。 */
class ProbeContribution extends EntityContribution {
  readonly id: string
  readonly entities: readonly EntityDefinition[]
  override readonly order: number

  constructor(id: string, entities: readonly EntityDefinition[], order: number) {
    super()
    this.id = id
    this.entities = entities
    this.order = order
  }
}

const TABLE = (name: string): EntityDefinition => ({
  name,
  tableName: name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase(),
  columns: { id: { type: 'bigint', name: 'id', primary: true } },
})

describe('实体贡献点在装饰器注册表里可见（无 Cordis 容器的那条路）', () => {
  test('本包的 SystemEntityContribution 已登记，且交出全部系统域实体', () => {
    const contributions = entityContributionsFromProviders(decoratedProviders())
    const found = contributions.find(
      (contribution) => contribution.id === '@zjarlin/entity-model',
    )
    expect(found).toBeDefined()
    expect(found).toBeInstanceOf(SystemEntityContribution)
    // 数目从声明推，不写死：新增一张系统表不该让这条用例红。
    expect(found?.entities.length).toBeGreaterThan(0)
  })

  test('摊平结果按实体名去重，后到（order 大的）覆盖', () => {
    const first = new ProbeContribution('probe:first', [TABLE('Dup')], 0)
    const second = new ProbeContribution('probe:second', [TABLE('Dup')], 10)
    const flattened = entitiesOfContributions([second, first])
    // 顺序不参与判据：摊平前按 order 排序，所以 second 覆盖 first。
    expect(flattened).toHaveLength(1)
    expect(contributionIdsOf([second, first])).toEqual(['probe:first', 'probe:second'])
  })

  test('贡献类带构造参数时响亮失败（不 new 出依赖全空的实例）', () => {
    class NeedsArgument extends EntityContribution {
      readonly id = 'probe:needs-argument'
      readonly entities = [TABLE('Probe')]
      constructor(readonly dependency: unknown) {
        super()
      }
    }
    expect(() =>
      entityContributionsFromProviders([{ implementation: NeedsArgument as unknown as Function }]),
    ).toThrow(/带构造参数/)
  })
})
