# 内聚门禁（cohesion-check）

把「这个文件该放在哪」从评审手感变成**可测量的判据**。回答的是同一个问题：

> 「`utils/devtools.ts` 为什么不放在 `infra-ui/devtools`？」「`hooks/useForm.ts` 为什么不放
> `components/form`？」—— 这类争论过去只能靠「按领域拆、不按后缀拆」这一句话反复重申，
> 而「逻辑距离远」本身从来没有被量化过，于是每次都有人觉得只是风格偏好。

## 逻辑距离的三种可计算定义

「距离」在代码图上其实是三个不同的量，混着谈才会变成审美讨论。

| 量 | 定义 | 回答什么 | 实现 |
| --- | --- | --- | --- |
| **结构距离** | 目录树上两个路径的公共前缀之外还要爬几步 | 它们**放在**多远处（位置） | `structuralDistance()` |
| **耦合距离** | 有向图（文件 → 文件）上的最短跳数 | 它们**是不是**同一条链路上的（关系） | `graphDistance()` |
| **LCOM4** | 一组成员按「引用/被引用」连边后的连通分量数 | 这个目录里**装着几件事** | `lcom4()` / `directoryCohesion()` |

配一个包级的量：**不稳定性** `I = Ce / (Ca + Ce)`（Martin 的 SDP）。`I≈0` 表示很多人靠它、
它很少靠别人（改它要慎重）；`I≈1` 相反。看到「底层包 I 高、上层包 I 低」就是依赖方向反了。

既然有图，就能顺手算**信息论的内聚**：`cohesion-check --report` 打印扇入/扇出前 25 名。

## 建图

- 节点：`studio/packages`、`studio/lib`、`ui/src`、`backend-ts/src` 下的 `.ts/.tsx/.mjs/.vue`（跳过生成物与 `.d.ts`）。
- 边：解析得开的 `import` / `export … from`。两条解析路径：
  1. 源码别名 —— 复用 `feature-package-check` 的别名表（与 `vite.config.ts`、`tsconfig.json` 逐条对齐），
     否则 `@ui-kit/*` 会被当裸包丢掉；
  2. 裸包名 —— 按 workspace 的 `node_modules/@zjarlin/*` 符号链接找到包目录，再走它的 `exports`。
     跨包依赖有一半写成 `@zjarlin/http/client` 这种形式，漏掉它们会让「一步可达」被算成
     Infinity，结论从「很近」翻成「够不着」。
- 权重：值导入 1，`import type` 0.5 —— 共享一个类型也是共享知识，但强度低于真的调用它。
- 解析用 TypeScript AST，不用正则：仓库里大量「反例注释」写着 `import … from '@ui-kit/http'`，
  正则会凭空造边。

在应用仓库根跑（1730 文件 / 4464 条边，约 3 秒）：

```bash
cd studio && node scripts/cohesion-check/index.mjs           # 门禁
cd studio && node scripts/cohesion-check/index.mjs --report  # 附包耦合报告
cd studio && node scripts/cohesion-check/index.mjs --json    # 机器可读
```

## 两条规则

| 规则 | 判据 | 典型形态 |
| --- | --- | --- |
| `generic-directory` | 目录名是通用后缀（`utils/` `hooks/` `helpers/`…）**且**内部 LCOM4 > 1 | `hooks/` 里同时装着 `useForm`（表单域）与 `useCache`（存储端口） |
| `outsider-file` | 通用后缀目录里的某文件，≥ 2/3 的引用指向另一个目录，且同目录里没人理它 | `hooks/useForm.ts` 的协作对象全在 `components/form/` |

**只查通用后缀目录**是有意的。第一版对全仓每个文件都算「协作对象在别处」，报出 94 条几乎
全是误报：`backend/remote.ts` 引用 `shared/index.ts`、页面引用同包 `connection/` —— 那些正是
AGENTS.md 规定的分层与页面结构。判据必须能从「正常分层」里挑出「放错了」，否则它只会
被人调宽阈值，然后彻底失效。

`shared/`、`core/`、`models/`、`types/` 同样**不在**通用后缀表里：它们描述的是「这一层的职责」，
而 `hooks/` 什么都没描述。这是判据，不是偏好。

## 回归测试

```bash
cd studio && node --test 'scripts/cohesion-check/tests/**/*.test.mjs'
```

夹具直接复刻当初那两个形状（`hooks/` 里两件不相干的事、`useForm` 被落下），并给出
「按领域命名的目录不该误报」的反例。规则再被放宽时，这些用例会先红。
