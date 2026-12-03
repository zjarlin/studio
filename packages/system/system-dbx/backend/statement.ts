/**
 * 一条 SQL 的**静态**分析：它是什么、能不能读、要不要包一层去限行。
 *
 * ## 为什么这一层不认方言
 *
 * 方言差异只体现在**输入**上（`SELECT … INTO` 只在 PostgreSQL 上有、`pragma` 只在
 * SQLite 上有），判定规则本身是同一套词法。所以本文件只做词法；方言相关的两件事
 * 分别在 `./quoting.ts`（引号与 `pragma` 拼法）与 `./execute.ts`（只读怎么保证）里。
 *
 * ## 为什么不用「先丢进驱动试一下」
 *
 * 两条实测：**SQLite 的 `prepare()` 会静默丢掉第二条语句**
 * （`insert …; insert …` 只执行第一条并返回成功），而 PostgreSQL 直接报 `42601`。
 * 同一个输入两种结局，其中一种**成功但只做了一半**。所以多语句必须在进驱动之前
 * 就拒掉 —— 那是 {@link analyzeStatement} 的第 1 条判据。
 *
 * ## 判据只做「拒绝」与「包一层」，不做「理解 SQL」
 *
 * 不解析语法树、不认表名、不做权限级联：这个工作台的定位是「给已经有库访问权的人
 * 一个手写 SQL 的地方」，安全边界在**只读执行**（`./execute.ts`）与**权限点**上。
 * 这里只解决两件机械问题：
 *
 * | 问题 | 不解决会怎样 |
 * | --- | --- |
 * | 多语句 | SQLite 静默只跑第一条（见上） |
 * | 限行 | `select * from` 一张千万行的表会把后端与浏览器一起拖死；而 `limit` 必须加在**外层**（原语句自带 `limit` 时不能覆盖它） |
 *
 * ## 「会话级」单独一类：回滚收不回来的那些
 *
 * 只读靠**回滚**保证（见 `./execute.ts`），而回滚只对**事务性**的副作用有效。
 * 实测（sql.js 1.17）有整整一族语句是连接级的：`attach database`、赋值形式的
 * `pragma`（`foreign_keys` / `case_sensitive_like` / `query_only` …）。它们回滚之后
 * 仍然生效，而本工作台与整个应用共用一份 `GRM_DB` 连接 —— 于是「只读账号执行一条
 * pragma」的爆炸半径是**整站**。所以这一类单列成 `session` 并恒拒绝，不按权限放行
 * （权限说的是「你能不能改数据」，不是说「你能不能让所有人的连接变成只读」）。
 *
 * ## `text` 是**原文**，不是重建出来的
 *
 * 词法扫描会把字符串字面量与引用标识符的内容丢掉（只留一个占位标记），所以从标记
 * 序列 `join` 回去得到的语句已经**不能执行**（`select 'a b'` 会变成 `select`）。
 * 执行用的必须是用户原文，只做两件最小改动：去掉首尾空白、去掉结尾分号。
 * 结尾分号必须去掉 —— `select * from (select 1;) z` 在 PostgreSQL 上是 `42601`，
 * 而用户习惯性带分号。
 */

