import type { ModelCommand, RouteDetailWorkspaceCommand } from '@generated/openapi/models'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'

type Workspace = NonNullable<RouteDetailWorkspaceCommand>

export function WorkspaceLayoutEditor({ editable, model, value, onChange }: Readonly<{
  editable: boolean
  model: ModelCommand
  value?: RouteDetailWorkspaceCommand
  onChange: (value: Workspace) => void
}>) {
  if (!value) return null
  const imageFields = (model.fields ?? []).filter((field) =>
    ['image-upload', 'imageupload', 'upload-image'].includes((field.formControl ?? '').toLowerCase().replaceAll('_', '-'))
    && field.formVisible !== false && (field.createWritable !== false || field.updateWritable !== false),
  )
  return <section className="route-subsection">
    <header className="resource-section-heading"><strong>工作台资料布局</strong></header>
    <FieldGroup className="metadata-form-grid">
      <Field data-disabled={!editable}>
        <FieldLabel>首图字段</FieldLabel>
        <SelectField ariaLabel="工作台首图字段" disabled={!editable}
          onChange={(imageProperty) => onChange({ ...value, imageProperty: imageProperty || null })}
          options={[{ value: '', label: '不单独展示图片' }, ...imageFields.map((field) => ({ value: field.fieldCode, label: `${field.label} (${field.fieldCode})` }))]}
          value={value.imageProperty ?? ''} />
      </Field>
      <Field data-disabled={!editable || !value.imageProperty}>
        <FieldLabel>图片位置</FieldLabel>
        <SelectField ariaLabel="工作台图片位置" disabled={!editable || !value.imageProperty}
          onChange={(imagePosition) => onChange({ ...value, imagePosition: imagePosition as Workspace['imagePosition'] })}
          options={[{ value: 'LEFT', label: '左上角（第一项）' }, { value: 'RIGHT', label: '右上角' }]}
          value={value.imagePosition ?? 'LEFT'} />
      </Field>
      <Field data-disabled={!editable}>
        <FieldLabel>摘要列数</FieldLabel>
        <SelectField ariaLabel="工作台摘要列数" disabled={!editable}
          onChange={(summaryColumns) => onChange({ ...value, summaryColumns: Number(summaryColumns) })}
          options={[1, 2, 3, 4].map((count) => ({ value: String(count), label: `${count} 列` }))}
          value={String(value.summaryColumns ?? 3)} />
      </Field>
    </FieldGroup>
    <p>查看与编辑共用资料区。首图置于摘要旁，其他字段可在“更多信息”中修改；小屏幕自动减少列数。保存配置后重新生成页面生效。</p>
  </section>
}
