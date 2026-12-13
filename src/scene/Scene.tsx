import { Suspense, useEffect, useMemo } from 'react'
import { advance, Canvas, useThree } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'
import { EffectComposer, N8AO, Bloom, Vignette, ToneMapping, SMAA } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { LAYOUT, ROBOTS } from '../config/study'
import { useStudy } from '../state/store'
import { Warehouse } from './Warehouse'
import { Workstation } from './Workstation'
import { Packages } from './Packages'
import { Robot } from './Robot'
import { targetFps } from './activity'

/**
 * Fixed participant viewpoint. On narrower screens the vertical FOV widens so
 * the whole workstation (all three totes and the conveyor) stays in view.
 */
function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const aspect = useThree((s) => s.size.width / s.size.height)
  useEffect(() => {
    const minHFov = THREE.MathUtils.degToRad(76)
    const vForH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(minHFov / 2) / aspect))
    camera.fov = Math.min(72, Math.max(LAYOUT.camera.fov, vForH))
    camera.position.set(...LAYOUT.camera.position)
    camera.lookAt(...LAYOUT.camera.target)
    camera.updateProjectionMatrix()
  }, [camera, aspect])
  return null
}

/**
 * Drives the render loop at the rate the scene needs (see targetFps). Shadow
 * maps are redrawn with every full-rate frame and otherwise twice per second.
 */
function FrameGovernor() {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    gl.shadowMap.autoUpdate = false
    let raf = 0
    let last = 0
    let lastShadow = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const fps = targetFps()
      // small tolerance so that 60 and 30 fps lock onto a 60 Hz display
      if (now - last < 1000 / fps - 4) return
      last = now
      if (fps >= 60 || now - lastShadow > 500) {
        gl.shadowMap.needsUpdate = true
        lastShadow = now
      }
      advance(now / 1000)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [gl])
  return null
}

function Robots() {
  const session = useStudy((s) => s.session)
  const dockOrder = session?.cb.dockOrder ?? ROBOTS
  return (
    <>
      {dockOrder.map((id, i) => (
        <Robot key={id} id={id} dock={LAYOUT.docks[i]} label={id} />
      ))}
      <Robot id="T" dock={LAYOUT.trainerDock} label="" />
    </>
  )
}

function TaskLight({ shadows }: { shadows: boolean }) {
  const { scene } = useThree()
  const target = useMemo(() => new THREE.Object3D(), [])
  useEffect(() => {
    target.position.set(0, 0.9, -0.2)
    scene.add(target)
    return () => void scene.remove(target)
  }, [scene, target])
  return (
    <spotLight position={[0.2, 2.9, 0.5]} angle={0.75} penumbra={0.7} intensity={14} distance={0} decay={2} color="#fffaf0" castShadow={shadows} shadow-mapSize={[1024, 1024]} shadow-bias={-0.0002} target={target} />
  )
}

function Lights({ quality }: { quality: 'high' | 'low' }) {
  return (
    <>
      <hemisphereLight args={['#e4ecf2', '#55534d', 0.55]} />
      {/* skylight / high-bay key light */}
      <directionalLight
        position={[3.5, 9, 4]}
        intensity={1.9}
        color="#fff4e6"
        castShadow
        shadow-mapSize={quality === 'high' ? [2048, 2048] : [1024, 1024]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.025}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-camera-near={1}
        shadow-camera-far={25}
      />
      {/* task light above the workstation */}
      <TaskLight shadows={quality === 'high'} />
      <pointLight position={[0, 3.2, -3.4]} intensity={5} distance={9} decay={2} color="#fff1dc" />
      <Environment resolution={256} frames={1}>
        <color attach="background" args={['#6f777d']} />
        {/* rows of high-bay lights and skylights reflected in the glossy robots */}
        {[-6, -2, 2, 6].map((z) => (
          <Lightformer key={z} form="rect" intensity={2.2} position={[0, 6, z]} rotation-x={Math.PI / 2} scale={[14, 0.8, 1]} />
        ))}
        <Lightformer form="rect" intensity={0.9} position={[0, 2, 8]} scale={[16, 4, 1]} color="#dfe6ea" />
        <Lightformer form="rect" intensity={0.5} position={[-8, 2, 0]} rotation-y={Math.PI / 2} scale={[16, 4, 1]} color="#cdd5da" />
        <Lightformer form="rect" intensity={0.5} position={[8, 2, 0]} rotation-y={-Math.PI / 2} scale={[16, 4, 1]} color="#cdd5da" />
      </Environment>
    </>
  )
}

function Effects({ quality }: { quality: 'high' | 'low' }) {
  if (quality === 'low') return null
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO halfRes aoRadius={0.6} intensity={2.2} distanceFalloff={0.6} quality="low" />
      <Bloom mipmapBlur intensity={0.55} luminanceThreshold={1.0} luminanceSmoothing={0.2} />
      <ToneMapping mode={ToneMappingMode.AGX} />
      <Vignette offset={0.28} darkness={0.45} />
      <SMAA />
    </EffectComposer>
  )
}

export function Scene() {
  const quality = useStudy((s) => s.session?.quality ?? 'high')
  const setSceneReady = useStudy((s) => s.setSceneReady)
  return (
    <Canvas
      shadows={{ type: THREE.PCFSoftShadowMap }}
      frameloop="never" // FrameGovernor renders
      dpr={quality === 'high' ? [1, 1.25] : 1}
      gl={{ antialias: quality === 'low', toneMapping: quality === 'low' ? THREE.AgXToneMapping : THREE.NoToneMapping }}
      camera={{ fov: LAYOUT.camera.fov, near: 0.05, far: 80, position: [...LAYOUT.camera.position] }}
      onCreated={(state) => {
        setSceneReady()
        if (import.meta.env.DEV) (window as unknown as { __r3f: unknown }).__r3f = state
      }}
    >
      <color attach="background" args={['#aeb4b7']} />
      <fog attach="fog" args={['#aeb4b7', 12, 34]} />
      <FrameGovernor />
      <CameraRig />
      <Lights quality={quality} />
      <Suspense fallback={null}>
        <Warehouse />
        <Workstation />
        <Packages />
        <Robots />
      </Suspense>
      <Effects quality={quality} />
    </Canvas>
  )
}