/** 一条语句的**种类**。只分五种，因为只读判定只关心这五种。 */
export type SqlStatementKind =
  /** `SELECT` / `WITH … SELECT` / `TABLE x` / `VALUES (…)` 开头，且没有写副作用。 */
  | 'read'
  /**
   * 读语句，**但带顶层 `SELECT … INTO`**（PostgreSQL 会建表）。
   *
   * 单列出来是因为它在两种方言上的结局不同：PostgreSQL 报
   * `42601 SELECT ... INTO is not allowed here`（包一层之后），SQLite **没有这个语法**。
   * 只读事务在 PG 上确实挡住了它，但挡住的方式是**语法错**而不是「只读被拒」，
   * 那句话对用户毫无意义。所以显式拒掉并给一句能看懂的话。
   */
  | 'read-into'
  /** `INSERT` / `UPDATE` / `DELETE` / `MERGE` / `TRUNCATE` / `COPY` / `CALL` / `DO` / `LOAD`。 */
  | 'write'
  /** `CREATE` / `ALTER` / `DROP` / `COMMENT` / `GRANT` / `REVOKE` / `VACUUM` 等。 */
  | 'ddl'
  /** `EXPLAIN` / `SHOW` / `SET` / 只读内省 `PRAGMA` / `DESCRIBE` 等**元语句**。 */
  | 'meta'
  /**
   * **会话级**语句：效果不随事务回滚，或会打乱驱动的事务状态机。
   *
   * 单列一类是因为它与「有没有权限」无关：`begin` / `commit` / `rollback` /
   * `savepoint` / `release` / `attach` / `detach` / `use`，以及**赋值形式的
   * `pragma`**（`pragma foreign_keys = on`、`pragma query_only = 1`…）。
   *
   * 实测（sql.js 1.17，回滚之后逐条读回）：
   *
   * | 语句 | 回滚后 |
   * | --- | --- |
   * | `pragma foreign_keys = on` | **仍是 1** |
   * | `pragma case_sensitive_like = on` | **仍然是大小写敏感** |
   * | `pragma temp_store = 2` / `recursive_triggers` / `ignore_check_constraints` / `read_uncommitted` | **全部仍是新值** |
   * | `pragma query_only = 1` | **仍是 1**（写全废，直到重启进程） |
   * | `attach database ':memory:' as aux` | **仍然挂在连接上** |
   * | `pragma synchronous = off` | 被拒（`Safety level may not be changed inside a transaction`） |
   *
   * `pragma table_info('t')` 这类**只读内省**形式是例外：它只返回行，两种方言都在
   * 事务里安全（白名单见 `READ_ONLY_PRAGMAS`）。
   *
   * PostgreSQL 的 `set` **不**进这一类：`set search_path = …` 在事务里是
   * 事务局部的，回滚后复原（实测）。
   */
  | 'session'
  /** 词法上认不出来（空语句、只有注释、或开头是个本表不认识的词）。 */
  | 'unknown'

/** 静态分析结论。 */
export interface SqlStatementAnalysis {
  readonly kind: SqlStatementKind
  /**
   * 要执行的原文：去首尾空白、去结尾分号。
   *
   * 注意**不是**词法重建的结果（见文件头最后一节）。
   */
  readonly text: string
  /** 第一个语句边界之后还有内容（含只有空白的第二条、或只有多余分号）。 */
  readonly multiple: boolean
  /**
   * 能不能用 `select * from (<text>) <alias> limit N` 包起来限行。
   *
   * `false` 的情形在实测里包了就一定失败：`explain` / `show` / `pragma` 这类元语句
   * 在 PostgreSQL 上是 `42601`、在 sql.js 是语法错。它们走「原样执行 + 截断」。
   */
  readonly wrappable: boolean
}

/**
 * 词法扫描：标记序列 + 每条语句边界。
 *
 * 剥注释与字面量是必须的：判据是「第一个词是什么」，而
 * `/* delete *​/ select 1` 与 `select '/* drop table *​/'` 都会让朴素的
 * `startsWith('delete')` 判错。剥成标记之后，判据只看标记，与用户怎么写注释无关。
 *
 * 引号里的内容整体算**一个值标记**，不参与关键字判定 —— 标识符叫 `"update"`
 * 时它不是关键字。
 */
interface Scan {
  /** 小写的词法标记；字符串/引用标识符/参数各是一个 `\u0000value` 占位。 */
  readonly lower: readonly string[]
  /** 顶层语句边界（`;`）在标记序列里的下标；没有就是末尾。 */
  readonly boundary: number
  /** 边界之后是否还有非空白、非分号的标记。 */
  readonly multiple: boolean
}

const VALUE = '\u0000value'

