/**
 * 万能预览的对外契约。
 *
 * 与旧插件 `aio-plugin-preview/src/formats.rs` **同形**：那张表是前后端唯一的格式
 * 事实来源（后端 `/formats` 暴露，前端据此选渲染器）。这里把「渲染器标识」做成
 * 联合类型而不是裸字符串 —— 前端注册表用 `Record<Renderer, () => Promise<...>>`
 * 声明，新增一个渲染器时类型会点名「你没接上」，而不是等到用户打开某个扩展名才白屏。
 */

/** 渲染器标识。新增成员要同时改 `RENDERERS` 表与前端注册表。 */
export type Renderer =
  | 'image'
  | 'pdf'
  | 'video'
  | 'audio'
  | 'text'
  | 'markdown'
  | 'docx'
  | 'xlsx'
  | 'dwg'
  | 'model'
  | 'archive'
  | 'download'

/**
 * 本次会话打开的一个文件。
 *
 * `bytes` 是浏览器内存里的原文；`historyId` 是落库后的历史编号（超限或失败为 null）。
 */
export interface OpenedFile {
  readonly id: string
  readonly name: string
  readonly mime: string
  readonly bytes: Uint8Array
  readonly renderer: Renderer
  readonly historyId: string | null
}

/** 一组格式声明。 */
export interface PreviewFormat {
  readonly renderer: Renderer
  readonly category: 'image' | 'document' | 'media' | 'code' | 'cad' | 'model' | 'archive'
  readonly label: string
  /** 小写、不含点。 */
  readonly extensions: readonly string[]
}

export interface PreviewCapabilities {
  readonly formats: readonly PreviewFormat[]
  /** 浏览器内直接预览的单文件上限（字节）。 */
  readonly maxInlineBytes: number
}

/** 一条「最近打开」。`content` 不在列表里 —— 只有 `/history/open` 才取正文。 */
export interface PreviewHistoryEntry {
  readonly id: string
  readonly name: string
  readonly mime: string
  readonly size: number
  /** 毫秒时间戳（PG 的 `timestamptz` 转出来）。 */
  readonly openedAt: number
}

/** 保存历史时的请求体：正文按 base64 上行（旧插件同口径）。 */
export interface PreviewHistorySave {
  readonly name: string
  readonly mime: string
  /** base64；解码后 ≤ 4 MiB。 */
  readonly content: string
}

/** 重新打开一条历史：返回正文（base64）。 */
export interface PreviewHistoryContent {
  readonly id: string
  readonly name: string
  readonly mime: string
  readonly content: string
}

/** 保存上限（与旧插件逐字相同）。 */
export const MAX_HISTORY_FILE_BYTES = 4 * 1024 * 1024
/** 单用户历史总字节上限。 */
export const MAX_HISTORY_TOTAL_BYTES = 256 * 1024 * 1024
/** 单用户最多保留条数。 */
export const MAX_HISTORY_ENTRIES = 100
/** 保留天数。 */
export const HISTORY_RETENTION_DAYS = 30

/**
 * 格式表（旧插件 `formats.rs` 的逐条照搬）。
 *
 * 顺序有意义：`detect` 取**第一个**命中的渲染器，所以 `csv` 归 `text` 而不是 `xlsx`
 * （旧插件表里 `text` 排在 `xlsx` 前面）。改顺序会悄悄改变用户看到的界面。
 */
export const PREVIEW_FORMATS: readonly PreviewFormat[] = [
  {
    renderer: 'image',
    category: 'image',
    label: '图片',
    extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif', 'ico', 'tif', 'tiff'],
  },
  { renderer: 'pdf', category: 'document', label: 'PDF', extensions: ['pdf'] },
  { renderer: 'video', category: 'media', label: '视频', extensions: ['mp4', 'webm', 'ogv', 'mov', 'm4v'] },
  {
    renderer: 'audio',
    category: 'media',
    label: '音频',
    extensions: ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac'],
  },
  {
    renderer: 'text',
    category: 'code',
    label: '文本与代码',
    extensions: [
      'txt', 'log', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'toml', 'ini', 'conf', 'env',
      'sh', 'bash', 'zsh', 'ps1', 'bat', 'py', 'rs', 'go', 'java', 'kt', 'kts', 'c', 'h', 'cpp',
      'hpp', 'cc', 'cs', 'rb', 'php', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'vue', 'svelte',
      'css', 'scss', 'less', 'html', 'htm', 'sql', 'gql', 'graphql', 'proto', 'dockerfile',
      'makefile', 'gradle', 'lua', 'swift', 'dart', 'scala', 'r', 'm', 'pl', 'vim',
    ],
  },
  { renderer: 'markdown', category: 'document', label: 'Markdown', extensions: ['md', 'markdown', 'mdx'] },
  { renderer: 'docx', category: 'document', label: 'Word', extensions: ['docx'] },
  { renderer: 'xlsx', category: 'document', label: '表格', extensions: ['xlsx', 'xls', 'xlsm', 'ods'] },
  { renderer: 'dwg', category: 'cad', label: 'CAD 图纸', extensions: ['dwg', 'dxf'] },
  {
    renderer: 'model',
    category: 'model',
    label: '3D 模型',
    extensions: [
      'step', 'stp', 'iges', 'igs', 'brep', 'glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', 'dae',
      '3mf', 'vtk', 'pcd', 'xyz',
    ],
  },
  {
    renderer: 'archive',
    category: 'archive',
    label: '压缩包',
    extensions: ['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar'],
  },
]

/** 浏览器内直接预览上限（256 MiB，与旧插件一致）。 */
export const MAX_INLINE_BYTES = 256 * 1024 * 1024
