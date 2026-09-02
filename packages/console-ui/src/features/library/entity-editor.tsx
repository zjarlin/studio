import type {
  EntityConfigCommand,
  EntityConfigCommandBaseMode,
  EntityConfigCommandSourceMode,
  FieldCommand,
  ModelCommand,
} from '@generated/openapi/models'
import {
  EntityConfigCommandBaseMode as BaseModes,
  EntityConfigCommandSourceMode as SourceModes,
} from '@generated/openapi/models'

import { CheckboxField } from '@/components/composed/checkbox-field/checkbox-field'
import { SelectField } from '@/components/composed/select-field/select-field'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'

import { EntityPropertyEditor } from './entity-property-editor'
import {
  createInheritanceRoot,
  createInheritanceSubtype,
  EntityInheritanceFields,
} from './entity-inheritance-editor'

const BASE_MODEL_OPTIONS = [
  ['BASE_ENTITY', '基础实体'],
  ['SNOWFLAKE_ID', '雪花主键'],
  ['CREATE_TIME', '创建时间'],
  ['UPDATE_TIME', '更新时间'],
  ['AUDIT', '审计字段'],
  ['TENANT', '租户字段'],
  ['NAMESPACE', '命名空间'],
  ['NODE', '树节点'],
  ['NAMED', '名称字段'],
  ['DESCRIPTION', '描述字段'],
  ['REMARK', '备注字段'],
  ['SORT', '排序字段'],
  ['STATUS', '状态字段'],
  ['DELETED', '逻辑删除'],
  ['DELETED_TIME', '删除时间'],
  ['TREE_LEVEL', '树层级'],
  ['VERSION', '乐观锁'],
] as const

type InheritanceMode = 'NONE' | 'ROOT' | 'SUBTYPE'

