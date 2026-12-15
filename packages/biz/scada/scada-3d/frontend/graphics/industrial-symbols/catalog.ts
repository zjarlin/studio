import { validateIndustrialSymbol, type IndustrialSymbol } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'

export interface WorkshopAsset {
    kind: string
    code: string
    revision: string
    name: string
    content: Record<string, unknown>
}

export interface IndustrialEntry {
    code: string
    revision: string
    name: string
    thumbnail: string
    definition: IndustrialSymbol
}

export function industrialCatalog(assets: WorkshopAsset[]) {
    const entries: IndustrialEntry[] = []
    const errors: string[] = []
    for (const { kind, code, name, revision, content } of assets) {
        if (kind !== 'SYMBOL' || content.industrialSymbol === undefined) { continue }
        try {
            const definition = validateIndustrialSymbol(content.industrialSymbol)
            const image = Array.isArray(content.parts) && content.parts[0]?.image
            const thumbnail = typeof image === 'string' && image.startsWith('data:image/png;base64,') ? image : ''
            entries.push({ code, name, revision, definition, thumbnail })
        } catch (error) {
            errors.push(`${name} (${String(error)})`)
        }
    }
    return { entries, errors }
}
