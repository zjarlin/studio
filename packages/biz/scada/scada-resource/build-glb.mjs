import { exportGlb, THREE } from './.tools/glb-export.mjs'

const ROOT = '/home/zjarlin/projects/water-treatment/studio/packages/biz/scada/scada-resource'

const COLORS = {
  blue: new THREE.Color('#4d8d9d'),
  light: new THREE.Color('#c6d2da'),
  dark: new THREE.Color('#344d60'),
  gold: new THREE.Color('#daa65d'),
}
const MT = {}
for (const k of Object.keys(COLORS)) {
  MT[k] = new THREE.MeshStandardMaterial({ color: COLORS[k], metalness: 0.5, roughness: 0.45 })
}

const PI = Math.PI
let triSum = 0

function mesh(geo, key, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, MT[key])
  o.position.set(x, y, z)
  o.rotation.set(rx, ry, rz)
  o.updateMatrixWorld()
  const n = geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3
  triSum += n
  return o
}
function box(w, h, d, key, x, y, z, rx, ry, rz) { return mesh(new THREE.BoxGeometry(w, h, d), key, x, y, z, rx, ry, rz) }
function cyl(r, h, key, x, y, z, rx, ry, rz, segs = 30, hs = 2) { return mesh(new THREE.CylinderGeometry(r, r, h, segs, hs), key, x, y, z, rx, ry, rz) }
function cyltr(rt, rb, h, key, x, y, z, rx, ry, rz, segs = 32) { return mesh(new THREE.CylinderGeometry(rt, rb, h, segs, 1), key, x, y, z, rx, ry, rz) }
function sph(r, key, x, y, z, sy = 1) { const o = mesh(new THREE.SphereGeometry(r, 22, 14), key, x, y, z); o.scale.set(1, sy, 1); o.updateMatrixWorld(); return o }
function torus(r, tube, key, x, y, z, rs = 24, ts = 12, rx, ry, rz) { return mesh(new THREE.TorusGeometry(r, tube, rs, ts), key, x, y, z, rx, ry, rz) }
function cone(rt, rb, h, key, x, y, z, segs = 26) { return mesh(new THREE.ConeGeometry(rt, rb, h, segs), key, x, y, z) }

const builders = {}

builders['glb/pump/horizontal-centrifugal-pump.glb'] = (scene) => {
  scene.add(box(1.7, 0.05, 0.55, 'dark', 0, 0.025, 0))
  for (const sx of [-0.72, 0.72]) for (const sz of [-0.19, 0.19]) scene.add(box(0.13, 0.07, 0.22, 'dark', sx, 0.035, sz))
  scene.add(cyl(0.27, 1.15, 'blue', 0, 0.32, 0, 0, 0, PI / 2, 32, 2))
  scene.add(cyl(0.27, 0.07, 'dark', -0.615, 0.32, 0, 0, 0, PI / 2, 30, 1))
  scene.add(cyl(0.11, 0.42, 'light', 0.60, 0.62, 0, PI / 2, 0, 0, 22, 1))
  scene.add(cyl(0.34, 0.11, 'gold', -0.70, 0.32, 0, 0, 0, PI / 2, 28, 1))
  scene.add(torus(0.13, 0.018, 'gold', 0.60, 0.62, 0.21, 20, 10))
  scene.add(box(0.04, 0.04, 0.05, 'dark', -0.55, 0.07, 0))
  scene.add(cyl(0.03, 0.13, 'light', -0.11, 0.46, 0, 0, 0, PI / 2, 12, 1))
  scene.add(cyl(0.03, 0.13, 'light', 0.11, 0.46, 0, 0, 0, PI / 2, 12, 1))
  scene.add(box(0.04, 0.30, 0.06, 'dark', -0.175, 0.20, 0))
  scene.add(box(0.04, 0.30, 0.06, 'dark', 0.175, 0.20, 0))
  scene.add(box(0.40, 0.04, 0.06, 'dark', 0, 0.35, 0))
  scene.add(box(0.12, 0.16, 0.10, 'dark', 0.43, 0.54, 0))
}

builders['glb/pump/vertical-multistage-pump.glb'] = (scene) => {
  scene.add(box(0.72, 0.04, 0.72, 'dark', 0, 0.02, 0))
  scene.add(torus(0.33, 0.095, 'light', 0, 0.095, 0, 26, 14))
  for (let k = 0; k < 4; k++) scene.add(cyl(0.23, 0.45, 'blue', 0, 0.225 + k * 0.47, 0, 0, 0, 0, 26, 2))
  scene.add(cyl(0.30, 0.10, 'gold', 0, 0.05, 0, 0, 0, 0, 28, 1))
  scene.add(cyl(0.30, 0.10, 'gold', 0, 2.045, 0, 0, 0, 0, 28, 1))
  scene.add(cyl(0.10, 0.50, 'light', 0.40, 2.27, 0, PI / 2, 0, 0, 20, 1))
}

