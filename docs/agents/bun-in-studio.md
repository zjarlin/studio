### 包管理器与依赖安装（全仓只认 bun）

- 全仓统一 **bun workspaces**（`packageManager: bun@1.4.5`、`bunfig.toml` 的
  `linker = "hoisted"` + `exact = true`）。宿主的根 `bun.lock` 是唯一真源；studio 单独检出时
  本目录的 `bun.lock`（已提交）是唯一真源。**不要**再生成 `pnpm-lock.yaml` /
  `pnpm-workspace.yaml` / `package-lock.json`。
- 守卫实现在 `scripts/lib/package-manager.mjs`，**studio 是唯一能单独检出的半边**，
  所以这份实现住在这里而不是宿主。宿主 `scripts/lib/package-manager.mjs` 只 `export *` 转发，
  四个入口（仓库根 / `ui` / `backend-ts` / 本目录）共用同一份判据与文案。
- `scripts/tests/package-manager.test.mjs`（`bun run test:package-manager`，已挂进 `bun run test`）
  钉住判据本身：四种安装器的结论、bun 版本下限、以及**四个入口结论逐条一致**
  （任何一处被复制成第二份实现，那条用例会先红）。下限常量与 `packageManager` /
  `engines.bun` 的三方一致性也在同一处断言。
- 本目录 `preinstall` 是**三段式**：`assert-package-manager.mjs` →
  `assert-standalone-install.mjs`。后者在宿主仓库里拦「进 `studio/` 单独 install」
  （会就地造出第二棵 `studio/node_modules`）；被改写且已被 git 跟踪的 `bun.lock`
  用 `git checkout -- bun.lock` 还原，未跟踪的才挪到 `/tmp`。
- 版本下限 `>= 1.4.5` 由 `engines.bun` 声明，守卫只拒绝更旧的 bun（不钉死小版本）；
  CI 仍钉死 `1.4.5` 保证可复现。裸 `bun test` 会绕过 `package.json` 脚本，一律 `bun run test`。
- 版本号本身只有宿主根 `package.json` 的 `packageManager` 一处真源；`studio/package.json`
  的 `packageManager` / `engines.bun` 是**副本**，由宿主的
  `node scripts/check-bun-version.mjs` 一并断言（studio 单独检出时没有那个脚本，
  所以 `package-manager.test.mjs` 只钉住本目录内的三方一致，跨仓的部分归宿主门禁）。
- 包内 `typecheck` 写 `tsc`，不写 `bun x tsc` / `npx tsc`：`.bin/tsc` 此刻指向 TS 7 原生
  `tsgo`（`@typescript/native`），而 `bun x tsc` 在同时声明两个 TypeScript 时解析有歧义，
  找不到可执行文件时**退出码仍是 0**（门禁空转）。

### 两套锁文件：仓根、studio 根、镜像内的 std-studio 根

底座镜像的 workspace 根**不是**仓根：`Dockerfile` 只把 `packages/` 子树放进 `/src/studio/packages`，
`WORKDIR` 是 `packages/plugin-foundation/std-studio`，所以那两层 `bun install` 读的是**该目录自己的**
`bun.lock`（已提交）；workspace 集合由该目录 `package.json` 的 `../../*/*`、`../../*/*/*` 决定，
不是仓根的 `workspaces`。同一条依赖因此有三位消费者、两份真源：

| 消费者                                                                   | workspace 根                            | 锁                                               | 触发方式                                                             |
| ------------------------------------------------------------------------ | --------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------- |
| 宿主（`std-aio` 等）根工作区                                             | 宿主仓根                                | 宿主 `bun.lock`                                  | 本地开发；宿主把 `studio/packages/**` 当 workspace，不含 `plugins/*` |
| GitLab `verify`（`.gitlab-ci.yml` 的 `before_script` 与各 `--cwd` 脚本） | code-studio 仓根                        | `bun.lock`                                       | 每次 MR / main                                                       |
| 底座镜像 `build` 与 `runtime` 两层 `bun install`                         | `packages/plugin-foundation/std-studio` | `packages/plugin-foundation/std-studio/bun.lock` | main 的 `deploy:std-studio`                                          |

