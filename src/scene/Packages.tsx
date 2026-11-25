/** The active package (drag & drop) and the packages already sorted into totes. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { BINS, LAYOUT, type BinId } from '../config/study'
import { useStudy } from '../state/store'
import { hashString } from '../lib/rng'
import { cardboardTexture, cardboardTopTexture, labelTexture } from './textures'
import { conveyor } from './Workstation'

const [PW, PH, PD] = LAYOUT.packageSize
const Y = LAYOUT.benchTopY
const REST = new THREE.Vector3(LAYOUT.packageSpot[0], Y + PH / 2 + 0.002, LAYOUT.packageSpot[2])
const START_X = -3.0
const EXIT_X = 3.3
const DRAG_Y = 1.27
const ARRIVE_MS = 1500
const LEAVE_MS = 1200
const RETURN_MS = 900
const boxGeo = new THREE.BoxGeometry(PW, PH, PD)
const labelGeo = new THREE.PlaneGeometry(0.3, 0.164)

function useBoxMaterials(code: string) {
  return useMemo(() => {
    const v = hashString(code) % 3
    const side = new THREE.MeshStandardMaterial({ map: cardboardTexture(v), roughness: 0.92 })
    const top = new THREE.MeshStandardMaterial({ map: cardboardTopTexture(v), roughness: 0.85 })
    const label = new THREE.MeshStandardMaterial({ map: labelTexture(code), roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 })
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z
    return { faces: [side, side, top, side, side, side], label }
  }, [code])
}

/** Resting place of the k-th package inside a tote (also used by the drop animation). */
export function binSlot(bin: BinId, k: number, code: string) {
  const [x, z] = LAYOUT.bins[bin]
  const h = hashString(code)
  const jx = (((h >> 3) % 100) / 100 - 0.5) * 0.05
  const jz = (((h >> 9) % 100) / 100 - 0.5) * 0.04
  const yaw = (((h >> 15) % 100) / 100 - 0.5) * 0.35
  const level = Math.min(k, 5)
  return { pos: new THREE.Vector3(x + jx, Y + 0.014 + PH / 2 + level * (PH * 0.92), z + jz), yaw }
}