function scan(sql: string): Scan {
  const lower: string[] = []
  let index = 0
  const length = sql.length
  while (index < length) {
    const char = sql[index] as string
    if (char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '\f' || char === '\v') {
      index += 1
      continue
    }
    // 行注释：`-- …` 到行尾；`#` 是 MySQL 习惯，用户会粘进来。
    if ((char === '-' && sql[index + 1] === '-') || char === '#') {
      while (index < length && sql[index] !== '\n') index += 1
      continue
    }
    // 块注释：`/* … */`。SQLite 与 PostgreSQL 都不嵌套，这里也不嵌套。
    if (char === '/' && sql[index + 1] === '*') {
      index += 2
      while (index < length && !(sql[index] === '*' && sql[index + 1] === '/')) index += 1
      index += 2
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      index += 1
      while (index < length) {
        if (sql[index] === '\\' && index + 1 < length) {
          index += 2
          continue
        }
        if (sql[index] === char) {
          // 双写转义（`''` / `""`）算同一个字面量里的一格。
          if (sql[index + 1] === char) {
            index += 2
            continue
          }
          index += 1
          break
        }
        index += 1
      }
      lower.push(VALUE)
      continue
    }
    if (char === '[') {
      while (index < length && sql[index] !== ']') index += 1
      index += 1
      lower.push(VALUE)
      continue
    }
    // `$1` 参数占位符（PostgreSQL）：一个标记，不当关键字。
    if (char === '$' && /[0-9]/.test(sql[index + 1] ?? '')) {
      index += 1
      while (index < length && /[0-9]/.test(sql[index] as string)) index += 1
      lower.push(VALUE)
      continue
    }
    if (/[A-Za-z_]/.test(char)) {
      let end = index + 1
      while (end < length && /[A-Za-z0-9_$]/.test(sql[end] as string)) end += 1
      lower.push(sql.slice(index, end).toLowerCase())
      index = end
      continue
    }
    lower.push(char)
    index += 1
  }

  // 顶层 `;`：括号内的分号不是语句边界（`select (select 1; …)` 虽不合法，
  // 但 `create function … begin … ; … end` 这类在别的方言里成立 —— 按深度判最省事）。
  let depth = 0
  let boundary = lower.length
  for (let position = 0; position < lower.length; position += 1) {
    const token = lower[position]
    if (token === '(') depth += 1
    else if (token === ')') depth = Math.max(0, depth - 1)
    else if (token === ';' && depth === 0) {
      boundary = position
      break
    }
  }
  const multiple = lower.slice(boundary + 1).some((token) => token !== ';')
  return { lower, boundary, multiple }
}

/**
 * 关键字分组。**判据只有这三张表**，加词就在这里加一行。
 *
 * 散在分支里写 `first === 'x' || first === 'y'` 是这类代码最常见的坏法：加一个新
 * DDL 词要改三处，漏一处就是「这句 DDL 报出来的错误文案很怪」。
 */
const WRITE_KEYWORDS = new Set(['insert', 'update', 'delete', 'merge', 'truncate', 'copy', 'call', 'do', 'load'])
const DDL_KEYWORDS = new Set([
  'create', 'alter', 'drop', 'comment', 'grant', 'revoke', 'vacuum', 'analyze', 'reindex',
  'cluster', 'refresh', 'security', 'lock', 'discard', 'checkpoint', 'import',
])
/**
 * 元语句：不写数据，但返回的形状不是「行」（或干脆不返回结果集）。
 *
 * `pragma` 在这里只是**入口词**：它到底是只读内省还是会话赋值，由
 * {@link kindOf} 按第二个标记再分一次（见 {@link READ_ONLY_PRAGMAS}）。
 * `set` 留在这一档：PostgreSQL 的 `SET` 是事务局部的，回滚即复原（实测）。
 */
const META_KEYWORDS = new Set([
  'explain', 'show', 'set', 'reset', 'pragma', 'describe', 'desc',
])

/**
 * 会话级语句：**不许执行**，与权限无关。
 *
 * 两个理由分开写，因为它们坏在不同地方：
 *
 * | 词 | 不归我们回滚的原因 |
 * | --- | --- |
 * | `begin` / `start` / `commit` / `rollback` / `savepoint` / `release` | 打乱驱动事务状态机（我们自己已经在一个事务里） |
 * | `attach` / `detach` / `use` | 挂载/切换数据库是**连接级**的，回滚不掉（实测 `attach` 回滚后仍在） |
 *
 * 归到 `write` / `ddl` 也不对：它们不是「有权限就能做」，而是**做了就收不回来**。
 * 工作台与整个应用共用一份 `GRM_DB` 连接（sql.js 是单句柄内存库），
 * 所以这类语句的爆炸半径是「整站」而不是「这一条查询」。
 */
