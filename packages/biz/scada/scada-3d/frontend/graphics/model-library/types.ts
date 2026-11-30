/**
 * 模型素材库的共享类型。
 *
 * `ModelInfo` 是「加载完成回报的模型统计」这一份契约：`ModelViewport.vue` 产出它
 * （`@loaded` 事件的载荷），`ModelLibrary.vue` 的信息面板消费它。两处各写一份
 * `interface` 时字段一改就有一份是错的，而 `vue-tsc` 因为事件载荷是自定义 emit
 * 不会报错 —— 所以它住在这里，两侧 `import type`。
 *
 * 页面层（`.vue`）不得声明 `interface` / `type`：`studio/scripts/frontend-architecture-check`
 * 的 `vue-type-declaration` 规则逐条判定，命中即失败。这里的落点与
 * `symbol-library-types.ts` 同一形态（同切片 `types.ts`），不是 `shared/`：
 * 它依赖 `three` 的包围盒语义（长边 2.0 的素材规范），是这一层的私有知识。
 */
export interface ModelInfo {
  meshes: number
  geometries: number
  materials: number
  textures: number
  triangles: number
  vertices: number
  /** 包围盒长边，单位与模型自身一致（素材规范是长边 2.0）。 */
  size: [number, number, number]
  animations: string[]
}
