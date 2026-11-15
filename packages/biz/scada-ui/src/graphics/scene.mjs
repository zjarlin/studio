// 场景公共入口：核心渲染模型与组合图元校验在此装配。
// 组合模型依赖 scene-core，core 不认识组合；双向能力只在本 facade 汇合。
import { configureSceneCompositionValidator } from './scene-core.mjs'
import { validateCompositionScene } from './composition/model.mjs'

configureSceneCompositionValidator(validateCompositionScene)

export * from './scene-core.mjs'
