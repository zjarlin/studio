import { descriptorOfModelNamed, type ModelDescriptor } from './model.ts'

/**
 * 按**描述符**拼一份显式投影（`select <列> as "<属性名>"`）。
 *
 * ## 为什么单独一个文件
 *
 * 两条端口都要这份投影：`select.ts`（读）与 `insert.ts`（`returning` 的读回）。
 * 两处各写一份的后果不是「多几行」，而是**同一次写读回的行与读端口给出的行形状不同**
 * —— 症状是「列表里 `serial` 是精确文本、刚写完的详情里它被舍入了」，而两处的用例
 * 各自都绿。
 *
 * ## 两条判据都在这里
 *
 * 1. **`bigint` 走 `cast(… as text)`**：19 位雪花编号在**离开数据库时**就已经经过
 *    JS `number`（sql.js 自己 parse、pg 侧的 `parseInt`），任何后置转换都补不回来。
 *    与 `text.ts` / `query.ts` 的 `projectionOf()` 同一口径。
 * 1b. **`readAs: 'text'` 的列也走 `cast(… as text)`**，理由同族但不同位：那里丢的是
 *    **小数秒的第 4~6 位**（`pg` 把 `timestamp` 先解析成只有毫秒精度的 `Date`）。
 *    详见 `model.ts` 的 `DescriptorColumn.readAs`。
 * 2. **别名一律加双引号**：`keywordStrategy.quoteIdentifier()` 只给**保留字**加引号，
 *    驼峰名会原样输出，而 PostgreSQL 对未加引号的标识符做小写折叠 —— 实测
 *    （`wt_grm_db_test`）`as roleId` 读回键是 `roleid`，`as "roleId"` 才是要的形状。
 *    症状是「PG 上 `row.roleId` 是 `undefined`、sql.js 上正常」。
 *
 * 表名与列名仍走连接的 `quoteIdentifier()`（它们来自描述符、是蛇形），两处判据不混。
 */
export function projectionOfDescriptor(
  descriptor: ModelDescriptor,
  properties: readonly string[],
  quote: (name: string) => string,
): string {
  const unknown = properties.filter((property) => descriptor.columns[property] === undefined)
  if (unknown.length > 0) {
    throw new Error(
      `tgm-ext: 模型 ${descriptor.name} 没有属性 ${unknown.join(', ')}，无法声明投影。`
      + '属性名写的是模型属性（驼峰），拼错的症状是 SQL 里出现不存在的列。',
    )
  }
  return properties
    .map((property) => {
      const declared = descriptor.columns[property]!
      const column = quote(declared.name)
      const expr = declared.type === 'bigint' || declared.readAs === 'text'
        ? `cast(${column} as text)`
        : column
      return `${expr} as ${doubleQuoted(property)}`
    })
    .join(', ')
}

/**
 * 取描述符；取不到就点名（投影的 cast 判据依赖它，不能静默按「都不是编号」处理）。
 *
 * 与 `query.ts` 的 `requireDescriptor()` 同一条文案：两个口径必须是同一句话，
 * 否则「拼错了模型名」在不同端口上给出不同提示，排查时要先分辨是哪一层。
 */
export function requireDescriptor(modelName: string): ModelDescriptor {
  const descriptor = descriptorOfModelNamed(modelName)
  if (descriptor === undefined) {
    throw new Error(
      `tgm-ext: 模型 "${modelName}" 没有对应的描述符，无法按属性名拼投影。`
      + '请用 modelOfDescriptor()/splitModelsOfDescriptors()/buildModelsFromSpecs()/registerDescriptors() 登记描述符。',
    )
  }
  return descriptor
}

/**
 * 强制加双引号的标识符（内嵌的 `"` 翻倍）。
 *
 * 只用在**投影别名**上：属性名是驼峰，而 `quoteIdentifier()` 不给驼峰加引号 ——
 * PostgreSQL 于是把小写折叠掉（见文件头的实测）。
 */
export function doubleQuoted(name: string): string {
  return `"${name.replaceAll('"', '""')}"`
}
