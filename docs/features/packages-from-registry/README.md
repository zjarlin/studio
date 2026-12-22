# 把 packages 发布到中央仓库，解耦 monorepo

> 状态（2026-12-22）：**立项，未实施**。本文只登记现状实测、判据与切换顺序；除「现状」一节
> 的数字外，其余均为待验计划，任何阶段完成后按仓库归档规则搬进 `docs/finished/`。
>
> 负责人：@owner-zjarlin。规格：[packages-from-registry.feature](./packages-from-registry.feature)。

## 为什么

底座镜像现在靠**命名构建上下文**把 `packages/` 子树塞进 `/src/studio/packages`，再让
`packages/plugin-foundation/std-studio` 自成 workspace 根解析依赖。这条链有两个后果：

1. 镜像与 `verify` 用的是**两份不同的锁**，漂移只在 `deploy` 暴露（见
   [`docs/agents/bun-in-studio.md`](../../agents/bun-in-studio.md)「两套锁文件」与「锁漂移的运维手册」）。
2. 任何宿主想单独复用 Studio 的包，都只能连 monorepo 一起检出。

把包发布到中央仓库（现用 npm 公开 scope `@zjarlin`）是唯一能同时消掉这两条的路。

## 现状实测（2026-12-22，`studio` 仓 `main`）

| 事实 | 数值 | 复现 |
| --- | --- | --- |
| `packages/*/*/` + `packages/*/*/*/` 下的 workspace 包 | 83 | 遍历 `package.json` 计数 |
| 其中 `private: true` | 77 | 同上 |
| 声明了 `build` 脚本 | 5 | 同上 |
| 含内部 `workspace:*` 依赖（发布前必须换成版本区间） | 53 | 同上 |
| 无内部依赖且非 private 的叶子包 | 5：`element-picker`、`opensky`、`permission-meta`、`plugin-sdk`、`startup-skeleton` | 同上；其中只有 `element-picker`、`permission-meta` 有 `build` |

已有发布通道：`.github/workflows/publish.yml`（GitHub OIDC Trusted Publishing + `--provenance`，
无长期 token；tag `<pkg>-v<version>` 与 `package.json` 版本必须一致，脚本会断言）。当前映射四个包：
`element-picker`、`aspectt`、`opensky`、`plugin-sdk`。该文件靠 GitLab → GitHub 的 push mirror 同步到
`zjarlin/studio`。

前端现状与目标冲突：`ui-kit-package-split` 明确写着「不发布 npm 制品，包仍是不产物化的源码包
（Vite 直吃源码）」。解耦 monorepo 的前提就是放弃这条——**产物化是本案的主要成本**，不是附属步骤。

## 稳定判据（阶段 0，先立门禁再谈发布）

候选包进入发布序列必须同时满足：

- **能冷装**：把包清单与源码拷到工作区外（`/tmp`），只装 registry 依赖，`build` + `test` 全绿。
  理由：`workspace:*` 与 `catalog:*` npm 都不认，工作区内跑通不代表发布后能用。
- **exports 收口**：不对外暴露源码深路径（`@zjarlin/x/frontend/foo.ts` 这类引用必须消失），
  否则产物化后全部失效。
- **版本独立**：包 `version` 单独推进，发布 tag 与之一致（workflow 已强制）。
- **拓扑可发布**：它的内部依赖已在 registry 上存在且版本区间可用。

## 阶段与验收

### 阶段 0：把发布流程变成可执行的东西

把 `publish.yml` 里「复制到工作区外再装」的手写步骤抽成 `scripts/release/stage-package.mjs`
（清单重写 + catalog 展开 + exports 校验），workflow 与本地共用。

验收：对 5 个叶子包逐个 stage，冷装后 `build`/`test` 全绿；`stage-package.mjs` 对含
`catalog:` 的清单给出非零退出码，而不是把字面量发出去。

### 阶段 1：叶子包产物化并首发

`element-picker`、`permission-meta` 已有 `build`；`opensky`、`plugin-sdk`、`startup-skeleton`
补 `build`（或确认「源码 + TS 直出」在 npm 侧可用，不给 module 类型留破口）。

验收：`npm view @zjarlin/<pkg>@<version>` 存在；干净目录 `npm i @zjarlin/<pkg>@<version>` 后
跑一个 typecheck 用例通过。

### 阶段 2：按拓扑逐层发布

依赖图自底向上：`common/infra-*`（无内部依赖者先发）→ `common/components/*` → `common/ui-*`
→ `biz` / `system` → `plugin-foundation/std-studio`。每层发完再动上层，反了就只能回滚。

验收：每层发布后，在本仓仍用 monorepo 形态跑 `bun run check` 全绿（证明改清单没破坏仓内开发）。

### 阶段 3：消费侧切换

- 宿主根 `package.json` 的 `workspaces` 收缩到只剩真正需要联调的包；其余改 `@zjarlin/*` 版本区间。
- `packages/plugin-foundation/std-studio/Dockerfile` 去掉 `--build-context studio-packages`，
  只从 registry 装；`deploy-ci.sh` 的 `docker build` 参数同步删掉。
- `verify` 增加一份「registry-only 构建」作业：不复制 `packages/` 子树也能构建出 `dist`。

验收：该作业绿 + `/api/about` 的 commit 与上线镜像一致。此时「两套锁」问题自动消失
（镜像不再有第二份锁），本文档与 `bun-in-studio.md` 对应章节改为指向新流程。

### 阶段 4：收尾与回滚

- 保留当前形态作为回滚路径：宿主 `workspaces` 与 Dockerfile 的改动单独成一个提交，
  回滚 = revert 该提交 + `STUDIO_IMAGE` 切回旧 tag。
- 发布记录：每个 tag 对应一个版本，镜像 `STUDIO_IMAGE` 与发布版本的对应表落在
  Compose 部署目录的变更记录里（现有备份/回退流程不动）。

## 已知阻塞（必须先解，否则阶段 1 就会产出坏制品）

1. **`catalog:` 不会被展开**。实测（2026-12-22，npm 10.9.9）：把
   `packages/common/infra-ui/element-picker/package.json` 拷到工作区外 `npm pack`，tarball 里的
   `peerDependencies` 仍是 `{"vue":"catalog:peer"}`。registry 上 0.2.0 显示 `vue: ^3.5.0`，
   是因为那次发布走的是 bun 侧（它会展开 `catalog:` / `workspace:`），不是这条 workflow。
   现有 workflow 只对 `aspectt` 重写清单，其余包原样 `npm publish`。
2. **`workspace:*` 依赖（53 个包）**：npm 不支持该协议，发布前必须换成版本区间；换早了仓内开发
   会退化成「每次改包都要发版再 install」，所以换的时机与阶段 2 的层级绑定。
3. **产物化缺口**：83 个包里只有 5 个有 `build`；其余是 Vite 直吃源码的 TS 包。
4. **npm 侧逐包备案**：Trusted Publisher 需要在 npm 网站上为每个包绑定仓库与 workflow 文件，
   新包首发前先配，否则 `npm publish --provenance` 直接失败。

## 明确不做

- 不改现有 CI 的两套锁现状与镜像构建方式（在阶段 3 之前保持原样）。
- 不动插件仓（`plugins/*` 有自己的 `bun make` / `bun run deploy` 与本仓无关）。
- 不搭私有 registry：发布目标就是 npmjs 的公开 scope `@zjarlin`。
- 不为了发布而改组件行为、页面路由或 `defineOptions({ name })`。