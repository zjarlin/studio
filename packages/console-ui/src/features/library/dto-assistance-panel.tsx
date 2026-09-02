import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { analyzeDtoReuse } from '@generated/openapi/client'
import type { DtoCommand, LsiValidationRuleMetadata } from '@generated/openapi/models'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { Disclosure } from '@/components/composed/disclosure/disclosure'
import { requireApiData } from '@/lib/http'

export function DtoAssistancePanel({ draft, rules, rulesError }: Readonly<{
  draft: DtoCommand
  rules: LsiValidationRuleMetadata[]
  rulesError?: Error | null
}>) {
  const [showRules, setShowRules] = useState(false)
  const reuse = useMutation({
    mutationFn: async () => requireApiData(await analyzeDtoReuse(draft), 'DTO 复用分析响应缺少 data'),
  })

  return (
    <section className="dto-assistance-panel">
      <header className="resource-section-heading"><strong>校验与复用</strong><div className="inline-actions"><CatalogIconAction elementKey="studio.library.dto.rules" onClick={() => setShowRules((current) => !current)} /><CatalogIconAction disabled={reuse.isPending} elementKey="studio.library.dto.reuse" onClick={() => reuse.mutate()} /></div></header>
      {showRules && <div className="assistance-list">{rules.map((rule) => <Disclosure key={rule.code} label={`${rule.name} · ${rule.code}`}><p>{rule.description || rule.defaultMessage}</p><small>支持值类型：{rule.supportedValueKinds.join('、')}</small></Disclosure>)}{rulesError && <p className="form-error">{rulesError.message}</p>}</div>}
      {reuse.error && <p className="form-error">{reuse.error.message}</p>}
      {reuse.data !== undefined && <Disclosure defaultOpen label="复用分析结果"><pre>{JSON.stringify(reuse.data, null, 2)}</pre></Disclosure>}
    </section>
  )
}
