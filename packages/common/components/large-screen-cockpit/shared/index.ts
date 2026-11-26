// 共享入口：类型 + 抽象端口 + 两条纯函数（归一化、选择解析）。
//
// `.ts` 只放类型与抽象类（编译后擦除，没有运行时行为可测）；`.mjs` 是可以被
// `node --test` 直接跑的规则实现，不需要 Vite / TS。
export type { CockpitChoice, CockpitConfig, CockpitOption, CockpitSelection } from './contracts.ts'
export { COCKPIT_CONFIG_ID, CockpitSelectionPort } from './contracts.ts'
export { EMPTY_COCKPIT_CONFIG, normalizeCockpitConfig, selectionOf } from './normalize.mjs'
export {
  resolveCockpitView,
  type CockpitCanvasLike,
  type CockpitForcedView,
  type CockpitView
} from './resolve.mjs'
