/** Packing workstation: roller conveyor, bench, three totes, monitor and props. */
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { BINS, BIN_COLORS, LAYOUT, type BinId } from '../config/study'
import { useStudy } from '../state/store'
import { monitorTexture } from './textures'

export const conveyor = { speed: 0 } // m/s, written by the active package

const Y = LAYOUT.benchTopY
const LANE_Z = LAYOUT.packageSpot[2]
const LANE_W = 0.46
const ROLLER_R = 0.024
const CONV_X0 = -3.2
const CONV_X1 = 3.2

const steel = new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.35, metalness: 0.9 })
const darkSteel = new THREE.MeshStandardMaterial({ color: '#3b4148', roughness: 0.45, metalness: 0.7 })
const benchTop = new THREE.MeshStandardMaterial({ color: '#cfd2cc', roughness: 0.62, metalness: 0.0 })
const edgeBlue = new THREE.MeshStandardMaterial({ color: '#2d4d74', roughness: 0.5, metalness: 0.4 })
const rubber = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.9 })

function Rollers() {
  const ref = useRef<THREE.InstancedMesh>(null!)
  const count = Math.floor((CONV_X1 - CONV_X0) / 0.075)
  const geo = useMemo(() => new THREE.CylinderGeometry(ROLLER_R, ROLLER_R, LANE_W - 0.02, 20), [])
  const angle = useRef(0)
  const m = useMemo(() => new THREE.Matrix4(), [])
  const qAxis = useMemo(() => new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), [])
  const qSpin = useMemo(() => new THREE.Quaternion(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const p = useMemo(() => new THREE.Vector3(), [])
  const sc = useMemo(() => new THREE.Vector3(1, 1, 1), [])
  const last = useRef(-1)
  useFrame((_, dt) => {
    angle.current -= (conveyor.speed / ROLLER_R) * Math.min(dt, 0.05)
    if (last.current === angle.current) return
    last.current = angle.current
    // roller axis along z; each roller spins about its own axis
    q.copy(qAxis).multiply(qSpin.setFromAxisAngle(up, angle.current))
    for (let i = 0; i < count; i++) {
      p.set(CONV_X0 + 0.04 + i * 0.075, Y - ROLLER_R, LANE_Z)
      m.compose(p, q, sc)
      ref.current.setMatrixAt(i, m)
    }
    ref.current.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={ref} args={[geo, steel, count]} castShadow receiveShadow frustumCulled={false} />
}

function Conveyor() {
  const legsX = [-3.0, -1.9, 1.9, 3.0]
  return (
    <group>
      <Rollers />
      {/* side rails */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[0, Y - 0.035, LANE_Z + s * (LANE_W / 2 + 0.012)]} material={edgeBlue} castShadow receiveShadow>
            <boxGeometry args={[CONV_X1 - CONV_X0, 0.09, 0.024]} />
          </mesh>
          {/* low guide rail */}
          <mesh position={[0, Y + 0.035, LANE_Z + s * (LANE_W / 2 + 0.004)]} material={steel} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.008, 0.008, CONV_X1 - CONV_X0, 10]} />
          </mesh>
        </group>
      ))}
      {[-1, 1].map((s) =>
        [-2.6, -1.4, 1.4, 2.6].map((x) => (
          <mesh key={`${s}${x}`} position={[x, Y + 0.012, LANE_Z + s * (LANE_W / 2 + 0.004)]} material={darkSteel}>
            <boxGeometry args={[0.02, 0.05, 0.012]} />
          </mesh>
        )),
      )}
      {legsX.map((x) => (
        <group key={x}>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[x, (Y - 0.08) / 2, LANE_Z + s * 0.2]} material={darkSteel} castShadow>
              <boxGeometry args={[0.04, Y - 0.08, 0.04]} />
            </mesh>
          ))}
        </group>
      ))}
      {/* pop-up stop at the sorting position (pneumatic stopper) */}
      <mesh position={[0.24, Y + 0.004, LANE_Z]} material={darkSteel}>
        <boxGeometry args={[0.02, 0.012, LANE_W * 0.6]} />
      </mesh>
      {/* photo-eye sensors */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[-0.3, Y + 0.06, LANE_Z + s * (LANE_W / 2 + 0.03)]} material={darkSteel}>
          <boxGeometry args={[0.03, 0.05, 0.03]} />
        </mesh>
      ))}
    </group>
  )
}

