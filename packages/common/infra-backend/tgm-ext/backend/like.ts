/**
 * `like` / `ilike` 的**方言归一**。
 *
 * ## 一、为什么这一层必须存在（跨方言分叉）
 *
 * 上游 `@ts-grm/sql@0.0.13` 的 `renderLikePred`（`dist/index.mjs:5168`）发出的语句是
 *
 * ```sql
 * lower(x) like lower($1)
 * ```
 *
 * —— **没有 `escape` 子句**。而两种方言对「没写 `escape` 时反斜杠是什么」的答案相反：
 *
 * | 方言 | 默认转义符 | 依据 |
 * | --- | --- | --- |
 * | PostgreSQL | `\` | `LIKE` 的**默认** `escape` 字符就是反斜杠 |
 * | SQLite / sql.js | **无** | 只有显式写了 `ESCAPE` 才认转义符 |
 *
 * 本仓既有读侧（`system-api` 的 `likeClause`）一直显式写 `ESCAPE '\'`，所以「反斜杠是
 * 转义符」是本仓的既有语义。换成 ORM 的 `ilike` 之后这条丢了，实测（`okm252`，
 * 10 行夹具、`probe6.ts` 加 `escape` 之前的 `ilike` 分支）：
 *
 * ```
 * 输入   sql.js                          PostgreSQL
 * \      a\\b, x\\%y                 100%
 * \%     a\\b, x\\%y                 100%
 * ```
 *
 * 同一个参数在两种方言上给出不同结果。本文件补上 `escape '\'` 之后两侧一致
 * （`escape '\'` 对 PostgreSQL 是**显式写出它本来就有的默认值**，对 sql.js 是**补上它
 * 缺的那一项**），所以这一层不改语义，只把两侧拉到同一份语义上。
 *
 * ## 二、但 `escape` 只解决一半：`$icontains` 的拼接启发式还会分叉
 *
 * 上游 `likePattern()`（`@ts-grm/core/dist/index.mjs:767`）在拼模式时做启发式：
 *
 * ```js
 * if (!value.startsWith('%') && (mode === 'CONTAINS' || mode === 'ENDS_WITH')) value = `%${value}`
 * if (!value.endsWith('%')   && (mode === 'CONTAINS' || mode === 'STARTS_WITH')) value = `${value}%`
 * ```
 *
 * 「已经以 `%` 结尾就不补」判的是**原文**，不是转义后的意思。输入 `\%`（反斜杠 +
 * 百分号，语义是「字面百分号」）被判成「已经带通配符」，拼出 `%\%` —— 正是输入
 * `\`（单个反斜杠）拼出的那个模式。两个不同输入撞成同一模式，于是**与老实现
 * `'%' + text + '%'` 分叉**。
 *
 * 实测（`probe14.ts`，两种方言各一遍，10 组输入 × 3 条路径：
 * 上游 `$icontains` / 显式 `EXACT` / 裸 SQL 老口径）：
 *
 * ```
 * 输入      $icontains（CONTAINS）          EXACT + 自己拼 %         裸 SQL（老口径）
 * \        %, 100%, y%                     %, 100%, y%              %, 100%, y%
 * \%       %, 100%, y%        <<< 分叉      %, 100%, x\%y, y%        %, 100%, x\%y, y%
 * e         se, test, user                 se, test, user           se, test, user
 * %         全部 10 行                      全部 10 行                全部 10 行
 * _         全部 10 行                      全部 10 行                全部 10 行
 * a_        a\\b, a_b                      a\\b, a_b                a\\b, a_b
 * 100%      100%                           100%                     100%
 * x\%      空                              空                       空
 * b         a\\b, a_b                      a\\b, a_b                a\\b, a_b
 * se        se, user                       se, user                 se, user
 * ```
 *
 * 十组里只有 `\%` 一格分叉，而它恰好是「反斜杠转义」这个语义的核心用法。所以
 * **凡是要表达「包含」，都走 {@link containsPattern} + `EXACT`**，让模式由我们拼
 * （与老实现逐字相同），上游的启发式不参与。`escape` 仍然必要 —— 模式里的反斜杠
 * 要有 `ESCAPE` 才被当转义符。
 *
 * ## 三、修法：给驱动实例的 renderer 包一层
 *
 * 不给上游打补丁、也不在每个调用点写原生片段，而是在**驱动实例的 renderer**
 * （`driver.nodeRender`）上包一层：`like` / `ilike` 的渲染末尾追加 `escape '\'`。
 *
 * - 两种方言行为一致，且与裸 SQL 显式 `ESCAPE '\'` 逐行相同（`tests/like.test.ts`）；
 * - 所有 `$icontains` / `$istartsWith` / `$iendsWith` / `.ilike()` 自动获益，
 *   业务代码不必知道这件事；
 * - 上游修好之后（`renderLikePred` 自带 `escape`）删掉这个文件即可，调用方一行不改。
 *
 * ## 为什么包在 `nodeRender` 上而不是改 `LikePred`
 *
 * `renderLikePred` 是 `spi.NodeRender` 的方法，渲染器挂在**驱动**上（`driver.nodeRender`），
 * 而驱动由本包在 `connect()` 里自己构造 —— 这是本包的地盘，不碰上游模块。
 * 改 `LikePred.accept` 则要动 AST 节点，那才是上游的内部。
 */