function PackageMesh({ code, highlight = 0 }: { code: string; highlight?: number }) {
  const m = useBoxMaterials(code)
  useEffect(() => {
    for (const f of m.faces) {
      f.emissive.set('#ffd9a0')
      f.emissiveIntensity = highlight
    }
  }, [highlight, m])
  return (
    <group>
      <mesh geometry={boxGeo} material={m.faces} castShadow receiveShadow />
      <mesh geometry={labelGeo} material={m.label} position={[0, PH / 2 + 0.0015, 0.005]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow />
    </group>
  )
}

function ActivePackage() {
  const task = useStudy((s) => s.task)
  const item = task ? task.items[task.idx] : null
  const stage = task?.stage
  const group = useRef<THREE.Group>(null!)
  const { camera, pointer, raycaster, gl } = useThree()
  const drag = useRef({ active: false, offset: new THREE.Vector3(), hover: false })
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -DRAG_Y), [])
  const hit = useMemo(() => new THREE.Vector3(), [])
  const target = useMemo(() => new THREE.Vector3(), [])
  // Conveyor and return motions are fixed-duration tweens on the wall clock, so
  // presentation and recovery timings do not depend on the machine's frame rate.
  const anim = useRef({ start: 0, from: new THREE.Vector3(), fromYaw: 0, done: false })

  useEffect(() => {
    const g = group.current
    anim.current.start = performance.now()
    anim.current.done = false
    if (!g) return
    if (stage === 'arriving') {
      g.position.set(START_X, REST.y, REST.z)
      g.rotation.set(0, 0, 0)
    }
    anim.current.from.copy(g.position)
    anim.current.fromYaw = g.rotation.y
  }, [stage, item?.id])

  useEffect(() => {
    const up = () => {
      if (!drag.current.active) return
      drag.current.active = false
      document.body.style.cursor = ''
      const st = useStudy.getState()
      st.drop(st.hoverBin)
    }
    window.addEventListener('pointerup', up)
    window.addEventListener('blur', up)
    return () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('blur', up)
    }
  }, [])

  const canDrag = stage === 'ready' || stage === 'resort'

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    const st = useStudy.getState()
    if (!canDrag || st.paused || e.button !== 0) return
    e.stopPropagation()
    raycaster.setFromCamera(pointer, camera)
    if (raycaster.ray.intersectPlane(plane, hit)) drag.current.offset.set(group.current.position.x - hit.x, 0, group.current.position.z - hit.z)
    drag.current.active = true
    document.body.style.cursor = 'grabbing'
    st.dragStart()
  }

  useFrame((_, rawDt) => {
    const g = group.current
    if (!g || !item || !stage) return
    const dt = Math.min(rawDt, 0.1)
    const st = useStudy.getState()
    const paused = st.paused
    let convSpeed = 0

    if (drag.current.active && !paused) {
      raycaster.setFromCamera(pointer, camera)
      if (raycaster.ray.intersectPlane(plane, hit)) {
        target.set(
          THREE.MathUtils.clamp(hit.x + drag.current.offset.x * 0.5, -1.0, 1.0),
          DRAG_Y - 0.02,
          THREE.MathUtils.clamp(hit.z + drag.current.offset.z * 0.5, -0.5, 0.42),
        )
      }
      g.position.x = THREE.MathUtils.damp(g.position.x, target.x, 22, dt)
      g.position.z = THREE.MathUtils.damp(g.position.z, target.z, 22, dt)
      g.position.y = THREE.MathUtils.damp(g.position.y, target.y, 14, dt)
      // slight tilt in the direction of motion, like a held box
      g.rotation.z = THREE.MathUtils.damp(g.rotation.z, (target.x - g.position.x) * -1.2, 10, dt)
      g.rotation.x = THREE.MathUtils.damp(g.rotation.x, (target.z - g.position.z) * 1.2, 10, dt)
      // which tote is under the package?
      let over: BinId | null = null
      for (const b of BINS) {
        const [bx, bz] = LAYOUT.bins[b]
        if (Math.abs(g.position.x - bx) < LAYOUT.binSize[0] / 2 + 0.06 && Math.abs(g.position.z - bz) < LAYOUT.binSize[2] / 2 + 0.09) over = b
      }
      st.setHoverBin(over)
    } else if (stage === 'arriving' || stage === 'leaving' || stage === 'returning') {
      const A = anim.current
      if (paused) A.start += rawDt * 1000 // freeze the tween while paused
      const dur = stage === 'arriving' ? ARRIVE_MS : stage === 'leaving' ? LEAVE_MS : RETURN_MS
      const p = Math.min(1, (performance.now() - A.start) / dur)
      if (stage === 'arriving') {
        const e = 1 - Math.pow(1 - p, 3)
        g.position.set(THREE.MathUtils.lerp(A.from.x, REST.x, e), REST.y, REST.z)
        convSpeed = p < 1 ? (3 * Math.pow(1 - p, 2) * (REST.x - A.from.x)) / (dur / 1000) : 0
      } else if (stage === 'leaving') {
        const e = p * p
        g.position.x = THREE.MathUtils.lerp(A.from.x, EXIT_X, e)
        convSpeed = p < 1 ? (2 * p * (EXIT_X - A.from.x)) / (dur / 1000) : 0
      } else {
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
        g.position.lerpVectors(A.from, REST, e)
        g.position.y += Math.sin(Math.PI * p) * 0.28 // lift out of the tote
        g.rotation.y = THREE.MathUtils.lerp(A.fromYaw, 0, e)
      }
      if (p >= 1 && !A.done) {
        A.done = true
        if (stage === 'arriving') st.packageArrived()
        else if (stage === 'leaving') st.packageLeft()
        else {
          g.position.copy(REST)
          st.packageReturned()
        }
      }
    } else if (stage === 'inBin' && task.dropBin) {
      const slot = binSlot(task.dropBin, task.placed[task.dropBin].length, item.code)
      g.position.x = THREE.MathUtils.damp(g.position.x, slot.pos.x, 14, dt)
      g.position.z = THREE.MathUtils.damp(g.position.z, slot.pos.z, 14, dt)
      g.position.y = THREE.MathUtils.damp(g.position.y, slot.pos.y, 9, dt)
      g.rotation.x = THREE.MathUtils.damp(g.rotation.x, 0, 12, dt)
      g.rotation.z = THREE.MathUtils.damp(g.rotation.z, 0, 12, dt)
      g.rotation.y = THREE.MathUtils.damp(g.rotation.y, slot.yaw, 10, dt)
    } else if (stage === 'ready' || stage === 'resort') {
      // settle back to rest (after a cancelled drag)
      g.position.x = THREE.MathUtils.damp(g.position.x, REST.x, 10, dt)
      g.position.y = THREE.MathUtils.damp(g.position.y, REST.y, 10, dt)
      g.position.z = THREE.MathUtils.damp(g.position.z, REST.z, 10, dt)
      g.rotation.x = THREE.MathUtils.damp(g.rotation.x, 0, 10, dt)
      g.rotation.z = THREE.MathUtils.damp(g.rotation.z, 0, 10, dt)
    }
    conveyor.speed = THREE.MathUtils.damp(conveyor.speed, convSpeed, 8, dt)
  })

  useEffect(() => {
    gl.domElement.style.touchAction = 'none'
  }, [gl])

  if (!item || !stage || stage === 'idle' || stage === 'complete' || stage === 'robotArriving' || stage === 'greeting') return null
  const highlight = (canDrag && drag.current.hover) || stage === 'resort' ? 0.12 : 0
  return (
    <group
      ref={group}
      position={[START_X, REST.y, REST.z]}
      onPointerDown={onDown}
      onPointerOver={() => {
        drag.current.hover = true
        if (canDrag && !drag.current.active) document.body.style.cursor = 'grab'
      }}
      onPointerOut={() => {
        drag.current.hover = false
        if (!drag.current.active) document.body.style.cursor = ''
      }}
    >
      <PackageMesh code={item.code} highlight={highlight} />
    </group>
  )
}

function PlacedPackages() {
  const placed = useStudy((s) => s.task?.placed)
  if (!placed) return null
  return (
    <>
      {BINS.flatMap((b) =>
        placed[b].slice(-6).map((code, k) => {
          const { pos, yaw } = binSlot(b, k, code)
          return (
            <group key={`${b}-${code}`} position={pos} rotation={[0, yaw, 0]}>
              <PackageMesh code={code} />
            </group>
          )
        }),
      )}
    </>
  )
}

export function Packages() {
  return (
    <>
      <ActivePackage />
      <PlacedPackages />
    </>
  )
}
