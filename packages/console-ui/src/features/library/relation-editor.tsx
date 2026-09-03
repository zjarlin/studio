import type { ModelCommand, RelationCommand, RelationCommandDissociateAction, RelationCommandRelationType } from '@generated/openapi/models'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { RelationCommandDissociateAction as DissociateActions, RelationCommandRelationType as RelationTypes } from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Button } from '@platform/ui/components/generated/shadcn/button'

import { applyRelationCode, applyRelationType, ownsJoinColumn } from './relation-rules'

const RELATION_TYPES = [
  { value: RelationTypes.MANY_TO_ONE, label: '多对一' },
  { value: RelationTypes.ONE_TO_MANY, label: '一对多' },
  { value: RelationTypes.ONE_TO_ONE, label: '一对一' },
  { value: RelationTypes.MANY_TO_MANY, label: '多对多' },
]

const DISSOCIATE_ACTIONS = [
  { value: DissociateActions.NONE, label: '不处理' },
  { value: DissociateActions.CHECK, label: '拒绝删除' },
  { value: DissociateActions.SET_NULL, label: '置空外键' },
  { value: DissociateActions.DELETE, label: '级联删除' },
  { value: DissociateActions.LAX, label: '宽松处理' },
]

export function RelationEditor({ editable, models, relations, onChange }: Readonly<{
  editable: boolean
  models: ModelCommand[]
  relations: RelationCommand[]
  onChange: (relations: RelationCommand[]) => void
}>) {
  function update(index: number, patch: Partial<RelationCommand>) {
    onChange(normalize(relations.map((relation, relationIndex) => relationIndex === index ? { ...relation, ...patch } : relation)))
  }

  function updateCode(index: number, relationCode: string) {
    onChange(normalize(relations.map((relation, relationIndex) => relationIndex === index
      ? applyRelationCode(relation, relationCode)
      : relation)))
  }

  function updateType(index: number, relationType: RelationCommandRelationType) {
    onChange(normalize(relations.map((relation, relationIndex) => relationIndex === index
      ? applyRelationType(relation, relationType)
      : relation)))
  }

  function updateJoinColumn(index: number, joinColumn: string) {
    const relation = relations[index]
    if (!relation) return
    update(index, {
      joinColumn: joinColumn || null,
      mappedBy: relation.relationType === RelationTypes.ONE_TO_ONE && joinColumn ? null : relation.mappedBy,
      dissociateAction: joinColumn ? relation.dissociateAction : DissociateActions.NONE,
    })
  }

  function updateMappedBy(index: number, mappedBy: string) {
    const relation = relations[index]
    if (!relation) return
    update(index, {
      mappedBy: mappedBy || null,
      joinColumn: relation.relationType === RelationTypes.ONE_TO_ONE && mappedBy ? null : relation.joinColumn,
      dissociateAction: mappedBy ? DissociateActions.NONE : relation.dissociateAction,
    })
  }

  function moveRelation(index: number, offset: -1 | 1) {
    const nextIndex = index + offset
    if (nextIndex < 0 || nextIndex >= relations.length) return
    onChange(normalize(reorder(relations, index, nextIndex)))
  }
  return (
    <section className="relation-editor">
      <header className="resource-section-heading"><strong>关联</strong>{editable && <CatalogIconAction elementKey="studio.library.model.relation.create" onClick={() => onChange(normalize([...relations, createRelation(relations.length, models[0])]))} />}</header>
      {relations.map((relation, index) => <div className="relation-definition" key={relation.id ?? `${relation.relationCode}:${index}`}>
        <DataTable ariaLabel="模型关联" columns={[{ key: 'relationCode', header: '代码', cell: (_, row) => <Input aria-label="关联代码" disabled={!editable} onChange={(event) => updateCode(row.__index, event.target.value)} required value={row.relationCode} /> }, { key: 'label', header: '名称', cell: (_, row) => <Input aria-label="关联名称" disabled={!editable} onChange={(event) => update(row.__index, { label: event.target.value })} required value={row.label} /> }, { key: 'relationType', header: '类型', cell: (_, row) => <SelectField ariaLabel="关联类型" disabled={!editable} onChange={(value) => updateType(row.__index, value as RelationCommandRelationType)} options={RELATION_TYPES} value={row.relationType} /> }, { key: 'targetModelId', header: '目标模型', cell: (_, row) => <SelectField ariaLabel="关联目标模型" disabled={!editable || !models.length} onChange={(value) => { const target = models.find((model) => String(model.id) === value); update(row.__index, { targetModelId: target?.id ?? null, targetModelCode: target?.modelCode ?? null }) }} options={[{ value: '', label: '使用目标模型代码' }, ...models.filter((model) => model.id != null).map((model) => ({ value: String(model.id), label: `${model.name} (${model.modelCode})` }))]} value={relationTargetValue(row, models)} /> }, { key: 'id', header: '操作', cell: (_, row) => editable ? <div className="table-cell-actions"><Button aria-label="上移关联" disabled={index === 0} onClick={() => moveRelation(index, -1)} size="icon-sm" title="上移关联" type="button" variant="ghost"><ArrowUp /></Button><Button aria-label="下移关联" disabled={index === relations.length - 1} onClick={() => moveRelation(index, 1)} size="icon-sm" title="下移关联" type="button" variant="ghost"><ArrowDown /></Button><CatalogIconAction elementKey="studio.library.model.relation.delete" onClick={() => onChange(normalize(relations.filter((_, relationIndex) => relationIndex !== row.__index)))} variant="destructive" /></div> : null }]} data={[{ ...relation, __index: index }]} emptyText="尚未配置关联" getRowId={(row) => String(row.id ?? row.__index)} />
        <FieldGroup className="relation-detail-grid">
          <Field data-disabled={!editable}><FieldLabel>目标模型代码</FieldLabel><Input aria-label="目标模型代码" disabled={!editable} onChange={(event) => update(index, { targetModelCode: event.target.value || null, targetModelId: null })} value={relation.targetModelCode ?? ''} /></Field>
          <Field data-disabled={!editable || (relation.relationType !== RelationTypes.MANY_TO_ONE && relation.relationType !== RelationTypes.ONE_TO_ONE)}><FieldLabel>Join 列</FieldLabel><Input aria-label="关联 Join 列" disabled={!editable || (relation.relationType !== RelationTypes.MANY_TO_ONE && relation.relationType !== RelationTypes.ONE_TO_ONE)} onChange={(event) => updateJoinColumn(index, event.target.value)} value={relation.joinColumn ?? ''} /></Field>
          <Field data-disabled={!editable || (relation.relationType !== RelationTypes.ONE_TO_MANY && relation.relationType !== RelationTypes.ONE_TO_ONE)}><FieldLabel>Mapped By</FieldLabel><Input aria-label="关联 Mapped By" disabled={!editable || (relation.relationType !== RelationTypes.ONE_TO_MANY && relation.relationType !== RelationTypes.ONE_TO_ONE)} onChange={(event) => updateMappedBy(index, event.target.value)} value={relation.mappedBy ?? ''} /></Field>
          <Field data-disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY}><FieldLabel>Join Table</FieldLabel><Input aria-label="关联 Join Table" disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY} onChange={(event) => update(index, { joinTable: event.target.value || null })} value={relation.joinTable ?? ''} /></Field>
          <Field data-disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY}><FieldLabel>本端外键列</FieldLabel><Input aria-label="关联本端外键列" disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY} onChange={(event) => update(index, { joinTableJoinColumn: event.target.value || null })} value={relation.joinTableJoinColumn ?? ''} /></Field>
          <Field data-disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY}><FieldLabel>目标端外键列</FieldLabel><Input aria-label="关联目标端外键列" disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY} onChange={(event) => update(index, { joinTableInverseColumn: event.target.value || null })} value={relation.joinTableInverseColumn ?? ''} /></Field>
          <Field data-disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY}><FieldLabel>过滤列</FieldLabel><Input aria-label="关联过滤列" disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY} onChange={(event) => update(index, { joinTableFilterColumn: event.target.value || null })} value={relation.joinTableFilterColumn ?? ''} /></Field>
          <Field data-disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY}><FieldLabel>过滤值（逗号分隔）</FieldLabel><Input aria-label="关联过滤值" disabled={!editable || relation.relationType !== RelationTypes.MANY_TO_MANY} onChange={(event) => update(index, { joinTableFilterValues: event.target.value.split(',').map((value) => value.trim()).filter(Boolean) })} value={(relation.joinTableFilterValues ?? []).join(', ')} /></Field>
          <Field data-disabled={!editable || !ownsJoinColumn(relation)}><FieldLabel>级联策略</FieldLabel><SelectField ariaLabel="关联级联策略" disabled={!editable || !ownsJoinColumn(relation)} onChange={(value) => update(index, { dissociateAction: value as RelationCommandDissociateAction })} options={DISSOCIATE_ACTIONS} value={relation.dissociateAction ?? DissociateActions.NONE} /></Field>
          <CheckboxField checked={relation.required ?? false} disabled={!editable} label="必填" onChange={(checked) => update(index, { required: checked })} />
          <CheckboxField checked={relation.createWritable ?? false} disabled={!editable} label="新增可写" onChange={(checked) => update(index, { createWritable: checked })} />
          <CheckboxField checked={relation.updateWritable ?? false} disabled={!editable} label="修改可写" onChange={(checked) => update(index, { updateWritable: checked })} />
          <CheckboxField checked={relation.listVisible ?? false} disabled={!editable} label="列表显示" onChange={(checked) => update(index, { listVisible: checked })} />
          <CheckboxField checked={relation.formVisible ?? false} disabled={!editable} label="表单显示" onChange={(checked) => update(index, { formVisible: checked })} />
        </FieldGroup>
      </div>)}
      {!relations.length && <div className="resource-empty">尚未配置关联</div>}
    </section>
  )
}

