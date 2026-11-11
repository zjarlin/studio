# 功能包自包含门禁（feature-package-check）

一个功能 = 一个包 = 装一个依赖就完整组装。

应用里的页面功能必须整包交付：`package.json` + `pages.ts` + `src/`。页面、API、类型、
composable、纯函数与测试都落在同一个包的 `src/views/<切片>/` 内；跨切片与宿主只认
`views/<切片>/public.ts` 这份导出面。

## 为什么需要它

规范早就写了这条，但技术上只约束了「页面目录叫什么」。于是同一份实现被拆成平行目录各放一半：

```
特效件（历史坏法：改之前）
  studio/packages/biz/iot/src/api/iot/alert/{config,record}/index.ts   ← API
  studio/packages/biz/iot/src/api/iot/push-recipient/index.ts          ← API
  studio/packages/biz/iot/src/views/iot/alert/**                       ← 页面
  studio/packages/biz/iot/src/features/alarm/**                        ← 通道/纯函数
```

装 `@zjarlin/iot-ui` 并不等于装上告警。换一个宿主（比如 water-treatment）就得把这些目录
再拼一遍，拼错一处就是白屏或静默不注册。

## 六条判定

| # | 规则 | 典型坏法 |
| --- | --- | --- |
| 1 | 包清单契约：`exports['./pages']` → 包根 `pages.ts`，页面在 `<包>/src/views` | 入口指到 `src/pages.ts`，`discoverPagePackages` 静默跳过 |
| 2 | 半成品包：有 `src/views` 就必须有 `package.json` 且导出 pages | 文件搬走了、清单没搬，看着像包实际发现不到 |
| 3 | 依赖声明：用到 `@ui-kit/*`、`@zjarlin/system-api/*`、别的功能包别名，必须写进本包清单 | 只装这一个包的宿主装不起来 |
| 4 | 平行目录：`src/views/<切片>` 用到的同包实现只服务这一个切片 → 搬进切片内 | `src/api/iot/alert` 与 `views/iot/alert` 各一半 |
| 5 | 跨切片直连：`views/<A>` 只能引 `views/<B>/public.ts` | 伸手进对端内部文件，重排目录就崩 |
| 6 | 悬空引用：相对路径 / 别名路径必须解析到真实文件 | 搬家后没改 import |

「共享」只认**包外的真实调用方**：包内单切片独占不叫共享，只是没搬完。

## 用法

```bash
# 在应用仓库根（含 studio/ 与 ui/）
node studio/scripts/feature-package-check/cli.mjs
bash studio/scripts/verify-submodule-pin.sh
```

两个都是只读脚本，非 0 即中断构建。CI 里已经是独立步骤（见 `.teamcity-*/settings.kts` 的
「前端静态门禁」），本仓库自身也用 `pnpm run test:feature-package` 覆盖夹具回归。

## 子模块 pin 为什么也要查

2026-11-11 的事故：父仓 `main` 的 `studio` gitlink 指向的提交没推送到共享远端。干净 agent 上
`git submodule update --init` 直接失败；本地则因为工作树里留着上一轮的文件，看起来「一切正常」。
推送顺序有硬要求：**先推 studio，再推父仓的 gitlink**。

## 新增功能包

1. 建 `studio/packages/biz/<功能>/`：`package.json`（`exports['./pages'] = './pages.ts'`）+
   `pages.ts`（`import.meta.glob('./src/views/**/*.{vue,tsx}')`）+ `src/views/<切片>/`；
2. 切片内自带 `api.ts`、类型、composable、测试；对外只经 `public.ts` 导出；
3. 宿主 `ui/package.json` 加一条依赖，`vite.config.ts` / `tsconfig.json` 加一条别名
   （前缀相同的别名必须长的在前，`@iot-alert/` 写在 `@iot/` 之前）；
4. 跑一次本门禁：0 项才算「装一个依赖就完备组装」。
