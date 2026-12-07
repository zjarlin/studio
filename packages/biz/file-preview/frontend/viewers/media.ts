// 音视频：使用浏览器原生解码，不做转码。
import type { Viewer, ViewerFile, ViewerHelpers } from './contract.ts'

function build(tag: 'video' | 'audio'): Viewer {
  return (container, file: ViewerFile, helpers: ViewerHelpers) => {
    const url = helpers.objectUrl()
    const element = document.createElement(tag)
    element.src = url
    element.controls = true
    element.preload = 'metadata'
    element.style.cssText =
      tag === 'video'
        ? 'max-width:100%;max-height:100%;margin:auto;display:block'
        : 'width:100%;max-width:640px;margin:auto;display:block'
    element.addEventListener('error', () => {
      helpers.fail(`浏览器无法解码「${file.name}」；如需通用播放请转码为 MP4(H.264)/WebM`)
    })
    element.addEventListener('loadedmetadata', () => {
      const seconds = Number((element as HTMLMediaElement).duration)
      if (Number.isFinite(seconds) && seconds > 0) {
        helpers.report(`时长 ${Math.round(seconds)} 秒`)
      }
    })
    container.replaceChildren(element)
    return () => helpers.revoke(url)
  }
}

export const video = build('video')
export const audio = build('audio')
