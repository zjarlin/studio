/** 独立运行态 URL 契约；实现在 runtime-presentation.mjs。 */
/** 输入：兼容 vue-router 的 route.query 与普通查询参数对象。 */
export type QueryInput = Record<string, unknown> | undefined | null
/** 输出：可直接交给 vue-router 的查询参数（对应 LocationQueryRaw 允许的取值）。 */
export type RuntimeQuery = Record<string, string | number | null | undefined | (string | number)[]>

export declare const STANDALONE_VALUE: '1'

/** 是否进入独立运行态：运行态由 mode=run 表达。 */
export declare function isRuntimePresentation(query: QueryInput): boolean

/** 运行链接参数：统一带上 mode=run 与 standalone=1。 */
export declare function runtimeLinkQuery(base?: QueryInput, patch?: QueryInput): RuntimeQuery

/** 运行态链接缺 standalone=1 时返回补齐后的参数，无需补齐返回 null。 */
export declare function normalizeRuntimeQuery(query: QueryInput): RuntimeQuery | null

/** 退出独立运行态：mode=edit 并移除 standalone。 */
export declare function designQuery(base?: QueryInput, patch?: QueryInput): RuntimeQuery
