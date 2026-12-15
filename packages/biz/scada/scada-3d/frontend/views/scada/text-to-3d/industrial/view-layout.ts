import * as THREE from 'three'

function labelScale(width: number) {
    return width < 480 ? 0.88 : 1
}

export function frameScene(content: THREE.Group, camera: THREE.PerspectiveCamera, height: number) {
    const eye = new THREE.Vector3(-0.5, THREE.MathUtils.clamp(0.9 / camera.aspect, 0.47, 0.92), 1).normalize()
    const right = new THREE.Vector3().crossVectors(camera.up, eye).normalize()
    const up = new THREE.Vector3().crossVectors(eye, right)
    const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const halfWidth = tangent * camera.aspect * 0.91
    const halfHeight = tangent * 0.86
    const point = new THREE.Vector3()
    const bounds = new THREE.Box3()
    const limits = new THREE.Box3()
    const labels: THREE.Sprite[] = []
    // 将包围盒角点投到相机的四个视锥侧面；越靠近镜头的角点需要的边距越大。
    for (const child of content.children) {
        if (child instanceof THREE.Sprite) { labels.push(child); continue }
        if (child.name === 'site-grid') { continue }
        bounds.setFromObject(child)
        if (bounds.isEmpty()) { continue }
        for (let index = 0; index < 8; index++) {
            point.set(
                index & 1 ? bounds.max.x : bounds.min.x,
                index & 2 ? bounds.max.y : bounds.min.y,
                index & 4 ? bounds.max.z : bounds.min.z
            )
            const depth = point.dot(eye)
            const horizontal = point.dot(right)
            const vertical = point.dot(up)
            limits.min.min(point.set(horizontal - depth * halfWidth, vertical - depth * halfHeight, depth))
            limits.max.max(point.set(horizontal + depth * halfWidth, vertical + depth * halfHeight, depth))
        }
    }
    const { min, max } = limits
    let cameraDepth = Math.max((max.x - min.x) / (2 * halfWidth), (max.y - min.y) / (2 * halfHeight), max.z + 1)
    const scale = labelScale(height * camera.aspect)
    // 标签有固定的屏幕高度，先求能容纳它们的最短距离，再按这个距离居中。
    for (const label of labels) {
        const top = Math.max(0, halfHeight - 2 * tangent * label.userData.height * scale / height)
        const above = label.position.dot(up) + label.position.dot(eye) * top
        cameraDepth = Math.max(cameraDepth, (above - min.y) / (top + halfHeight))
    }
    for (const label of labels) {
        const pixels = (cameraDepth - label.position.dot(eye)) * 2 * tangent * scale / height
        max.y = Math.max(max.y, label.position.dot(up) + label.position.dot(eye) * halfHeight + label.userData.height * pixels)
    }
    const midpoint = limits.getCenter(point)
    const center = right.multiplyScalar(midpoint.x).addScaledVector(up, midpoint.y).addScaledVector(eye, midpoint.z)
    const distance = cameraDepth - midpoint.z
    camera.position.copy(center).addScaledVector(eye, distance)
    camera.near = Math.max(distance / 4000, 0.01)
    camera.far = Math.max(distance * 50, 20000)
    camera.updateProjectionMatrix()
    return center
}

export function placeLabels(labels: THREE.Sprite[], camera: THREE.PerspectiveCamera, width: number, height: number, selected: string) {
    const scale = labelScale(width)
    const units = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / height
    const occupied: THREE.Box2[] = []
    const projected = new THREE.Vector3()
    const ordered = labels.slice().sort((first, second) => Number(second.userData.target === selected) - Number(first.userData.target === selected))
    for (const label of ordered) {
        const data = label.userData
        const boxWidth = data.width * scale
        const boxHeight = data.height * scale
        label.scale.set(boxWidth * units, boxHeight * units, 1)
        projected.copy(label.position).project(camera)
        const left = (projected.x + 1) * width / 2 - boxWidth * label.center.x
        const bottom = (1 - projected.y) * height / 2
        const rect = new THREE.Box2(
            new THREE.Vector2(left - 3, bottom - boxHeight - 3),
            new THREE.Vector2(left + boxWidth + 3, bottom)
        )
        label.visible = Math.abs(projected.z) < 1 && rect.min.x >= 0 && rect.min.y >= 0 && rect.max.x <= width &&
            rect.max.y <= height && !occupied.some(other => other.intersectsBox(rect))
        if (label.visible) { occupied.push(rect) }
    }
}
