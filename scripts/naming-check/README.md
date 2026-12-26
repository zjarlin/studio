# naming-check：包名 kebab、组件名 Pascal、目录名不带大写

`vue-component-convention.md` §3.1 要求「命名一致」，但一致到什么形状一直是口头的。结果是同一个
`frontend/components/` 下 `DictTag/`（Pascal 目录）与 `ai-agent-chat/`（kebab 目录）并存：读 import 的人
无法判断哪一种是「对的」，也没法在评审里稳定地指出错在哪。这个门禁把那句话变成五条可机械判定的规则。

**分工只有一句：目录与包名是包标识，用 kebab-case 且不含大写；组件名是类型名，用 PascalCase。**

第 1 条还要求 **`@zjarlin/<x>` 的 `<x>` 必须等于所在目录名**（`@zjarlin/system-post` 住在 `system-post/` 里）。
目录名是 `file:` 依赖、`--filter` 与 CI 缓存键用的名字，包名是 import 说明符用的名字；两个名字各写一份，
改一处漏一处就会留下两个名字对不上的包。`new-package` 生成时同样按这条拦。

## 五条判据

| # | 检查对象 | 规则 | 反例 |
| --- | --- | --- | --- |
| 1 | 包名 | `package.json` 的 `name`（`scope/name` 两段）**与它所在的目录名**都是 kebab，且 `@zjarlin/<x>` 的 `<x>` 等于目录名 | `@zjarlin/iotAlert-ui`、`packages/biz/IotAlertUi/`、`@zjarlin/scada-editor` 放在 `scada-2d/` |
| 2 | 组件目录 | `components/<dir>/` 与 `components/high-level/<dir>/` 都是 kebab（`dict-tag/`） | `components/DictTag/` |
| 3 | `.vue` 文件名 | Pascal（`DictTag.vue`），`index.vue` 只留给文件式路由视图 | `dict-tag/dict-tag.vue` |
| 4 | 声明一致 | `defineOptions({ name })` 等于文件名；单组件目录里 `kebab(文件名) === 目录名` | `dict-tag/DictTag.vue` 里写 `name: 'DictTagItem'` |
| 5 | 服务模块 / 视图目录 | `<...>/system-services/**` 与 `<...>/views/**` 的每一层目录名不含大写字母 | `system-services/system/sms/smsChannel/`、`views/infra/fileConfig/` |

第 4 条的「单组件目录」判据是目录里**只有一个** `.vue`。多 `.vue` 的目录是命名空间
（`ai-agent-chat/` 下有 `Panel` / `Launcher` / `List`），目录名描述这一组能力，不与某一个文件同名。

## 为什么目录是 kebab 而组件是 Pascal

目录要出现在**包标识**的位置：`package.json` 的 `exports` 子路径、`@ui-kit/components/dict-tag` 这种 import
说明符、`bun run --filter` 参数、部署脚本与邮件里的常量。这些地方依赖「小写连字符」的既有约定，大小写敏感
的文件系统上还会因为一个字母的差异产生两份目录。组件名则相反，它出现在 `<script setup>` 的导入绑定、
DevTools 组件树、`<KeepAlive :include>` 与文档里，是**类型名**，Pascal 才是 Vue 生态的默认读法。

两者不同名不是不一致：`dict-tag/` ⇄ `DictTag.vue` 之间差的只是一个确定的可逆变换 `kebabOf()`，
门禁替你把这条变换钉死在两个方向上。

包名同理有**两个写法**，第 1 条两个都查：`package.json` 的 `name` 决定 import 说明符与
`exports` 子路径，目录名决定 `file:` 依赖路径、`--filter` 参数和 CI 缓存键。只查 `name`
会留下 `packages/biz/IotAlertUi/` 这种「说明符是对的、路径是错的」半改名状态——
它在 bun 的 workspace 解析里能装上，在 grep 旧名字时却找不到，最难排查。

第 1 条还有一条边界：`components/` 目录下**带 `package.json`** 的子目录是包、不是组件命名空间
（包分组目录现在也叫 `packages/common/components/`，`canvas-kernel` 等子包住在里面），
所以它归第 1 条管名字，不进第 2 条的组件目录统计。

第 5 条是同一个理由的延伸，管两棵树：

- `@ui-kit/system-services/system/sms/sms-channel` 里每一段目录名都是包标识，其中一段带大写就让同一条
  import 在大小写敏感与不敏感的文件系统上解析到两个位置。
