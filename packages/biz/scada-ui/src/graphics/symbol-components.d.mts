import type { Component } from 'vue'
export function registerSymbolComponents(definitions: Record<string, Component>): void
export function unregisterSymbolComponents(keys: string[]): void
export function resolveSymbolComponent(key: string | undefined): Component | undefined
export function listSymbolComponents(): string[]
