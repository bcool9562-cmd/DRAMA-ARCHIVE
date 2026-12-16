'use client'

import { Component, Suspense, useEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, useAnimations, useGLTF } from '@react-three/drei'
import { SkeletonUtils } from 'three-stdlib'
import type { GuwonAnimState } from './types'

const MODEL_PATH = '/models/guwon.glb'

class WebGLErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  render() {
    if (this.state.hasError) return null
    return this.props.children
  }
}

interface GuwonCharacterProps {
  animState: GuwonAnimState
  targetYawRef: MutableRefObject<number>
  pointerNormRef: MutableRefObject<{ x: number; y: number }>
  paused: boolean
}

function CameraLookTarget() {
  const { camera } = useThree()
  useEffect(() => {
    camera.lookAt(0, -0.04, 0)
  }, [camera])
  return null
}

function GuwonCharacter({
  animState,
  targetYawRef,
  pointerNormRef,
  paused,
}: GuwonCharacterProps) {
  const rootGroupRef = useRef<THREE.Group>(null)
  const { scene, animations } = useGLTF(MODEL_PATH)

  const clonedScene = useMemo(() => {
    const clone = SkeletonUtils.clone(scene)
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh
        // Prevent frustum-cull flickering when skeletal animations displace limbs
        mesh.frustumCulled = false
        mesh.castShadow = true
        mesh.receiveShadow = true
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) {
          if (m && 'envMapIntensity' in m) {
            const std = m as THREE.MeshStandardMaterial
            std.envMapIntensity = 0.9
            if (std.map) std.map.anisotropy = 8
            if (std.normalMap) std.normalMap.anisotropy = 8
          }
        }
      }
    })
    return clone
  }, [scene])

  const headBone = useMemo(() => {
    let found: THREE.Object3D | null = null
    clonedScene.traverse((obj) => {
      if (!found && obj.name === 'mixamorigHead') {
        found = obj
      }
    })
    return found as THREE.Object3D | null
  }, [clonedScene])

  const { actions } = useAnimations(animations, rootGroupRef)
  const prevActionRef = useRef<THREE.AnimationAction | null>(null)
  const currentYawRef = useRef(0)
  const headOffsetRef = useRef({ yaw: 0, pitch: 0 })

  useEffect(() => {
    const nextAction = actions[animState] || actions.Idle || Object.values(actions)[0]
    if (!nextAction) return

    const prev = prevActionRef.current
    if (prev && prev !== nextAction) {
      prev.fadeOut(0.28)
    }
    nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.28).play()
    prevActionRef.current = nextAction
  }, [animState, actions])

  useEffect(() => {
    return () => {
      for (const action of Object.values(actions)) {
        action?.stop()
      }
    }
  }, [actions])

  // Priority 0 (default) keeps R3F's automatic render active while running after useAnimations registered above
  useFrame((_, rawDelta) => {
    if (paused || !rootGroupRef.current) return
    const dt = Math.min(0.05, rawDelta)

    const targetYaw = targetYawRef.current
    currentYawRef.current = THREE.MathUtils.damp(currentYawRef.current, targetYaw, 6.5, dt)
    rootGroupRef.current.rotation.y = currentYawRef.current

    if (headBone) {
      const lookWeight = Math.max(0, 1 - Math.min(1, Math.abs(currentYawRef.current) / 0.8))
      const goalYaw = THREE.MathUtils.clamp(pointerNormRef.current.x * 0.28, -0.28, 0.28) * lookWeight
      const goalPitch = THREE.MathUtils.clamp(-pointerNormRef.current.y * 0.14, -0.12, 0.14) * lookWeight

      headOffsetRef.current.yaw = THREE.MathUtils.damp(headOffsetRef.current.yaw, goalYaw, 5, dt)
      headOffsetRef.current.pitch = THREE.MathUtils.damp(headOffsetRef.current.pitch, goalPitch, 5, dt)

      headBone.rotation.y += headOffsetRef.current.yaw
      headBone.rotation.x += headOffsetRef.current.pitch
    }
  })

  // Raw model skinned height is ~0.97m ([-0.50, +0.47]); scale=1.74 renders ~200px tall with clear head/shoe margin
  return (
    <group ref={rootGroupRef} position={[0, -0.05, 0]} scale={1.74}>
      <primitive object={clonedScene} />
    </group>
  )
}

useGLTF.preload(MODEL_PATH)

export interface Guwon3DCanvasProps {
  animState: GuwonAnimState
  targetYawRef: MutableRefObject<number>
  pointerNormRef: MutableRefObject<{ x: number; y: number }>
  paused: boolean
  className?: string
}

export default function Guwon3DCanvas({
  animState,
  targetYawRef,
  pointerNormRef,
  paused,
  className = 'w-[180px] h-[240px]',
}: Guwon3DCanvasProps) {
  return (
    <WebGLErrorBoundary>
      <div className={className}>
        <Canvas
          gl={{
            alpha: true,
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.12,
          }}
          dpr={[1, 2]}
          frameloop={paused ? 'demand' : 'always'}
          camera={{ position: [0, 0.42, 3.3], fov: 34 }}
          style={{ background: 'transparent' }}
        >
          <CameraLookTarget />
          <ambientLight intensity={0.8} />
          <directionalLight position={[2, 4, 4]} intensity={2.1} color="#fff7ed" />
          <directionalLight position={[-3, 3, -2]} intensity={2.0} color="#ff6b7a" />
          <directionalLight position={[2.8, 2.5, -2.5]} intensity={1.3} color="#cbd5e1" />

          {/* Procedural local HDR IBL softboxes (zero external CDN requests) */}
          <Environment resolution={256} frames={1} environmentIntensity={0.68}>
            <Lightformer form="rect" intensity={2.3} position={[0, 4, 3]} scale={[6, 4, 1]} color="#fff5eb" />
            <Lightformer form="rect" intensity={1.8} position={[4, 2, 1]} scale={[3, 4, 1]} rotation={[0, -Math.PI / 2, 0]} color="#e2e8f0" />
            <Lightformer form="rect" intensity={1.8} position={[-4, 2, -2]} scale={[4, 4, 1]} rotation={[0, Math.PI / 2, 0]} color="#fb7185" />
          </Environment>

          <Suspense fallback={null}>
            <GuwonCharacter
              animState={animState}
              targetYawRef={targetYawRef}
              pointerNormRef={pointerNormRef}
              paused={paused}
            />
          </Suspense>

          <ContactShadows
            position={[0, -0.94, 0]}
            opacity={0.55}
            scale={3}
            blur={2.2}
            far={2.5}
            resolution={128}
          />
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  )
}
