// 「逻辑距离」的三种可计算定义。
//
// 用户在评审里说的「这两个文件离得太远」，在图上其实是三种不同的东西，混在一起谈才会
// 变成风格争论。这里把三种都算出来，各自有明确的判据与阈值：
//
//   1. **结构距离**（目录/包）：`structuralDistance(a, b)` —— 两个文件在目录树上要爬几步。
//      快，但只说明「位置」，不说明「关系」。同一目录里的两个文件可以毫不相干，
//      跨包的两个文件也可能本来就是一对（端口契约与它的实现）。
//
//   2. **耦合距离**（图）：`graphDistance(a, b)` —— 两者在有向图上的最短跳数，
//      以及共同邻居数。这是「逻辑距离」最有用的形态：跳数小说明它们在同一条链路上。
//
//   3. **内聚度**（LCOM4 / 连通分量）：`lcom4(cluster)` —— Henderson-Sellers 的
//      Lack of Cohesion of Methods 的图版本：把方法按「共享字段/互相调用」连边，
//      统计连通分量数。分量数 > 1 就是「一个类/一个目录里装着两件不相干的事」，
//      也就是用户说的「逻辑不内聚」。
//
// 三者都不需要跑构建，用 AST + import 图即可，因而能进 CI 当门禁。

/**
 * 结构距离：两个 posix 路径的公共前缀之外还要走几步。
 *
 * `a/b/c.ts` 与 `a/b/d.ts` → 2（都只需退回目录各一步）；同目录 = 0（同一目录）。
 * 这是「位置距离」，用它只是为了能对「为什么把文件放这里」给出一个数字，
 * 而不是当判据 —— 真正的判据是下面的耦合距离与 LCOM4。
 */
export function structuralDistance(a, b) {
  if (a === b) return 0
  const pa = a.split('/')
  const pb = b.split('/')
  let i = 0
  while (i < pa.length && i < pb.length && pa[i] === pb[i]) i += 1
  return pa.length - i + (pb.length - i)
}

/**
 * 有向最短跳数（BFS）。两个方向都试一遍，取小的那个，
 * 因为「A import B」与「B import A」在评审里都是「它们是一伙的」。
 */
export function graphDistance(graph, from, to, direction = 'both') {
  if (from === to) return 0
  const step = (start, target, next) => {
    const queue = [[start, 0]]
    const seen = new Set([start])
    while (queue.length) {
      const [current, depth] = queue.shift()
      if (current === target) return depth
      for (const edge of next(current)) {
        const nextId = edge.to === current ? edge.from : edge.to
        if (seen.has(nextId)) continue
        seen.add(nextId)
        queue.push([nextId, depth + 1])
      }
    }
    return Infinity
  }
  if (direction === 'out') return step(from, to, (id) => graph.out.get(id) ?? [])
  if (direction === 'in') return step(from, to, (id) => graph.in.get(id) ?? [])
  const forward = step(from, to, (id) => graph.out.get(id) ?? [])
  const backward = step(from, to, (id) => graph.in.get(id) ?? [])
  return Math.min(forward, backward)
}

/**
 * LCOM4：把一组「成员」按共用关系分成几个连通分量。
 *
 * 输入是一组 `{ id, uses: string[] }`（方法用了哪些字段/调了哪些方法）。
 * 两个成员只要共享任何一个 `uses` 就合并。分量数就是 LCOM4：
 * 1 = 内聚；2 = 这个单元里其实有两件事（该拆）；>=3 基本可以确定是「垃圾桶目录」。
 *
 * 为什么用 LCOM4 而不是 LCOM1/LCOM2：后两者只报一个「越大越差」的数，
 * 没有可操作的目标（拆成几份？拆哪一份？）。LCOM4 直接给出连通分量，能指着说
 * 「{A, B} 是一件事，{C} 是另一件」。
 */