function Bench() {
  const depth = 0.62
  const zc = -0.31 + 0.0
  return (
    <group>
      {/* worktop behind the conveyor */}
      <mesh position={[0, Y - 0.02, zc - 0.02]} material={benchTop} castShadow receiveShadow>
        <boxGeometry args={[2.1, 0.04, depth]} />
      </mesh>
      <mesh position={[0, Y - 0.02, zc + depth / 2 - 0.02]} material={edgeBlue}>
        <boxGeometry args={[2.11, 0.045, 0.012]} />
      </mesh>
      {/* frame */}
      {[-1.0, 1.0].map((x) =>
        [zc - depth / 2 + 0.04, zc + depth / 2 - 0.06].map((z) => (
          <mesh key={`${x}${z}`} position={[x, (Y - 0.04) / 2, z]} material={darkSteel} castShadow>
            <boxGeometry args={[0.05, Y - 0.04, 0.05]} />
          </mesh>
        )),
      )}
      <mesh position={[0, 0.18, zc]} material={darkSteel} receiveShadow castShadow>
        <boxGeometry args={[2.0, 0.025, depth - 0.08]} />
      </mesh>
      <Props />
    </group>
  )
}

function Props() {
  const batchIndex = useStudy((s) => s.batchIndex)
  const phase = useStudy((s) => s.phase)
  const task = useStudy((s) => s.task)
  const lines = useMemo(() => {
    const b = phase === 'training' ? 'PRACTICE' : `BATCH ${Math.min(batchIndex + 1, 6)}/6`
    const done = task ? `${Math.min(task.idx, task.items.length)}/${task.items.length}` : '-'
    return [b, `SORTED   ${done}`, `MODE     ${task ? 'ACTIVE' : 'STANDBY'}`, 'LINE     OK']
  }, [batchIndex, phase, task?.idx, task?.items.length, task])
  const tex = monitorTexture(lines)
  return (
    <group>
      {/* monitor on an arm, right side */}
      <group position={[1.18, Y + 0.33, -0.5]} rotation={[0, -0.55, 0]}>
        <mesh material={darkSteel} position={[0, -0.12, -0.02]}>
          <boxGeometry args={[0.04, 0.24, 0.04]} />
        </mesh>
        <mesh position={[0, 0.06, 0]} castShadow>
          <boxGeometry args={[0.42, 0.28, 0.035]} />
          <meshStandardMaterial color="#1a1c1f" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.065, 0.0185]}>
          <planeGeometry args={[0.38, 0.24]} />
          <meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.9} roughness={0.25} />
        </mesh>
      </group>
      {/* handheld scanner in its cradle */}
      <group position={[-0.93, Y + 0.0, -0.3]} rotation={[0, 0.5, 0]}>
        <mesh position={[0, 0.03, 0]} material={darkSteel} castShadow>
          <boxGeometry args={[0.1, 0.06, 0.12]} />
        </mesh>
        <mesh position={[0, 0.1, 0.01]} rotation={[0.5, 0, 0]} castShadow>
          <boxGeometry args={[0.06, 0.16, 0.05]} />
          <meshStandardMaterial color="#f2b51d" roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.16, 0.06]} rotation={[0.5, 0, 0]}>
          <boxGeometry args={[0.07, 0.05, 0.08]} />
          <meshStandardMaterial color="#202326" roughness={0.4} />
        </mesh>
      </group>
      {/* tape dispenser */}
      <group position={[-0.86, Y, -0.52]} rotation={[0, 0.2, 0]}>
        <mesh position={[0, 0.05, 0]} castShadow>
          <boxGeometry args={[0.06, 0.1, 0.16]} />
          <meshStandardMaterial color="#c62828" roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.1, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <torusGeometry args={[0.05, 0.018, 12, 32]} />
          <meshStandardMaterial color="#c8a273" roughness={0.6} transparent opacity={0.85} />
        </mesh>
      </group>
    </group>
  )
}

