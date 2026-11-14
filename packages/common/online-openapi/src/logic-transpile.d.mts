/** 源码 → 编译后的 JS；TypeScript 模块由宿主注入（本包不声明 typescript 依赖）。 */
export function createLogicCompiler(typescript: unknown): (source: string) => string
