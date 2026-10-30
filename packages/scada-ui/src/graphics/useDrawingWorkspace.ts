import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { findSymbol, type SymbolDefinition } from './catalog.mjs'
import {
  DrawingError,
  applyDrawingCommands,
  emptyScene,
  exportSceneSvg,
  exportSymbolSvg,
  galleryScene,
  treatmentExample,
  validateScene,
  type DrawingCommand,
  type DrawingNode,
  type DrawingShape,
  type ShapeKind,
  type DrawingScene
} from './scene.mjs'

type Translator = (key: string) => string

// getRandomValues 在内网 HTTP 页面也可用，避免 randomUUID 的安全上下文限制。
function newId(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return prefix + '-' + Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
}
export interface DrawingCanvasHandle {
  fit(): void
  zoom(factor: number): void
  point(x: number, y: number): { x: number; y: number }
  redraw(): void
}

export function useDrawingWorkspace(
  t: Translator,
  catalog: () => SymbolDefinition[],
  managed = false
) {
  function example() {
    const drawing = treatmentExample((id) => t('examples.' + id))
    const supported = drawing.nodes.every((node) =>
      catalog().some((entry) => entry.code === node.symbol)
    )
    return supported ? drawing : galleryScene((code) => t('symbols.' + code), catalog())
  }
  const scene = ref<DrawingScene>(emptyScene())
  const canvas = ref<DrawingCanvasHandle>()
  const selectedId = ref('')
  const selected = computed(() => scene.value.nodes.find((node) => node.id === selectedId.value))
  const selectedShape = computed(() =>
    scene.value.shapes?.find((shape) => shape.id === selectedId.value)
  )
  const editing = ref(true)
  const error = ref('')
  const connecting = ref(false)
  const sourceId = ref('')
  const past = ref<DrawingScene[]>([])
  const future = ref<DrawingScene[]>([])
  const saved = ref(JSON.stringify(scene.value))
  const dirty = computed(() => JSON.stringify(scene.value) !== saved.value)

  function showError(cause: unknown) {
    error.value =
      cause instanceof DrawingError
        ? t('errors.' + cause.code)
        : cause instanceof SyntaxError
          ? t('errors.invalidJson')
          : cause instanceof Error
            ? cause.message
            : String(cause)
    canvas.value?.redraw()
  }

  function replace(next: DrawingScene) {
    past.value = [...past.value.slice(-39), scene.value]
    future.value = []
    scene.value = next
    error.value = ''
    if (![...next.nodes, ...(next.shapes ?? [])].some((node) => node.id === selectedId.value)) {
      selectedId.value = ''
    }
  }

  function run(commands: unknown) {
    if (!editing.value) {
      return false
    }
    try {
      replace(applyDrawingCommands(scene.value, commands, catalog()))
      return true
    } catch (cause) {
      showError(cause)
      return false
    }
  }

  function add(code: string, position?: { x: number; y: number }) {
    if (!editing.value) {
      return
    }
    const offset = (scene.value.nodes.length % 5) * 24
    const id = newId('node')
    const command: DrawingCommand = {
      op: 'add',
      node: {
        id,
        symbol: code,
        label: t('symbols.' + code),
        x: Math.round(position?.x ?? 180 + offset),
        y: Math.round(position?.y ?? 140 + offset)
      }
    }
    if (run([command])) {
      selectedId.value = id
    }
  }

  function addShape(kind: ShapeKind, position?: { x: number; y: number }) {
    const id = newId('shape')
    const offset = ((scene.value.shapes?.length ?? 0) % 5) * 24
    const shape = {
      id,
      kind,
      x: Math.round(position?.x ?? 180 + offset),
      y: Math.round(position?.y ?? 140 + offset),
      ...(kind === 'text' ? { text: t('shapes.text'), fill: '#d8e7f0', stroke: 'none' } : {})
    }
    if (run([{ op: 'addShape', shape }])) {
      selectedId.value = id
    }
  }

  function updateShape(patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>) {
    if (selectedShape.value) {
      run([{ op: 'updateShape', id: selectedShape.value.id, patch }])
    }
  }

  function update(patch: Partial<DrawingNode>) {
    if (selected.value) {
      run([{ op: 'update', id: selected.value.id, patch }])
    }
  }

  function select(id: string) {
    selectedId.value = id
    if (!connecting.value || !id) {
      return
    }
    if (!sourceId.value || sourceId.value === id) {
      sourceId.value = id
      return
    }
    const from = scene.value.nodes.find((node) => node.id === sourceId.value)
    const to = scene.value.nodes.find((node) => node.id === id)
    if (!from || !to) {
      sourceId.value = id
      return
    }
    const fromPorts = findSymbol(from.symbol, catalog()).ports
    const toPorts = findSymbol(to.symbol, catalog()).ports
    const fromPort = fromPorts.find((port) => port.id === 'out') || fromPorts[0]
    const toPort = toPorts.find((port) => port.id === 'in') || toPorts[0]
    if (!fromPort || !toPort) {
      showError(new DrawingError('missingPort'))
      return
    }
    const changed = run([
      {
        op: 'connect',
        id: newId('line'),
        from: { node: from.id, port: fromPort.id },
        to: { node: to.id, port: toPort.id }
      }
    ])
    if (changed) {
      connecting.value = false
      sourceId.value = ''
    }
  }

  function toggleConnect() {
    if (!editing.value) {
      return
    }
    connecting.value = !connecting.value
    sourceId.value = connecting.value ? (selected.value?.id ?? '') : ''
  }

  function remove() {
    if (selectedId.value) {
      run([{ op: 'remove', id: selectedId.value }])
    }
  }

  function duplicate() {
    if (selectedShape.value) {
      const shape = selectedShape.value
      const id = newId('shape')
      if (
        run([
          {
            op: 'addShape',
            shape: { ...shape, id, x: shape.x + 32, y: shape.y + 32 }
          }
        ])
      ) {
        selectedId.value = id
      }
      return
    }
    if (!selected.value) {
      return
    }
    const id = newId('node')
    const node = {
      ...selected.value,
      id,
      x: selected.value.x + 32,
      y: selected.value.y + 32
    }
    if (run([{ op: 'add', node }])) {
      selectedId.value = id
    }
  }

  function undo() {
    const previous = past.value.at(-1)
    if (!previous) {
      return
    }
    future.value = [...future.value, scene.value]
    past.value = past.value.slice(0, -1)
    scene.value = previous
    selectedId.value = ''
    connecting.value = false
  }

  function redo() {
    const next = future.value.at(-1)
    if (!next) {
      return
    }
    past.value = [...past.value, scene.value]
    future.value = future.value.slice(0, -1)
    scene.value = next
    selectedId.value = ''
    connecting.value = false
  }

  function load(kind: 'empty' | 'gallery' | 'example') {
    if (dirty.value && !window.confirm(t('clearConfirm'))) {
      return
    }
    const factories = {
      empty: emptyScene,
      gallery: () => galleryScene((code) => t('symbols.' + code), catalog()),
      example
    }
    replace(factories[kind]())
    connecting.value = false
    void nextTick(() => canvas.value?.fit())
  }

  function download(content: string, filename: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }))
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function save() {
    const content = JSON.stringify(scene.value, null, 2)
    download(content, 'industrial-drawing.scada', 'application/json')
    if (!managed) {
      saved.value = JSON.stringify(scene.value)
    }
  }

  function exportSvg() {
    download(exportSceneSvg(scene.value, catalog()), 'industrial-drawing.svg', 'image/svg+xml')
  }

  function exportSymbol() {
    if (!selected.value) {
      return
    }
    download(
      exportSymbolSvg(selected.value.symbol, selected.value.state, catalog()),
      selected.value.symbol + '.svg',
      'image/svg+xml'
    )
  }

  async function open(file?: File) {
    if (!file) {
      return
    }
    try {
      if (file.size > 2 * 1024 * 1024) {
        throw new Error(t('fileTooLarge'))
      }
      const next = validateScene(JSON.parse(await file.text()), catalog())
      if (dirty.value && !window.confirm(t('clearConfirm'))) {
        return
      }
      replace(next)
      if (!managed) {
        saved.value = JSON.stringify(next)
      }
      connecting.value = false
      await nextTick()
      canvas.value?.fit()
    } catch (cause) {
      showError(cause)
    }
  }

  function beforeUnload(event: BeforeUnloadEvent) {
    if (dirty.value) {
      event.preventDefault()
      event.returnValue = ''
    }
  }
  onMounted(() => window.addEventListener('beforeunload', beforeUnload))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
  onBeforeRouteLeave(() => managed || !dirty.value || window.confirm(t('leaveConfirm')))

  function resetScene(document: DrawingScene) {
    scene.value = validateScene(document, catalog())
    saved.value = JSON.stringify(scene.value)
    past.value = []
    future.value = []
    selectedId.value = ''
    connecting.value = false
    error.value = ''
    void nextTick(() => canvas.value?.fit())
  }

  function markSaved(document: DrawingScene) {
    saved.value = JSON.stringify(validateScene(document, catalog()))
  }

  return {
    scene,
    canvas,
    selectedId,
    selected,
    selectedShape,
    addShape,
    updateShape,
    editing,
    error,
    connecting,
    sourceId,
    past,
    future,
    dirty,
    resetScene,
    markSaved,
    run,
    add,
    update,
    select,
    toggleConnect,
    remove,
    duplicate,
    undo,
    redo,
    load,
    save,
    open,
    exportSvg,
    exportSymbol
  }
}