规则：

- 只改前端源码 / 组件 / 测试 → 与锁无关。
- 改**任何被镜像消费的清单**（`catalog:*` 条目、新增的 workspace 包、依赖在
  `dependencies` / `devDependencies` / `peerDependencies` 之间搬组）→ **两份锁都要更新**。
  `verify` 用仓根锁，抓不到镜像那份，漂移只会在 `deploy` 暴露；不要以为 verify 绿就没事。
- 锁一律交给 bun 重写（`bun install` 后提交），不手改条目：手改容易漏掉 `workspace` /
  `catalog` 展开与 `patchedDependencies` 段。

## 锁漂移的运维手册

### 症状对照

| 日志                                                                                                     | 真实含义                                                                      | 修法                                                              |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `error: patch file not found: 'patches/@smallwei%2Favue@3.10.0.patch'`                                   | 锁里缺 `patchedDependencies` 段，而 `package.json` 已声明；补丁文件本身在库里 | 跑一次不带 `--frozen-lockfile` 的 `bun install`，把它写进锁并提交 |
| `error: lockfile had changes, but lockfile is frozen` + `note: … is in different dependency groups in …` | 锁比 `package.json` 旧：换组、新增包、新增依赖之一                            | 重生成**对应那一份**锁（见下两节）                                |
| `Could not resolve host: gitlab.lyokm.cn`                                                                | 本机 DNS 一时解析失败（`192.168.31.182`），与锁无关                           | 重试 `git push`；`getent hosts gitlab.lyokm.cn` 能出 IP 即可      |

### 冷目录复现

先复现再动锁。复现只需**清单**：bun 解析只看 `package.json`，带上源码或 `node_modules`
反而会被工作树干扰，也可能写脏正在改的仓库。

```sh
P=packages/plugin-foundation/std-studio
rm -rf /tmp/probe && mkdir -p /tmp/probe/studio/packages
cd <code-studio 仓根>
find packages -name node_modules -prune -o -name package.json -print | while read -r f; do
  mkdir -p "/tmp/probe/studio/$(dirname "$f")"
  cp "$f" "/tmp/probe/studio/$f"
done
cp "$P/package.json" "$P/bun.lock" "/tmp/probe/studio/$P/"
cd "/tmp/probe/studio/$P" && bun install --frozen-lockfile --ignore-scripts
```

红（`lockfile had changes` 或 `patch file not found`）即复现，且不必跑完整条流水线。
仓根锁同理，只需把 `$P` 换成仓根、把复制范围换成仓根 `package.json` + `bun.lock`。

### 重生成与验证

```sh
cd /tmp/probe/studio/$P && bun install --ignore-scripts   # 重生成锁
diff <(git -C <仓根> show HEAD:$P/bun.lock) bun.lock | head -60
cp bun.lock <仓根>/$P/bun.lock
```

重生成的 diff 可能很大（陈旧条目会被清掉），逐段看完再回填。2026-12-22 那次实例：
清掉 224 条已下线功能包的条目、补齐 page-agent / 3DGS 需要的 `spark`、`onnxruntime-web`、
`three`、把 babel 8.x 预发布退回 7.29。

回填后**另开一个干净目录**，把 `Dockerfile` 的两条安装命令都跑一遍：

```sh
bun install --frozen-lockfile --ignore-scripts
bun install --production --filter std-studio --frozen-lockfile --ignore-scripts
```

两条都打印 `Checked … (no changes)` 才算修好。只验第一条不够：`deploy` 用的是带
`--production --filter` 的第二条，`iot-driver-ui` 那次就是只在第二条上炸。
