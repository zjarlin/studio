# OpenSky 基础包 Agent 使用指南

`@zjarlin/opensky` 负责 Studio 的桌面视觉代理基础能力：动作契约、安全分类、兼容网关以及 Electron 桌面壳使用的 OpenSky MIT 运行期。

## 职责与边界

- `shared/` 是宿主无关的纯逻辑层：动作规范化、坐标、定位、安全策略、OpenAI 兼容网关。
  不要在这里 import Vue、Cordis、页面助手或插件 SDK。
- `desktop/` 是 Electron 桌面壳使用的控制内核与预加载桥。它需要系统截屏和鼠标键盘权限，
  只能在桌面壳主进程/沙箱预加载里运行，不能直接搬到普通浏览器页面。
- `desktop/browser-control.cjs` 是 Browser Use 边界：只能通过独立 `BrowserWindow` 的 CDP 操作页面，
  click/type 必须使用最近一次观察的 DOM `ref`，禁止任意脚本执行、非 http/https 地址和系统鼠标注入。
  预览虚拟指针只能由真实的元素/点击事件坐标驱动。
- `vendor/opensky/` 是上游 MIT 运行期快照；来源、固定提交和许可证见 `vendor/opensky/UPSTREAM.md`。
  不要在桌面安装器插件或其它目录另存一份运行期。
- 页面助手的 UI、状态机和工具注册仍在 `packages/system/system-agent`；本包只提供它调用的桌面能力，
  不反向依赖 `system-agent`。
- 桌面安装器插件只负责打包和生成 Electron 壳，通过 `@zjarlin/opensky/desktop-runtime` 取得文本映射；
  不要把 `vendor/opensky` 或 `desktop-control.cjs` 拷回插件。

## 公共入口

- `@zjarlin/opensky` / `@zjarlin/opensky/shared/*`：动作、坐标、定位、安全策略。
- `@zjarlin/opensky/gateway/openai-compat`：兼容 OpenAI Chat Completions 的视觉代理网关。
- `@zjarlin/opensky/desktop-runtime`：导出 `DESKTOP_RUNTIME_FILES`，供构建期写入桌面壳。

## 修改与验证

```bash
bun test studio/packages/common/infra/opensky/tests
bun run --cwd studio/packages/common/infra/opensky typecheck
```

修改 `desktop/desktop-control.cjs` 或 `desktop/preload.cjs` 后，还要在桌面安装器目录跑构建器回归，
确认生成出来的桌面壳仍包含预加载桥、OpenSky 运行期和 `koffi` 原生模块。真实操作系统权限与输入落点不能在单元测试里替代。
