import type { ModelCommand, RelationCommand, RelationCommandDissociateAction, RelationCommandRelationType } from '@generated/openapi/models'
import { RelationCommandDissociateAction as DissociateActions, RelationCommandRelationType as RelationTypes } from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

export function RelationEditor({ editable, models, relations, onChange }: Readonly<{
  editable: boolean
  models: ModelCommand[]
  relations: RelationCommand[]
  onChange: (relations: RelationCommand[]) => void
}>) {
  function update(index: number, patch: Partial<RelationCommand>) {
    onChange(normalize(relations.map((relation, relationIndex) => relationIndex === index ? { ...relation, ...patch } : relation)))
  }
  return (
    <section className="relation-editor">
      <header className="resource-section-heading"><strong>关联</strong>{editable && <CatalogIconAction elementKey="studio.library.model.relation.create" onClick={() => onChange(normalize([...relations, createRelation(relations.length, models[0])]))} />}</header>
      {relations.map((relation, index) => <div className="relation-definition" key={relation.id ?? `${relation.relationCode}:${index}`}>
        <DataTable ariaLabel="模型关联" columns={[{ key: 'relationCode', header: '代码', cell: (_, row) => <Input aria-label="关联代码" disabled={!editable} onChange={(event) => update(row.__index, { relationCode: event.target.value })} required value={row.relationCode} /> }, { key: 'label', header: '名称', cell: (_, row) => <Input aria-label="关联名称" disabled={!editable} onChange={(event) => update(row.__index, { label: event.target.value })} required value={row.label} /> }, { key: 'relationType', header: '类型', cell: (_, row) => <SelectField ariaLabel="关联类型" disabled={!editable} onChange={(value) => update(row.__index, { relationType: value as RelationCommandRelationType })} options={Object.values(RelationTypes).map((type) => ({ value: type, label: type }))} value={row.relationType} /> }, { key: 'targetModelId', header: '目标模型', cell: (_, row) => <SelectField ariaLabel="关联目标模型" disabled={!editable} onChange={(value) => { const target = models.find((model) => String(model.id) === value); update(row.__index, { targetModelId: target?.id ?? null, targetModelCode: target?.modelCode ?? null }) }} options={[{ value: '', label: '使用目标模型代码' }, ...models.filter((model) => model.id != null).map((model) => ({ value: String(model.id), label: `${model.name} (${model.modelCode})` }))]} value={row.targetModelId == null ? '' : String(row.targetModelId)} /> }, { key: 'id', header: '操作', cell: (_, row) => editable ? <CatalogIconAction elementKey="studio.library.model.relation.delete" onClick={() => onChange(normalize(relations.filter((_, relationIndex) => relationIndex !== row.__index)))} variant="destructive" /> : null }]} data={[{ ...relation, __index: index }]} emptyText="尚未配置关联" getRowId={(row) => String(row.id ?? row.__index)} />
        <div className="relation-detail-grid">
          <label>目标模型代码<Input aria-label="目标模型代码" disabled={!editable} onChange={(event) => update(index, { targetModelCode: event.target.value || null, targetModelId: null })} value={relation.targetModelCode ?? ''} /></label>
          <label>Join 列<Input aria-label="关联 Join 列" disabled={!editable} onChange={(event) => update(index, { joinColumn: event.target.value || null })} value={relation.joinColumn ?? ''} /></label>
          <label>Mapped By<Input aria-label="关联 Mapped By" disabled={!editable} onChange={(event) => update(index, { mappedBy: event.target.value || null })} value={relation.mappedBy ?? ''} /></label>
          <label>Join Table<Input aria-label="关联 Join Table" disabled={!editable} onChange={(event) => update(index, { joinTable: event.target.value || null })} value={relation.joinTable ?? ''} /></label>
          <label>本端外键列<Input aria-label="关联本端外键列" disabled={!editable} onChange={(event) => update(index, { joinTableJoinColumn: event.target.value || null })} value={relation.joinTableJoinColumn ?? ''} /></label>
          <label>目标端外键列<Input aria-label="关联目标端外键列" disabled={!editable} onChange={(event) => update(index, { joinTableInverseColumn: event.target.value || null })} value={relation.joinTableInverseColumn ?? ''} /></label>
          <label>过滤列<Input aria-label="关联过滤列" disabled={!editable} onChange={(event) => update(index, { joinTableFilterColumn: event.target.value || null })} value={relation.joinTableFilterColumn ?? ''} /></label>
          <label>过滤值（逗号分隔）<Input aria-label="关联过滤值" disabled={!editable} onChange={(event) => update(index, { joinTableFilterValues: event.target.value.split(',').map((value) => value.trim()).filter(Boolean) })} value={(relation.joinTableFilterValues ?? []).join(', ')} /></label>
          <label>级联策略<SelectField ariaLabel="关联级联策略" disabled={!editable} onChange={(value) => update(index, { dissociateAction: value as RelationCommandDissociateAction })} options={Object.values(DissociateActions).map((action) => ({ value: action, label: action }))} value={relation.dissociateAction ?? DissociateActions.NONE} /></label>
          <CheckboxField checked={relation.required ?? false} disabled={!editable} label="必填" onChange={(checked) => update(index, { required: checked })} />
          <CheckboxField checked={relation.createWritable ?? false} disabled={!editable} label="新增可写" onChange={(checked) => update(index, { createWritable: checked })} />
          <CheckboxField checked={relation.updateWritable ?? false} disabled={!editable} label="修改可写" onChange={(checked) => update(index, { updateWritable: checked })} />
          <CheckboxField checked={relation.listVisible ?? false} disabled={!editable} label="列表显示" onChange={(checked) => update(index, { listVisible: checked })} />
          <CheckboxField checked={relation.formVisible ?? false} disabled={!editable} label="表单显示" onChange={(checked) => update(index, { formVisible: checked })} />
        </div>
      </div>)}
      {!relations.length && <div className="resource-empty">尚未配置关联</div>}
    </section>
  )
}

function createRelation(index: number, target?: ModelCommand): RelationCommand {
  return { orderNo: index + 1, relationCode: `relation${index + 1}`, label: `关联 ${index + 1}`, relationType: RelationTypes.MANY_TO_ONE, targetModelId: target?.id ?? null, targetModelCode: target?.modelCode ?? null, joinColumn: null, mappedBy: null, joinTable: null, joinTableJoinColumn: null, joinTableInverseColumn: null, joinTableFilterColumn: null, joinTableFilterValues: [], dissociateAction: DissociateActions.NONE, required: false, createWritable: true, updateWritable: true, listVisible: true, formVisible: true }
}

function normalize(relations: RelationCommand[]): RelationCommand[] {
  return relations.map((relation, index) => ({ ...relation, orderNo: index + 1 }))
}
