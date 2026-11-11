# HTML-in-Canvas：平台与版本矩阵

**负责人**：后端 + 桌面壳
**范围**：`studio/packages/common/cli/templates/desktop/package.json`（Electron 版本）、发布侧 CSP 与构建开关。
**不涉及**：画布合成逻辑（见 `../html-in-canvas-leafer/`）、命中测试（`../html-in-canvas-hittest/`）。

## 一句话结论

Chrome 157 起默认可用；Electron 要 **45 + `enable-experimental-web-platform-features`** 才有完整几何同步，
**46 起默认可用**。我们当前锁的 `44.4.5` 即使加 flag 也是半成品（能画、不能点），**必须升级**。

## 验收命令

```bash
# 版本矩阵复现（本机 /tmp 下的三个 Electron 已装好）
cd /tmp/hice/e46 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron /tmp/cuiprobe/run6.cjs
cd /tmp/hice/e44 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron /tmp/cuiprobe/run6.cjs --flag

# 当前项目锁的版本
grep '"electron"' studio/packages/common/cli/templates/desktop/package.json
```

## 明确不做

- 不依赖 origin trial 令牌（内部系统无公网域名，且 157+ 本来就不需要）。
- 不在 Android 上开启（上游报告过 renderer 崩溃，canvas-ui 也主动屏蔽 Android）。
