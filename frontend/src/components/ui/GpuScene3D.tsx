import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

interface GpuScene3DProps {
  className?: string
  interactive?: boolean
  showControls?: boolean
  onPresetChange?: (index: number) => void
}

export function GpuScene3D({
  className = '',
  interactive = true,
  showControls = true,
  onPresetChange,
}: GpuScene3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [activePreset, setActivePreset] = useState<number>(0)
  const [isHovered, setIsHovered] = useState<boolean>(false)
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const [turboMode, setTurboMode] = useState<boolean>(false)

  // Mutable refs for animation loop
  const stateRef = useRef({
    targetRotX: 0.05,
    targetRotY: -0.05,
    targetRotZ: 0,
    currentRotX: 0.05,
    currentRotY: -0.05,
    currentRotZ: 0,
    mouseX: 0,
    mouseY: 0,
    isPointerDown: false,
    pointerStartX: 0,
    pointerStartY: 0,
    dragRotX: 0,
    dragRotY: 0,
    fanSpeed: 0.045,
    preset: 0,
    turbo: false,
  })

  // Presets: [rotX, rotY, rotZ]
  const presets = [
    { name: 'Front Hero', rot: [0.08, -0.04, 0] },
    { name: 'Isometric View', rot: [0.35, -0.65, 0.12] },
    { name: 'Top Architecture', rot: [0.72, -0.15, 0.08] },
  ]

  const switchPreset = (index: number) => {
    setActivePreset(index)
    stateRef.current.preset = index
    stateRef.current.dragRotX = 0
    stateRef.current.dragRotY = 0
    const [px, py, pz] = presets[index].rot
    stateRef.current.targetRotX = px
    stateRef.current.targetRotY = py
    stateRef.current.targetRotZ = pz
    if (onPresetChange) onPresetChange(index)
  }

  useEffect(() => {
    stateRef.current.turbo = turboMode
    stateRef.current.fanSpeed = turboMode ? 0.14 : 0.045
  }, [turboMode])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    // 1. Scene, Camera, Renderer
    const scene = new THREE.Scene()
    const width = container.clientWidth || 600
    const height = container.clientHeight || 450

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100)
    camera.position.set(0, 0.15, 7.4)

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    container.appendChild(renderer.domElement)

    // 2. Lighting Setup
    const ambientLight = new THREE.AmbientLight(0x223047, 1.9)
    scene.add(ambientLight)

    // Key front-top light for crisp metallic chamfers
    const keyLight = new THREE.DirectionalLight(0xffffff, 3.2)
    keyLight.position.set(4, 6, 6)
    scene.add(keyLight)

    // Cyber Cyan rim light from bottom-left
    const cyanRim = new THREE.DirectionalLight(0x22d3ee, 0.6)
    cyanRim.position.set(-5, -3, 5)
    scene.add(cyanRim)

    // Deep Violet accent light from top-right
    const violetFill = new THREE.DirectionalLight(0x8b5cf6, 0.45)
    violetFill.position.set(5, -3, -3)
    scene.add(violetFill)

    // Soft point lights above each fan for circular reflection
    const fanLightLeft = new THREE.PointLight(0x38bdf8, 0.35, 5)
    fanLightLeft.position.set(-1.15, 0, 1.2)
    scene.add(fanLightLeft)

    const fanLightRight = new THREE.PointLight(0xa78bfa, 0.35, 5)
    fanLightRight.position.set(1.15, 0, 1.2)
    scene.add(fanLightRight)

    // 3. Materials
    const shroudMat = new THREE.MeshStandardMaterial({
      color: 0x1b2534,
      roughness: 0.38,
      metalness: 0.82,
    })

    const facePlateMat = new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      roughness: 0.52,
      metalness: 0.62,
    })

    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x9fb0c6,
      roughness: 0.24,
      metalness: 0.95,
    })

    const darkCavityMat = new THREE.MeshStandardMaterial({
      color: 0x04070d,
      roughness: 0.85,
      metalness: 0.25,
    })

    const fanBladeMat = new THREE.MeshStandardMaterial({
      color: 0x141b27,
      roughness: 0.44,
      metalness: 0.55,
      side: THREE.DoubleSide,
    })

    const fanHubMat = new THREE.MeshStandardMaterial({
      color: 0x2a3444,
      roughness: 0.24,
      metalness: 0.9,
    })

    const pcieGoldMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.2,
      metalness: 0.95,
    })

    const ioBracketMat = new THREE.MeshStandardMaterial({
      color: 0x8e9db1,
      roughness: 0.3,
      metalness: 0.9,
    })

    const cyanGlowMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.85,
    })

    // 4. Build GPU Group
    const gpuGroup = new THREE.Group()
    scene.add(gpuGroup)

    const roundedRectShape = (w: number, h: number, r: number) => {
      const shape = new THREE.Shape()
      const x = -w / 2
      const y = -h / 2
      shape.moveTo(x + r, y)
      shape.lineTo(x + w - r, y)
      shape.quadraticCurveTo(x + w, y, x + w, y + r)
      shape.lineTo(x + w, y + h - r)
      shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
      shape.lineTo(x + r, y + h)
      shape.quadraticCurveTo(x, y + h, x, y + h - r)
      shape.lineTo(x, y + r)
      shape.quadraticCurveTo(x, y, x + r, y)
      return shape
    }

    const roundedPlate = (
      w: number,
      h: number,
      radius: number,
      depth: number,
      bevel: number
    ) => {
      const geometry = new THREE.ExtrudeGeometry(roundedRectShape(w, h, radius), {
        depth,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 4,
        curveSegments: 28,
      })
      geometry.translate(0, 0, -depth / 2)
      geometry.computeVertexNormals()
      return geometry
    }

    // --- Main Shroud Body (rounded, beveled metal shell) ---
    const shroudGeo = roundedPlate(4.9, 2.55, 0.2, 0.46, 0.06)
    const shroudMesh = new THREE.Mesh(shroudGeo, shroudMat)
    shroudMesh.position.z = -0.04
    gpuGroup.add(shroudMesh)

    // --- Front Face Plate ---
    const frontPlateGeo = roundedPlate(4.72, 2.37, 0.16, 0.06, 0.025)
    const frontPlateMesh = new THREE.Mesh(frontPlateGeo, facePlateMat)
    frontPlateMesh.position.z = 0.255
    gpuGroup.add(frontPlateMesh)

    // --- Backplate & cooling vents ---
    const backPlateGeo = roundedPlate(4.6, 2.3, 0.14, 0.04, 0.02)
    const backPlateMesh = new THREE.Mesh(backPlateGeo, shroudMat)
    backPlateMesh.position.z = -0.32
    gpuGroup.add(backPlateMesh)

    for (let v = 0; v < 9; v++) {
      const ventGeo = new THREE.BoxGeometry(0.18, 0.03, 0.02)
      const ventMesh = new THREE.Mesh(ventGeo, darkCavityMat)
      ventMesh.position.set(-1.6 + v * 0.4, 1.02, -0.35)
      gpuGroup.add(ventMesh)
    }

    // --- Silver edge accents (top, bottom, sides) ---
    const topStrip = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.045, 0.05), trimMat)
    topStrip.position.set(0, 1.245, 0.29)
    gpuGroup.add(topStrip)

    const bottomStrip = topStrip.clone()
    bottomStrip.position.y = -1.245
    gpuGroup.add(bottomStrip)

    const sideStripGeo = new THREE.BoxGeometry(0.045, 2.25, 0.05)
    const leftStrip = new THREE.Mesh(sideStripGeo, trimMat)
    leftStrip.position.set(-2.4, 0, 0.29)
    gpuGroup.add(leftStrip)

    const rightStrip = leftStrip.clone()
    rightStrip.position.x = 2.4
    gpuGroup.add(rightStrip)

    // Brand light bar along the top of the shroud
    const logoBar = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.05, 0.03), cyanGlowMat)
    logoBar.position.set(0, 1.245, 0.325)
    gpuGroup.add(logoBar)

    // --- Left I/O bracket + PCIe connector ---
    const bracketMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.5, 0.4), ioBracketMat)
    bracketMesh.position.set(-2.5, 0, -0.08)
    gpuGroup.add(bracketMesh)

    for (let i = 0; i < 3; i++) {
      const portMesh = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.13, 0.2), darkCavityMat)
      portMesh.position.set(-2.54, -0.42 + i * 0.36, -0.08)
      gpuGroup.add(portMesh)
    }

    const pcieTabMesh = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 0.05), pcieGoldMat)
    pcieTabMesh.position.set(-0.35, -1.36, -0.1)
    gpuGroup.add(pcieTabMesh)

    // --- Dual Fan Assemblies ---
    const fanPositions = [-1.17, 1.17]
    const fanGroups: THREE.Group[] = []

    fanPositions.forEach((posX) => {
      // Recessed dark cavity behind the blades
      const cavityGeo = new THREE.CircleGeometry(1.08, 64)
      const cavityMesh = new THREE.Mesh(cavityGeo, darkCavityMat)
      cavityMesh.position.set(posX, 0, 0.318)
      gpuGroup.add(cavityMesh)

      // Raised metallic bezel ring
      const ringGeo = new THREE.TorusGeometry(1.05, 0.055, 18, 64)
      const ringMesh = new THREE.Mesh(ringGeo, trimMat)
      ringMesh.position.set(posX, 0, 0.335)
      gpuGroup.add(ringMesh)

      // Cyan under-glow ring
      const glowRingGeo = new THREE.TorusGeometry(0.99, 0.012, 10, 64)
      const glowRingMesh = new THREE.Mesh(glowRingGeo, cyanGlowMat)
      glowRingMesh.position.set(posX, 0, 0.34)
      gpuGroup.add(glowRingMesh)

      // Rotating fan unit
      const fanGroup = new THREE.Group()
      fanGroup.position.set(posX, 0, 0.345)
      gpuGroup.add(fanGroup)
      fanGroups.push(fanGroup)

      // Central hub dome
      const hubGeo = new THREE.CylinderGeometry(0.3, 0.33, 0.1, 32)
      hubGeo.rotateX(Math.PI / 2)
      const hubMesh = new THREE.Mesh(hubGeo, fanHubMat)
      fanGroup.add(hubMesh)

      // Metallic center emblem
      const emblemGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.11, 32)
      emblemGeo.rotateX(Math.PI / 2)
      const emblemMesh = new THREE.Mesh(emblemGeo, trimMat)
      fanGroup.add(emblemMesh)

      const emblemDot = new THREE.Mesh(new THREE.CircleGeometry(0.055, 24), cyanGlowMat)
      emblemDot.position.z = 0.062
      fanGroup.add(emblemDot)

      // 11 aerodynamic fan blades with bright leading edges
      const bladeCount = 11
      for (let b = 0; b < bladeCount; b++) {
        const bladeGroup = new THREE.Group()
        bladeGroup.rotation.z = (b / bladeCount) * Math.PI * 2

        const bladeShape = new THREE.Shape()
        bladeShape.moveTo(0.27, -0.055)
        bladeShape.lineTo(0.95, -0.15)
        bladeShape.quadraticCurveTo(1.0, 0.13, 0.88, 0.2)
        bladeShape.lineTo(0.27, 0.08)
        bladeShape.closePath()

        const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
          depth: 0.018,
          bevelEnabled: false,
        })
        bladeGeo.rotateX(0.62)
        bladeGeo.translate(0, 0, -0.01)

        const bladeMesh = new THREE.Mesh(bladeGeo, fanBladeMat)
        bladeGroup.add(bladeMesh)

        // Thin highlight along the blade tip catches the light
        const tipGeo = new THREE.BoxGeometry(0.06, 0.025, 0.02)
        const tipMesh = new THREE.Mesh(tipGeo, trimMat)
        tipMesh.position.set(0.9, 0.03, 0.016)
        tipMesh.rotation.z = -0.16
        bladeGroup.add(tipMesh)

        fanGroup.add(bladeGroup)
      }
    })

    // Heatpipes peeking through the side of the shroud
    for (let j = 0; j < 2; j++) {
      const pipeGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.5, 16)
      pipeGeo.rotateX(Math.PI / 2)
      const pipeMat = new THREE.MeshStandardMaterial({
        color: 0xc27142,
        roughness: 0.25,
        metalness: 0.92,
      })
      const pipeMesh = new THREE.Mesh(pipeGeo, pipeMat)
      pipeMesh.position.set(2.46, 0.35 - j * 0.5, -0.02)
      gpuGroup.add(pipeMesh)
    }

    // Soft emissive underglow plate
    const underGlowMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.12,
    })
    const underGlow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.4), underGlowMat)
    underGlow.position.set(0, -1.32, 0.1)
    gpuGroup.add(underGlow)

    // --- Volumetric Downward God-Ray Beams ---
    // Beautiful conical light rays radiating downward, matching the Dribbble design
    const raysGroup = new THREE.Group()
    gpuGroup.add(raysGroup)

    const rayCount = 8
    const rayMeshes: THREE.Mesh[] = []

    // Ray gradient texture generator
    const createRayTexture = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 64
      canvas.height = 256
      const ctx = canvas.getContext('2d')
      if (ctx) {
        const grad = ctx.createLinearGradient(0, 0, 0, 256)
        grad.addColorStop(0, 'rgba(34, 211, 238, 0.95)')
        grad.addColorStop(0.15, 'rgba(56, 189, 248, 0.65)')
        grad.addColorStop(0.5, 'rgba(99, 102, 241, 0.25)')
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
        ctx.fillStyle = grad
        ctx.fillRect(0, 0, 64, 256)
      }
      const tex = new THREE.CanvasTexture(canvas)
      return tex
    }

    const rayTexture = createRayTexture()

    for (let r = 0; r < rayCount; r++) {
      const angle = (r / (rayCount - 1) - 0.5) * 0.75
      const rayGeo = new THREE.CylinderGeometry(0.08, 0.55, 3.8, 16, 1, true)
      const rayMat = new THREE.MeshBasicMaterial({
        map: rayTexture,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })

      const rayMesh = new THREE.Mesh(rayGeo, rayMat)
      rayMesh.position.set(angle * 3.2, -2.8, 0)
      rayMesh.rotation.z = angle * 0.65
      raysGroup.add(rayMesh)
      rayMeshes.push(rayMesh)
    }

    // Floating Dust Particles in the Light Cones
    const particleCount = 70
    const pGeo = new THREE.BufferGeometry()
    const pPositions = new Float32Array(particleCount * 3)
    const pSpeeds = new Float32Array(particleCount)

    for (let p = 0; p < particleCount; p++) {
      pPositions[p * 3] = (Math.random() - 0.5) * 3.5
      pPositions[p * 3 + 1] = -1.2 - Math.random() * 3.5
      pPositions[p * 3 + 2] = (Math.random() - 0.5) * 1.5
      pSpeeds[p] = 0.004 + Math.random() * 0.008
    }

    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3))
    const pMat = new THREE.PointsMaterial({
      color: 0xa5f3fc,
      size: 0.045,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const particlePoints = new THREE.Points(pGeo, pMat)
    raysGroup.add(particlePoints)

    // Ground Soft Glow Ellipse
    const groundGlowGeo = new THREE.PlaneGeometry(6, 2)
    const groundCanvas = document.createElement('canvas')
    groundCanvas.width = 128
    groundCanvas.height = 128
    const gCtx = groundCanvas.getContext('2d')
    if (gCtx) {
      const gGrad = gCtx.createRadialGradient(64, 64, 0, 64, 64, 64)
      gGrad.addColorStop(0, 'rgba(34, 211, 238, 0.45)')
      gGrad.addColorStop(0.4, 'rgba(99, 102, 241, 0.15)')
      gGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
      gCtx.fillStyle = gGrad
      gCtx.fillRect(0, 0, 128, 128)
    }
    const groundTex = new THREE.CanvasTexture(groundCanvas)
    const groundMat = new THREE.MeshBasicMaterial({
      map: groundTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const groundGlow = new THREE.Mesh(groundGlowGeo, groundMat)
    groundGlow.position.set(0, -4.6, 0)
    groundGlow.rotation.x = -Math.PI / 2.2
    scene.add(groundGlow)

    // 5. Event Listeners for Interaction & Drag Orbit
    const handlePointerMove = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect()
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1)

      stateRef.current.mouseX = nx
      stateRef.current.mouseY = ny

      if (stateRef.current.isPointerDown) {
        const deltaX = e.clientX - stateRef.current.pointerStartX
        const deltaY = e.clientY - stateRef.current.pointerStartY
        stateRef.current.dragRotY += deltaX * 0.008
        stateRef.current.dragRotX += deltaY * 0.008
        stateRef.current.pointerStartX = e.clientX
        stateRef.current.pointerStartY = e.clientY
      }
    }

    const handlePointerDown = (e: MouseEvent) => {
      if (!interactive) return
      stateRef.current.isPointerDown = true
      stateRef.current.pointerStartX = e.clientX
      stateRef.current.pointerStartY = e.clientY
      setIsDragging(true)
    }

    const handlePointerUp = () => {
      stateRef.current.isPointerDown = false
      setIsDragging(false)
    }

    const handleMouseEnter = () => setIsHovered(true)
    const handleMouseLeave = () => {
      setIsHovered(false)
      stateRef.current.isPointerDown = false
      setIsDragging(false)
    }

    container.addEventListener('mousemove', handlePointerMove)
    container.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('mouseup', handlePointerUp)
    container.addEventListener('mouseenter', handleMouseEnter)
    container.addEventListener('mouseleave', handleMouseLeave)

    // 6. Responsive Resize Observer
    const handleResize = () => {
      if (!container) return
      const nw = container.clientWidth || 600
      const nh = container.clientHeight || 450
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.setSize(nw, nh)
    }
    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(container)

    // 7. Animation Loop
    let animId: number
    let clock = new THREE.Clock()

    const animate = () => {
      animId = requestAnimationFrame(animate)
      const elapsedTime = clock.getElapsedTime()
      const state = stateRef.current

      // Continuous fan rotation
      fanGroups.forEach((fan) => {
        fan.rotation.z -= state.fanSpeed
      })

      // Volumetric beam shimmering
      rayMeshes.forEach((ray, i) => {
        const mat = ray.material as THREE.MeshBasicMaterial
        mat.opacity = 0.18 + Math.sin(elapsedTime * 2.5 + i) * 0.05
      })

      // Particle floating drift
      const posAttr = pGeo.attributes.position as THREE.BufferAttribute
      const positions = posAttr.array as Float32Array
      for (let p = 0; p < particleCount; p++) {
        positions[p * 3 + 1] += pSpeeds[p]
        if (positions[p * 3 + 1] > -0.8) {
          positions[p * 3 + 1] = -4.6
        }
      }
      posAttr.needsUpdate = true

      // Gentle floating levitation oscillation
      const floatY = Math.sin(elapsedTime * 1.6) * 0.06
      const floatRotZ = Math.cos(elapsedTime * 1.2) * 0.015

      // Mouse Parallax & Preset interpolation
      const targetX = state.targetRotX + state.dragRotX - state.mouseY * 0.16
      const targetY = state.targetRotY + state.dragRotY + state.mouseX * 0.28
      const targetZ = state.targetRotZ + floatRotZ

      state.currentRotX = THREE.MathUtils.lerp(state.currentRotX, targetX, 0.08)
      state.currentRotY = THREE.MathUtils.lerp(state.currentRotY, targetY, 0.08)
      state.currentRotZ = THREE.MathUtils.lerp(state.currentRotZ, targetZ, 0.08)

      gpuGroup.position.y = floatY
      gpuGroup.rotation.x = state.currentRotX
      gpuGroup.rotation.y = state.currentRotY
      gpuGroup.rotation.z = state.currentRotZ

      renderer.render(scene, camera)
    }

    animate()

    // 8. Cleanup
    return () => {
      cancelAnimationFrame(animId)
      resizeObserver.disconnect()
      container.removeEventListener('mousemove', handlePointerMove)
      container.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('mouseup', handlePointerUp)
      container.removeEventListener('mouseenter', handleMouseEnter)
      container.removeEventListener('mouseleave', handleMouseLeave)
      if (renderer.domElement && container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement)
      }
      renderer.dispose()
      scene.clear()
    }
  }, [interactive])

  return (
    <div className={`relative flex flex-col items-center justify-center ${className}`}>
      {/* Three.js Canvas Container */}
      <div
        ref={containerRef}
        className={`relative h-[340px] sm:h-[400px] md:h-[460px] w-full max-w-[720px] select-none ${
          isDragging ? 'cursor-grabbing' : interactive ? 'cursor-grab' : 'cursor-default'
        }`}
        title="Click and drag to rotate the 3D GPU in 360°"
      />

      {/* Interactive Controls Bar matching the screenshot's bottom indicators */}
      {showControls && (
        <div className="z-20 mt-[-18px] flex items-center gap-6">
          {/* Preset Dots (o ● o) from the Dribbble screenshot */}
          <div className="flex items-center gap-2.5 rounded-full border border-white/10 bg-slate-950/70 px-3.5 py-1.5 backdrop-blur-md">
            {presets.map((preset, index) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => switchPreset(index)}
                aria-label={`View ${preset.name}`}
                className={`transition-all duration-300 ${
                  activePreset === index
                    ? 'h-2 w-6 rounded-full bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.9)]'
                    : 'h-2 w-2 rounded-full bg-slate-600 hover:bg-slate-400'
                }`}
              />
            ))}
          </div>

          {/* Quick Turbo Boost Fan Toggle */}
          <button
            type="button"
            onClick={() => setTurboMode(!turboMode)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium tracking-wide transition-all ${
              turboMode
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.4)]'
                : 'border-white/10 bg-slate-900/60 text-slate-400 hover:border-white/20 hover:text-slate-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                turboMode ? 'animate-ping bg-cyan-400' : 'bg-slate-500'
              }`}
            />
            {turboMode ? 'Fans 100%' : 'Fans Silent'}
          </button>
        </div>
      )}
    </div>
  )
}
