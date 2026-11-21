/**
 * 点位模板编辑器的派生类型。
 *
 * 它们是「物模型文档的某个片段怎么摊成表格行」的组件私有知识，不是后端契约：
 * 契约本身（`ComponentProperty` / `ModelDocument`）在包级 `shared/`。
 * 放在同切片的 `assetTypes.ts`，避免把渲染细节塞进 shared 造成反向耦合。
 */

/** 物模型文档里单个属性的声明片段。 */
export interface ComponentPointSchema {
  title?: string
  readOnly?: boolean
  writeOnly?: boolean
}

/** 属性声明 + 它的键，表格一行。 */
export type ComponentPointRow = ComponentPointSchema & { key: string; title: string }
