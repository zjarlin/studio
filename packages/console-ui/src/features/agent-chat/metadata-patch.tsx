import { CheckCircle2, CircleAlert, Languages, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import type { MetadataPatchCommand } from '@generated/openapi/models'
import { Alert, AlertDescription, AlertTitle } from '@platform/ui/components/generated/shadcn/alert'
import { Badge } from '@platform/ui/components/generated/shadcn/badge'
import { Button } from '@platform/ui/components/generated/shadcn/button'

import { ConfirmDialog } from '@/components/composed/confirm-dialog/confirm-dialog'
import { Disclosure } from '@/components/composed/disclosure/disclosure'

const WORKSPACE_TABLE_ID = 'metadata.display-text:workspace'

export function MetadataPatchPart({ data, onApply }: Readonly<{
  data: Record<string, unknown>
  onApply?: (command: MetadataPatchCommand) => Promise<number>
}>) {
  const [applying, setApplying] = useState(false)
  const [applied, setApplied] = useState<number>()
  const [error, setError] = useState<string>()
  const [blocked, setBlocked] = useState(false)
  const command = metadataPatch(data)
  const questions = command?.questions ?? []
  const workspace = command?.tableId === WORKSPACE_TABLE_ID
  const canApply = Boolean(workspace && command?.patches.length && !questions.length && !blocked && onApply && applied === undefined)

  async function apply(): Promise<void> {
    if (!command || !canApply || !onApply) return
    setApplying(true)
    setError(undefined)
    try {
      setApplied(await onApply(command))
    } catch (cause) {
      setBlocked(true)
      setError(cause instanceof Error ? cause.message : '应用中文化 Patch 失败')
    } finally {
      setApplying(false)
    }
  }

  return (
    <section className="agent-structured-result">
      <Disclosure
        defaultOpen
        label={<span className="agent-patch-label"><span>表格 Patch</span><Badge variant="secondary">{command?.patches.length ?? 0} 项</Badge></span>}
      >
        {data.summary ? <p>{String(data.summary)}</p> : null}
        <pre>{JSON.stringify(data, null, 2)}</pre>
        {workspace ? <div className="agent-patch-actions">
          {questions.length ? <Alert variant="destructive"><CircleAlert /><AlertTitle>暂不能应用</AlertTitle><AlertDescription>{questions.join('；')}</AlertDescription></Alert> : null}
          {error ? <Alert variant="destructive"><CircleAlert /><AlertTitle>应用失败</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
          {applied !== undefined ? <Alert><CheckCircle2 /><AlertTitle>已应用</AlertTitle><AlertDescription>已中文化 {applied} 项展示文本</AlertDescription></Alert> : null}
          {applied === undefined ? <ConfirmDialog
            actionLabel="确认应用"
            description={`应用这 ${command?.patches.length ?? 0} 项展示文本中文化 Patch？应用前会校验元数据版本。`}
            onConfirm={() => void apply()}
            title="应用展示文本中文化"
          >
            <Button disabled={!canApply || applying} size="sm" type="button">
              {applying ? <LoaderCircle className="agent-observation-spinner" data-icon="inline-start" /> : <Languages data-icon="inline-start" />}
              {applying ? '正在应用' : '应用中文化'}
            </Button>
          </ConfirmDialog> : null}
        </div> : null}
      </Disclosure>
    </section>
  )
}

function metadataPatch(data: Record<string, unknown>): MetadataPatchCommand | undefined {
  if (typeof data.tableId !== 'string' || typeof data.revision !== 'string' || !Array.isArray(data.patches)) {
    return undefined
  }
  return data as unknown as MetadataPatchCommand
}
