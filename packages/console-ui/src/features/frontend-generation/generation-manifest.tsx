import { FileCode2Icon, FilesIcon, FolderCodeIcon } from 'lucide-react'

import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@platform/ui/components/generated/shadcn/empty'

import type { FrontendGenerationModel } from './commands'
import { generatedFiles } from './generation-plan'

import './generation-manifest.css'

export function GenerationManifest({ models }: Readonly<{ models: FrontendGenerationModel[] }>) {
  const fileCount = models.reduce((total, model) => total + generatedFiles(model).length, 0)

  return (
    <section aria-label="生成清单" className="generation-manifest">
      <header className="generation-pane-heading">
        <div><h2>生成清单</h2><p>包含左树依赖；更新 Studio 生成目录，跳过手工目录</p></div>
        <div className="generation-manifest-stats">
          <span><strong>{models.length}</strong> 个模型</span>
          <span><strong>{fileCount}</strong> 个文件</span>
        </div>
      </header>
      {models.length ? (
        <div className="generation-manifest-scroll">
          {models.map((model) => {
            const files = generatedFiles(model)
            return (
              <article className="generation-output" key={model.modelCode}>
                <header>
                  <FolderCodeIcon />
                  <div><strong>{model.className}</strong><code>{model.className}/</code></div>
                  <span>{files.length} 个文件</span>
                </header>
                <ul>
                  {files.map((file) => (
                    <li key={file}><FileCode2Icon /><code>{file}</code></li>
                  ))}
                </ul>
              </article>
            )
          })}
        </div>
      ) : (
        <Empty className="generation-pane-empty">
          <EmptyHeader>
            <EmptyMedia variant="icon"><FilesIcon /></EmptyMedia>
            <EmptyTitle>未选择模型</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
    </section>
  )
}
