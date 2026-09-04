import { FileCode2Icon, SearchIcon } from 'lucide-react'

import { QueryState } from '@/components/composed/query-state/query-state'
import { Badge } from '@platform/ui/components/generated/shadcn/badge'
import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@platform/ui/components/generated/shadcn/empty'
import {
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@platform/ui/components/generated/shadcn/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@platform/ui/components/generated/shadcn/input-group'

import type { FrontendGenerationModel } from './commands'
import { filterGenerationModels, generationCapabilities, groupGenerationModels } from './generation-plan'

import './model-picker.css'

export function ModelPicker({
  error,
  models,
  onSearchChange,
  onSelect,
  pending,
  search,
  selectedCodes,
}: Readonly<{
  error?: Error | null
  models: FrontendGenerationModel[]
  onSearchChange: (value: string) => void
  onSelect: (modelCode: string, selected: boolean) => void
  pending: boolean
  search: string
  selectedCodes: string[]
}>) {
  const visibleModels = filterGenerationModels(models, search)
  const groups = groupGenerationModels(visibleModels)

  return (
    <section aria-label="模型选择" className="generation-models">
      <header className="generation-pane-heading">
        <div><h2>模型</h2><p>按功能选择生成范围</p></div>
        <span>已选 {selectedCodes.length} / {models.length}</span>
      </header>
      <div className="generation-model-search">
        <InputGroup>
          <InputGroupAddon><SearchIcon /></InputGroupAddon>
          <InputGroupInput
            aria-label="搜索模型"
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="搜索模型或代码"
            value={search}
          />
        </InputGroup>
      </div>
      <QueryState error={error} pending={pending}>
        {groups.length ? (
          <div className="generation-model-scroll">
            {groups.map((group) => (
              <FieldSet className="generation-model-group" key={group.featureName}>
                <FieldLegend className="generation-model-group-heading" variant="label">
                  <span>{group.featureName}</span><span>{group.models.length}</span>
                </FieldLegend>
                <FieldGroup data-slot="checkbox-group">
                  {group.models.map((model) => {
                    const selected = selectedCodes.includes(model.modelCode)
                    return (
                      <FieldLabel
                        className="generation-model-option"
                        data-selected={selected}
                        htmlFor={`frontend-model-${model.id}`}
                        key={model.id}
                      >
                        <Field orientation="horizontal">
                          <Checkbox
                            aria-label={`生成 ${model.name}`}
                            checked={selected}
                            id={`frontend-model-${model.id}`}
                            onCheckedChange={(checked) => onSelect(model.modelCode, checked === true)}
                          />
                          <span className="generation-model-icon"><FileCode2Icon /></span>
                          <FieldContent>
                            <strong>{model.name}</strong>
                            <code>{model.modelCode}</code>
                          </FieldContent>
                          <span className="generation-model-capabilities">
                            {generationCapabilities(model).map((capability) => (
                              <Badge key={capability} variant="outline">{capability}</Badge>
                            ))}
                          </span>
                        </Field>
                      </FieldLabel>
                    )
                  })}
                </FieldGroup>
              </FieldSet>
            ))}
          </div>
        ) : (
          <Empty className="generation-pane-empty">
            <EmptyHeader>
              <EmptyMedia variant="icon"><FileCode2Icon /></EmptyMedia>
              <EmptyTitle>{models.length ? '没有匹配的模型' : '当前应用没有可生成的模型'}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
      </QueryState>
    </section>
  )
}