/**
 * 一个 `like` 谓词在渲染时能被观察到的三项。
 *
 * 只声明本层真正读的成员：`insensitive` 决定 `lower(...) like`、`neg` 决定 `not like`、
 * `pattern` 用来认「原实现已经把模式渲染完了」。
 */
interface LikePredLike {
  readonly insensitive: boolean
  readonly neg: boolean
  readonly pattern: unknown
}

/**
 * 渲染上下文里本层用到的方法。
 *
 * 写成结构化类型而不是 import 上游的 `NodeRenderContext`：那个类型只在
 * `@ts-grm/sql` 的 `.d.mts` 里（不是包根导出），而本包刻意不把上游内部类型
 * 带进公开面 —— 上游改这个内部类型时，本层应当**编译期报错**，而不是静默失效。
 */
interface RenderContextLike {
  text(value: string): void
  render(node: unknown): void
  withPrecedence(precedence: number): Disposable
}

/** 能打补丁的渲染器：只需要这一个方法。 */
interface NodeRenderLike {
  renderLikePred?: (pred: LikePredLike, ctx: RenderContextLike) => void
}

/**
 * 本仓统一使用的 `LIKE` 转义符。
 *
 * 与 `system-api` 的 `likeClause` 逐字相同（那里写的是 `ESCAPE '\'`）。
 * 两处必须同源，否则「迁完一个模块」就等于把语义改了一次。
 */
export const LIKE_ESCAPE_CHARACTER = '\\'

/** 打过补丁的标记。用 `Symbol.for` 而不是模块级 `WeakSet`：驱动实例可能跨包传递。 */
const PATCHED: unique symbol = Symbol.for('zjarlin.tgm-ext.like-escape-patched')

/**
 * 让一个驱动的 renderer 在每条 `like` / `ilike` 后补上 `escape '\'`。
 *
 * 幂等：同一个渲染器上重复调用只包一次（`Symbol` 标记挂在实例上）。
 * 返回是否**本次**真的包了一层（诊断 / 用例断言用）。
 *
 * 为什么不是「替换」而是「包一层」：原实现处理了 `insensitive` 的 `lower(...)`、
 * `neg` 的 `not like` 与优先级（`withPrecedence(30)`）三件事，复制一份就等于
 * 在上游改这三处时悄悄分叉。「原实现渲染完，再补一句」只在末尾加词，
 * 不碰它前面的任何决定。
 */
export function escapeLikePredicates(render: object): boolean {
  /**
   * 入参是 `object` 而不是 `NodeRenderLike`，**不是**偷懒：上游 `NodeRender` 的
   * `renderLikePred(pred: LikePred, ctx: NodeRenderContext)` 参数是具体类，
   * 而本层只想用其中三项。把形参写成收窄结构时，函数参数是**逆变**的 ——
   * 传 `NodeRender` 会报
   *
   * ```
   * error TS2345: Type 'LikePredLike' is missing the following properties
   *   from type 'LikePred': expr, negative, accept, __type, and 20 more.
   * ```
   *
   * 收 `object` 再在内部断言，等价但不必让本层依赖上游那 24 个内部成员。
   */
  const target = render as unknown as NodeRenderLike
  const original = target.renderLikePred
  if (original === undefined) {
    throw new Error(
      'tgm-ext: 驱动渲染器没有 renderLikePred，无法统一 LIKE 的转义符。'
      + '上游可能改了 NodeRender 的形状 —— 这个包装必须跟着改，不能静默跳过'
      + '（跳过之后 PostgreSQL 与 sql.js 对反斜杠给出不同结果）。',
    )
  }
  const marked = target as NodeRenderLike & { [PATCHED]?: true }
  if (marked[PATCHED] === true) {
    return false
  }
  marked[PATCHED] = true
  target.renderLikePred = (pred, ctx) => {
    /**
     * 在**模式渲染完**之后插一句 `escape`。
     *
     * 判据是与 `pred.pattern` 的**引用相等**，不是「第几次调用 `render`」：
     * 原实现渲染 `expr` 时也会调 `render`（列引用），只有 `pattern` 那一次之后
     * 才是模式的末尾。用计数会让 `expr` 的形状一变（比如将来加了 `cast`）就插错位置。
     */
    let escaped = false
    const wrapped: RenderContextLike = {
      text: (value) => ctx.text(value),
      withPrecedence: (precedence) => ctx.withPrecedence(precedence),
      render: (node) => {
        ctx.render(node)
        if (!escaped && node === pred.pattern) {
          ctx.text(` escape '${LIKE_ESCAPE_CHARACTER}'`)
          escaped = true
        }
      },
    }
    original(pred, wrapped)
  }
  return true
}

