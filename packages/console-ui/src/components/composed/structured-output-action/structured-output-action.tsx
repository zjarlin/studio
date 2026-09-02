import { LoaderCircle, WandSparkles } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@platform/ui/components/generated/shadcn/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@platform/ui/components/generated/shadcn/tooltip'

import {
  generateStructuredOutput,
  type StructuredOutputInput,
  type StructuredOutputResult,
} from './commands'

export function StructuredOutputAction({ agentCode, disabled, input, label = 'AI 补全', onError, onGenerated }: Readonly<{
  agentCode: string
  disabled?: boolean
  input: StructuredOutputInput
  label?: string
  onError: (message: string) => void
  onGenerated: (output: StructuredOutputResult) => void
}>) {
  const [busy, setBusy] = useState(false)

  async function generate() {
    setBusy(true)
    try {
      onGenerated(await generateStructuredOutput(agentCode, input))
    } catch (error) {
      onError(error instanceof Error ? error.message : 'AI 补全失败')
    } finally {
      setBusy(false)
    }
  }

  const actionLabel = busy ? 'AI 正在补全' : label
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label={actionLabel}
            disabled={disabled || busy}
            onClick={() => void generate()}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            {busy
              ? <LoaderCircle className="animate-spin" data-icon="inline-start" />
              : <WandSparkles data-icon="inline-start" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{actionLabel}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
