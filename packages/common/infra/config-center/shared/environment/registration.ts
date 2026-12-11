import type { z } from 'zod'

/**
 * 功能包自注册自己的环境键。
 *
 * ## 为什么不在 config-center 里登记别人的键
 *
 * `config-center` 是**通用能力**，它不认识 `JWT_SECRET`、`NOTE_VAULT_KEY`、
 * `PLC_TIMEOUT_MS`。这些键属于功能包：只有那个包知道值的词表、何时必填、
 * 缺省语义是什么。把它们抄进 config-center 的 schema，会让「加一个功能包」
 * 变成「改平台包」——配置中心就成了所有业务的隐式清单。
 *
 * 反过来也不能让 config-center import 功能包（那是反向依赖，且会把 feature
 * 包拖进配置中心的依赖图）。所以采用**分散注册**：每个功能包在自己的
 * `backend/environment.ts` 里 `registerEnvironment('<包名>', schema)`，宿主组合根
 * 通过副作用 import 让它们求值，`Env` 从一张运行期注册表里取全部 schema。
 *
 * ## 类型补全怎么来（不需要代码生成）
 *
 * 运行时注册是数组，但**类型**必须闭合成字面量联合，否则 `env.get()` 就没有
 * 补全。做法是 TypeScript 的声明合并：每个功能包在自己的 `backend/environment.ts`
 * 里（与 `registerEnvironment` 同一个文件）写
 *
 * ```ts
 * registerEnvironment('@zjarlin/system-auth', AuthEnvironmentSchema, { ... })
 * declare module '@zjarlin/config-center/shared/registration' {
 *     interface EnvironmentRegistry {
 *         readonly '@zjarlin/system-auth': typeof AuthEnvironmentSchema
 *     }
 * }
 * ```
 *
 * **注册与类型在同一个文件**：运行期注册负责校验，声明合并负责补全。`Env` 的默认
 * 泛型就是 {@link EnvironmentRegistry}，所以键集合 = 宿主核心 schema ∪ **当前
 * program 里 import 到的**功能包 schema —— 宿主编译时看到它装载的包，功能包编译
 * 时看到自己的键。仍然是编译期字面量、仍然是 IDE 补全，没有 `.generated.ts`、
 * 没有 `bun run generate`。
 *
 * 合并靠的是「同一个模块声明」：augmentation 目标**必须**是
 * `@zjarlin/config-center/shared/registration`（本文件），而不是 `./config.ts`，
 * 否则 bundler 解析不到同一个模块（`package.json` 因此显式导出这个子路径）。
 * 漏写一个包的类型合并，症状是 `env.get('NOTE_VAULT_KEY')` 编译不过（响亮失败），
 * 而不是运行期静默 `undefined`。
 */

/**
 * 一个功能包贡献的环境键集合。
 *
 * 只接受 `z.object(...)` 的**对象 schema**（不是任意 ZodType）：`Env` 需要遍历
 * `shape` 逐键校验、逐键给类型，交叉类型 / 变换 / 联合都没有「一组键」的形状。
 */
export type EnvironmentKeysSchema = z.ZodObject<z.ZodRawShape>

/**
 * 功能包注册表。
 *
 * 由各功能包在**自己的** `backend/environment.ts` 里 `declare module` 扩展；
 * config-center 本身不声明任何成员，也不认识任何包名。合并集合由「当前 program
 * import 了哪些包」决定 —— 宿主不维护清单。
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface EnvironmentRegistry {}

/** 注册表里某个包的 schema 类型。 */
export type EnvironmentOf<TPackage extends keyof EnvironmentRegistry> = EnvironmentRegistry[TPackage]
