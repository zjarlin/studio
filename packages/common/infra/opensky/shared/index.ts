/**
 * OpenSky 通用桌面操控能力入口。
 *
 * 这里只暴露与宿主无关的动作规范化、坐标换算、定位和安全分类；真正的系统截屏与输入注入在
 * Electron 桌面壳内运行，由 `@zjarlin/opensky/desktop-runtime` 提供给桌面安装器打包。
 */
export * from './actions.ts'
export * from './coordinates.ts'
export * from './grounding.ts'
export * from './safety.ts'
