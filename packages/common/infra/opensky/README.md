# OpenSky 桌面操控基础包

`@zjarlin/opensky` 是 Studio 的桌面视觉代理与系统操控基础包。它承接原先的 `visual-agent`
实现，并统一拥有从上游 OpenSky 引入的 MIT 桌面运行期，不再把副本放在桌面安装器插件里。

## 包含什么

- `shared/`：与宿主无关的动作契约、坐标换算、画面定位、安全分类和 OpenAI 兼容视觉代理网关。
- `desktop/desktop-control.cjs`：接入 Electron 的桌面控制内核，负责整批校验、会话隔离、取消、
  内容保护、输入穿透、键盘焦点保护和虚拟指针事件。
- `desktop/browser-control.cjs`：Browser Use 控制器。它在独立隔离浏览器窗口里通过 CDP 读取当前页面、
  分配 DOM 元素 ref、执行点击/输入/按键/滚动/前进后退，并把真实 DOM 点击位置发成预览层的虚拟指针事件。
- `desktop/preload.cjs`：只暴露窄接口 `window.stdDesktopControl` 与 `window.stdBrowserControl` 的预加载桥。
- `desktop/runtime-files.ts`：把桌面桥与 OpenSky 运行期打成文本映射，供桌面安装器在构建安装包时写入；
  主程序不读取安装器源码旁边的散文件。
- `vendor/opensky/`：固定提交的 OpenSky MIT 上游运行期，许可证与来源见其 `UPSTREAM.md`。

## 真实入口

- `@zjarlin/opensky` / `@zjarlin/opensky/shared`：通用动作与安全能力。
- `@zjarlin/opensky/gateway/openai-compat`：OpenAI 兼容的视觉代理网关。
- `@zjarlin/opensky/desktop-runtime`：桌面安装器的构建期依赖，导出 `DESKTOP_RUNTIME_FILES`。

普通浏览器不能直接获得系统级截屏和输入权限。页面助手只消费桌面壳通过预加载桥暴露的能力；
真正执行鼠标、键盘和截屏的是 Electron 主进程里的 `desktop-control.cjs`。

## Browser Use

`desktop/browser-control.cjs` 支持与 Computer Use 并行的 Browser Use，但它不移动系统鼠标：

- Web 页面运行在独立的 Electron `BrowserWindow` 里，使用内存隔离的 `opensky-browser` 分区，不写用户 cookie；
- `browser_observe` 通过 CDP 返回当前视口截图、URL、标题和可见可交互元素（带临时 `data-opensky-ref`）；
- `browser_act` 只接受 `navigate / click / type / press / scroll / back / forward / reload / wait`，点击和输入通过
  CDP `Input` 事件落到 DOM 元素，不接受任意 JavaScript 或非 http/https 地址；
- 预览里的虚拟指针由元素真实中心坐标和点击事件驱动；它是页面内的可视化提示，不是系统鼠标注入；
- 浏览器动作默认逐次确认，AI 开关与自动确认默认关闭；高风险 `effect` 始终需要确认。

页面助手通过 `window.stdBrowserControl` 使用这套能力；普通浏览器没有该预加载桥，不会显示浏览器操控入口。

## 归属约束

- OpenSky 运行期、桌面桥和打包映射只能在本包维护；桌面安装器通过包入口消费，不保留副本。
- `shared/` 不认识 Vue、页面助手、插件 SDK 或业务系统，保持 Node / Bun / 浏览器可复用。
- 不在本包内重新实现 PageAgent 的注册表、消息循环或页面工具；它仍是 `system-agent` 的 UI 层。
- 上游文件保持 MIT 许可原文，修改运行期前先看 `vendor/opensky/UPSTREAM.md`。

## 验证

```bash
bun test studio/packages/common/infra/opensky/tests
bun run --cwd studio/packages/common/infra/opensky typecheck
```

桌面安装器的构建器测试会继续检查生成出来的 Electron 壳是否拿到 `desktop/desktop-control.cjs`、
`desktop/preload.cjs` 和 `desktop/opensky/*`；真实 Windows/macOS 的权限与物理输入仍需在桌面会话中验收。