/**
 * 「任意位置包含」的**唯一正确写法**：模式自己构造，用 `EXACT` 模式。
 *
 * ## 为什么不能用 `$icontains` / `.ilike(text)`（默认 `CONTAINS`）
 *
 * 上游 `likePattern()`（`@ts-grm/core/dist/index.mjs:767`）会做一次启发式：
 *
 * ```js
 * if (!value.startsWith('%') && (mode === 'CONTAINS' || mode === 'ENDS_WITH')) value = `%${value}`
 * if (!value.endsWith('%')   && (mode === 'CONTAINS' || mode === 'STARTS_WITH')) value = `${value}%`
 * ```
 *
 * 那个「已经以 `%` 结尾就不补」的判据是**看原文**，不是看转义之后的意思。于是
 * 输入 `\%`（反斜杠 + 百分号，语义是「字面百分号」）被判成「已经带通配符了」，
 * 拼出 `%\%` —— 正是输入 `\`（单个反斜杠）本该拼出的模式。两个不同输入撞成同一个
 * 模式，**与老实现 `'%' + text + '%'` 分叉**。
 *
 * 实测（`probe14.ts`，两种方言各一遍，10 组输入 × 3 条路径对拍：
 * 上游 `$icontains` / 显式 `EXACT` / 裸 SQL 老口径）：
 *
 * ```
 * 输入      $icontains（CONTAINS）            EXACT + 自己拼 %              裸 SQL（老口径）
 * \        %, 100%, y%                       %, 100%, y%                   %, 100%, y%
 * \%       %, 100%, y%          <<< 分叉      %, 100%, x\%y, y%             %, 100%, x\%y, y%
 * 其余 8 组三种路径逐条相同
 * ```
 *
 * 只有 `\%` 一格分叉，而它恰好是「反斜杠转义」这个语义的核心用法。
 *
 * ## 所以本仓的约定
 *
 * 任何「包含」条件都写 `containsPattern(text)` + `EXACT`，不写 `$icontains`：
 *
 * ```ts
 * q.where(t.code.ilike(containsPattern(text), 'EXACT'))
 * ```
 *
 * 这样模式是**我们**拼的（`%` + 原文 + `%`，与老实现逐字相同），上游的启发式不参与。
 * `escapeLikePredicates` 仍然必要：模式里的反斜杠要有 `ESCAPE` 才被当转义符。
 */
export function containsPattern(text: string): string {
  return `%${text}%`
}

/**
 * 一个**可观察**的 `like` 语义清单，给用例与文档引用。
 *
 * 写在这里而不是散在注释里：这是本仓对旧协议 `ilike(value, ANYWHERE)` 的承诺
 * （`system-api/legacy-conditions.ts` 的 `likeClause` 注释），全部在两种方言上实测过。
 * `tests/like.test.ts` 逐条守着它。
 *
 * ## `%` / `_` 不转义是**旧行为**，不是缺陷
 *
 * 老实现（Kotlin `ilike(value, LikeMode.ANYWHERE)`）只做「两侧加 `%`」，不转义输入里的
 * 通配符：182 实测 `?name=%` 回全部 12 行、`?name=部_` 回 9 行。转义它们等于换语义，
 * 所以这里保持。
 */
export const LIKE_SEMANTICS: readonly { readonly input: string; readonly meaning: string }[] = [
  { input: '%', meaning: '通配符：命中任意串（不转义，旧行为）' },
  { input: '_', meaning: '通配符：命中任意单字符（不转义，旧行为）' },
  { input: '\\', meaning: '字面反斜杠（转义符本身，配 ESCAPE 才有意义）' },
  { input: '\\%', meaning: '字面百分号（反斜杠转义 `%`，只能用 `containsPattern` + `EXACT` 表达）' },
]
