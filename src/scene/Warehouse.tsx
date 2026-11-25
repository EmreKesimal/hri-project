/** Warehouse hall: concrete floor, pallet racking with stock, walls, high-bay lights, robot docks. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { LAYOUT } from '../config/study'
import { concreteTexture, hazardTexture, signTexture, stockBoxTexture } from './textures'
import { mulberry32 } from '../lib/rng'

const ORANGE = new THREE.MeshStandardMaterial({ color: '#e0632a', roughness: 0.55, metalness: 0.5 })
const BLUE = new THREE.MeshStandardMaterial({ color: '#2a4f8f', roughness: 0.5, metalness: 0.55 })
const WOOD = new THREE.MeshStandardMaterial({ color: '#a77d4c', roughness: 0.9 })
const WALL = new THREE.MeshStandardMaterial({ color: '#d9dcdd', roughness: 0.85 })
const WALL_LOW = new THREE.MeshStandardMaterial({ color: '#5d6770', roughness: 0.7 })
const STEEL = new THREE.MeshStandardMaterial({ color: '#8c949b', roughness: 0.4, metalness: 0.8 })
const YELLOW = new THREE.MeshStandardMaterial({ color: '#f2b51d', roughness: 0.6 })
const WHITE_LINE = new THREE.MeshStandardMaterial({ color: '#e9e9e4', roughness: 0.6 })
const LAMP = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff6e8', emissiveIntensity: 6, toneMapped: false })

function Floor() {
  const tex = concreteTexture()
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.0, envMapIntensity: 0.6 }), [tex])
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={mat}>
      <planeGeometry args={[60, 60]} />
    </mesh>
  )
}

function FloorMarkings() {
  const hazard = hazardTexture()
  const line = (x: number, z: number, w: number, d: number, mat: THREE.Material, key: string) => (
    <mesh key={key} position={[x, 0.003, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat} receiveShadow>
      <planeGeometry args={[w, d]} />
    </mesh>
  )
  return (
    <group>
      {/* robot operating area boundary */}
      {line(0, -3.6, 7.4, 0.08, YELLOW, 'b1')}
      {line(-3.7, -4.5, 0.08, 1.8, YELLOW, 'b2')}
      {line(3.7, -4.5, 0.08, 1.8, YELLOW, 'b3')}
      {line(0, -5.4, 7.4, 0.08, YELLOW, 'b4')}
      {/* walkway lines */}
      {line(-4.6, 0, 0.1, 14, WHITE_LINE, 'w1')}
      {line(4.6, 0, 0.1, 14, WHITE_LINE, 'w2')}
      {/* hazard strip in front of the racking */}
      <mesh position={[0, 0.004, -6.4]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[16, 0.25]} />
        <meshStandardMaterial map={hazard} roughness={0.6} />
      </mesh>
    </group>
  )
}

function Dock({ x, z, n }: { x: number; z: number; n: number }) {
  const sign = signTexture(`DOCK ${n}`, 'CHARGING', '#1f2a36', '#e8eef3')
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.006, 0]} receiveShadow>
        <boxGeometry args={[0.86, 0.012, 0.86]} />
        <meshStandardMaterial color="#2a2e33" roughness={0.7} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * 0.45, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} material={YELLOW}>
            <planeGeometry args={[0.05, 0.95]} />
          </mesh>
          <mesh position={[0, 0.004, s * 0.45]} rotation={[-Math.PI / 2, 0, 0]} material={YELLOW}>
            <planeGeometry args={[0.95, 0.05]} />
          </mesh>
        </group>
      ))}
      {/* charging post behind the dock */}
      <group position={[0, 0, -0.62]}>
        <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.32, 1.1, 0.16]} />
          <meshStandardMaterial color="#e6e8ea" roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.82, 0.081]}>
          <planeGeometry args={[0.28, 0.14]} />
          <meshStandardMaterial map={sign} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.6, 0.082]}>
          <circleGeometry args={[0.018, 20]} />
          <meshStandardMaterial color="#000" emissive="#38e27a" emissiveIntensity={3} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.2, 0.09]} castShadow>
          <boxGeometry args={[0.2, 0.08, 0.04]} />
          <meshStandardMaterial color="#2b2f35" roughness={0.5} metalness={0.5} />
        </mesh>
      </group>
    </group>
  )
}

