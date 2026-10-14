import type { CanvasPlugin, EventContribution, PropertyContribution, SymbolPlugin } from './types.d.mts'
import type { Component } from 'vue'

export function registerPlugins(list: CanvasPlugin | CanvasPlugin[]): number
export function unregisterPlugin(id: string): boolean
export function resolveSymbol(code: string): SymbolPlugin | undefined
export function resolveEvents(code: string): EventContribution[]
export function resolveProperties(code: string): PropertyContribution[]
export function resolveSlots(slot: 'leftPanel' | 'rightPanel' | 'inspector' | 'toolbar'): Component[]
export function registeredSymbolCodes(): string[]
export function clearRegistry(): void

export function subscribeRegistry(listener: () => void): () => void
export function acquirePlugins(list: CanvasPlugin[]): () => void