- `frontend/views/infra/file-config/` 里每一段目录名都进**页面键**：`component` 就是
  `<视图目录>/<文件名>`，它是 `virtual:page-catalog` 里 `pages[component]` 的键，也是后端
  `system_menu.component` 的值。目录名带大写，就等于页面键带大写，改一次要连库带前端一起动。

组件目录已经由第 2 条要求得更严（kebab），所以第 5 条不重复收集 `components/**`——同一条错报两遍
只是让输出变长。

## 用法

```bash
# 在应用仓库根（含 studio/）
node studio/scripts/naming-check/cli.mjs [appRoot]

# 回归测试（21 条，含每条规则的坏样例）
node --test studio/scripts/naming-check/tests/index.test.mjs
```

只读，不写任何文件；有问题时打印「文件:行内路径 + 为什么错 + 正确写法」并以 1 退出。
挂进 `bun run test`（`test:naming`），排在 `test:component-docs` 之后——文档门禁先判结构与文档是否齐全，
命名门禁再判这些已存在的单元名字对不对，两条都过才允许提交。

## 扫描范围

`SCAN_ROOTS`：`studio/packages`、`ui/src`、`ui/scripts`、`backend-ts/src`、`backend-ts/scripts`。
跳过 `node_modules`、`dist`、`build`、`.git`、`.turbo`、`coverage`、`artifacts`、`target`。

包名检查看全部 `package.json`；组件目录只在 `components/` 之后取一层（`high-level/` 允许再取一层），
`components/src` / `docs` / `assets` 视为组件内部结构而不是组件；第 5 条收 `system-services/` 与 `views/`
下的每一层目录。

## `views/**` 那笔债已经还掉了（2026-11-25）

`frontend/views/**` 曾经是第 5 条的唯一例外：那 6 个目录名不是随手起的，而是**页面键**——
`system_menu.component` 的值就是 `<视图目录>/index`，`iot-*` 的两个则由包内 `pages.ts` 的页面清单注册。
当时把这条记成「独立迁移」放行，理由是改名要一次做完四件事：目录改名、一条改库值的 PG + SQLite 迁移、
前后端同一次发布、同步所有引用。

**这套动作已经完整做过一遍，别再开豁免。** 现在这 6 个目录都是 kebab：

| 旧目录 | 新目录 | 库里的 `component` |
| --- | --- | --- |
| `views/infra/apiAccessLog` | `views/infra/api-access-log` | `infra/api-access-log/index` |
| `views/infra/apiErrorLog` | `views/infra/api-error-log` | `infra/api-error-log/index` |
| `views/infra/fileConfig` | `views/infra/file-config` | `infra/file-config/index` |
| `views/system/tenantPackage` | `views/system/tenant-package` | `system/tenant-package/index` |
| `views/IotDeviceData` | `views/iot-device-data` | 不入库（后端 `menu.enabled: false`，按 component 直连） |
| `views/IotDriverBinding` | `views/iot-driver-binding` | 不入库（同上，无 `v-meta`） |

库值由 `backend-ts/migrations/host/{postgres,sqlite}/V20261125_100000__menu_component_kebab_case.sql`
改（已应用的迁移不能回改，否则 Flyway checksum 校验直接红）。**只改 `component`，不动 `path`**：
`path` 是 URL（`/infra/apiAccessLog`），改它会让收藏夹、页签恢复和外部文档里的地址一起失效，是另一件事。

顺带记住这条经验的形状：页面目录名不是「内部目录」，它会被写进数据库。所以它必须在**第一次**落地时
就是 kebab——`IotDeviceData/` 这种生成器带过来的身份，越早改越便宜。

## 迁移一个已有组件

```bash
# 目录改名（保持文件 Pascal），组件内部相对导入多一层/少一层要注意
git mv packages/common/ui-kit/frontend/components/DictTag \
       packages/common/ui-kit/frontend/components/dict-tag

# 同步五处：包 exports、全部 import 说明符、包级 README 索引、
# 组件截图用例（ui/scripts/component-shots/cases/catalog.mjs）、组件 README 用法示例
node studio/scripts/naming-check/cli.mjs   # 到这里应当已经通过
```

## 不做的事

- 不判断名字好不好听、是否该拆：那是评审与 `simplify-codebase` 的事。
- 不检查 `system/` `biz/` 组件的业务名词（`DictTag`、`UserSelect`）：那条在 `vue-component-convention.md`
  §3.1 第 2 条，靠人工与 `frontend-architecture-check` 的职责判断，不能靠正则。
