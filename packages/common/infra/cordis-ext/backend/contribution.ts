/**
 * 多实现目录（贡献点）的公共形状。
 *
 * 贡献点的 token 必须是**抽象类**：`interface` 在编译后被擦除，`@Single(Token)` /
 * `getAll(Token)` 会直接抛 `ReferenceError`（`ApiController` 也踩过同一条，见
 * `platform-http/backend/route-app.ts` 的注释）。抽象类既是类型又是值，于是同一个
 * token 既能约束实现，也能当 `getAll` 的查询键。
 *
 * 继承本类即接受两条统一约定，消费方不必各自再定一套：
 *
 * - `id`：同一 token 内唯一。`contribute()` 时重复**立刻抛错**，而不是让后注册者静默覆盖 ——
 *   覆盖的失败症状是「两个包都装了，只显示一个」，从代码里看不出来。
 *   静态 `@Single(Token)` 那侧没这道检查（它走 Inversify 多绑定），id 唯一要自己保证。
 * - `order`：升序排列，省略视为 `0`。`useAll()` 已按它排好序，消费方不要再排一次。
 *
 * 注册只有两种形态，都落在同一个 Inversify 容器里（不存在第二张表）：
 *
 * | 形态 | 写法 | 生命周期 |
 * | --- | --- | --- |
 * | 模块级静态贡献 | `@Single(Token) class X extends Token` | 随宿主进程，直到容器卸载 |
 * | 运行期 / 可装卸贡献 | `ctx.di.contribute(Token, value)` | 随调用方 Cordis Fiber |
 *
 * 只认注解、不认 `contribute()` 是不行的：`InversifyBackend` / `InversifyUi` 构造时会把当时的
 * `@Single` 注册表一次性装进容器，**之后再求值的模块不会补登记**（实测：bridge
 * 之后动态 import 的 `@Single` 既不在容器里，也不出现在 Cordis 服务名上）。
 * 市场插件、`./cordis-plugin`、`./layout-plugin` 这类运行期装载的贡献必须用
 * `contribute()`，否则症状是「装上了但界面不出现」，而类型检查全绿。
 */
export abstract class Contribution {
    /** 同一 token 内的稳定身份；用于去重与诊断。 */
    abstract readonly id: string

    /**
     * 渲染顺序，升序。
     *
     * 显式标注 `number` 而不是让 TS 推断：写成 `readonly order = 0` 时推断结果是
     * **字面量类型** `0`，子类任何 `override readonly order = 120` 都会被判 TS2416。
     */
    readonly order: number = 0
}