builders['glb/pump/submersible-sewage-pump.glb'] = (scene) => {
  scene.add(cyl(0.31, 0.14, 'dark', 0, 0.07, 0, 0, 0, 0, 26, 1))
  for (const a of [0, 45, 90, 135, 180, 225, 270, 315]) {
    const r = (PI / 180) * a
    scene.add(box(0.02, 0.46, 0.02, 'dark', 0.22 * Math.cos(r), 0.30, 0.22 * Math.sin(r), 0, 0, r))
  }
  scene.add(cone(0.17, 0.33, 0.56, 'blue', 0, 0.28, 0, 26))
  scene.add(cyl(0.25, 1.30, 'blue', 0, 0.93, 0, 0, 0, 0, 28, 2))
  scene.add(cyl(0.25, 0.52, 'dark', 0, 1.78, 0, 0, 0, 0, 28, 2))
  scene.add(torus(0.17, 0.026, 'gold', 0, 2.06, 0, 22, 10, PI / 2, 0, 0))
  scene.add(box(0.02, 0.26, 0.02, 'dark', 0.12, 1.91, 0, 0, 0, PI / 4))
  scene.add(box(0.02, 0.26, 0.02, 'dark', -0.12, 1.91, 0, 0, 0, -PI / 4))
  scene.add(torus(0.22, 0.016, 'light', 0, 2.32, 0.30, 24, 12))
  scene.add(cyl(0.012, 0.35, 'light', 0, 2.20, 0.65, PI / 2, 0, 0, 14, 1))
}

builders['glb/valve/flanged-gate-valve.glb'] = (scene) => {
  scene.add(box(1.05, 0.38, 0.38, 'blue', 0, 0.19, 0))
  scene.add(box(0.40, 0.34, 0.40, 'dark', 0, 0.55, 0))
  scene.add(cyl(0.028, 0.66, 'light', 0, 1.05, 0, 0, 0, 0, 14, 2))
  scene.add(torus(0.25, 0.032, 'light', 0, 1.38, 0, 24, 12, PI / 2, 0, 0))
  scene.add(cyl(0.38, 0.14, 'gold', -0.595, 0.19, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.38, 0.14, 'gold', 0.595, 0.19, 0, 0, 0, PI / 2, 28, 1))
  scene.add(box(0.05, 0.40, 0.06, 'dark', -0.23, 0.59, 0))
  scene.add(box(0.05, 0.40, 0.06, 'dark', 0.23, 0.59, 0))
  scene.add(box(0.11, 0.09, 0.11, 'gold', 0, 1.42, 0))
  for (const sx of [-0.47, 0.47]) for (const sz of [-0.19, 0.19]) scene.add(box(0.02, 0.42, 0.02, 'dark', sx, 0.40, sz))
}

builders['glb/valve/electric-butterfly-valve.glb'] = (scene) => {
  scene.add(cyl(0.25, 1.20, 'blue', 0, 0.25, 0, 0, 0, PI / 2, 30, 2))
  scene.add(cyl(0.22, 0.05, 'dark', 0, 0.25, 0, 0, 0, PI / 2, 26, 1))
  scene.add(cyl(0.022, 0.82, 'light', 0.35, 0.91, 0, 0, 0, PI / 2, 12, 1))
  scene.add(box(0.44, 0.34, 0.34, 'light', 0.35, 1.42, 0))
  scene.add(torus(0.18, 0.026, 'dark', 0.35, 1.62, 0.22, 20, 10, PI / 2, 0, 0))
  scene.add(cyl(0.40, 0.14, 'gold', -0.72, 0.25, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.40, 0.14, 'gold', 0.72, 0.25, 0, 0, 0, PI / 2, 28, 1))
  for (const sx of [-0.66, 0.66]) for (const sz of [-0.2, 0.2]) scene.add(box(0.02, 0.10, 0.02, 'dark', sx, 0.25, sz))
}

