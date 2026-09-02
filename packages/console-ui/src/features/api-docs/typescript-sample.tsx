import { Check, Copy, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { DEFAULT_API_CODE_PREFERENCES, generateTypeScriptRequest } from '@platform/openapi-workbench'
import type {
  ApiCodeClient,
  ApiCodeClientReference,
  ApiCodeImportStyle,
  ApiCodePreferences,
  ApiDocument,
  ApiOperation,
} from '@platform/openapi-workbench'

import { Button } from '@platform/ui/components/generated/shadcn/button'
import { Field, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@platform/ui/components/generated/shadcn/select'

const STORAGE_KEY = 'api-studio.typescript-code-preferences'

export function TypeScriptSample({ document, operation }: Readonly<{
  document: ApiDocument
  operation: ApiOperation
}>) {
  const [preferences, setPreferences] = useState(defaultPreferences)
  const [preferencesLoaded, setPreferencesLoaded] = useState(false)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const reference = preferences[preferences.client]
  const source = useMemo(
    () => generateTypeScriptRequest(operation, document, preferences),
    [document, operation, preferences],
  )

  useEffect(() => {
    setPreferences(readPreferences())
    setPreferencesLoaded(true)
  }, [])

  useEffect(() => {
    if (!preferencesLoaded) return
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
  }, [preferences, preferencesLoaded])

  function updateClient(value: string): void {
    if (validClient(value)) setPreferences((current) => ({ ...current, client: value }))
  }

  function updateReference(patch: Partial<ApiCodeClientReference>): void {
    setPreferences((current) => ({
      ...current,
      [current.client]: { ...current[current.client], ...patch },
    }))
  }

  async function copySource(): Promise<void> {
    try {
      await navigator.clipboard.writeText(source)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  return (
    <div className="api-typescript-sample">
      <FieldGroup className="api-code-settings">
        <Field>
          <FieldLabel>请求库</FieldLabel>
          <Select onValueChange={updateClient} value={preferences.client}>
            <SelectTrigger aria-label="请求库"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>请求库</SelectLabel>
                <SelectItem value="axios">Axios</SelectItem>
                <SelectItem value="alova">Alova</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="api-code-instance">实例变量</FieldLabel>
          <Input id="api-code-instance" aria-label="请求实例变量" autoComplete="off" onChange={(event) => updateReference({ instanceName: event.target.value })} value={reference.instanceName} />
        </Field>
        <Field>
          <FieldLabel htmlFor="api-code-import-path">导入路径</FieldLabel>
          <Input id="api-code-import-path" aria-label="请求实例导入路径" autoComplete="off" disabled={reference.importStyle === 'none'} onChange={(event) => updateReference({ importPath: event.target.value })} value={reference.importPath} />
        </Field>
        <Field>
          <FieldLabel>导入方式</FieldLabel>
          <Select onValueChange={(value) => validImportStyle(value) && updateReference({ importStyle: value })} value={reference.importStyle}>
            <SelectTrigger aria-label="请求实例导入方式"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>导入方式</SelectLabel>
                <SelectItem value="default">默认导入</SelectItem>
                <SelectItem value="named">命名导入</SelectItem>
                <SelectItem value="none">已有全局实例</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </FieldGroup>
      <div className="api-typescript-source">
        <Button aria-label={copyState === 'copied' ? '已复制 TypeScript' : copyState === 'failed' ? '复制 TypeScript 失败' : '复制 TypeScript'} onClick={copySource} size="icon-sm" title="复制 TypeScript" type="button" variant="ghost">
          {copyState === 'copied' ? <Check /> : copyState === 'failed' ? <TriangleAlert /> : <Copy />}
        </Button>
        <pre aria-label="TypeScript 请求代码">{source}</pre>
      </div>
    </div>
  )
}

function readPreferences(): ApiCodePreferences {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<ApiCodePreferences>
    return {
      client: validClient(saved.client) ? saved.client : DEFAULT_API_CODE_PREFERENCES.client,
      axios: normalizeReference(saved.axios, 'axios'),
      alova: normalizeReference(saved.alova, 'alova'),
    }
  } catch {
    return defaultPreferences()
  }
}

function normalizeReference(value: Partial<ApiCodeClientReference> | undefined, client: ApiCodeClient): ApiCodeClientReference {
  const fallback = DEFAULT_API_CODE_PREFERENCES[client]
  return {
    instanceName: typeof value?.instanceName === 'string' ? value.instanceName : fallback.instanceName,
    importPath: typeof value?.importPath === 'string' ? value.importPath : fallback.importPath,
    importStyle: validImportStyle(value?.importStyle) ? value.importStyle : fallback.importStyle,
  }
}

function defaultPreferences(): ApiCodePreferences {
  return {
    client: DEFAULT_API_CODE_PREFERENCES.client,
    axios: { ...DEFAULT_API_CODE_PREFERENCES.axios },
    alova: { ...DEFAULT_API_CODE_PREFERENCES.alova },
  }
}

function validClient(value: unknown): value is ApiCodeClient {
  return value === 'axios' || value === 'alova'
}

function validImportStyle(value: unknown): value is ApiCodeImportStyle {
  return value === 'default' || value === 'named' || value === 'none'
}
