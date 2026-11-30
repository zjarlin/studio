import { diagnostic } from './diagnostics/error.ts';

/**
 * 「这些表不归迁移管」的匹配器 —— 精确名、glob 与 `RegExp` 三种写法。
 *
 * ## 来源与偏移
 *
 * 移植自上游 `ts-grm-migrate@0.1.0-alpha.8` 的 `src/table-filter.ts`（Apache-2.0，
 * 出处见 `README.md` 的「与上游的关系」一节）。上游用 `picomatch` 编译 glob；
 * 本包**不带这个依赖**，改用下面自带的 {@link globToRegExp}。理由不是「省一行 import」：
 *
 * 1. 本仓 80 个 workspace 共用**一份**根 `bun.lock`，新增一个运行时依赖要同步改
 *    根锁、`backend-ts` 与 `studio` 两处消费面，而这条能力只被规划器一个人用；
 * 2. 上游那套 `picomatch` 选项（`noextglob` / `noglobstar` / `literalBrackets: false` /
 *    `strictSlashes`）本质是在**关掉** picomatch 的扩展语法，收窄到「`*` `?` `[...]`」。
 *    关到这一步之后，剩下的语义就是下面这 60 行，用依赖换不来任何表现力。
 *
 * 已知差异（写在这里而不是让人去猜）：上游的 `{a,b}` 花括号展开被本包当**字面量**。
 * 表名里出现花括号在本仓不存在（低代码建的表名来自管理员输入，但没人用花括号），
 * 而「以为是展开、实际是字面量」会在测试里立刻显形（见 `tests/table-filter.test.ts`）。
 *
 * ## 为什么需要它
 *
 * `ManagedScope` 只回答「全名」与「前缀」两种形状。真实需求里还有第三种 ——
 * 「除了这几张历史表，其余模型表都管」，而它们的名字不成前缀（`platform_agent` /
 * `iot_notify` / `iot_rule` 互相没有公共前缀）。逐个列全名可行但会漏：
 * 新增一张历史表就少一处声明，症状是**静默多管一张表**。
 *
 * ## 为什么不把 glob 下推到 SQL
 *
 * `PostgresIntrospector` 的受管范围是参数化 SQL（`$2` 全名、`$3` 前缀，见
 * `SCOPE_PREDICATE`）。glob 翻成 `LIKE` 要在 `%` / `_` / `escape` 三处各自对齐，
 * 而 `standard_conforming_strings` 开关会让同一个模板发出不同 SQL（本仓实测踩过
 * `syntax error at or near "escape"`）。所以分工是：
 *
 * - **全名 / 前缀** → 走 SQL 下推（`tables` / `prefixes`）；
 * - **glob / RegExp** → 在**表名读回来之后**筛（`PostgresIntrospector` 的两阶段读取：
 *   先只查表名，筛完再带着最终名单去读列 / 约束 / 索引）。代价是多一次表名查询，
 *   收益是「被排除的表仍然不会被读列」—— 与下推同一个可观测结果。
 */

/** 字符串按**完整物理表名**的 glob 匹配；`RegExp` 遵循 JavaScript 语义。 */
export type TablePattern = string | RegExp;
export type TableMatcher = (table: string) => boolean;

/**
 * 编译匹配器。每次操作编译一次，且**不读也不改**调用方 `RegExp` 的 `lastIndex`
 * （带 `g` / `y` 的正则复用会把 `lastIndex` 留在上一次的位置，第二次匹配从错误偏移开始，
 * 症状是「同一批表第一次全中、第二次全不中」）。
 */
export function createTableMatcher(patterns: unknown): TableMatcher {
  if (patterns === undefined) return () => false;
  if (!Array.isArray(patterns)) throw diagnostic('exclude_config');
  const matchers = patterns.map((pattern): TableMatcher => {
    if (pattern instanceof RegExp) {
      if (pattern.global || pattern.sticky)
        throw diagnostic('exclude_regex_flags', pattern.toString());
      // 复制一份：`new RegExp(source, flags)` 保证不受调用方后续 `compile()` 影响。
      const regex = new RegExp(pattern.source, pattern.flags);
      return (table) => regex.test(table);
    }
    if (typeof pattern !== 'string' || pattern.trim() === '' || pattern.includes('\0'))
      throw diagnostic('exclude_config');
    // `!` 取反语义在本包不存在：清单本身就是「排除项」，写 `!` 的人想表达的是
    // 「除了这个都排除」，那与「列出要排除的」正好相反，静默按字面量处理会排错表。
    if (pattern.startsWith('!')) throw diagnostic('exclude_glob_negation', pattern);
    // 无 glob 符号时保留精确匹配：合法表名里的 `(` / `)` / `|` 不该被当成语法。
    if (!GLOB_CHARS.test(pattern)) return (table) => table === pattern;
    let regex: RegExp;
    try {
      regex = globToRegExp(pattern);
    } catch (error) {
      throw diagnostic('exclude_glob', pattern, error instanceof Error ? error.message : String(error));
    }
    return (table) => regex.test(table);
  });
  return (table) => matchers.some((match) => match(table));
}

