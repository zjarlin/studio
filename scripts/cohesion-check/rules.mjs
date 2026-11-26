// 三条规则的判定与阈值。
//
// 第一版把「目录里两份互不相干的文件」直接当问题报，结果 956 条 —— 全是误报：
// `backend/` 下的 `route.ts` 与 `controllers.ts` 都是入口，本就不该互相 import；
// `frontend/` 下的两个页面同理。误报的来源是判据选错了：**「互相不引用」不是缺陷，
// 「按后缀归类」才是**。所以规则按「可指认的错误形态」重写，每条都能说清
// 「哪一处错了、该往哪搬」，而不是给一个需要人再猜的数。

/**
 * 通用后缀目录名：这些名字描述的是**技术分层**，不是领域。
 *
 * 判据是「这个名字换到任何一个业务里都成立」：`utils/`、`hooks/`、`helpers/` 里放什么，
 * 取决于谁刚好需要，不取决于这个目录是什么。目录一旦用这类名字，它内部的成员就
 * 只能靠「碰巧都用了」聚在一起 —— 于是同一个功能的组件与它的操作句柄被拆到两棵树。
 *
 * 这张表就是「按领域拆」那条规矩的机械版本：名字在表里 + 内部 LCOM4 > 1 = 该拆。
 *
 * **`shared/` 不在表里**，第一版把它列进来时报了 119 条，全是误报：本仓的
 * `<feature>/shared` 是 AGENTS.md 规定的分层（契约、模型、DI token 都放这里），
 * 它内部本来就装着「端口契约 + 行形状 + 默认实现」几件彼此不 import 的东西 ——
 * 那是**契约的完整性**，不是混乱。同理 `core/`、`models/`、`types/` 这类
 * 有明确语义的分层名也不该进表：判据是「这个名字是否描述领域」，
 * 而 `shared/` 至少描述了「这一层的职责」，`hooks/` 什么都没描述。
 */
export const GENERIC_DIR_NAMES = new Set([
  'utils',
  'util',
  'helpers',
  'helper',
  'hooks',
  'hook',
  'composables',
  'misc'
])

export const DEFAULT_RULES = {
  /**
   * A. 通用后缀目录的门槛：成员 >= 2 且 LCOM4 分量 > 1。
   *
   * 这里比别处严（2 个成员就查），因为这些目录名本身已经是缺陷信号：
   * `hooks/` 里只有 `useForm` 与 `useCache` 两个文件，正好互不相干 —— 那 2 个就够了。
   * 正常目录（按领域命名）不受这条约束，所以不会因为「两个文件没互相引用」误报。
   */
  splitMinMembers: 2,
  /**
   * B. 「外来户」判据：一个文件 >= 2 条边指向同一个别的目录，且占比 >= 2/3。
   *
   * 为什么要求 2 条边而不是 1 条：一条 import 可能只是引用一个常量，
   * 两条以上同向才说明「它的协作对象整体在那边」。1/2 会在任何单依赖文件上误报。
   */
  outsiderMinEdges: 2,
  outsiderRatio: 2 / 3,
  /** B. 目标目录要隔多远才值得报：同层兄弟目录之间来回引用是正常的。 */
  outsiderMinDistance: 2,
  /** C. 「依赖指向更不稳定的包」的容差。 */
  instabilitySlack: 0.05,
  /** C. 只在两边都有实质耦合时才查，单边 1 条边的稳定性差没有意义。 */
  instabilityMinCoupling: 2
}

/**
 * @param {any} graph
 * @param {typeof DEFAULT_RULES} rules
 * @param {{ directoryCohesion: Function, structuralDistance: Function }} fns
 */
export function applyRules(graph, rules, fns) {
  return [...ruleGenericDirectory(graph, rules, fns), ...ruleOutsiderFile(graph, rules, fns)]
}

/** 报错里只显示路径的最后两段：完整绝对路径会占满终端且没有人读。 */
const shortPath = (path) => path.split('/').slice(-2).join('/')

