import { validateScene } from './protocol.mjs'

// 通过宿主注入 Three，浏览器、Electron 和 Node CLI 共用相同几何构建过程。
export function buildScene(THREE, document) {
  const scene = validateScene(document)
  const root = new THREE.Group()
  root.name = scene.name
  for (const node of scene.objects) {
    const group = new THREE.Group()
    const material = new THREE.MeshStandardMaterial({ color: node.color, roughness: 0.48, metalness: 0.25 })
    const mesh = (geometry, position = [0, 0, 0]) => {
      const object = new THREE.Mesh(geometry, material)
      object.position.fromArray(position)
      group.add(object)
      return object
    }
    const [w, h, d] = node.size
    const cylinder = (radius, height, position, rotation = 0) => {
      const object = mesh(new THREE.CylinderGeometry(radius, radius, height, 24), position)
      object.rotation.z = rotation
      return object
    }
    const builders = {
      box: () => mesh(new THREE.BoxGeometry(w, h, d)),
      sphere: () => mesh(new THREE.SphereGeometry(0.5, 24, 16)).scale.set(w, h, d),
      cylinder: () => cylinder(w / 2, h).scale.set(1, 1, d / w),
      cone: () => mesh(new THREE.ConeGeometry(w / 2, h, 24)).scale.set(1, 1, d / w),
      torus: () => {
        const object = mesh(new THREE.TorusGeometry(0.35, 0.15, 12, 32))
        object.rotation.x = Math.PI / 2
        object.scale.set(w, d, h / 0.3)
      },
      tank: () => {
        cylinder(w / 2, h * 0.72, [0, h * 0.04, 0]).scale.z = d / w
        mesh(new THREE.SphereGeometry(0.5, 24, 16), [0, h * 0.4, 0]).scale.set(w, h * 0.2, d)
        for (const x of [-1, 1]) {
          for (const z of [-1, 1]) {
            cylinder(w * 0.04, h * 0.2, [x * w * 0.3, -h * 0.4, z * d * 0.3])
          }
        }
      },
      pump: () => {
        mesh(new THREE.BoxGeometry(w, h * 0.14, d), [0, -h * 0.43, 0])
        cylinder(Math.min(h, d) * 0.3, w * 0.5, [w * 0.12, 0, 0], Math.PI / 2)
        mesh(new THREE.SphereGeometry(0.5, 24, 16), [-w * 0.3, 0, 0]).scale.set(w * 0.35, h * 0.7, d * 0.8)
        cylinder(Math.min(h, d) * 0.12, w * 0.18, [-w * 0.41, 0, 0], Math.PI / 2)
      },
      pipe: () => {
        for (let index = 1; index < node.points.length; index++) {
          const start = new THREE.Vector3(...node.points[index - 1])
          const end = new THREE.Vector3(...node.points[index])
          const direction = end.clone().sub(start)
          const object = cylinder(w / 2, direction.length())
          object.position.copy(start.add(end).multiplyScalar(0.5))
          object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
        }
        for (const point of node.points.slice(1, -1)) {
          mesh(new THREE.SphereGeometry(w / 2, 16, 12), point)
        }
      }
    }
    builders[node.kind]()
    group.name = node.id
    group.userData = { id: node.id, label: node.label, tag: node.tag, kind: node.kind }
    group.position.fromArray(node.position)
    group.rotation.set(...node.rotation.map((v) => v * Math.PI / 180))
    root.add(group)
  }
  return root
}

export function disposeScene(root) {
  const materials = new Set()
  root.traverse((object) => {
    object.geometry?.dispose()
    if (object.material) {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material)
      }
    }
  })
  for (const material of materials) {
    material.dispose()
  }
}
