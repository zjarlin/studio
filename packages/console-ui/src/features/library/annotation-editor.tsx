import { useState } from 'react'
import type {
  LsiDtoAnnotation,
  LsiDtoAnnotationArgument,
  LsiDtoAnnotationArgumentKind,
  LsiDtoAnnotationUseSiteTarget,
} from '@generated/openapi/models'
import {
  LsiDtoAnnotationArgumentKind as ArgumentKinds,
  LsiDtoAnnotationUseSiteTarget as UseSiteTargets,
} from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { SelectField } from '@/components/composed/select-field/select-field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

const ARGUMENT_KIND_LABELS: Record<LsiDtoAnnotationArgumentKind, string> = {
  STRING: '字符串',
  INTEGER: '整数',
  BOOLEAN: '布尔值',
  CLASS: '类',
  ENUM: '枚举项',
}

const USE_SITE_TARGET_LABELS: Record<keyof typeof UseSiteTargets, string> = {
  GET: 'Getter',
  PARAM: '构造参数',
  FIELD: '字段',
  PROPERTY: '属性',
}

export function AnnotationEditor({ annotations, disabled, label, onChange }: Readonly<{
  annotations: LsiDtoAnnotation[]
  disabled: boolean
  label: string
  onChange: (annotations: LsiDtoAnnotation[]) => void
}>) {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const selected = annotations[selectedIndex]
  const update = (index: number, annotation: LsiDtoAnnotation) => {
    onChange(annotations.map((current, currentIndex) => currentIndex === index ? annotation : current))
  }
  const add = () => {
    setSelectedIndex(annotations.length)
    onChange([...annotations, createAnnotation()])
  }
  const remove = (index: number) => {
    onChange(annotations.filter((_, currentIndex) => currentIndex !== index))
    setSelectedIndex((current) => Math.max(0, current > index ? current - 1 : Math.min(current, annotations.length - 2)))
  }

  return <section className="annotation-editor">
    <header className="resource-section-heading">
      <div><strong>{label}</strong><span>{annotations.length} 项</span></div>
      {!disabled ? <CatalogIconAction elementKey="studio.library.dto.annotation.create" onClick={add} /> : null}
    </header>
    <div className="annotation-table"><DataTable
      ariaLabel={label}
      columns={[
        { key: 'qualifiedName', header: '注解类型', cell: (_, row) => <Input aria-label={`${label}类型`} disabled={disabled} onChange={(event) => update(row.index, { ...row.annotation, qualifiedName: event.target.value })} required value={row.annotation.qualifiedName} /> },
        { key: 'useSiteTarget', header: '作用目标', width: '150px', cell: (_, row) => <SelectField ariaLabel={`${label}作用目标`} disabled={disabled} onChange={(target) => update(row.index, { ...row.annotation, useSiteTarget: (target || null) as LsiDtoAnnotationUseSiteTarget })} options={[{ value: '', label: '默认' }, ...Object.values(UseSiteTargets).map((target) => ({ value: target, label: USE_SITE_TARGET_LABELS[target] }))]} value={row.annotation.useSiteTarget ?? ''} /> },
        { key: 'arguments', header: '参数', width: '80px' },
        { key: 'index', header: '操作', width: '48px', cell: (_, row) => disabled ? null : <CatalogIconAction elementKey="studio.library.dto.annotation.delete" onClick={(event) => { event.stopPropagation(); remove(row.index) }} variant="destructive" /> },
      ]}
      data={annotations.map((annotation, index) => ({
        annotation,
        arguments: `${annotation.arguments?.length ?? 0} 项`,
        index,
        qualifiedName: annotation.qualifiedName,
        useSiteTarget: annotation.useSiteTarget ?? '',
      }))}
      emptyText={`尚未配置${label}`}
      getRowId={(row) => String(row.index)}
      onRowClick={(row) => setSelectedIndex(row.index)}
      selectedRowId={selected ? String(selectedIndex) : undefined}
    /></div>
    {selected ? <AnnotationArgumentEditor argumentsList={selected.arguments ?? []} disabled={disabled} label={`${label} ${selectedIndex + 1}`} onChange={(argumentsList) => update(selectedIndex, { ...selected, arguments: argumentsList })} /> : null}
  </section>
}

