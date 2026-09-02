import { useState } from 'react'
import { applyWorkspaceDisplayText, getWorkspaceDisplayTextContext } from '@generated/openapi/client'
import type { MetadataPatchCommand } from '@generated/openapi/models'

import { requireApiData } from '@/lib/http'

import type { AgentChatMode } from './composer'
import { DISPLAY_TEXT_PROMPT, type DisplayTextContext } from './display-text'

export function useDisplayTextMode(setDraft: (value: string) => void) {
  const [mode, setMode] = useState<AgentChatMode>('auto')
  const [context, setContext] = useState<DisplayTextContext>()
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [error, setError] = useState<string>()

  async function changeMode(nextMode: AgentChatMode): Promise<void> {
    setNotice(undefined)
    setError(undefined)
    if (nextMode !== 'display-text') {
      activate(nextMode)
      return
    }
    setLoading(true)
    try {
      const response = await getWorkspaceDisplayTextContext()
      const loaded = requireApiData(response, '展示文本上下文缺少 data')
      if (!loaded) throw new Error('展示文本上下文为空')
      if (!loaded.rows.length) {
        activate('auto')
        setDraft('')
        setNotice('全部展示元数据均已中文化，无需处理')
        return
      }
      activate('display-text', loaded)
      setDraft(DISPLAY_TEXT_PROMPT)
      setNotice(`已加载 ${loaded.rows.length} 项待中文化展示文本`)
    } catch (cause) {
      activate('auto')
      setError(cause instanceof Error ? cause.message : '加载待中文化元数据失败')
    } finally {
      setLoading(false)
    }
  }

  function activate(nextMode: AgentChatMode, nextContext?: DisplayTextContext): void {
    setMode(nextMode)
    setContext(nextMode === 'display-text' ? nextContext : undefined)
  }

  async function apply(command: MetadataPatchCommand): Promise<number> {
    const response = await applyWorkspaceDisplayText(command)
    const applied = requireApiData(response, '中文化 Patch 响应缺少 data')
    activate('auto')
    setDraft('')
    setNotice(`已应用 ${applied} 项展示文本`)
    return applied
  }

  return { activate, apply, changeMode, context, error, loading, mode, notice }
}
