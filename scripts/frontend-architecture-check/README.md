# 前端分层门禁（frontend-architecture-check）

页面只渲染，契约归 `shared`，HTTP 默认实现归 `backend`，页面用 `injectService` 取实现。

## 为什么需要它

页面里各写各的 `interface` 与 `import request from '@ui-kit/http'`，代价不在写的那一刻：

```
改造前的典型形状（同一份后端契约被镜像三次）
  iot/device/index.vue      interface DeviceVO { id: string; name: string }   ← 复制 1
  iot/device/DeviceForm.vue interface DeviceVO { id: string; name: string }   ← 复制 2
  iot/alert/index.vue       interface DeviceVO { id: string }                 ← 复制 3（漏字段）
```

三份都不会因为后端改字段而报错（接口返回 `any`），只能靠人肉 grep。而直连传输层的页面
绑定了「宿主装了哪个 HTTP 门面」，换宿主、换演示数据、换 Electron sidecar 都要改页面。

## 检查规则

| # | rule | 判据 |
| --- | --- | --- |
| 1 | `vue-type-declaration` | `.vue` 的 `<script lang="ts">` **顶层**不得出现 `interface` / `type` / `enum` / `class` / `namespace` / `declare module` |
| 2 | `vue-transport-import`、`vue-direct-request` | `.vue` 不得 import 传输层（`@ui-kit/http`、`@ui-kit/config/axios`、`axios`、`ofetch`、`ky`），不得调用 `request.get(...)` / `fetch(...)` 一类请求方法 |
| 3 | `package-missing-shared`、`package-missing-di` | 包内出现 HTTP 调用时，清单必须同时导出 `./shared`（契约）与 `./di`（`backend/di.ts` 默认实现） |
| 4 | `host-token-ownership` | `cordis-ext` 不定义或转导 `HOST_*` 和宿主端口，不反向依赖功能包；全局 symbol 只使用桥自己的 `zjarlin.di.*` 命名空间。功能包从自己的 `shared` 发布契约。 |

判定用 TypeScript AST（宿主 `ui/node_modules/typescript`，与 `vue-tsc` 同一份编译器），
所以注释里写反例不会误报，`import type { X } from '...'` 也不会被当成类型声明。

### 为什么第 1 条只看「顶层」

函数体里的参数注解、`as` 断言是实现细节；把每个局部注解都赶进 `shared`，会把 `shared`
反向耦合到组件内部实现（例如 `InstanceType<typeof LocalComponent>`）。门禁只管可机械判定、
且确实造成重复契约的那一层：模块级声明。

组件私有的派生类型（`type Row = (typeof rows)[number]`）留在组件同切片的 `types.ts`，
或在组件里就地内联；不要为了过门禁把它塞进 `shared`。

## 例外台账

存量迁移期允许例外，写在 `baseline.json`：

```json
{
  "exceptions": [
    {
      "rule": "vue-type-declaration",
      "file": "studio/packages/biz/example/frontend/views/example/index.vue",
      "symbol": "ExampleVO",
      "reason": "该页面下一批迁移，接口仍在变动",
      "plan": "契约稳定后移到 shared/index.ts 并改用 injectService"
    }
  ]
}
```

- 缺 `reason` 或 `plan` 直接判台账损坏（退出码 2）。
- 代码合规后例外仍留着，会被报成「已失效」，必须删掉。
- `symbol` / `line` 可选：不写时按 `file + rule` 豁免该文件该规则的全部命中。

## 用法

```bash
# 应用仓库根；非 0 即中断构建
node studio/scripts/frontend-architecture-check/cli.mjs
# 结构化输出（分批整改时按 package 聚合）
node studio/scripts/frontend-architecture-check/cli.mjs . --json
# 首批登记：把当前全部违规写进 baseline.json
node studio/scripts/frontend-architecture-check/cli.mjs . --update-baseline
# 门禁自身回归（16 条夹具，含 4 条负样本）
node --test studio/scripts/frontend-architecture-check/index.test.mjs
```

## 标准迁移路径

1. 把页面里的模型搬到该功能包 `shared/index.ts`，同时把服务写成抽象类（抽象类即运行时 token）。
2. 新建 `backend/di.ts`，用 `@Single(Service)` 写 HTTP 默认实现（`import request from '@ui-kit/http'`）。
3. 清单加 `./shared` 与 `./di` 导出；`virtual:cordis-plugins` 会自动发现 `./di`。
4. 页面改成 `requireService(Service)`，删除本地的类型与 `request` 引用。
5. 跑门禁与该包测试；删除对应例外。

## 不做

- 不改后端协议与数据库迁移。
- 不把组件私有派生类型搬进 `shared`。
- 不重写页面交互与视觉；行为验收仍由 `ui/scripts/verify-*.mjs` 与 `ui` 的 `npm test` 负责。
