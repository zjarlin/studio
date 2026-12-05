# 生产「在 VS Code 打开」：扩展 URI handler（`editorLink`）

> 从包根 `AGENTS.md` 迁出。

生产站点跑在服务器上，浏览器拿不到本机文件系统，也没有 `/__open-in-editor`。唯一可行通道是编辑器协议，
由宿主通过 `installDevTools({ editorLink })` 传进来（拾取器懒加载时才用到）。

**语义只有一条：永远由当前这台电脑的 VS Code 打开。** 配置里的多条不是「多个目标机器」，
而是同一份仓库的**两处落点**：本地 clone 的工程根，或 Remote-SSH 的远程开发目录
（文件在远程机器上，窗口仍在本地）。`root` 是工程根绝对路径，编辑器再拼相对路径。

```ts
// 宿主：本地 clone 与 Remote-SSH 远程目录是两个不同的 root，各写一条
await installDevTools({
  editorLink: [
    { id: 'local', label: '本地项目路径',
      base: 'vscode://zjarlin.zj-opener/open', root: '/Users/me/proj' },
    { id: 'remote-okm182', label: '远程开发项目路径（okm182）',
      base: 'vscode://zjarlin.zj-opener/open', root: '/opt/app', remote: 'okm182' }
  ],
  viteBase: 'ui'
})
```

`base` 一律是扩展 URI handler（`vscode://zjarlin.zj-opener/open`），远程工程路径额外写 `remote`；
`vscode://file` / `vscode://vscode-remote/...` 这两种**自带**形态仍被 `isEditorProtocolBase()` 识别、
按路径拼接（`editorFolderUrl` / `editorLinkUrl` 的旧行为保留），但它们只能开文件不能设工程根，
生产拾取卡片不要用。

- **多条路径只出一个入口**：卡片上一颗「在 VS Code 打开」+ 一个工程路径选择器（选择器是
  `element-picker` 的 `select.project`）。并排摆 N 颗按钮会让用户猜哪个是正路。
- 文案写「本地项目路径 / 远程开发项目路径」，不要写成「在哪台机器打开」——打开动作始终发生在本机。
- 选过即记住（`localStorage` `zjarlin:editor-project`，按 origin 隔离）：下次默认就走那条。
  **不要**按 `location.hostname` 猜——那只表示页面从哪台机器发出来，与这份代码落在哪个目录无关
  （局域网里 macbook 和 macmini 都用 `192.168.31.151:5179` 访问）。
- `id` 必须稳定（文案会改）；省略时退回 `label`，再退回 `base+root`。

- `root` 是**编辑器那一侧**的工程根绝对路径，与 CI 构建目录无关；数组第一项是点组件链时的默认路径。
- 按钮必须是真实 `<a href>`：Chrome 只承认用户手势驱动的外部协议导航，`window.location.href = 'vscode://…'`
  会被静默丢弃（表现：点了没反应）。组件链里的「点一下跳过去」也用临时 `<a>` + `click()`。
- 第一次点会弹「是否允许打开 Visual Studio Code」，允许后同源不再询问。
- **必须用 VS Code 扩展的 URI handler，不要用 `vscode://file/…`**：自带文件深链只把文件塞进窗口，
  不设资源管理器根目录（左侧「无打开的文件夹」）；而浏览器一次用户手势只允许拉起**一次**外部协议，
  所以「先开工程、再开文件」两步必然被拦。正解是单条
  `vscode://zjarlin.zj-opener/open?root=…&file=…&line=…&column=…[&remote=…]`：
  扩展在**一次**调用里 `vscode.openFolder(forceNewWindow: true)` 再 `reveal` 到行列。
  源码与安装脚本在 `element-picker/opener/`（全平台通用，无原生代码）。
  卡片上因此**只有一颗**「在 VS Code 打开」，不再有「打开工程」按钮。
- 扩展未安装时点击无反应（VS Code 会提示「无法安装扩展」）。卡片对自定义协议显示安装提示，
  别把它当成链接坏了。
- 这一条**不是** Vite 的 `openInEditor`：没有 HMR、没有 Vite Inspect，只负责拉起本机编辑器并在 `行:列` 定位。
  工程根必须由宿主显式给（浏览器侧猜不出「本地项目路径还是远程开发项目路径」）。
