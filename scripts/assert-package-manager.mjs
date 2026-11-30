// studio 侧的安装守卫（`studio/package.json` 的 `preinstall`）。
//
// 两种检出形态都要拦：
//   - 宿主仓库里 studio 是 submodule：`import` 到同一个实现，文案与根完全一致；
//   - studio 单独检出（`zjarlin/studio`）：本目录就是唯一的工作区根，
//     这条守卫是那时**唯一**还在的包管理器门禁。
import { assertPackageManager } from './lib/package-manager.mjs'

assertPackageManager()