const SESSION_KEYWORDS = new Set([
  'begin', 'start', 'commit', 'rollback', 'savepoint', 'release', 'attach', 'detach', 'use',
])

/**
 * 只读内省 `pragma` 白名单。
 *
 * 判据是「这条 pragma 只返回行、不改连接状态」。它们以表值函数形式注册
 * （`select * from pragma_table_info(?)`），也能写成 `pragma table_info(t)`。
 *
 * **白名单而不是黑名单**：`pragma` 家族里绝大多数都能改连接状态，而它们的效果
 * 不随回滚消失（见 {@link SqlStatementKind} 的 `session` 注释）。漏一个黑名单项
 * 的代价是「只读账号把共用连接改成只读」，白名单漏一个的代价只是「这条 pragma
 * 不让跑，报错文案说清楚了」。
 */
const READ_ONLY_PRAGMAS = new Set([
  'table_info', 'table_xinfo', 'table_list', 'index_list', 'index_info', 'index_xinfo',
  'foreign_key_list', 'foreign_key_check', 'database_list', 'compile_options',
  'collation_list', 'function_list', 'module_list', 'pragma_list', 'integrity_check',
  'quick_check', 'freelist_count', 'page_count', 'page_size', 'encoding', 'schema_version',
  'user_version', 'application_id', 'data_version', 'stats',
])

/**
 * `WITH` 之后那条**真正**的语句开头是哪个词。
 *
 * `with x as (select …) select * from x` 是读；`with x as (select …) insert into t
 * select * from x` 是写。要区分就得跳过 CTE 列表：每个 CTE 是
 * `name [(cols)] as [not] materialized (…)`，括号里的内容不参与判定，逗号分隔，
 * 跳出最后一个括号之后第一个词就是主语句。
 */
function keywordAfterWith(lower: readonly string[], from: number): string {
  let index = from + 1
  if (lower[index] === 'recursive') index += 1
  while (index < lower.length) {
    // 跳过 CTE 名（与可选的列清单）：列清单里也可能有 `(`，所以先找 `as`。
    const as = lower.indexOf('as', index)
    if (as < 0) return ''
    index = as + 1
    while (lower[index] === 'not' || lower[index] === 'materialized') index += 1
    if (lower[index] !== '(') return ''
    // 括号配对，跳过整个 CTE 体。
    let depth = 0
    while (index < lower.length) {
      if (lower[index] === '(') depth += 1
      else if (lower[index] === ')') {
        depth -= 1
        if (depth === 0) {
          index += 1
          break
        }
      }
      index += 1
    }
    if (lower[index] === ',') {
      index += 1
      continue
    }
    break
  }
  return lower[index] ?? ''
}

/** 顶层（括号深度 0）是否出现过某个词。 */
function hasTopLevelWord(lower: readonly string[], end: number, word: string): boolean {
  let depth = 0
  for (let position = 0; position < end; position += 1) {
    const token = lower[position]
    if (token === '(') depth += 1
    else if (token === ')') depth = Math.max(0, depth - 1)
    else if (depth === 0 && token === word) return true
  }
  return false
}

function kindOf(lower: readonly string[], end: number): SqlStatementKind {
  const first = lower[0] ?? ''
  if (end === 0) return 'unknown'
  if (WRITE_KEYWORDS.has(first)) return 'write'
  if (DDL_KEYWORDS.has(first)) return 'ddl'
  if (SESSION_KEYWORDS.has(first)) return 'session'
  if (META_KEYWORDS.has(first)) return first === 'pragma' ? pragmaKindOf(lower, end) : 'meta'
  if (first === 'values' || first === 'table') return 'read'
  if (first === 'select') {
    // `select … into`（PostgreSQL）会建表。判据是「顶层出现 into」：`into` 出现在
    // 子查询里不会构成合法语法，所以不做更深的分层判定。
    return hasTopLevelWord(lower, end, 'into') ? 'read-into' : 'read'
  }
  if (first === 'with') {
    const main = keywordAfterWith(lower, 0)
    if (main === 'select') return hasTopLevelWord(lower, end, 'into') ? 'read-into' : 'read'
    if (main === 'table' || main === 'values') return 'read'
    if (WRITE_KEYWORDS.has(main)) return 'write'
    if (DDL_KEYWORDS.has(main)) return 'ddl'
    if (SESSION_KEYWORDS.has(main)) return 'session'
    if (META_KEYWORDS.has(main)) return main === 'pragma' ? 'session' : 'meta'
    // `with` 之后认不出来 ⇒ 不猜。按 unknown 拒，让用户自己看语句。
    return 'unknown'
  }
  return 'unknown'
}

