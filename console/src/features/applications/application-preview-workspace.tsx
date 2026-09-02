import { useMutation, useQuery } from '@tanstack/react-query'
import { FileCode2 } from 'lucide-react'
import { useState } from 'react'

import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { QueryState } from '@/components/composed/query-state/query-state'
import { Button } from '@platform/ui/components/generated/shadcn/button'

import { downloadApplicationArchive, fetchApplicationPreview } from './commands'

export function ApplicationPreviewWorkspace({ applicationId }: Readonly<{ applicationId: number }>) {
  const preview = useQuery({
    queryKey: ['application-preview', applicationId],
    enabled: false,
    queryFn: () => fetchApplicationPreview(applicationId),
  })
  const download = useMutation({
    mutationFn: () => downloadApplicationArchive(applicationId),
    onSuccess: (blob) => saveArchive(blob, `application-${applicationId}.zip`),
  })
  const [selectedPath, setSelectedPath] = useState('')
  const files = preview.data?.files ?? []
  const selected = files.find((file) => file.filePath === selectedPath) ?? files[0]

  return (
    <section aria-label="应用生成预览" className="library-preview-workspace">
      <header className="resource-section-heading">
        <div><strong>应用生成预览</strong><span>模块、配置和部署文件</span></div>
        <div className="inline-actions"><CatalogIconAction disabled={preview.isFetching} elementKey="studio.application.preview.refresh" onClick={() => { void preview.refetch() }} /><CatalogIconAction disabled={!files.length || download.isPending} elementKey="studio.application.preview.download" onClick={() => { void download.mutateAsync() }} /></div>
      </header>
      <QueryState error={preview.error ?? download.error} pending={preview.isFetching || download.isPending}>
        {files.length ? <div className="library-preview-grid"><nav aria-label="应用生成文件">{files.map((file) => <Button className={file.filePath === selected?.filePath ? 'active' : undefined} key={file.filePath} onClick={() => setSelectedPath(file.filePath)} type="button" variant="ghost"><FileCode2 /><span>{file.filePath}</span></Button>)}</nav><pre><code>{selected?.content}</code></pre></div> : <div className="feature-workbench-empty"><FileCode2 /><strong>点击生成预览</strong></div>}
      </QueryState>
    </section>
  )
}

function saveArchive(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}
