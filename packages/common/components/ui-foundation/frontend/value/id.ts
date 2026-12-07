import { integerTextOrUndefined } from '@zjarlin/scalar-kit/shared'

/** 生成唯一 DOM id：优先用浏览器原生实现，测试/SSR 环境退化为时间戳 + 随机串。 */
export const generateUUID = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

/**
 * 后端编号 → 前端统一形态（十进制字符串）。
 *
 * **为什么必须走这一层**：主键是 `BIGINT`，读接口一律按字符串下发；而 `el-tree` /
 * `el-tree-select` 的 `node-key` 按严格相等比较，`9000000000021` 一旦过 `Number()`
 * 就可能丢末位，`typeof key === 'number'` 之类的判断则会把字符串键整批丢掉。
 * 「编号在前端只有一种形态」是唯一真相，转换只发生在这里。
 *
 * 不是整数的值（`runtime-resource:<code>` 这类运行期身份、空串、`null`）返回 `undefined`，
 * 调用方据此判定「没有菜单编号」，而不是把它当成 0。
 *
 * 判据本体已下沉到 `@zjarlin/scalar-kit` 的 `integerTextOrUndefined`（本包不再自带正则）：
 * 那边还多一条纪律 —— 传入**整数**形态的 `number` 且超出安全整数范围时**抛**，而不是
 * `String()` 出一个悄悄被舍入的编号（`1.5` / `NaN` 这类形态不对的值仍回 `undefined`）。
 * 名字留在这里，是因为调用方按「菜单编号」找它，不是按「标量归一」找它。
 */
export const toIntText = integerTextOrUndefined

/**
 * 编号集合 → 去重后的十进制字符串数组。
 *
 * 三件事：丢掉空值与非整数、`String`、按首次出现去重。**绝不 `Number()`**。
 * 典型输入是 `el-tree` 的 `getCheckedKeys()` / `getHalfCheckedKeys()`：父子联动时同一个
 * 编号可能在两个数组里都出现，提交两遍没有意义。
 */
export const uniqueIds = (values?: Iterable<unknown> | null): string[] => {
    const result: string[] = []
    const seen = new Set<string>()
    for (const value of values ?? []) {
        const id = toIntText(value)
        if (id === undefined || seen.has(id)) continue
        seen.add(id)
        result.push(id)
    }
    return result
}
