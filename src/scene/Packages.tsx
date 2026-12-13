/** The active package (drag & drop) and the packages already sorted into totes. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { BINS, LAYOUT, TIMING, type BinId } from '../config/study'
import { useStudy } from '../state/store'
import { hashString } from '../lib/rng'
import { cardboardTexture, cardboardTopTexture, labelTexture, releaseLabelTexture } from './textures'
import { conveyor } from './Workstation'

const [PW, PH, PD] = LAYOUT.packageSize
const [BW, BH] = LAYOUT.binSize
const Y = LAYOUT.benchTopY
const REST = new THREE.Vector3(LAYOUT.packageSpot[0], Y + PH / 2 + 0.002, LAYOUT.packageSpot[2])
const START_X = -3.0
const START_POS: [number, number, number] = [START_X, REST.y, REST.z]
const EXIT_X = 3.3
/** Height at which a package is carried. */
const DRAG_Y = 1.25
/** Package centre height that clears the container rims. */
const CLEAR_Y = Y + BH + PH / 2 + 0.03
const ARRIVE_MS = 1500
const LEAVE_MS = 1200
const RETURN_MS = 900
const DROP_MS = TIMING.dropMs
const BOUNCE_MS = 120
const boxGeo = new THREE.BoxGeometry(PW, PH, PD)
const labelGeo = new THREE.PlaneGeometry(0.3, 0.164)

// ---- materials are shared between packages, so no shader or texture work
//      happens at the moment a package is dropped
const boxMats = new Map<string, THREE.MeshStandardMaterial[]>()
function boxMaterials(variant: number, highlight: boolean) {
  const key = `${variant}-${highlight}`
  let m = boxMats.get(key)
  if (!m) {
    const glow = highlight ? { emissive: '#ffd9a0', emissiveIntensity: 0.12 } : {}
    const side = new THREE.MeshStandardMaterial({ map: cardboardTexture(variant), roughness: 0.92, ...glow })
    const top = new THREE.MeshStandardMaterial({ map: cardboardTopTexture(variant), roughness: 0.85, ...glow })
    // BoxGeometry face order: +x, -x, +y, -y, +z, -z
    m = [side, side, top, side, side, side]
    boxMats.set(key, m)
  }
  return m
}
const labelMats = new Map<string, THREE.MeshStandardMaterial>()
function labelMaterial(code: string) {
  let m = labelMats.get(code)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ map: labelTexture(code), roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 })
    labelMats.set(code, m)
  }
  return m
}

/** Resting place of the k-th package inside a tote (also used by the drop animation). */
export function binSlot(bin: BinId, k: number, code: string) {
  const [x, z] = LAYOUT.bins[bin]
  const h = hashString(code)
  // small enough that the box never cuts through the container walls
  const jx = (((h >> 3) % 100) / 100) * 0.02
  const jz = (((h >> 9) % 100) / 100) * 0.006
  const yaw = (((h >> 15) % 100) / 100) * 0.08
  const level = Math.min(k, 5)
  return { pos: new THREE.Vector3(x + jx, Y + 0.014 + PH / 2 + level * (PH + 0.002), z + jz), yaw }
}

function PackageMesh({ code, highlight = false }: { code: string; highlight?: boolean }) {
  return (
    <group>
      <mesh geometry={boxGeo} material={boxMaterials(hashString(code) % 3, highlight)} castShadow receiveShadow />
      <mesh geometry={labelGeo} material={labelMaterial(code)} position={[0, PH / 2 + 0.0015, 0.005]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow />
    </group>
  )
}

// ---- pointer targeting -----------------------------------------------------
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -DRAG_Y)
const rimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(Y + BH))
const rimHit = new THREE.Vector3()

/**
 * The container the pointer is on. The test uses what the participant points
 * at on the screen (opening or front face), measured on the plane of the
 * container rims, not the position of the carried package: the package trails
 * the pointer and is drawn nearer to the camera, so it can hang over a
 * neighbouring container.
 */
function binUnderRay(ray: THREE.Ray, current: BinId | null): BinId | null {
  if (!ray.intersectPlane(rimPlane, rimHit)) return null
  if (rimHit.z > 0.17 || rimHit.z < -0.75) return null
  let best: BinId | null = null
  let bestD = BW / 2 + 0.14
  for (const b of BINS) {
    // a little stickiness, so the choice does not flicker between two containers
    const d = Math.abs(rimHit.x - LAYOUT.bins[b][0]) - (b === current ? 0.02 : 0)
    if (d < bestD) {
      bestD = d
      best = b
    }
  }
  return best
}

