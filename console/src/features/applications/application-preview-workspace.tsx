import { useQuery } from '@tanstack/react-query'
import { FileCode2 } from 'lucide-react'
import { useState } from 'react'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { QueryState } from '@/components/composed/query-state/query-state'
import { Button } from '@platform/ui/components/generated/shadcn/button'

import { fetchApplicationPreview } from './commands'

export function ApplicationPreviewWorkspace({ applicationId }: Readonly<{ applicationId: number }>) {
  const preview = useQuery({
    queryKey: ['application-preview', applicationId],
    enabled: false,
    queryFn: () => fetchApplicationPreview(applicationId),
  })
  const [selectedPath, setSelectedPath] = useState('')
  const files = preview.data?.files ?? []
  const selected = files.find((file) => file.filePath === selectedPath) ?? files[0]

  return (
    <section aria-label="应用生成预览" className="library-preview-workspace">
      <header className="resource-section-heading">
        <div><strong>应用生成预览</strong><span>模块、配置和部署文件</span></div>
        <CatalogIconAction disabled={preview.isFetching} elementKey="studio.application.preview.refresh" onClick={() => { void preview.refetch() }} />
      </header>
      <QueryState error={preview.error} pending={preview.isFetching}>
        {files.length ? <div className="library-preview-grid"><nav aria-label="应用生成文件">{files.map((file) => <Button className={file.filePath === selected?.filePath ? 'active' : undefined} key={file.filePath} onClick={() => setSelectedPath(file.filePath)} type="button" variant="ghost"><FileCode2 /><span>{file.filePath}</span></Button>)}</nav><pre><code>{selected?.content}</code></pre></div> : <div className="feature-workbench-empty"><FileCode2 /><strong>点击生成预览</strong></div>}
      </QueryState>
    </section>
  )
}
