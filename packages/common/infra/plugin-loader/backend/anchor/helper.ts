/**
 * helper 文件的内容与解析锚点语义。
 *
 * ## 为什么需要它（实测口径，不是推断）
 *
 * `bun build --compile` 之后，产物里的 `import()` **并不是**解析不了裸包名：
 * 它会按 `process.cwd()` 找 `node_modules`。所以「编译产物 import 必失败」这个论断
 * 是错的。下面这张表是 2026-11-27 在 bun 1.4.2、`--target=bun-linux-x64` 上实测的：
 *
 * | 场景 | 结果 |
 * | --- | --- |
 * | 产物内 `import(变量说明符)`，cwd 有该包 | 成功，锚在 `process.cwd()` |
 * | 产物内 `import(字面量)` | 成功（说明不是「静态解析才特殊」） |
 * | 产物内 `import.meta.resolve('pkg')` | 成功，锚在 cwd |
 * | `createRequire(import.meta.url).resolve()` | 成功，但锚在**编译期**路径，换机即失效 |
 * | cwd 没有该包（systemd 默认从 `/` 启动） | 裸包名全失败，报错只提 `$bunfs/root/<产物名>` |
 * | 同一个二进制，运行期往 `<dir>/.plugins` 装插件再 import | **成功，无需重编译** |
 *
 * 于是 helper 的真正价值有两条，都不是「让 import 能跑」：
 *
 * 1. **把锚点从 cwd 挪到显式目录**：部署形态（systemd、Windows 服务、Desktop 包）
 *    的 cwd 不是一个可以约定的值；而「插件目录」是。
 * 2. **让报错可读**：缺包时 Bun 的报错会写 `imported from /<插件目录>/.plugins/resolve.mjs`，
 *    一眼能看出是「插件目录里缺依赖」，而不是「`/$bunfs/root/xxx` 里缺什么」。
 *
 * `createRequire(import.meta.url)` **不能**替代它：那条路把编译期路径烧进解析器，
 * 二进制换机以后指向一个不存在的目录（实测换机后 `ERR_MODULE_NOT_FOUND`，
 * 且消息里给的是编译机的绝对路径）。
 *
 * ## 为什么 helper 是「一个文件 + `.gitignore`」
 *
 * 解析锚点是**目录**，不是文件：`import.meta.resolve` 以 helper 自己所在的目录为起点
 * 往上找 `node_modules`。把 helper 放在插件目录里的 `.plugins/` 子目录，于是
 * 「插件目录」既是插件包的落点，也是依赖的查找起点 —— 装一个插件不需要动宿主的
 * `node_modules`，也不需要重启。
 */

/** helper 文件名（相对插件目录下的 `.plugins/`）。 */
export const RESOLVE_HELPER_NAME = "resolve.mjs"

/** 锚点目录名（相对插件目录）。以 `.` 开头，扫描插件时不会被当成插件包。 */
export const RESOLVE_HELPER_DIR = ".plugins"

/** `.gitignore`：插件目录是运行期产物，不进版本库。 */
export const HELPER_GITIGNORE = `# 由 @zjarlin/plugin-loader 自动创建：运行期插件与解析锚点都不进版本库
*
`

/**
 * helper 源码。
 *
 * **必须**是 `export default (specifier) => import.meta.resolve(specifier)`：
 * `import.meta.resolve` 的单参与双参形式在一处实现（Bun / Node 行为一致），
 * 而这里不能写 `await import(specifier)` —— 那样拿到的是模块命名空间，
 * 想让调用方决定「解析」还是「装载」就得多一层包装。
 *
 * `/* @vite-ignore *\/` 是给 bundler 看的：这行以字符串形式被写进文件，
 * 宿主自己的 Vite 构建若扫到它，不该尝试静态分析。
 */
export const HELPER_SOURCE = `// 由 @zjarlin/plugin-loader 生成，请勿手工修改。
// 唯一的职责：把「解析一个包」锚定在本目录，而不是进程 cwd。
export default (specifier) => import.meta.resolve(specifier)
`

/** 解析函数：把模块说明符变成 URL（`file:` / `node:` / `data:`）。 */
export type ModuleResolve = (specifier: string) => string