export function EntityEditor({ editable, fields, models, value, onChange }: Readonly<{
  editable: boolean
  fields: FieldCommand[]
  models: ModelCommand[]
  value?: EntityConfigCommand
  onChange: (value: EntityConfigCommand) => void
}>) {
  const config = value ?? createEntityConfig()
  const inheritanceMode: InheritanceMode = config.inheritanceRoot
    ? 'ROOT'
    : config.inheritanceSubtype
      ? 'SUBTYPE'
      : 'NONE'

  function patch(changes: Partial<EntityConfigCommand>): void {
    onChange({ ...config, ...changes })
  }

  function changeInheritance(mode: InheritanceMode): void {
    if (mode === 'ROOT') {
      patch({
        baseMode: BaseModes.DEFAULT,
        inheritanceRoot: createInheritanceRoot(fields),
        inheritanceSubtype: null,
      })
      return
    }
    if (mode === 'SUBTYPE') {
      patch({
        baseMode: BaseModes.INHERITED,
        baseModels: [],
        inheritanceRoot: null,
        inheritanceSubtype: createInheritanceSubtype(models),
      })
      return
    }
    patch({
      inheritanceRoot: null,
      inheritanceSubtype: null,
      baseMode: config.baseMode === BaseModes.INHERITED ? BaseModes.DEFAULT : config.baseMode,
      baseModels: config.baseModels?.length ? config.baseModels : ['BASE_ENTITY'],
    })
  }

  function toggleBaseModel(baseModel: string, checked: boolean): void {
    const selected = new Set(config.baseModels ?? [])
    if (checked) {
      selected.add(baseModel)
    } else {
      selected.delete(baseModel)
    }
    patch({ baseModels: [...selected] })
  }

  return (
    <section className="entity-editor">
      <header className="resource-section-heading">
        <strong>实体高级配置</strong>
        <span>继承、公式和临时属性</span>
      </header>

      <FieldGroup className="metadata-form-grid">
        <Field data-disabled={!editable}>
          <FieldLabel>实体源码</FieldLabel>
          <SelectField
            ariaLabel="实体源码模式"
            disabled={!editable}
            onChange={(sourceMode) => patch({
              sourceMode: sourceMode as EntityConfigCommandSourceMode,
              sourceQualifiedName: sourceMode === SourceModes.EXISTING ? config.sourceQualifiedName : null,
            })}
            options={[
              { value: SourceModes.GENERATED, label: '平台生成' },
              { value: SourceModes.EXISTING, label: '复用既有实体' },
            ]}
            value={config.sourceMode ?? SourceModes.GENERATED}
          />
        </Field>
        {config.sourceMode === SourceModes.EXISTING ? (
          <Field data-disabled={!editable}>
            <FieldLabel htmlFor="entity-source-qualified-name">既有实体全限定名</FieldLabel>
            <Input
              disabled={!editable}
              id="entity-source-qualified-name"
              onChange={(event) => patch({ sourceQualifiedName: event.target.value || null })}
              value={config.sourceQualifiedName ?? ''}
            />
          </Field>
        ) : null}
        <Field data-disabled={!editable}>
          <FieldLabel>基模型模式</FieldLabel>
          <SelectField
            ariaLabel="实体基模型模式"
            disabled={!editable}
            onChange={(baseMode) => patch({
              baseMode: baseMode as EntityConfigCommandBaseMode,
              baseModels: baseMode === BaseModes.DEFAULT
                ? (config.baseModels?.length ? config.baseModels : ['BASE_ENTITY'])
                : config.baseModels,
              superTypes: baseMode === BaseModes.DEFAULT ? [] : config.superTypes,
            })}
            options={[
              { value: BaseModes.DEFAULT, label: '平台基模型' },
              { value: BaseModes.INHERITED, label: '自定义继承' },
            ]}
            value={config.baseMode ?? BaseModes.DEFAULT}
          />
        </Field>
        <Field data-disabled={!editable}>
          <FieldLabel htmlFor="entity-microservice-name">微服务名</FieldLabel>
          <Input
            disabled={!editable}
            id="entity-microservice-name"
            onChange={(event) => patch({ microServiceName: event.target.value || null })}
            value={config.microServiceName ?? ''}
          />
        </Field>
        <Field data-disabled={!editable}>
          <FieldLabel>表继承角色</FieldLabel>
          <SelectField
            ariaLabel="表继承角色"
            disabled={!editable}
            onChange={(mode) => changeInheritance(mode as InheritanceMode)}
            options={[
              { value: 'NONE', label: '普通实体' },
              { value: 'ROOT', label: '继承根模型' },
              { value: 'SUBTYPE', label: '继承子类型' },
            ]}
            value={inheritanceMode}
          />
        </Field>
      </FieldGroup>

      {config.baseMode === BaseModes.DEFAULT ? (
        <FieldSet>
          <FieldLegend variant="label">继承基模型</FieldLegend>
          <FieldGroup className="base-model-grid" data-slot="checkbox-group">
            {BASE_MODEL_OPTIONS.map(([baseModel, label]) => (
              <CheckboxField
                checked={(config.baseModels ?? []).includes(baseModel)}
                disabled={!editable || Boolean(config.inheritanceSubtype)}
                key={baseModel}
                label={label}
                onChange={(checked) => toggleBaseModel(baseModel, checked)}
              />
            ))}
          </FieldGroup>
        </FieldSet>
      ) : null}

      {config.baseMode === BaseModes.INHERITED ? (
        <Field data-disabled={!editable}>
          <FieldLabel htmlFor="entity-super-types">父类型（每行一个）</FieldLabel>
          <Textarea
            disabled={!editable}
            id="entity-super-types"
            onChange={(event) => patch({ superTypes: splitLines(event.target.value) })}
            rows={2}
            value={(config.superTypes ?? []).join('\n')}
          />
        </Field>
      ) : null}

      <EntityInheritanceFields
        editable={editable}
        fields={fields}
        models={models}
        onRootChange={(inheritanceRoot) => patch({ inheritanceRoot })}
        onSubtypeChange={(inheritanceSubtype) => patch({ inheritanceSubtype })}
        root={config.inheritanceRoot}
        subtype={config.inheritanceSubtype}
      />

      <EntityPropertyEditor
        config={config}
        editable={editable}
        onChange={patch}
      />
    </section>
  )
}

function createEntityConfig(): EntityConfigCommand {
  return {
    sourceMode: SourceModes.GENERATED,
    sourceQualifiedName: null,
    baseMode: BaseModes.DEFAULT,
    baseModels: ['BASE_ENTITY'],
    superTypes: [],
    relationOrderings: {},
    inheritedProperties: [],
    inheritedRelationCodes: [],
    formulaProperties: [],
    transientProperties: [],
    microServiceName: null,
    inheritanceRoot: null,
    inheritanceSubtype: null,
  }
}

function splitLines(value: string): string[] {
  return value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean)
}
