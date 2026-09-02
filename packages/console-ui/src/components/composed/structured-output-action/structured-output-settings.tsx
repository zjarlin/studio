import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@platform/ui/components/generated/shadcn/alert'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@platform/ui/components/generated/shadcn/dialog'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { Textarea } from '@platform/ui/components/generated/shadcn/textarea'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@platform/ui/components/generated/shadcn/tooltip'

import { QueryState } from '@/components/composed/query-state/query-state'
import { SelectField } from '@/components/composed/select-field/select-field'

import {
  fetchStructuredOutputModels,
  fetchStructuredOutputSettings,
  saveStructuredOutputSettings,
  type StructuredOutputSettings as Settings,
} from './commands'
import { formatSchema, settingsCommand } from './schema'

export function StructuredOutputSettings({ agentCode }: Readonly<{ agentCode: string }>) {
  const queryClient = useQueryClient()
  const settingsKey = ['agent-definition-settings', agentCode] as const
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Settings>()
  const [schemaText, setSchemaText] = useState('')
  const [localError, setLocalError] = useState<string>()
  const settings = useQuery({
    enabled: open,
    queryKey: settingsKey,
    queryFn: () => fetchStructuredOutputSettings(agentCode),
  })
  const models = useQuery({
    enabled: open,
    queryKey: ['agent-models', 'structured-output'],
    queryFn: fetchStructuredOutputModels,
  })
  const save = useMutation({
    mutationFn: (current: Settings) => saveStructuredOutputSettings(
      agentCode,
      settingsCommand(current, schemaText),
    ),
    onSuccess: (saved) => {
      queryClient.setQueryData(settingsKey, saved)
      setDraft(saved)
      setSchemaText(formatSchema(saved.structuredOutput.schema))
    },
  })

  useEffect(() => {
    if (!settings.data) return
    setDraft(settings.data)
    setSchemaText(formatSchema(settings.data.structuredOutput.schema))
  }, [settings.data])

  const modelOptions = useMemo(() => {
    const values = models.data ?? []
    if (!draft?.modelCode || values.some((model) => model.id === draft.modelCode)) {
      return values.map((model) => ({ value: model.id, label: model.id }))
    }
    return [{ value: draft.modelCode, label: draft.modelCode }, ...values.map((model) => ({ value: model.id, label: model.id }))]
  }, [draft?.modelCode, models.data])

  function submit() {
    if (!draft) return
    setLocalError(undefined)
    try {
      settingsCommand(draft, schemaText)
      save.mutate(draft)
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : '结构化输出设置格式错误')
    }
  }

  const error = localError ?? save.error?.message
  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button aria-label="设置 AI 补全" onClick={() => setOpen(true)} size="icon-sm" type="button" variant="ghost">
              <Settings2 data-icon="inline-start" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>设置 AI 补全</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogContent className="structured-output-settings-dialog">
          <DialogHeader>
            <DialogTitle>结构化输出设置</DialogTitle>
            <DialogDescription>配置当前补全功能的模型、提示词和 JSON Schema，保存后立即生效。</DialogDescription>
          </DialogHeader>
          <QueryState error={settings.error} pending={settings.isPending}>
            {draft ? (
              <form className="structured-output-settings-form" onSubmit={(event) => {
                event.preventDefault()
                submit()
              }}>
                <FieldGroup className="structured-output-settings-fields">
                  <Field>
                    <FieldLabel>模型</FieldLabel>
                    <div className="structured-output-model-field">
                      <SelectField ariaLabel="结构化输出模型" disabled={save.isPending} onChange={(modelCode) => setDraft({ ...draft, modelCode })} options={modelOptions} value={draft.modelCode} />
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button aria-label="刷新模型" disabled={models.isFetching} onClick={() => void models.refetch()} size="icon-sm" type="button" variant="outline">
                              <RefreshCw className={models.isFetching ? 'animate-spin' : undefined} data-icon="inline-start" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>刷新模型</TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                  </Field>
                  {models.error ? (
                    <Alert variant="destructive">
                      <AlertTitle>模型目录不可用</AlertTitle>
                      <AlertDescription>{models.error.message}</AlertDescription>
                    </Alert>
                  ) : null}
                  <Field>
                    <FieldLabel htmlFor="structured-output-name">输出名称</FieldLabel>
                    <Input id="structured-output-name" onChange={(event) => setDraft({ ...draft, structuredOutput: { ...draft.structuredOutput, name: event.target.value } })} value={draft.structuredOutput.name} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="structured-output-instructions">系统提示词</FieldLabel>
                    <Textarea id="structured-output-instructions" onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} rows={7} value={draft.instructions} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="structured-output-schema">输出 Schema</FieldLabel>
                    <Textarea className="structured-output-schema" id="structured-output-schema" onChange={(event) => setSchemaText(event.target.value)} rows={14} spellCheck={false} value={schemaText} />
                  </Field>
                </FieldGroup>
                {error ? <Alert variant="destructive"><AlertTitle>设置未保存</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
                {save.isSuccess && !error ? <Alert role="status"><AlertTitle>设置已保存</AlertTitle><AlertDescription>下一次 AI 补全将使用当前配置。</AlertDescription></Alert> : null}
                <DialogFooter>
                  <Button onClick={() => setOpen(false)} type="button" variant="ghost">关闭</Button>
                  <Button disabled={save.isPending} type="submit">保存设置</Button>
                </DialogFooter>
              </form>
            ) : null}
          </QueryState>
        </DialogContent>
      </Dialog>
    </>
  )
}