/** One bay of selective pallet racking with stocked pallets (instanced boxes). */
function RackRow({ position, rotation = 0, bays = 6, seed = 1 }: { position: [number, number, number]; rotation?: number; bays?: number; seed?: number }) {
  const bayW = 2.7
  const depth = 1.1
  const levels = [0, 1.6, 3.2, 4.8]
  const totalW = bays * bayW
  const rng = useMemo(() => mulberry32(seed), [seed])
  const boxes = useMemo(() => {
    const out: { p: [number, number, number]; s: [number, number, number]; v: number }[] = []
    for (let b = 0; b < bays; b++) {
      for (const ly of levels) {
        for (let slot = 0; slot < 2; slot++) {
          if (rng() < 0.15) continue
          const cx = -totalW / 2 + b * bayW + 0.15 + slot * 1.25 + 0.6
          const baseY = ly + (ly === 0 ? 0.0 : 0.1) + 0.14
          // stacked cartons on a pallet
          const cols = 2 + Math.floor(rng() * 2)
          const rows = 1 + Math.floor(rng() * 3)
          const bw = 1.05 / cols
          for (let c = 0; c < cols; c++)
            for (let r = 0; r < rows; r++)
              for (let dz = 0; dz < 2; dz++) {
                if (r === rows - 1 && rng() < 0.3) continue
                const h = 0.32 + rng() * 0.1
                out.push({ p: [cx - 0.525 + bw * (c + 0.5), baseY + r * 0.42 + h / 2, -depth / 2 + 0.28 + dz * 0.52], s: [bw - 0.02, h, 0.5], v: Math.floor(rng() * 5) })
              }
        }
      }
    }
    return out
  }, [bays, rng, totalW])

  const groups = useMemo(() => {
    const g: Record<number, typeof boxes> = {}
    boxes.forEach((b) => (g[b.v] ||= []).push(b))
    return g
  }, [boxes])

  return (
    <group position={position} rotation={[0, rotation, 0]}>
      {/* uprights */}
      {Array.from({ length: bays + 1 }, (_, i) => -totalW / 2 + i * bayW).map((x) =>
        [-depth / 2, depth / 2].map((z) => (
          <mesh key={`${x}${z}`} position={[x, 3.3, z]} material={BLUE} castShadow>
            <boxGeometry args={[0.09, 6.6, 0.07]} />
          </mesh>
        )),
      )}
      {/* beams */}
      {levels.slice(1).concat([6.3]).map((y) =>
        [-depth / 2, depth / 2].map((z) => (
          <mesh key={`${y}${z}`} position={[0, y, z]} material={ORANGE} castShadow>
            <boxGeometry args={[totalW, 0.12, 0.05]} />
          </mesh>
        )),
      )}
      {/* pallets */}
      {Array.from({ length: bays * 2 }, (_, i) => i).flatMap((i) =>
        levels.map((ly) => (
          <mesh key={`p${i}${ly}`} position={[-totalW / 2 + Math.floor(i / 2) * bayW + 0.75 + (i % 2) * 1.25, ly + (ly === 0 ? 0.07 : 0.17), 0]} material={WOOD} castShadow receiveShadow>
            <boxGeometry args={[1.1, 0.14, 1.0]} />
          </mesh>
        )),
      )}
      {Object.entries(groups).map(([v, list]) => (
        <StockBoxes key={v} variant={Number(v)} list={list} />
      ))}
    </group>
  )
}

function StockBoxes({ variant, list }: { variant: number; list: { p: [number, number, number]; s: [number, number, number] }[] }) {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: stockBoxTexture(variant), roughness: 0.9 }), [variant])
  useLayoutEffect(() => {
    const m = new THREE.Matrix4()
    list.forEach((b, i) => {
      m.compose(new THREE.Vector3(...b.p), new THREE.Quaternion(), new THREE.Vector3(...b.s))
      ref.current.setMatrixAt(i, m)
    })
    ref.current.instanceMatrix.needsUpdate = true
  }, [list])
  return <instancedMesh ref={ref} args={[undefined, mat, list.length]} castShadow receiveShadow frustumCulled={false}>
    <boxGeometry args={[1, 1, 1]} />
  </instancedMesh>
}

