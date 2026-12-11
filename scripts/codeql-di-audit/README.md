# codeql-di-audit：DI 容器在手，却还手写一张注册表

这套查询回答一个问题：**全仓还有没有「容器已经有了，又自己攒一张表 + 自己的 `getAll`」的地方。**

单看代码看不出来——两边的类型都对、`vue-tsc` 全绿，症状只在运行时出现（页面 404、按钮少一个、
插件卸载后条目还在）。所以判据做成 CodeQL 查询，结果可复现、可对比重构前后。

## 为什么会有这张表

`extensions.ts` 改造前长这样：

```ts
class LayoutRegistry {
  private readonly slots = new Map<LayoutSlot, LayoutExtension[]>()
  add(slot, item) { … }
  getAll(slot) { … }
  subscribe(listener) { … }
}
```

而同一个包的 `page-runtime.ts` 走的是 `ctx.di.getAll(Page)`。同一个容器，两套读写方式：
装卸语义各自维护，`LayoutRegistry` 的条目在插件卸载后要手工清理，容器的不用。

正解只有一条：**抽象类 token + `ctx.di.contribute()` + `useAll()`**。

| 环节 | 写法 |
| --- | --- |
| 声明 | `export abstract class LayoutHeaderContribution extends Contribution` |
| 注册（静态） | `@Single(Token) class X extends Token` |
| 注册（可装卸） | `ctx.di.contribute(Token, value)`，随调用方 Fiber 卸载 |
| 消费 | `useAll(Token)`，已按 `order` 升序、引用稳定 |

token **必须是抽象类**而不是 `interface`：`interface` 编译后被擦除，`getAll(Token)` 会 `ReferenceError`。

## 四条判据

| # | 查询 | 命中说明什么 |
| --- | --- | --- |
| 1 | `HandRolledRegistry.ql` | 一个文件里同时有「模块级 Map/Set + `registerX()` + 读全量 + `subscribeX()`」。这就是 `LayoutRegistry` 的形状；`subscribe` 是决定性证据——缓存没有 register，也没有订阅者 |
| 2 | `HandwrittenGetAll.ql` | 名字是 `getAll` / `useAll` 的方法或模块函数，实现却**没有**转调容器（`x.di.getAll(...)`）。这是第二个读入口 |
| 3 | `BindInLoop.ql` | 循环里 `bindInstance(...)`。`bindInstance` 是**替换**语义，循环用等于「期望追加、实际覆盖」，`getAll` 只剩最后一条 |
| 4 | `SameTokenAcrossFiles.ql` | 同一 token 在多个文件里 `bindInstance`，后装配的会解掉先装配的。每组都要人工确认是「覆盖」还是「追加」 |

第 3 条是实测出来的真缺陷：`ui/src/host/routing/index.ts` 曾用
`for (const page of catalogPages.values()) ctx.di.bindInstance(Page, page)` 装构建期页面，
N 个页面只剩 1 个——除最后一页外，菜单点进去都 404，而类型检查全绿。

## 用法

```bash
# 在应用仓库根
node studio/scripts/codeql-di-audit/cli.mjs
node studio/scripts/codeql-di-audit/cli.mjs . --keep-db   # 保留数据库便于手查
```

需要 `codeql` 在 PATH 上（`brew install --cask codeql`）。没装时退出码 2、给出安装提示。

- 退出码 0：全仓只有容器一张表。
- 退出码 1：有命中，逐条打印并给出正解。
- 退出码 2：环境问题（没装 codeql / 不是仓库根）。

**不挂 `bun run test`**：建库在本仓要 1~2 分钟，装不下每轮测试。它是「重构前后各跑一次」的
审计工具，判据固定、结果可比。需要时在 CI 里单独开一个 job。

## 已知豁免（写在查询里，不写在台账里）

| 豁免 | 理由 |
| --- | --- |
| `cordis-ext/**` | `resolver.ts` 的 `listeners` 就是那张表的订阅者接缝；桥自身的 `useAll` 是唯一来源 |
| `**/tests/**`、`**/test/**`、`**/scripts/**` | 用例与验收脚本故意手写最小实现、故意覆盖宿主绑定 |
| `canvas-kernel/**`、`plugin-core/**` | 图元沙箱没有 Cordis Fiber，也不该为几个端口把 Inversify（连同装饰器反射）打进每个图元包；见 `createStaticResolver` 的注释 |

豁免按**位置**而不是按文件名单条列：新加的同位置文件自动适用，不会因为忘登记而假阳性。