const { lerp, clamp, damp, smoothstep } = THREE.MathUtils
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2)

function ActivePackage() {
  const task = useStudy((s) => s.task)
  const item = task ? task.items[task.idx] : null
  const stage = task?.stage
  const group = useRef<THREE.Group>(null!)
  const { camera, gl } = useThree()
  const drag = useRef({ active: false, ndc: new THREE.Vector2(), offset: new THREE.Vector3() })
  const ray = useMemo(() => new THREE.Raycaster(), [])
  const hit = useMemo(() => new THREE.Vector3(), [])
  const target = useMemo(() => new THREE.Vector3(), [])
  // All package motions are fixed-duration tweens on the wall clock, so
  // presentation and recovery timings do not depend on the machine's frame rate.
  const anim = useRef({ start: 0, from: new THREE.Vector3(), rot: new THREE.Euler(), done: false })

  useEffect(() => {
    const g = group.current
    anim.current.start = performance.now()
    anim.current.done = false
    if (!g) return
    if (stage === 'arriving') {
      g.position.set(...START_POS)
      g.rotation.set(0, 0, 0)
    }
    anim.current.from.copy(g.position)
    anim.current.rot.copy(g.rotation)
  }, [stage, item?.id])

  /** Points the ray at a mouse position (tracked on the window, so panels never interrupt a drag). */
  const aim = (e: { clientX: number; clientY: number }) => {
    const r = gl.domElement.getBoundingClientRect()
    drag.current.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2)
    ray.setFromCamera(drag.current.ndc, camera)
  }

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (drag.current.active) aim(e)
    }
    const end = (bin: (st: ReturnType<typeof useStudy.getState>) => BinId | null) => {
      if (!drag.current.active) return
      drag.current.active = false
      document.body.style.cursor = ''
      const st = useStudy.getState()
      st.drop(st.paused ? null : bin(st))
    }
    const up = (e: PointerEvent) =>
      end((st) => {
        aim(e) // the release point itself, not the last rendered frame
        return binUnderRay(ray.ray, st.hoverBin)
      })
    const cancel = () => end(() => null)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
    }
  })

  const canDrag = stage === 'ready' || stage === 'resort'

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    const st = useStudy.getState()
    if (!canDrag || st.paused || e.button !== 0) return
    e.stopPropagation()
    aim(e.nativeEvent)
    // keep the grabbed point under the pointer at first, then ease the box onto the pointer
    if (ray.ray.intersectPlane(dragPlane, hit)) drag.current.offset.set(group.current.position.x - hit.x, 0, group.current.position.z - hit.z)
    drag.current.active = true
    document.body.style.cursor = 'grabbing'
    st.dragStart()
  }

  useFrame((_, rawDt) => {
    const g = group.current
    if (!g || !item || !stage) return
    const dt = Math.min(rawDt, 0.1)
    const st = useStudy.getState()
    const A = anim.current
    if (st.paused) A.start += rawDt * 1000 // freeze tweens while paused
    const ms = performance.now() - A.start
    let convSpeed = 0

    if (drag.current.active && !st.paused) {
      const over = binUnderRay(ray.ray, st.hoverBin)
      st.setHoverBin(over)
      drag.current.offset.multiplyScalar(Math.exp(-9 * dt))
      if (ray.ray.intersectPlane(dragPlane, hit))
        target.set(clamp(hit.x + drag.current.offset.x, -1.05, 1.05), DRAG_Y, clamp(hit.z + drag.current.offset.z, -0.5, 0.5))
      if (over) {
        // gentle pull over the container that will receive the package
        const [bx, bz] = LAYOUT.bins[over]
        target.x = lerp(target.x, bx, 0.6)
        target.z = lerp(target.z, bz, 0.6)
        target.y = Math.max(DRAG_Y, binSlot(over, task.placed[over].length, item.code).pos.y + PH)
      }
      g.position.x = damp(g.position.x, target.x, 24, dt)
      g.position.z = damp(g.position.z, target.z, 24, dt)
      g.position.y = damp(g.position.y, target.y, 18, dt)
      // slight tilt in the direction of motion, like a held box
      g.rotation.z = damp(g.rotation.z, clamp((target.x - g.position.x) * -0.9, -0.2, 0.2), 12, dt)
      g.rotation.x = damp(g.rotation.x, clamp((target.z - g.position.z) * 0.9, -0.2, 0.2), 12, dt)
    } else if (stage === 'inBin' && task.dropBin) {
      // slide over the opening first, then fall straight in and settle
      const slot = binSlot(task.dropBin, task.placed[task.dropBin].length, item.code)
      const p = Math.min(1, ms / DROP_MS)
      const slide = 1 - Math.pow(1 - Math.min(1, p / 0.55), 3)
      const fall = clamp((p - 0.3) / 0.7, 0, 1)
      const top = Math.max(A.from.y, CLEAR_Y)
      g.position.x = lerp(A.from.x, slot.pos.x, slide)
      g.position.z = lerp(A.from.z, slot.pos.z, slide)
      g.position.y = lerp(lerp(A.from.y, top, slide), slot.pos.y, fall * fall)
      if (p >= 1) g.position.y += Math.sin(Math.PI * Math.min(1, (ms - DROP_MS) / BOUNCE_MS)) * 0.012
      g.rotation.set(lerp(A.rot.x, 0, slide), lerp(A.rot.y, slot.yaw, slide), lerp(A.rot.z, 0, slide))
    } else if (stage === 'arriving' || stage === 'leaving' || stage === 'returning') {
      const dur = stage === 'arriving' ? ARRIVE_MS : stage === 'leaving' ? LEAVE_MS : RETURN_MS
      const p = clamp(ms / dur, 0, 1)
      if (stage === 'arriving') {
        const e = 1 - Math.pow(1 - p, 3)
        g.position.set(lerp(A.from.x, REST.x, e), REST.y, REST.z)
        convSpeed = p < 1 ? (3 * Math.pow(1 - p, 2) * (REST.x - A.from.x)) / (dur / 1000) : 0
      } else if (stage === 'leaving') {
        const e = p * p
        g.position.x = lerp(A.from.x, EXIT_X, e)
        convSpeed = p < 1 ? (2 * p * (EXIT_X - A.from.x)) / (dur / 1000) : 0
      } else {
        // straight up out of the container, across, and down onto the conveyor
        const across = easeInOut(clamp((p - 0.25) / 0.75, 0, 1))
        const up = lerp(A.from.y, Math.max(A.from.y, CLEAR_Y), smoothstep(p, 0, 0.4))
        g.position.set(lerp(A.from.x, REST.x, across), lerp(up, REST.y, smoothstep(p, 0.6, 1)), lerp(A.from.z, REST.z, across))
        g.rotation.set(0, lerp(A.rot.y, 0, across), 0)
      }
      if (p >= 1 && !A.done && !st.paused) {
        A.done = true
        if (stage === 'arriving') st.packageArrived()
        else if (stage === 'leaving') st.packageLeft()
        else {
          g.position.copy(REST)
          st.packageReturned()
        }
      }
    } else if (stage === 'ready' || stage === 'resort') {
      // settle back to rest (after a cancelled drag)
      g.position.x = damp(g.position.x, REST.x, 10, dt)
      g.position.y = damp(g.position.y, REST.y, 10, dt)
      g.position.z = damp(g.position.z, REST.z, 10, dt)
      g.rotation.x = damp(g.rotation.x, 0, 10, dt)
      g.rotation.z = damp(g.rotation.z, 0, 10, dt)
    }
    conveyor.speed = damp(conveyor.speed, convSpeed, 8, dt)
  })

  useEffect(() => {
    gl.domElement.style.touchAction = 'none'
  }, [gl])

  if (!item || !stage || stage === 'idle' || stage === 'complete' || stage === 'robotArriving' || stage === 'greeting') return null
  return (
    <group
      ref={group}
      position={START_POS}
      onPointerDown={onDown}
      onPointerOver={() => {
        if (canDrag && !drag.current.active) document.body.style.cursor = 'grab'
      }}
      onPointerOut={() => {
        if (!drag.current.active) document.body.style.cursor = ''
      }}
    >
      <PackageMesh code={item.code} highlight={stage === 'resort'} />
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

/** Uploads the batch's labels before the first package appears, and frees them afterwards. */
function LabelPreload() {
  const items = useStudy((s) => s.task?.items)
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    if (!items) return
    for (const { code } of items) gl.initTexture(labelMaterial(code).map!)
    return () => {
      for (const { code } of items) {
        labelMats.get(code)?.dispose()
        labelMats.delete(code)
        releaseLabelTexture(code)
      }
    }
  }, [items, gl])
  return null
}

export function Packages() {
  return (
    <>
      <LabelPreload />
      <ActivePackage />
      <PlacedPackages />
    </>
  )
}
