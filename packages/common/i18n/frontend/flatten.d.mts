/**
 * 词条子树：值可以是字符串，也可以继续是子树。
 *
 * `null` / `undefined` 允许出现在入参里（功能包常写 `flag: lang === 'en' ? 'OK' : undefined`），
 * 实现会跳过它们；类型不接受就等于逼调用方先洗一遍数据。
 */
export type MessageTree = {
  readonly [key: string]: string | null | undefined | MessageTree | readonly unknown[]
}

/**
 * 把嵌套词条对象摊成带完整点号路径的扁平键表。
 * 空串保留，null / undefined 不产出键。
 */
export function flattenMessages(
  source: MessageTree,
  prefix?: string
): Record<string, string>
