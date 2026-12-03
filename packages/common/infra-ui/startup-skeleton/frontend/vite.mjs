import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const readAsset = (name) => readFileSync(new URL(`./skeleton/${name}`, import.meta.url), 'utf8').trim()

/** @returns {import('vite').Plugin} */
export default function startupSkeleton() {
  const style = readAsset('view.css')
  const view = readAsset('view.html')
  const startup = readAsset('startup.js')
  let entry

  return {
    name: 'studio:startup-skeleton',
    configResolved({ root }) {
      entry = resolve(root, 'index.html')
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { filename }) {
        if (resolve(filename) !== entry) {
          return
        }
        // 注入最终 HTML，避免脚本被合并到要等待的应用模块里。
        return [
          { tag: 'style', injectTo: 'head', children: style },
          {
            tag: 'div',
            attrs: { id: 'studio-startup-skeleton' },
            injectTo: 'body',
            children: view,
          },
          { tag: 'script', injectTo: 'body', children: startup },
        ]
      },
    },
  }
}