builders['glb/valve/check-valve.glb'] = (scene) => {
  scene.add(box(1.10, 0.44, 0.44, 'blue', 0, 0.22, 0))
  scene.add(box(0.66, 0.07, 0.40, 'dark', -0.12, 0.36, 0, 0, 0, PI / 6))
  scene.add(torus(0.24, 0.022, 'dark', 0, 0.43, 0, 22, 12, PI / 2, 0, 0))
  scene.add(cyl(0.022, 0.42, 'light', 0.18, 0.44, 0, 0, 0, PI / 2, 12, 1))
  scene.add(cyl(0.39, 0.15, 'gold', -0.635, 0.22, 0, 0, 0, PI / 2, 26, 1))
  scene.add(cyl(0.39, 0.15, 'gold', 0.635, 0.22, 0, 0, 0, PI / 2, 26, 1))
  scene.add(box(1.00, 0.10, 0.42, 'dark', 0, 0.46, 0))
  for (let i = 0; i < 12; i++) { const a = (PI / 180) * (i * 30); scene.add(box(0.02, 0.09, 0.02, 'gold', 0.53 * Math.cos(a), 0.43, 0.53 * Math.sin(a))) }
}

builders['glb/tank/vertical-storage-tank.glb'] = (scene) => {
  scene.add(sph(0.63, 'blue', 0, 0.315, 0, 0.5))
  scene.add(cyl(0.63, 1.45, 'blue', 0, 1.065, 0, 0, 0, 0, 24, 3))
  scene.add(sph(0.63, 'blue', 0, 2.07, 0, 0.5))
  scene.add(cyl(0.10, 0.42, 'light', 0, 2.635, 0, 0, 0, 0, 18, 1))
  scene.add(cyl(0.16, 0.09, 'gold', 0, 2.905, 0, 0, 0, 0, 22, 1))
  for (const a of [45, 135, 225, 315]) { const r = (PI / 180) * a; scene.add(box(0.07, 0.50, 0.07, 'dark', 0.46 * Math.cos(r), 0.25, 0.46 * Math.sin(r))) }
}

builders['glb/tank/stirred-reactor.glb'] = (scene) => {
  scene.add(sph(0.57, 'blue', 0, 0.285, 0, 0.5))
  scene.add(cyl(0.57, 1.50, 'blue', 0, 1.035, 0, 0, 0, 0, 24, 3))
  scene.add(sph(0.57, 'blue', 0, 2.07, 0, 0.5))
  scene.add(cyl(0.31, 0.20, 'dark', 0, 2.355, 0, 0, 0, 0, 26, 1))
  scene.add(cyl(0.025, 1.48, 'light', 0, 0.88, 0, 0, 0, 0, 12, 2))
  for (const sz of [-0.19, 0.19]) scene.add(box(0.38, 0.05, 0.07, 'dark', 0, 0.30, sz))
  for (const sx of [-0.19, 0.19]) scene.add(box(0.07, 0.05, 0.38, 'dark', sx, 0.30, 0))
  scene.add(box(0.35, 0.33, 0.35, 'gold', 0, 2.62, 0))
}

builders['glb/heat/shell-tube-heat-exchanger.glb'] = (scene) => {
  scene.add(cyltr(0.44, 0.44, 2.10, 'blue', 0, 0.44, 0, 0, 0, PI / 2, 30))
  scene.add(cyl(0.49, 0.22, 'dark', -1.16, 0.44, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.49, 0.22, 'dark', 1.16, 0.44, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.56, 0.15, 'gold', -1.335, 0.44, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.56, 0.15, 'gold', 1.335, 0.44, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.11, 0.44, 'light', -0.80, 1.10, 0, 0, 0, 0, 20, 1))
  scene.add(cyl(0.11, 0.44, 'light', 0.80, 0.22, 0, 0, 0, 0, 20, 1))
  for (let i = 0; i < 10; i++) { const a = (PI / 180) * (i * 36); scene.add(cyl(0.015, 1.95, 'light', 0.36 * Math.cos(a), 0.44, 0.36 * Math.sin(a), 0, 0, PI / 2, 10, 2)) }
  scene.add(box(0.50, 0.10, 0.34, 'dark', -0.85, 0.05, 0))
  scene.add(box(0.50, 0.10, 0.34, 'dark', 0.85, 0.05, 0))
}

builders['glb/heat/cooling-tower.glb'] = (scene) => {
  scene.add(box(1.15, 0.30, 1.15, 'dark', 0, 0.15, 0))
  scene.add(cyltr(0.32, 0.72, 1.70, 'blue', 0, 1.15, 0, 0, 0, 0, 32))
  scene.add(torus(0.72, 0.04, 'light', 0, 0.34, 0, 28, 14))
  for (let i = 0; i < 6; i++) { const a = (PI / 180) * (i * 60); scene.add(box(0.55, 0.06, 0.10, 'dark', 0.44 * Math.cos(a), 0.34, 0.44 * Math.sin(a), 0, a, 0)) }
  for (let i = 0; i < 8; i++) { const a = (PI / 180) * (i * 45); scene.add(box(0.95, 0.45, 0.04, 'dark', 0.60 * Math.cos(a), 0.375, 0.60 * Math.sin(a), 0, a, 0)) }
  scene.add(box(0.20, 0.18, 0.20, 'gold', 0, 2.05, 0))
}