/** A. 通用后缀目录里装着多件事。 */
function ruleGenericDirectory(graph, rules, fns) {
  const problems = []
  const dirs = new Map()
  for (const [id, node] of graph.nodes) {
    if (!dirs.has(node.dir)) dirs.set(node.dir, [])
    dirs.get(node.dir).push(id)
  }
  for (const [dir, members] of dirs) {
    const name = dir.split('/').pop()
    if (!GENERIC_DIR_NAMES.has(name)) continue
    if (members.length < rules.splitMinMembers) continue
    const groups = fns.directoryCohesion(graph, dir)
    if (groups.length <= 1) continue
    problems.push({
      rule: 'generic-directory',
      file: dir,
      message:
        `\`${name}/\` 是按后缀分的目录（名字换到任何业务都成立），且内部被切成 ` +
        `${groups.length} 件互不相干的事。把每个文件按「引用 / 被引用」连边，连通分量数就是 ` +
        `这个目录里实际装着几件事 —— 每件事应当各自跟着它服务的领域走。`,
      details: groups.map(
        (group, index) =>
          `分量 ${index + 1}：${group.map((id) => id.split('/').pop()).join(', ')}` +
          ' → 找它被谁引用得最多，搬到那个领域'
      )
    })
  }
  return problems
}

/**
 * B. 外来户：一个**落在通用后缀目录里**的文件，主要协作对象却在别处。
 *
 * 第一版对全仓每个文件都算，报了 94 条几乎全是误报 —— `backend/remote.ts` 引用
 * `shared/index.ts`、`frontend/views/**` 引用同包 `connection/`，这些都是 AGENTS.md
 * 规定的分层与页面结构，本来就该单向引用。判据要能从「正常分层」里挑出「放错了」：
 *
 *   1. 文件所在目录必须是**通用后缀名**（`hooks/`、`utils/`…）—— 这类目录没有
 *      自己的领域，成员只能靠「碰巧被用到」聚合，因此「协作对象全在别处」就是信号；
 *   2. 同目录里没有任何文件与它互相引用（否则它是这个目录的一份子）；
 *   3. 指向同一个目标目录的边 >= 2 条（一条可能只是引个常量），且占比 >= 2/3。
 *
 * 三条同时成立，才说明「它是被落下的那一个」。按领域命名的目录（`backend/`、
 * `connection/`、`views/…`）一律不查：那里的单向引用是结构，不是错位。
 */
function ruleOutsiderFile(graph, rules, fns) {
  const problems = []
  for (const [id, node] of graph.nodes) {
    const dirName = node.dir.split('/').pop()
    if (!GENERIC_DIR_NAMES.has(dirName)) continue

    const neighbors = [
      ...(graph.out.get(id) ?? []).map((e) => e.to),
      ...(graph.in.get(id) ?? []).map((e) => e.from)
    ]
    if (!neighbors.length) continue

    const byDir = new Map()
    let sameDir = 0
    for (const other of neighbors) {
      const target = graph.nodes.get(other)
      if (!target) continue
      if (target.dir === node.dir) {
        sameDir += 1
        continue
      }
      if (!byDir.has(target.dir)) byDir.set(target.dir, [])
      byDir.get(target.dir).push(other)
    }
    // 同目录里有人与它互相引用 = 它属于这里，哪怕协作对象在别处更多。
    if (sameDir > 0) continue

    let best = null
    for (const [dir, list] of byDir) if (!best || list.length > best.list.length) best = { dir, list }
    if (!best) continue
    if (best.list.length < rules.outsiderMinEdges) continue
    if (best.list.length / neighbors.length < rules.outsiderRatio) continue

    const distance = fns.structuralDistance(node.dir, best.dir)
    if (distance < rules.outsiderMinDistance) continue

    problems.push({
      rule: 'outsider-file',
      file: node.rel,
      message:
        `这个文件在通用后缀目录 \`${dirName}/\` 里，但 ${best.list.length}/${neighbors.length} 条引用` +
        `指向 ${shortPath(best.dir)}/（结构距离 ${distance} 层），同目录里没有谁与它互相引用。` +
        `它是被落下的那一个：搬到协作对象所在的目录，让「用它的」和「它的实现」同住。`,
      details: best.list.slice(0, 5).map((other) => `→ ${graph.nodes.get(other).rel}`)
    })
  }
  return problems
}