/** 出现任一个就说明要按 glob 编译。`\` 只在转义位置有意义，但仍然走编译路径。 */
const GLOB_CHARS = /[\\*?[{]/;

/**
 * glob → `RegExp`，**整串锚定**。
 *
 * 支持的语法（与上游关掉 picomatch 扩展之后的等价集）：
 *
 * | 写法 | 含义 |
 * | --- | --- |
 * | `*` | 任意长度的任意字符（含空串） |
 * | `?` | 恰好一个任意字符 |
 * | `[abc]` / `[a-z]` | 字符集合 |
 * | `[!abc]` / `[^abc]` | 取反字符集合 |
 * | `\x` | 字面量 `x`（转义） |
 * | 其他 | 一律字面量，包括 `(` `)` `|` `{` `}` `+` `.` `^` `$` |
 *
 * 不支持的写法直接抛错而不是「按最接近的意思处理」：`[a-` 这种没闭合的集合、
 * 空集合 `[]`。含糊通过的后果是「排除一簇表」而调用方以为「排除一张」。
 *
 * 正则里有三处必须防 ReDoS：`*` 与 `?` 之间不生成嵌套量词（`*` 编译成 `[^]*`，
 * 不会与后面的 `*` 叠成 `**`），且整串只做一次从左到右的扫描。
 */
export function globToRegExp(pattern: string): RegExp {
  let source = '^';
  // 逐个字符走：`[` 与 `]` 之间是一段集合，`\` 之后的字符一律字面量。
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index] as string;
    if (char === '\\') {
      index += 1;
      const escaped = pattern[index];
      if (escaped === undefined) throw new Error('转义符 \\ 出现在末尾');
      source += escapeRegExp(escaped);
      continue;
    }
    if (char === '*') {
      source += '[^]*';
      continue;
    }
    if (char === '?') {
      source += '[^]';
      continue;
    }
    if (char === '[') {
      const close = findClassEnd(pattern, index);
      const body = pattern.slice(index + 1, close);
      if (body === '') throw new Error('字符集合 [] 为空');
      // `[!a]` 与 `[^a]` 都表示取反；`!` 在集合首位才有这个含义（与 POSIX glob 一致）。
      const negated = body.startsWith('!') || body.startsWith('^');
      const inner = negated ? body.slice(1) : body;
      if (inner === '') throw new Error('字符集合取反后为空');
      source += `[${negated ? '^' : ''}${escapeClassBody(inner)}]`;
      index = close;
      continue;
    }
    source += escapeRegExp(char);
  }
  return new RegExp(`${source}$`);
}

/** 找到与 `[` 配对的 `]`；`]` 紧跟 `[` 或 `[!` 时是字面量（POSIX 规则）。 */
function findClassEnd(pattern: string, open: number): number {
  let index = open + 1;
  if (pattern[index] === '!') index += 1;
  if (pattern[index] === ']') index += 1;
  for (; index < pattern.length; index += 1) {
    if (pattern[index] === ']') return index;
  }
  throw new Error('字符集合没有闭合');
}

/** 集合体内的 `\` 转义保留，其余字符按字面量（`-` 保留其区间含义）。 */
function escapeClassBody(body: string): string {
  let out = '';
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index] as string;
    if (char === '\\') {
      const next = body[index + 1];
      if (next === undefined) throw new Error('字符集合内的转义符出现在末尾');
      out += `\\${next}`;
      index += 1;
      continue;
    }
    out += char;
  }
  return out;
}

function escapeRegExp(char: string): string {
  return /[.*+?^${}()|[\]\\]/.test(char) ? `\\${char}` : char;
}
