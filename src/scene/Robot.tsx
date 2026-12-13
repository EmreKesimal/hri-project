/**
 * Procedurally modelled humanoid service robot. All three study robots (and
 * the unlabeled practice robot) use exactly this model, motion style and
 * timing; only the chest letter differs (proposal 5.2).
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LAYOUT } from '../config/study'
import { useStudy, type ActorId, type Gaze } from '../state/store'
import { chestTexture } from './textures'
import { motion } from './activity'

// ---- shared geometry -------------------------------------------------------
const lathe = (pts: [number, number][], seg = 64) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg)

const GEO = {
  base: lathe([
    [0, 0.025],
    [0.2, 0.025],
    [0.245, 0.04],
    [0.262, 0.08],
    [0.262, 0.15],
    [0.248, 0.22],
    [0.215, 0.27],
    [0.17, 0.295],
    [0, 0.295],
  ]),
  skirt: lathe([
    [0.205, 0.0],
    [0.24, 0.012],
    [0.248, 0.03],
    [0.2, 0.03],
  ]),
  torso: lathe([
    [0, 0.28],
    [0.15, 0.28],
    [0.158, 0.33],
    [0.166, 0.42],
    [0.18, 0.54],
    [0.198, 0.66],
    [0.208, 0.76],
    [0.205, 0.84],
    [0.19, 0.9],
    [0.158, 0.945],
    [0.1, 0.975],
    [0.055, 0.985],
    [0, 0.985],
  ]),
  waistBand: new THREE.TorusGeometry(0.157, 0.012, 16, 64),
  ring: new THREE.TorusGeometry(0.256, 0.007, 12, 96),
  chest: new THREE.CylinderGeometry(0.2115, 0.2015, 0.2, 48, 1, true, -0.52, 1.04),
  neck: new THREE.CylinderGeometry(0.045, 0.055, 0.1, 32),
  neckRing: new THREE.TorusGeometry(0.058, 0.008, 12, 48),
  headShell: new THREE.SphereGeometry(0.15, 64, 48),
  visor: new THREE.SphereGeometry(0.1535, 64, 48, Math.PI / 2 - 0.98, 1.96, Math.PI / 2 - 0.5, 0.98),
  ear: new THREE.CylinderGeometry(0.045, 0.045, 0.03, 40),
  earRing: new THREE.TorusGeometry(0.036, 0.006, 12, 48),
  badge: new THREE.CircleGeometry(0.03, 32),
  eye: new THREE.CapsuleGeometry(0.0125, 0.014, 6, 16),
  mouth: new THREE.CapsuleGeometry(0.004, 0.05, 4, 12),
  shoulder: new THREE.SphereGeometry(0.058, 32, 24),
  upperArm: new THREE.CapsuleGeometry(0.04, 0.16, 8, 24),
  elbow: new THREE.SphereGeometry(0.041, 24, 16),
  foreArm: new THREE.CapsuleGeometry(0.037, 0.14, 8, 24),
  wrist: new THREE.CylinderGeometry(0.03, 0.034, 0.03, 24),
  hand: new THREE.SphereGeometry(0.042, 24, 16),
  finger: new THREE.CapsuleGeometry(0.011, 0.035, 4, 8),
}

const MAT = {
  shell: new THREE.MeshPhysicalMaterial({ color: '#eef0f2', roughness: 0.3, metalness: 0.0, clearcoat: 0.9, clearcoatRoughness: 0.12 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2b2f35', roughness: 0.48, metalness: 0.45 }),
  joint: new THREE.MeshStandardMaterial({ color: '#7e858e', roughness: 0.28, metalness: 0.85 }),
  rubber: new THREE.MeshStandardMaterial({ color: '#17191c', roughness: 0.85, metalness: 0 }),
  visor: new THREE.MeshPhysicalMaterial({ color: '#06080b', roughness: 0.06, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 }),
}

const EYE_COLOR = new THREE.Color('#8ff0ff')
const RING_ACTIVE = new THREE.Color('#3be3c9')
const RING_IDLE = new THREE.Color('#2f7dff')
const RING_MOVING = new THREE.Color('#ffb547')

const CAMERA_POS = new THREE.Vector3(...LAYOUT.camera.position)
const PACKAGE_POS = new THREE.Vector3(LAYOUT.packageSpot[0], LAYOUT.benchTopY + 0.07, LAYOUT.packageSpot[2])
const HEAD_Y = 1.04 + 0.14

const damp = THREE.MathUtils.damp
function dampAngle(a: number, b: number, lambda: number, dt: number) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * (1 - Math.exp(-lambda * dt))
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

function gazePoint(g: Gaze | undefined, isActive: boolean, out: THREE.Vector3, rootPos: THREE.Vector3) {
  if (!g || g.kind === 'neutral') {
    if (isActive) return out.copy(PACKAGE_POS)
    return out.set(rootPos.x, 1.05, rootPos.z + 3)
  }
  if (g.kind === 'participant') return out.copy(CAMERA_POS)
  if (g.kind === 'package') return out.copy(PACKAGE_POS)
  const [x, z] = LAYOUT.bins[g.bin]
  return out.set(x, LAYOUT.benchTopY + 0.12, z)
}

interface Props {
  id: ActorId
  dock: [number, number]
  label: string
}

export function Robot({ id, dock, label }: Props) {
  const root = useRef<THREE.Group>(null!)
  const body = useRef<THREE.Group>(null!)
  const headYaw = useRef<THREE.Group>(null!)
  const headPitch = useRef<THREE.Group>(null!)
  const armL = useRef<THREE.Group>(null!)
  const armR = useRef<THREE.Group>(null!)
  const elbowL = useRef<THREE.Group>(null!)
  const elbowR = useRef<THREE.Group>(null!)
  const eyeL = useRef<THREE.Mesh>(null!)
  const eyeR = useRef<THREE.Mesh>(null!)
  const mouth = useRef<THREE.Mesh>(null!)

  // per-instance emissive materials
  const mats = useMemo(
    () => ({
      eye: new THREE.MeshStandardMaterial({ color: '#000', emissive: EYE_COLOR, emissiveIntensity: 3.2, toneMapped: false }),
      mouth: new THREE.MeshStandardMaterial({ color: '#000', emissive: EYE_COLOR, emissiveIntensity: 1.5, toneMapped: false }),
      ring: new THREE.MeshStandardMaterial({ color: '#000', emissive: RING_IDLE.clone(), emissiveIntensity: 2.2, toneMapped: false }),
      ear: new THREE.MeshStandardMaterial({ color: '#000', emissive: EYE_COLOR, emissiveIntensity: 1.2, toneMapped: false }),
      chest: new THREE.MeshStandardMaterial({ map: chestTexture(label), roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide }),
    }),
    [label],
  )

  const sim = useRef({
    x: dock[0],
    z: dock[1],
    yaw: 0,
    v: 0,
    lean: 0,
    yawHead: 0,
    pitchHead: 0,
    blinkT: 2 + Math.random() * 3,
    blink: 0,
    arrivedKey: '',
    talk: 0,
    phase: Math.random() * 10,
  })

  const tmp = useMemo(() => ({ v: new THREE.Vector3(), w: new THREE.Vector3(), m: new THREE.Matrix4() }), [])

  useEffect(() => {
    root.current.position.set(dock[0], 0, dock[1])
  }, [dock])

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const s = sim.current
    const st = useStudy.getState()
    const isActive = st.activeRobot === id
    const [tx, tz] = isActive ? LAYOUT.workstation : dock
    const t = state.clock.elapsedTime + s.phase
    const gaze = st.gaze[id]

    // ---- locomotion: turn toward goal, drive, then face the participant (+z)
    if (import.meta.env.DEV && (window as unknown as { __fastRobots?: boolean }).__fastRobots) {
      // dev-only: teleport for automated walkthroughs in throttled preview browsers
      s.x = tx
      s.z = tz
      s.yaw = isActive ? LAYOUT.workstationYaw : 0
    }
    const dx = tx - s.x
    const dz = tz - s.z
    const dist = Math.hypot(dx, dz)
    let moving = false
    if (dist > 0.03) {
      moving = true
      const heading = Math.atan2(dx, dz)
      const err = wrap(heading - s.yaw)
      const turnRate = 2.4
      s.yaw = wrap(s.yaw + THREE.MathUtils.clamp(err, -turnRate * dt, turnRate * dt))
      const aligned = Math.abs(err) < 0.3
      const vTarget = aligned ? Math.min(0.85, dist * 1.4 + 0.05) : 0
      const prevV = s.v
      s.v = damp(s.v, vTarget, 4, dt)
      s.lean = damp(s.lean, (s.v - prevV) / dt * -0.03, 6, dt)
      const step = Math.min(dist, s.v * dt)
      s.x += Math.sin(s.yaw) * step
      s.z += Math.cos(s.yaw) * step
    } else {
      s.v = damp(s.v, 0, 6, dt)
      s.lean = damp(s.lean, 0, 6, dt)
      s.x = damp(s.x, tx, 6, dt)
      s.z = damp(s.z, tz, 6, dt)
      const yawGoal = isActive ? LAYOUT.workstationYaw : 0
      s.yaw = dampAngle(s.yaw, yawGoal, 3.2, dt)
      const key = `${isActive}-${tx}-${tz}`
      if (isActive && Math.abs(wrap(s.yaw - yawGoal)) < 0.03 && s.arrivedKey !== key) {
        s.arrivedKey = key
        st.robotArrived(id)
      }
    }
    if (dist > 0.05) s.arrivedKey = ''

    root.current.position.set(s.x, 0, s.z)
    root.current.rotation.y = s.yaw
    body.current.rotation.x = THREE.MathUtils.clamp(s.lean, -0.06, 0.06)
    body.current.position.y = Math.sin(t * 1.6) * 0.0025 // servo "breathing"

    // head turns and driving are shown at the full frame rate
    if (moving || Math.abs(s.v) > 0.01 || (gaze && gaze.kind !== 'neutral')) motion.until = performance.now() + 400

    // ---- status ring colour (identical semantics for every robot)
    const target = moving ? RING_MOVING : isActive ? RING_ACTIVE : RING_IDLE
    mats.ring.emissive.lerp(target, 1 - Math.exp(-5 * dt))
    mats.ring.emissiveIntensity = isActive || moving ? 2.4 : 1.1 + Math.sin(t * 1.3) * 0.5

    // ---- gaze: head yaw/pitch toward a world point
    gazePoint(gaze, isActive && !moving, tmp.v, root.current.position)
    tmp.w.copy(tmp.v)
    root.current.worldToLocal(tmp.w)
    const lx = tmp.w.x
    const lz = tmp.w.z
    const ly = tmp.w.y - HEAD_Y
    let yawT = Math.atan2(lx, lz)
    let pitchT = Math.atan2(ly, Math.hypot(lx, lz))
    if (moving) {
      yawT = 0
      pitchT = -0.12
    }
    // small idle micro-movements so the robot never looks frozen
    yawT += Math.sin(t * 0.37) * 0.025
    pitchT += Math.sin(t * 0.53) * 0.015
    yawT = THREE.MathUtils.clamp(yawT, -1.3, 1.3)
    pitchT = THREE.MathUtils.clamp(pitchT, -0.6, 0.45)
    const headSpeed = gaze && gaze.kind !== 'neutral' ? 7 : 4
    s.yawHead = damp(s.yawHead, yawT, headSpeed, dt)
    s.pitchHead = damp(s.pitchHead, pitchT, headSpeed, dt)
    headYaw.current.rotation.y = s.yawHead
    headPitch.current.rotation.x = -s.pitchHead
    body.current.rotation.y = s.yawHead * 0.12

    // ---- face: blinking, talking
    s.blinkT -= dt
    if (s.blinkT <= 0) {
      s.blink = 1
      s.blinkT = 2.5 + Math.random() * 4
    }
    s.blink = Math.max(0, s.blink - dt * 8)
    const eyeScale = 1 - Math.sin(s.blink * Math.PI) * 0.88
    eyeL.current.scale.y = eyeScale
    eyeR.current.scale.y = eyeScale
    const speaking = st.speaking === id
    const amp = speaking ? 0.55 + 0.45 * Math.abs(Math.sin(t * 17) * Math.sin(t * 6.3 + 1)) : 0
    s.talk = damp(s.talk, amp, 18, dt)
    mouth.current.scale.set(1 + s.talk * 2.4, 0.75 + s.talk * 0.35, 1)
    mats.mouth.emissiveIntensity = 0.8 + s.talk * 3
    mats.ear.emissiveIntensity = speaking ? 2.6 : isActive ? 1.4 : 0.6
    mats.eye.emissiveIntensity = isActive || moving ? 3.2 : 1.6

    // ---- arms: relaxed sway, swing while driving, light co-speech gesture
    const swing = Math.sin(t * 4.2) * 0.12 * Math.min(1, s.v * 2)
    armL.current.rotation.x = damp(armL.current.rotation.x, swing + Math.sin(t * 0.8) * 0.02, 6, dt)
    armR.current.rotation.x = damp(armR.current.rotation.x, -swing + Math.sin(t * 0.8 + 1) * 0.02 - s.talk * 0.25, 6, dt)
    elbowR.current.rotation.x = damp(elbowR.current.rotation.x, -0.32 - s.talk * 0.5, 6, dt)
    elbowL.current.rotation.x = damp(elbowL.current.rotation.x, -0.3, 6, dt)
  })

  const arm = (side: 1 | -1, armRef: React.RefObject<THREE.Group>, elbowRef: React.RefObject<THREE.Group>) => (
    <group position={[side * 0.228, 0.872, -0.005]} rotation={[0, 0, side * 0.1]}>
      <mesh geometry={GEO.shoulder} material={MAT.joint} castShadow />
      <group ref={armRef}>
        <mesh geometry={GEO.upperArm} material={MAT.shell} position={[side * 0.006, -0.13, 0]} castShadow />
        <group ref={elbowRef} position={[side * 0.006, -0.265, 0]}>
          <mesh geometry={GEO.elbow} material={MAT.dark} castShadow />
          <mesh geometry={GEO.foreArm} material={MAT.shell} position={[0, -0.115, 0]} castShadow />
          <mesh geometry={GEO.wrist} material={MAT.joint} position={[0, -0.215, 0]} />
          <group position={[0, -0.255, 0]}>
            <mesh geometry={GEO.hand} material={MAT.dark} scale={[0.85, 1.05, 0.7]} castShadow />
            {[-0.022, 0, 0.022].map((fx) => (
              <mesh key={fx} geometry={GEO.finger} material={MAT.dark} position={[fx, -0.045, 0.008]} rotation={[0.15, 0, 0]} />
            ))}
            <mesh geometry={GEO.finger} material={MAT.dark} position={[-side * 0.034, -0.02, 0.012]} rotation={[0.2, 0, side * 0.6]} />
          </group>
        </group>
      </group>
    </group>
  )

  return (
    <group ref={root} name={`robot-${id}`} scale={LAYOUT.robotScale}>
      {/* drive base */}
      <mesh geometry={GEO.skirt} material={MAT.rubber} receiveShadow />
      <mesh geometry={GEO.base} material={MAT.dark} castShadow receiveShadow />
      <mesh geometry={GEO.ring} material={mats.ring} position={[0, 0.06, 0]} rotation={[Math.PI / 2, 0, 0]} />
      <group ref={body}>
        <group scale={[1, 1, 0.84]}>
          <mesh geometry={GEO.torso} material={MAT.shell} castShadow receiveShadow />
          <mesh geometry={GEO.chest} material={mats.chest} position={[0, 0.735, 0]} />
        </group>
        <mesh geometry={GEO.waistBand} material={MAT.dark} position={[0, 0.3, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.86, 1]} />
        {arm(-1, armL, elbowL)}
        {arm(1, armR, elbowR)}
        {/* neck + head */}
        <mesh geometry={GEO.neck} material={MAT.dark} position={[0, 1.02, 0]} castShadow />
        <mesh geometry={GEO.neckRing} material={MAT.joint} position={[0, 0.99, 0]} rotation={[Math.PI / 2, 0, 0]} />
        <group ref={headYaw} position={[0, 1.04, 0]}>
          <group ref={headPitch}>
            <group position={[0, 0.14, 0]}>
              <mesh geometry={GEO.headShell} material={MAT.shell} scale={[1.12, 0.95, 1]} castShadow />
              <mesh geometry={GEO.visor} material={MAT.visor} scale={[1.12, 0.95, 1]} />
              {/* forehead ID badge (same letter as the chest; visible over the totes) */}
              <mesh geometry={GEO.badge} material={mats.chest} position={[0, 0.103, 0.104]} rotation={[-0.8, 0, 0]} />
              {/* eyes */}
              <mesh ref={eyeL} geometry={GEO.eye} material={mats.eye} position={[-0.052, 0.012, 0.146]} rotation={[0, -0.33, 0]} />
              <mesh ref={eyeR} geometry={GEO.eye} material={mats.eye} position={[0.052, 0.012, 0.146]} rotation={[0, 0.33, 0]} />
              {/* mouth light bar */}
              <mesh ref={mouth} geometry={GEO.mouth} material={mats.mouth} position={[0, -0.05, 0.142]} rotation={[0, 0, Math.PI / 2]} />
              {/* ear pods with status light */}
              {[-1, 1].map((sx) => (
                <group key={sx} position={[sx * 0.163, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
                  <mesh geometry={GEO.ear} material={MAT.dark} />
                  <mesh geometry={GEO.earRing} material={mats.ear} position={[0, -sx * 0.016, 0]} rotation={[Math.PI / 2, 0, 0]} />
                </group>
              ))}
            </group>
          </group>
        </group>
      </group>
    </group>
  )
}
