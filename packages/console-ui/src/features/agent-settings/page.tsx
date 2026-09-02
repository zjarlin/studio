import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { getAgentSettings, updateAgentSettings } from '@generated/openapi/client'
import type { AgentProviderSettingsCommand } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { PageHeader } from '@/components/composed/page-header/page-header'
import { QueryState } from '@/components/composed/query-state/query-state'
import type { ConsolePageProps } from '@/spi'
import { applicationRequestOptions } from '@/lib/application-client'
import { requireApiData } from '@/lib/http'
import { Alert, AlertDescription, AlertTitle } from '@platform/ui/components/generated/shadcn/alert'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

export default function AgentSettingsPage({ route }: ConsolePageProps) {
  const queryClient = useQueryClient()
  const settings = useQuery({
    queryKey: ['agent-settings'],
    queryFn: async () => requireApiData(
      await getAgentSettings(await applicationRequestOptions()),
      'Agent 设置响应缺少 data',
    ),
  })
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  useEffect(() => {
    if (settings.data) setBaseUrl(settings.data.baseUrl)
  }, [settings.data])
  const save = useMutation({
    mutationFn: async (command: AgentProviderSettingsCommand) => requireApiData(
      await updateAgentSettings(command, await applicationRequestOptions()),
      'Agent 设置保存响应缺少 data',
    ),
    onSuccess: (result) => {
      queryClient.setQueryData(['agent-settings'], result)
      setApiKey('')
    },
  })

  return (
    <div className="page-frame">
      <PageHeader route={route} />
      <section className="settings-pane">
        <QueryState error={settings.error} pending={settings.isPending}>
          <form onSubmit={(event) => {
            event.preventDefault()
            save.mutate({ baseUrl: baseUrl.trim(), apiKey: apiKey.trim() || null })
          }}>
            <div className="settings-heading">
              <h2>模型服务</h2>
              <p>设置 OpenAI 兼容服务地址和密钥。</p>
            </div>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="agent-settings-base-url">Base URL</FieldLabel>
                <Input id="agent-settings-base-url" onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" required type="url" value={baseUrl} />
              </Field>
              <Field>
                <FieldLabel htmlFor="agent-settings-api-key">API Key</FieldLabel>
                <Input autoComplete="new-password" id="agent-settings-api-key" onChange={(event) => setApiKey(event.target.value)} placeholder={settings.data?.apiKeyMasked || '未配置'} type="password" value={apiKey} />
                <FieldDescription>{settings.data?.apiKeyConfigured ? '已在服务端配置，留空可保持当前密钥。' : '尚未配置密钥。'}</FieldDescription>
              </Field>
            </FieldGroup>
            {save.error ? <Alert variant="destructive"><AlertTitle>设置未保存</AlertTitle><AlertDescription>{save.error.message}</AlertDescription></Alert> : null}
            {save.isSuccess ? <Alert role="status"><AlertTitle>设置已保存</AlertTitle><AlertDescription>新的模型服务配置已生效。</AlertDescription></Alert> : null}
            <div className="form-actions">
              <CatalogAction disabled={save.isPending} elementKey="agent.settings.save" type="submit" variant="primary" />
            </div>
          </form>
        </QueryState>
      </section>
    </div>
  )
}