builders['glb/fan/centrifugal-fan.glb'] = (scene) => {
  scene.add(box(1.15, 0.09, 0.62, 'dark', 0, 0.045, 0))
  scene.add(cyl(0.50, 0.45, 'blue', 0, 0.55, 0, 0, 0, 0, 30, 2))
  scene.add(cyl(0.13, 0.42, 'light', 0.65, 0.88, 0, PI / 2, 0, 0, 20, 1))
  scene.add(cyl(0.46, 0.05, 'dark', 0, 0.55, 0, 0, 0, 0, 28, 1))
  for (let i = 0; i < 8; i++) { const a = (PI / 180) * (i * 45); scene.add(box(0.34, 0.05, 0.10, 'dark', 0.28 * Math.cos(a), 0.55, 0.28 * Math.sin(a), 0, a, 0)) }
  scene.add(torus(0.48, 0.022, 'light', 0, 0.55, -0.27, 24, 12))
  scene.add(box(0.32, 0.28, 0.32, 'gold', 0, 1.28, 0))
}

builders['glb/motor/three-phase-motor.glb'] = (scene) => {
  scene.add(box(0.42, 0.11, 0.18, 'dark', -0.44, 0.055, -0.11))
  scene.add(box(0.42, 0.11, 0.18, 'dark', 0.44, 0.055, -0.11))
  scene.add(cyl(0.35, 1.00, 'blue', 0, 0.50, 0, 0, 0, PI / 2, 30, 2))
  scene.add(cyl(0.38, 0.14, 'dark', -0.57, 0.50, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.38, 0.14, 'dark', 0.57, 0.50, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.038, 1.30, 'light', 0, 0.50, 0, 0, 0, PI / 2, 14, 1))
  scene.add(cyl(0.27, 0.07, 'dark', -0.64, 0.50, 0, 0, 0, PI / 2, 16, 1))
  scene.add(box(0.32, 0.22, 0.32, 'dark', -0.69, 0.50, 0))
  scene.add(box(0.21, 0.16, 0.20, 'gold', 0, 0.93, 0.14))
  for (let st = 0; st < 3; st++) { const sx = -0.33 + st * 0.33; for (let i = 0; i < 16; i++) { const a = (PI / 180) * (i * 22.5); scene.add(box(0.02, 0.08, 0.06, 'dark', sx, 0.50 + 0.31 * Math.cos(a), 0.31 * Math.sin(a), a, 0, 0)) } }
}

builders['glb/meter/electromagnetic-flowmeter.glb'] = (scene) => {
  scene.add(cyl(0.36, 0.15, 'gold', -0.59, 0.23, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.36, 0.15, 'gold', 0.59, 0.23, 0, 0, 0, PI / 2, 28, 1))
  scene.add(cyl(0.23, 0.95, 'light', 0, 0.23, 0, 0, 0, PI / 2, 26, 2))
  scene.add(cyl(0.20, 0.90, 'blue', 0, 0.23, 0, 0, 0, PI / 2, 24, 2))
  scene.add(box(0.32, 0.26, 0.32, 'dark', 0, 0.74, 0))
  scene.add(box(0.035, 0.035, 0.07, 'dark', 0.23, 0.23, 0.23))
  scene.add(box(0.035, 0.035, 0.07, 'dark', -0.23, 0.23, -0.23))
  scene.add(torus(0.25, 0.016, 'gold', -0.62, 0.23, 0, 20, 10, PI / 2, 0, 0))
  scene.add(torus(0.25, 0.016, 'gold', 0.62, 0.23, 0, 20, 10, PI / 2, 0, 0))
}