/** Plastic tote with tapered walls, rim, hand-hold and an accessible label plate. */
function Tote({ bin }: { bin: BinId }) {
  const [x, z] = LAYOUT.bins[bin]
  const [w, h, d] = LAYOUT.binSize
  const t = 0.012
  const color = BIN_COLORS[bin]
  const mat = useMemo(
    () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4, emissive: color, emissiveIntensity: 0 }),
    [color],
  )
  const labelTex = useMemo(() => toteLabel(bin), [bin])
  const glow = useRef(0)
  useFrame((_, dt) => {
    const st = useStudy.getState()
    const target = st.hoverBin === bin ? 0.45 : 0
    glow.current = THREE.MathUtils.damp(glow.current, target, 12, dt)
    mat.emissiveIntensity = glow.current
  })
  const taper = 0.03
  return (
    <group position={[x, Y, z]}>
      <mesh position={[0, t / 2, 0]} material={mat} receiveShadow castShadow>
        <boxGeometry args={[w - taper, t, d - taper]} />
      </mesh>
      {/* front/back walls (slight outward taper) */}
      {[-1, 1].map((s) => (
        <mesh key={`fb${s}`} position={[0, h / 2, s * (d / 2 - t / 2 - taper / 4)]} rotation={[s * -0.06, 0, 0]} material={mat} castShadow receiveShadow>
          <boxGeometry args={[w - taper / 2, h, t]} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`lr${s}`} position={[s * (w / 2 - t / 2 - taper / 4), h / 2, 0]} rotation={[0, 0, s * 0.06]} material={mat} castShadow receiveShadow>
          <boxGeometry args={[t, h, d - taper / 2]} />
        </mesh>
      ))}
      {/* rim */}
      {[-1, 1].map((s) => (
        <mesh key={`rf${s}`} position={[0, h, s * (d / 2 + 0.004)]} material={mat} castShadow>
          <boxGeometry args={[w + 0.02, 0.02, 0.028]} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`rs${s}`} position={[s * (w / 2 + 0.004), h, 0]} material={mat} castShadow>
          <boxGeometry args={[0.028, 0.02, d + 0.02]} />
        </mesh>
      ))}
      {/* front label plate */}
      <mesh position={[0, h * 0.52, d / 2 + 0.006]} rotation={[-0.06, 0, 0]}>
        <planeGeometry args={[0.2, 0.09]} />
        <meshStandardMaterial map={labelTex} roughness={0.5} />
      </mesh>
    </group>
  )
}

function toteLabel(bin: BinId) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 230
  const g = c.getContext('2d')!
  g.fillStyle = '#f5f5f0'
  g.fillRect(0, 0, 512, 230)
  g.fillStyle = BIN_COLORS[bin]
  g.fillRect(0, 0, 512, 26)
  g.fillRect(0, 204, 512, 26)
  g.fillStyle = '#151515'
  g.font = '700 92px Inter, Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const shape = bin === 'red' ? '●' : bin === 'blue' ? '■' : '▲'
  g.fillText(`${shape} ${bin.toUpperCase()}`, 256, 120)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function Workstation() {
  return (
    <group>
      <Bench />
      <Conveyor />
      {BINS.map((b) => (
        <Tote key={b} bin={b} />
      ))}
      {/* anti-fatigue mat where the participant stands */}
      <mesh position={[0, 0.006, 0.95]} receiveShadow material={rubber}>
        <boxGeometry args={[1.6, 0.012, 0.8]} />
      </mesh>
    </group>
  )
}
