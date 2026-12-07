// 全仓唯一的包管理器是 bun（根 `package.json` 的 `packageManager: bun@1.4.2`）。
//
// 这份实现被两处入口共用：仓库根 `scripts/assert-package-manager.mjs`（`preinstall`）
// 与 `ui/scripts/assert-package-manager.mjs`（`ui/package.json` 的 `preinstall` / `prebuild` /
// `pretest`）。为什么不用文档约束而用脚本：
//
//   * 本仓的依赖是 **bun workspaces + 根 `bun.lock` 一棵树**（`bunfig.toml` 里
//     `linker = "hoisted"`）。npm 会在 `ui/` 与仓库根各写一份 `package-lock.json`，
//     pnpm 会另起一棵 `.pnpm` 硬链树；两棵树里的 `vue` / `element-plus` 不是同一份模块
//     实例，症状是 SSR 报 `Cannot convert object to primitive value`、浏览器报
//     `Cannot read properties of null (reading 'ce')`。
//   * `workspace:*` 协议、`overrides`、hoisted 提升行为三家实现不一致。npm 装出来的树会让
//     studio 包的传递依赖整体解析不到（一片 TS2307），而这个失败发生在「装完之后」，
//     看上去像依赖缺失。
//   * 最坏的一种是「本地绿、CI 红」：锁文件被改写成另一套，`bun install --frozen-lockfile`
//     才报不一致，而报错指向的是版本号，不是包管理器。
//
// 没有 user agent（手动 `node scripts/assert-package-manager.mjs`、CI 里直接调用）时放行，
// 不制造假失败。
const PINNED = '1.4.5'

const INSTALL_HINTS = [
  '装 bun（版本与根 package.json 的 `packageManager` 一致：' + PINNED + '）：',
  '',
  '    宿主仓库:  bash scripts/ensure-bun.sh        # 装到 ~/.bun/bin、补 PATH，幂等',
  '               bash scripts/ensure-bun.sh --check # 只检查',
  '    studio 单独检出（没有上面那个脚本）:',
  '               curl -fsSL https://bun.sh/install | bash -s "bun-v' + PINNED + '"',
  '    Windows:   winget install Oven-sh.Bun',
  '               （或 PowerShell: irm https://bun.sh/install.ps1 | iex）',
  '',
  '  装完重开终端，`bun --version` 应该是 ' + PINNED + '。',
  '  **不要**用裸 `bun upgrade`：它装的是最新稳定版（实测会跳到 1.4.5，本仓要求 ' + PINNED + '）。',
  '  改回本仓版本只有一条路：宿主 `bash scripts/ensure-bun.sh`，或重跑上面的 install 脚本。'
]

/** `1.4.2` 这类版本串按数字比较；只比较前三段（bun 会带 `+<sha>` 后缀）。 */
export function compareVersions(left, right) {
  const parse = (value) =>
    String(value)
      .split(/[.+-]/)
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10) || 0)
  const a = parse(left)
  const b = parse(right)
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] < b[index] ? -1 : 1
  }
  return 0
}

/**
 * bun 版本下限。
 *
 * 为什么不钉死 `=== 1.4.2`：本机多半跟着 `bun upgrade` 走，每次小版本升级都要改这一行是
 * 噪音，而真正会打坏本仓的是**工作区协议与 hoisted 布局的行为差异**，那类差异只出现在
 * 大版本上。所以下限由 `engines.bun` 声明（根 `package.json`），这里只拒绝旧的。
 * CI（TeamCity / GitHub Actions）仍然钉死 1.4.2 —— 那里要的是可复现，不是最新。
 */
export const MINIMUM_BUN = '1.4.5'

/** 当前安装者（`npm` / `pnpm` / `yarn` / `bun`）；没有 user agent 时为空串。 */
export function installerName(environment = process.env) {
  return (environment.npm_config_user_agent ?? '').split('/')[0]
}

/**
 * 断言「这次安装是 bun 发起的」。
 *
 * @param {NodeJS.ProcessEnv} [environment]
 * @returns {{ ok: true } | { ok: false, report: string }}
 */
export function checkPackageManager(environment = process.env) {
  const name = installerName(environment)
  if (!name) return { ok: true }
  if (name === 'bun') {
    // 版本取自 user agent 而不是 `process.versions.bun`：bun 跑 `preinstall` 时会另起一个
    // **node** 子进程，那里 `process.versions.bun` 是 undefined（实测 1.4.2 也一样），
    // 拿它比较等于永远是「版本未知 → 放行」。UA 里的 `bun/1.4.2` 才是真话。
    const version = (environment.npm_config_user_agent ?? '').split(' ')[0].split('/')[1] ?? ''
    if (version === '' || compareVersions(version, MINIMUM_BUN) >= 0) return { ok: true }
    return {
      ok: false,
      report: [
        `✗ bun 版本过低：当前 ${version}，本仓要求 >= ${MINIMUM_BUN}。`,
        '',
        '宿主仓库里最省事：bash scripts/ensure-bun.sh（幂等，读 package.json 的版本）。',
        '或重跑安装脚本 —— 参数是**发布标签** `bun-v<版本>`，只写版本号会 404：',
        `  curl -fsSL https://bun.sh/install | bash -s "bun-v${PINNED}"`,
        '（`bun upgrade` 不带版本参数，它只会装最新稳定版，别用它改回本仓版本。）',
        '',
        '为什么是硬要求：workspace:* 协议解析与 hoisted 布局在旧版本上行为不同，',
        '装出来的树看着完整、studio 包的传递依赖却整体解析不到（一片 TS2307）。'
      ].join('\n')
    }
  }

  const consequence =
    name === 'npm'
      ? [
          'npm 会自己写一份 package-lock.json，且不认根 workspaces 的 workspace:* 映射：',
          'studio 包的依赖会装成 registry 版本或直接 404，本地看着装完了、跑起来是 TS2307。'
        ]
      : name === 'pnpm'
        ? [
            'pnpm 会另起一棵 .pnpm 硬链树，和根的 workspace 链接不是同一份；',
            '两棵树里各有一份 vue，运行期 provide/inject 与 instanceof 全部失配。'
          ]
        : [
            'yarn 同样会写出自己的锁文件，并绕开根 bun.lock 的提升结果。'
          ]

  return {
    ok: false,
    report: [
      `✗ 本仓统一用 bun workspaces，当前是 ${name}。`,
      '',
      ...INSTALL_HINTS,
      '',
      '然后在**仓库根**执行（不要进 ui/ 或 studio/ 单独装 —— 那会另起一棵树）：',
      '',
      '    bun install',
      '    bun run check          # 单实例断言 + 类型 + 单元测试 + lint + 格式 + 构建',
      '    bun run --cwd ui dev',
      '',
      ...consequence,
      '',
      `已经用 ${name} 装过的树可能处于半装状态：删掉仓库根、ui/、backend-ts/、studio/ 下的`,
      'node_modules 后重跑根 `bun install`。背景见 AGENTS.md「依赖与构建工具：全仓只认 bun」。'
    ].join('\n')
  }
}

/** CLI 入口：不合格时打印报告并以 1 退出。 */
export function assertPackageManager(environment = process.env) {
  const result = checkPackageManager(environment)
  if (result.ok) return
  console.error(result.report)
  process.exit(1)
}
