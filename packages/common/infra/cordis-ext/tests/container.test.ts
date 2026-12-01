import { describe, expect, test } from 'bun:test'
import { Contribution } from '../backend/contribution.ts'
import { createHostContainer } from '../backend/container.ts'

/**
 * 无 Cordis 宿主（截图夹具、独立预览、验收脚本）的那半套容器。
 *
 * 它服务的场景与 `InversifyBackend` 不同（没有 Fiber、没有插件），但**贡献点的语义必须
 * 一模一样**：追加不是替换、同 `id` 立刻抛错、解绑即摘除。两套语义一旦分叉，
 * 「夹具里通过、宿主里只出现一个按钮」这种故障就会重新出现，而夹具恰是最容易骗过
 * 自己的一层。
 */
abstract class ActionContribution extends Contribution {
  abstract readonly label: string
}

class NamedAction extends ActionContribution {
  constructor(
    readonly id: string,
    readonly label: string,
    override readonly order = 0
  ) {
    super()
  }
}

describe('createHostContainer', () => {
  test('contribute 追加而非替换：两条同 token 的贡献都在', () => {
    const di = createHostContainer()
    try {
      di.contribute(ActionContribution, new NamedAction('a', '甲'))
      di.contribute(ActionContribution, new NamedAction('b', '乙'))
      expect(di.container.getAll(ActionContribution).map((item) => item.id)).toEqual(['a', 'b'])
    } finally {
      di.dispose()
    }
  })

  test('contribute 与 bind 的差别就是「追加」与「替换」', () => {
    const di = createHostContainer()
    try {
      // 端口类的单值绑定：重复绑定顶掉前一个（与宿主 `bindInstance` 同一语义）。
      di.bindInstance(ActionContribution, new NamedAction('first', '一'))
      di.bindInstance(ActionContribution, new NamedAction('second', '二'))
      expect(di.container.getAll(ActionContribution).map((item) => item.id)).toEqual(['second'])
      // 贡献点：并排累积。
      di.contribute(ActionContribution, new NamedAction('third', '三'))
      expect(di.container.getAll(ActionContribution).map((item) => item.id)).toEqual(['second', 'third'])
    } finally {
      di.dispose()
    }
  })

  test('contribute 拒绝同 id，并只摘除自己那条', () => {
    const di = createHostContainer()
    try {
      const releaseA = di.contribute(ActionContribution, new NamedAction('a', '甲'))
      di.contribute(ActionContribution, new NamedAction('b', '乙'))
      expect(() => di.contribute(ActionContribution, new NamedAction('a', '重复'))).toThrow(/贡献重复注册/)

      releaseA()
      expect(di.container.getAll(ActionContribution).map((item) => item.id)).toEqual(['b'])
      // 摘除后再用同一个 id 贡献：容器里已经没有那条，不算重复。
      di.contribute(ActionContribution, new NamedAction('a', '甲'))
      expect(di.container.getAll(ActionContribution).map((item) => item.id)).toEqual(['b', 'a'])
    } finally {
      di.dispose()
    }
  })
})