export function lcom4(members) {
  const parent = new Map(members.map((m) => [m.id, m.id]))
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)))
      x = parent.get(x)
    }
    return x
  }
  const union = (a, b) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }

  // 直接并：`member` 与它引用的每个成员同属一个分量。
  //
  // 这里曾经绕了一层「use → 第一个用它的人」的 owner 表，本意是让共用同一个字段的两个
  // 方法合并，但那层间接只在 `uses` 指向**非成员**键时才有意义（成员集之外的字段名），
  // 而在成员互引的情形下它会漏并 —— `a uses b` 只记了 `owner[b] = a`，`b uses a` 又只记
  // `owner[a] = b`，两边都没触发 union，于是「互相引用的两个文件」被算成 2 个分量。
  // 成员之间的边是直接的，直接并就是对的。
  for (const member of members) {
    for (const use of member.uses ?? []) {
      if (!parent.has(use)) continue
      union(member.id, use)
    }
  }

  const groups = new Map()
  for (const member of members) {
    const root = find(member.id)
    if (!groups.has(root)) groups.set(root, [])
    groups.get(root).push(member.id)
  }
  return [...groups.values()].sort((a, b) => b.length - a.length)
}

/**
 * 模块级 LCOM4：把一个目录（或包）里的**文件**当成员，
 * 「共用关系」= 它们共同依赖同一个模块，或者一个依赖另一个。
 *
 * 这是目录层面的内聚：`components/form/` 下的 `Form.vue` / `useForm.ts` / `types.ts`
 * 相互引用，分量数 = 1（内聚）；而 `hooks/` 目录里 `useForm.ts` 与 `useCache.ts`
 * 互不引用、也不共同依赖 —— 分量数 = 2，正是当初该拆的信号。
 */
export function directoryCohesion(graph, dir) {
  const members = []
  for (const [id, node] of graph.nodes) {
    if (node.dir !== dir) continue
    const uses = []
    for (const edge of graph.out.get(id) ?? []) {
      const target = graph.nodes.get(edge.to)
      if (target && target.dir === dir) uses.push(edge.to)
    }
    members.push({ id, uses })
  }
  return lcom4(members)
}

/**
 * 目录的「成员互相引用率」：目录内边数 / (成员数 - 1)。
 *
 * LCOM4 给出的分组是定性的（几件事），这个数给出定量的「黏度」。
 * 单体目录（1 个文件）没有内部边，返回 null —— 它无从谈起内聚，
 * 用 0 会让「只有一个文件」看起来比「两个互不相干的文件」更差，正好相反。
 */
export function internalCohesion(graph, dir) {
  const members = []
  for (const [id, node] of graph.nodes) if (node.dir === dir) members.push(id)
  if (members.length < 2) return null
  const set = new Set(members)
  let inside = 0
  for (const id of members) {
    for (const edge of graph.out.get(id) ?? []) if (set.has(edge.to)) inside += 1
  }
  return inside / (members.length - 1)
}

/** 一个包被多少个**别的**包引用（扇入），以及它引用了多少个别的包（扇出）。 */
export function packageCoupling(graph) {
  const fanIn = new Map()
  const fanOut = new Map()
  const units = new Map()
  for (const node of graph.nodes.values()) units.set(node.unit, true)
  const unitOf = (id) => graph.nodes.get(id)?.unit

  for (const edge of graph.edges) {
    const from = unitOf(edge.from)
    const to = unitOf(edge.to)
    if (!from || !to || from === to) continue
    if (!fanOut.has(from)) fanOut.set(from, new Set())
    fanOut.get(from).add(to)
    if (!fanIn.has(to)) fanIn.set(to, new Set())
    fanIn.get(to).add(from)
  }
  const rows = []
  for (const unit of [...units.keys()].sort()) {
    rows.push({
      unit,
      fanIn: fanIn.get(unit)?.size ?? 0,
      fanOut: fanOut.get(unit)?.size ?? 0
    })
  }
  return rows
}

/**
 * 不稳定性 I = Ce / (Ca + Ce)（Martin 的 Stable Dependencies Principle）。
 *
 * I=0 表示「谁都不依赖它、它依赖一堆人」是不可能出现的（那是最不稳定）；
 * 这里的定义与原文一致：Ce 是扇出（我依赖别人），Ca 是扇入（别人依赖我）。
 * I 接近 0 = 稳定（很多人靠我，我不该轻易改）；接近 1 = 不稳定（我靠别人，随便改）。
 *
 * 判据：**依赖必须指向更稳定的方向**（I 递减）。否则就是「底层包反依赖上层包」，
 * 表现是改一个页面要动通用库 —— 环路与「上行边」的量化版本。
 */
export function instability(ca, ce) {
  if (ca + ce === 0) return null
  return ce / (ca + ce)
}