builders['glb/meter/pressure-transmitter.glb'] = (scene) => {
  scene.add(cyl(0.10, 0.06, 'gold', 0, 0.03, 0, 0, 0, 0, 30, 1))
  scene.add(cyl(0.035, 0.85, 'dark', 0, 0.455, 0, 0, 0, 0, 32, 2))
  scene.add(cyl(0.16, 0.30, 'dark', 0, 1.03, 0, 0, 0, 0, 30, 1))
  scene.add(box(0.20, 0.12, 0.20, 'dark', 0, 1.29, 0))
  scene.add(box(0.16, 0.12, 0.14, 'gold', 0.22, 1.03, 0.10))
  scene.add(cyl(0.018, 0.22, 'gold', 0.22, 1.20, 0.22, PI / 2, 0, 0, 16, 1))
  for (let i = 0; i < 6; i++) { const a = (PI / 180) * (i * 60); scene.add(box(0.02, 0.10, 0.05, 'dark', 0, 1.03 + 0.14 * Math.cos(a), 0.14 * Math.sin(a), a, 0, 0)) }
  for (let i = 0; i < 4; i++) { const a = (PI / 180) * (i * 90); scene.add(box(0.02, 0.05, 0.02, 'gold', 0.13 * Math.cos(a), 0.07, 0.13 * Math.sin(a))) }
  scene.add(box(0.13, 0.09, 0.012, 'light', 0, 1.03, 0.166))
  scene.add(box(0.10, 0.06, 0.10, 'dark', 0, 1.35, 0))
  scene.add(box(0.16, 0.06, 0.14, 'gold', 0.22, 1.095, 0.10))
  scene.add(cyl(0.015, 0.08, 'gold', 0, 0.07, 0.085, PI / 2, 0, 0, 12, 1))
  scene.add(box(0.14, 0.05, 0.10, 'dark', -0.18, 1.18, 0.05))
  scene.add(box(0.14, 0.05, 0.10, 'dark', 0.18, 1.18, 0.05))
  for (let i = 0; i < 4; i++) { const a = (PI / 180) * (i * 90); scene.add(box(0.02, 0.05, 0.02, 'gold', 0.17 * Math.cos(a), 1.18, 0.17 * Math.sin(a))) }
  scene.add(cyl(0.02, 0.10, 'gold', 0.22, 1.09, 0.26, 0, 0, 0, 12, 1))
  scene.add(box(0.10, 0.05, 0.012, 'light', 0, 1.03, 0.167))
}

builders['glb/conveyor/belt-conveyor.glb'] = (scene) => {
  scene.add(box(2.50, 0.15, 0.30, 'blue', 0, 0.075, 0))
  scene.add(box(2.30, 0.05, 0.52, 'light', 0, 0.195, 0))
  scene.add(cyl(0.17, 0.62, 'dark', -1.19, 0.44, 0, 0, PI / 2, 0, 22, 1))
  scene.add(cyl(0.17, 0.62, 'dark', 1.19, 0.44, 0, 0, PI / 2, 0, 22, 1))
  for (let i = 0; i < 12; i++) { const x = -1.0 + i * (2.0 / 11); scene.add(cyl(0.024, 0.50, 'dark', x, 0.245, 0, 0, PI / 2, 0, 12, 1)) }
  scene.add(box(0.06, 0.72, 0.06, 'dark', -1.07, 0.36, -0.18))
  scene.add(box(0.06, 0.72, 0.06, 'dark', 1.07, 0.36, -0.18))
  scene.add(box(0.06, 0.72, 0.06, 'dark', -1.07, 0.36, 0.18))
  scene.add(box(0.06, 0.72, 0.06, 'dark', 1.07, 0.36, 0.18))
  scene.add(box(0.23, 0.21, 0.20, 'gold', 0.95, 0.65, 0.12))
  scene.add(box(2.30, 0.36, 0.06, 'dark', 0, 0.30, 0.17))
}

const order = [
  'glb/pump/horizontal-centrifugal-pump.glb',
  'glb/pump/vertical-multistage-pump.glb',
  'glb/pump/submersible-sewage-pump.glb',
  'glb/valve/flanged-gate-valve.glb',
  'glb/valve/electric-butterfly-valve.glb',
  'glb/valve/check-valve.glb',
  'glb/tank/vertical-storage-tank.glb',
  'glb/tank/stirred-reactor.glb',
  'glb/heat/shell-tube-heat-exchanger.glb',
  'glb/heat/cooling-tower.glb',
  'glb/fan/centrifugal-fan.glb',
  'glb/motor/three-phase-motor.glb',
  'glb/meter/electromagnetic-flowmeter.glb',
  'glb/meter/pressure-transmitter.glb',
  'glb/conveyor/belt-conveyor.glb',
]

let totalBytes = 0
for (const file of order) {
  triSum = 0
  const bytes = await exportGlb(`${ROOT}/${file}`, builders[file])
  totalBytes += bytes
  console.log(`${file} -> ${bytes} bytes, ${triSum} triangles`)
}
console.log(`TOTAL: 15 files, ${totalBytes} bytes`)