function HighBayLights() {
  const pos: [number, number][] = []
  for (let x = -9; x <= 9; x += 4.5) for (let z = -10; z <= 4; z += 4.5) pos.push([x, z])
  return (
    <group>
      {pos.map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, 7.2, z]}>
          <mesh material={STEEL}>
            <cylinderGeometry args={[0.32, 0.42, 0.22, 24, 1, true]} />
          </mesh>
          <mesh position={[0, -0.11, 0]} rotation={[Math.PI / 2, 0, 0]} material={LAMP}>
            <circleGeometry args={[0.38, 24]} />
          </mesh>
          <mesh position={[0, 0.9, 0]} material={STEEL}>
            <cylinderGeometry args={[0.006, 0.006, 1.6, 6]} />
          </mesh>
        </group>
      ))}
      {/* roof trusses */}
      {[-10, -5, 0, 5].map((z) => (
        <mesh key={z} position={[0, 8.6, z]} material={STEEL}>
          <boxGeometry args={[30, 0.35, 0.15]} />
        </mesh>
      ))}
    </group>
  )
}

function Walls() {
  return (
    <group>
      <mesh position={[0, 5, -12]} material={WALL} receiveShadow>
        <boxGeometry args={[30, 10, 0.2]} />
      </mesh>
      <mesh position={[0, 0.6, -11.85]} material={WALL_LOW}>
        <boxGeometry args={[30, 1.2, 0.1]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 13, 5, -2]} material={WALL} receiveShadow>
          <boxGeometry args={[0.2, 10, 24]} />
        </mesh>
      ))}
      {/* roller shutter door in the back wall */}
      <mesh position={[-8.5, 2.2, -11.88]}>
        <boxGeometry args={[3.6, 4.4, 0.05]} />
        <meshStandardMaterial color="#9fa7ae" roughness={0.45} metalness={0.6} />
      </mesh>
      <mesh position={[0, 9.9, -2]} receiveShadow>
        <boxGeometry args={[30, 0.2, 24]} />
        <meshStandardMaterial color="#b4b9bc" roughness={0.9} />
      </mesh>
    </group>
  )
}

/** A few loose pallets / a pallet jack in the hall for life. */
function FloorClutter() {
  return (
    <group>
      <group position={[-6.2, 0, -3.2]} rotation={[0, 0.3, 0]}>
        <mesh position={[0, 0.07, 0]} material={WOOD} castShadow receiveShadow>
          <boxGeometry args={[1.2, 0.14, 1.0]} />
        </mesh>
        <mesh position={[0, 0.55, 0]} castShadow>
          <boxGeometry args={[1.1, 0.82, 0.92]} />
          <meshPhysicalMaterial color="#d6dadc" roughness={0.25} transmission={0} transparent opacity={0.92} clearcoat={1} />
        </mesh>
      </group>
      <group position={[6.4, 0, -2.4]} rotation={[0, -0.5, 0]}>
        <mesh position={[0, 0.07, 0]} material={WOOD} castShadow receiveShadow>
          <boxGeometry args={[1.2, 0.14, 1.0]} />
        </mesh>
        <mesh position={[0, 0.21, 0]} material={WOOD} castShadow>
          <boxGeometry args={[1.2, 0.14, 1.0]} />
        </mesh>
      </group>
      {/* safety bollards near the workstation */}
      {[-2.5, 2.5].map((x) => (
        <group key={x} position={[x, 0, -1.3]}>
          <mesh position={[0, 0.5, 0]} material={YELLOW} castShadow>
            <cylinderGeometry args={[0.055, 0.055, 1.0, 20]} />
          </mesh>
          <mesh position={[0, 0.8, 0]}>
            <cylinderGeometry args={[0.057, 0.057, 0.12, 20]} />
            <meshStandardMaterial color="#1a1a1a" roughness={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export function Warehouse() {
  return (
    <group>
      <Floor />
      <FloorMarkings />
      <Walls />
      <HighBayLights />
      <RackRow position={[0, 0, -7.4]} bays={6} seed={11} />
      <RackRow position={[-9.6, 0, -2]} rotation={Math.PI / 2} bays={5} seed={23} />
      <RackRow position={[9.6, 0, -2]} rotation={-Math.PI / 2} bays={5} seed={37} />
      <FloorClutter />
      {LAYOUT.docks.map(([x, z], i) => (
        <Dock key={i} x={x} z={z} n={i + 1} />
      ))}
    </group>
  )
}