function AnnotationArgumentEditor({ argumentsList, disabled, label, onChange }: Readonly<{
  argumentsList: LsiDtoAnnotationArgument[]
  disabled: boolean
  label: string
  onChange: (argumentsList: LsiDtoAnnotationArgument[]) => void
}>) {
  const update = (index: number, argument: LsiDtoAnnotationArgument) => {
    onChange(argumentsList.map((current, currentIndex) => currentIndex === index ? argument : current))
  }

  return <section className="annotation-argument-editor">
    <header className="resource-section-heading">
      <div><strong>参数</strong><span>{argumentsList.length} 项</span></div>
      {!disabled ? <CatalogIconAction elementKey="studio.library.dto.annotation.argument.create" onClick={() => onChange([...argumentsList, createAnnotationArgument()])} /> : null}
    </header>
    {argumentsList.length ? <div className="annotation-argument-table"><DataTable
      ariaLabel={`${label}参数`}
      columns={[
        { key: 'name', header: '名称', cell: (_, row) => <Input aria-label={`${label}参数名`} disabled={disabled} onChange={(event) => update(row.index, { ...row.argument, name: event.target.value || null })} placeholder="可选" value={row.argument.name ?? ''} /> },
        { key: 'kind', header: '类型', width: '130px', cell: (_, row) => <SelectField ariaLabel={`${label}参数类型`} disabled={disabled} onChange={(kind) => update(row.index, { ...row.argument, kind: kind as LsiDtoAnnotationArgumentKind, value: initialArgumentValue(kind as LsiDtoAnnotationArgumentKind, row.argument.value) })} options={Object.values(ArgumentKinds).map((kind) => ({ value: kind, label: ARGUMENT_KIND_LABELS[kind] }))} value={row.argument.kind ?? ArgumentKinds.STRING} /> },
        { key: 'value', header: '值', cell: (_, row) => <AnnotationArgumentValue disabled={disabled} label={label} onChange={(value) => update(row.index, { ...row.argument, value })} value={row.argument} /> },
        { key: 'index', header: '操作', width: '48px', cell: (_, row) => disabled ? null : <CatalogIconAction elementKey="studio.library.dto.annotation.argument.delete" onClick={() => onChange(argumentsList.filter((_, index) => index !== row.index))} variant="destructive" /> },
      ]}
      data={argumentsList.map((argument, index) => ({
        argument,
        index,
        kind: argument.kind ?? ArgumentKinds.STRING,
        name: argument.name ?? '',
        value: argument.value,
      }))}
      emptyText="尚未配置注解参数"
      getRowId={(row) => String(row.index)}
    /></div> : null}
  </section>
}

function AnnotationArgumentValue({ disabled, label, onChange, value }: Readonly<{
  disabled: boolean
  label: string
  onChange: (value: string) => void
  value: LsiDtoAnnotationArgument
}>) {
  if (value.kind === ArgumentKinds.BOOLEAN) {
    return <SelectField ariaLabel={`${label}参数值`} disabled={disabled} onChange={onChange} options={[{ value: 'false', label: 'false' }, { value: 'true', label: 'true' }]} value={value.value || 'false'} />
  }
  return <Input aria-label={`${label}参数值`} disabled={disabled} onChange={(event) => onChange(event.target.value)} step={value.kind === ArgumentKinds.INTEGER ? 1 : undefined} type={value.kind === ArgumentKinds.INTEGER ? 'number' : 'text'} value={value.value} />
}

function createAnnotation(): LsiDtoAnnotation {
  return { qualifiedName: '', useSiteTarget: null, arguments: [] }
}

function createAnnotationArgument(): LsiDtoAnnotationArgument {
  return { name: null, kind: ArgumentKinds.STRING, value: '' }
}

function initialArgumentValue(kind: LsiDtoAnnotationArgumentKind, current: string): string {
  if (kind === ArgumentKinds.BOOLEAN) return current === 'true' ? 'true' : 'false'
  if (kind === ArgumentKinds.INTEGER) return /^-?\d+$/.test(current) ? current : '0'
  return current
}