/**
 * `pragma` 再分一次：只读内省 → `meta`，其余一律 → `session`。
 *
 * 三种写法都要认（SQLite 官方语法）：
 *
 * | 写法 | 例 | 判定 |
 * | --- | --- | --- |
 * | 裸名字 | `pragma table_info` | 白名单外 ⇒ `session` |
 * | 括号取值 | `pragma table_info('t')` / `pragma cache_size(100)` | 名字在白名单里 ⇒ `meta` |
 * | 等号赋值 | `pragma query_only = 1` | **恒 `session`**（白名单里没有可赋值的项） |
 *
 * `=` 优先于白名单：`pragma user_version = 5` 是赋值（会改库里的头字段，而且
 * 回滚不掉），而 `pragma user_version` 是读。两者只差一个 `=`，所以判据必须是
 * 「出现等号就当赋值」。
 */
function pragmaKindOf(lower: readonly string[], end: number): SqlStatementKind {
  const name = lower[1] ?? ''
  if (name.length === 0) return 'session'
  if (lower.slice(2, end).some((token) => token === '=')) return 'session'
  return READ_ONLY_PRAGMAS.has(name) ? 'meta' : 'session'
}

/**
 * 能不能包一层。
 *
 * | kind | 可包 | 依据（实测，PG 15 + sql.js 1.17） |
 * | --- | --- | --- |
 * | `read` | ✔ | 两边都能 `select * from (<select\|with\|values\|table>) z limit N` |
 * | `meta` | ✘ | `select * from (explain …)` → PG `42601`、sql.js 语法错；`show`、`pragma` 同理 |
 * | 其余 | ✘ | 包了必炸，且它们本来就不该执行（见 `execute.ts` 的只读口径） |
 *
 * `table x` 在 sql.js 上是语法错（SQLite 不支持这个简写）、在 PG 上成立。这里**不**按
 * 方言分：包一层不是那个错误的原因，而「方言差异只在 `./quoting.ts` 与 `./execute.ts`」
 * 这条分层比省一次报错重要 —— 用户会看到 SQLite 自己的语法错文案，那是对的。
 */
function wrappableOf(kind: SqlStatementKind): boolean {
  return kind === 'read'
}

/**
 * 分析一条语句。
 *
 * `multiple` 先于一切：只要第一个语句边界之后还有非空白内容就拒绝执行。
 * 理由见文件头 —— SQLite 会静默只跑第一条。
 */
export function analyzeStatement(sql: string): SqlStatementAnalysis {
  const { lower, boundary, multiple } = scan(sql)
  // 执行用的原文：去首尾空白 + 去结尾分号。
  // 只去**最后一个**分号（`select 1;;` 是两条空语句，会先被 `multiple` 拒掉）。
  const text = sql.trim().replace(/;\s*$/, '').trim()
  if (text.length === 0) {
    return { kind: 'unknown', text: '', multiple, wrappable: false }
  }
  const kind = boundary === 0 ? 'unknown' : kindOf(lower, boundary)
  return { kind, text, multiple, wrappable: wrappableOf(kind) }
}

/**
 * 给一条可包语句套上外层限行。
 *
 * 用**外层** `limit` 而不是改写用户的 `limit`：原语句自带 `limit 5` 时外层
 * `limit 100` 仍是 5 行（少的那一侧赢），这正是想要的。
 *
 * 别名只为了满足「子查询必须有名字」，而 `select *` 不选列，所以不会与用户列名冲突。
 */
export function wrapForRowLimit(text: string, limit: number, alias: string): string {
  return `select * from (${text}) ${alias} limit ${Math.max(1, Math.trunc(limit))}`
}