function createRelation(index: number, target?: ModelCommand): RelationCommand {
  const relationCode = `relation${index + 1}`
  return { orderNo: index + 1, relationCode, label: `关联 ${index + 1}`, relationType: RelationTypes.MANY_TO_ONE, targetModelId: target?.id ?? null, targetModelCode: target?.modelCode ?? null, joinColumn: `${relationCode}_id`, mappedBy: null, joinTable: null, joinTableJoinColumn: null, joinTableInverseColumn: null, joinTableFilterColumn: null, joinTableFilterValues: [], dissociateAction: DissociateActions.NONE, required: false, createWritable: true, updateWritable: true, listVisible: true, formVisible: true }
}

function relationTargetValue(relation: RelationCommand, models: ModelCommand[]): string {
  const target = models.find((model) => relation.targetModelId != null
    ? String(model.id) === String(relation.targetModelId)
    : model.modelCode === relation.targetModelCode)
  return target?.id == null ? '' : String(target.id)
}

function normalize(relations: RelationCommand[]): RelationCommand[] {
  return relations.map((relation, index) => ({ ...relation, orderNo: index + 1 }))
}

function reorder<T>(items: T[], from: number, to: number): T[] {
  const next = [...items]
  const [item] = next.splice(from, 1)
  if (item === undefined) return items
  next.splice(to, 0, item)
  return next
}
