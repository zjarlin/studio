import type * as THREE from 'three'
import type { SceneDocument } from './protocol.mjs'
export function buildScene(engine: typeof THREE, document: SceneDocument): THREE.Group
export function disposeScene(root: THREE.Object3D): void
