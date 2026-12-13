/**
 * Procedural canvas textures - no external image assets are needed, so the
 * simulation runs fully offline in the lab.
 */
import * as THREE from 'three'
import { mulberry32, hashString } from '../lib/rng'

const cache = new Map<string, THREE.Texture>()

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}

function finish(c: HTMLCanvasElement, opts: { repeat?: [number, number]; srgb?: boolean; aniso?: number } = {}) {
  const t = new THREE.CanvasTexture(c)
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(...opts.repeat)
  }
  t.anisotropy = opts.aniso ?? 8
  t.needsUpdate = true
  return t
}

function memo(key: string, make: () => THREE.Texture) {
  let t = cache.get(key)
  if (!t) {
    t = make()
    cache.set(key, t)
  }
  return t
}

/** Frees the label of a package that is no longer in the scene (about 3 MB of GPU memory each). */
export function releaseLabelTexture(code: string) {
  const key = `label-${code}`
  cache.get(key)?.dispose()
  cache.delete(key)
}

/** Polished warehouse concrete with stains, aggregate speckles and saw-cut joints. */
export function concreteTexture() {
  return memo('concrete', () => {
    const S = 1024
    const [c, g] = canvas(S, S)
    const rng = mulberry32(7)
    g.fillStyle = '#8d8e8c'
    g.fillRect(0, 0, S, S)
    for (let i = 0; i < 260; i++) {
      const x = rng() * S
      const y = rng() * S
      const r = 30 + rng() * 160
      const grad = g.createRadialGradient(x, y, 0, x, y, r)
      const dark = rng() < 0.5
      grad.addColorStop(0, dark ? 'rgba(60,60,58,0.10)' : 'rgba(190,190,186,0.08)')
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = grad
      g.fillRect(x - r, y - r, r * 2, r * 2)
    }
    const img = g.getImageData(0, 0, S, S)
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rng() - 0.5) * 18
      img.data[i] += n
      img.data[i + 1] += n
      img.data[i + 2] += n
    }
    g.putImageData(img, 0, 0)
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rng() < 0.5 ? 'rgba(40,40,40,0.35)' : 'rgba(220,220,215,0.25)'
      g.fillRect(rng() * S, rng() * S, 1 + rng() * 2, 1 + rng() * 2)
    }
    // tyre marks
    g.strokeStyle = 'rgba(30,30,30,0.05)'
    for (let i = 0; i < 12; i++) {
      g.lineWidth = 6 + rng() * 10
      g.beginPath()
      g.moveTo(rng() * S, rng() * S)
      g.bezierCurveTo(rng() * S, rng() * S, rng() * S, rng() * S, rng() * S, rng() * S)
      g.stroke()
    }
    // saw-cut joints at the tile edge
    g.strokeStyle = 'rgba(45,45,45,0.55)'
    g.lineWidth = 3
    g.strokeRect(0, 0, S, S)
    return finish(c, { repeat: [10, 10], aniso: 16 })
  })
}

/** Corrugated cardboard with fibre noise, printed recycling mark and packing tape. */
export function cardboardTexture(variant = 0) {
  return memo(`cardboard-${variant}`, () => {
    const W = 512
    const [c, g] = canvas(W, W)
    const rng = mulberry32(100 + variant)
    const tones = ['#b8875a', '#c09363', '#ad7f52']
    g.fillStyle = tones[variant % tones.length]
    g.fillRect(0, 0, W, W)
    const img = g.getImageData(0, 0, W, W)
    for (let y = 0; y < W; y++) {
      const stripe = Math.sin(y * 0.9) * 3
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4
        const n = (rng() - 0.5) * 14 + stripe
        img.data[i] += n
        img.data[i + 1] += n * 0.85
        img.data[i + 2] += n * 0.6
      }
    }
    g.putImageData(img, 0, 0)
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(90,60,30,${0.05 + rng() * 0.08})`
      g.lineWidth = 1
      g.beginPath()
      const x = rng() * W
      g.moveTo(x, 0)
      g.lineTo(x + (rng() - 0.5) * 30, W)
      g.stroke()
    }
    // edge darkening
    const eg = g.createLinearGradient(0, 0, 0, W)
    eg.addColorStop(0, 'rgba(70,45,20,0.18)')
    eg.addColorStop(0.08, 'rgba(0,0,0,0)')
    eg.addColorStop(0.92, 'rgba(0,0,0,0)')
    eg.addColorStop(1, 'rgba(70,45,20,0.18)')
    g.fillStyle = eg
    g.fillRect(0, 0, W, W)
    return finish(c)
  })
}

/** Top face of a package: cardboard + clear tape strip running front-to-back. */
export function cardboardTopTexture(variant = 0) {
  return memo(`cardboard-top-${variant}`, () => {
    const base = cardboardTexture(variant).image as HTMLCanvasElement
    const W = base.width
    const [c, g] = canvas(W, W)
    g.drawImage(base, 0, 0)
    // flap seam
    g.fillStyle = 'rgba(60,40,20,0.35)'
    g.fillRect(W / 2 - 1, 0, 2, W)
    // tape
    g.fillStyle = 'rgba(214,170,110,0.55)'
    g.fillRect(W / 2 - 46, 0, 92, W)
    g.fillStyle = 'rgba(255,240,210,0.18)'
    g.fillRect(W / 2 - 40, 0, 10, W)
    return finish(c)
  })
}

/**
 * Shipping label with the package code. Rendered at high resolution in a
 * monospace face (IBM Plex Mono) so look-alike characters remain legible.
 */
export function labelTexture(code: string) {
  return memo(`label-${code}`, () => {
    const W = 1024
    const H = 560
    const [c, g] = canvas(W, H)
    const rng = mulberry32(hashString(code))
    g.fillStyle = '#f7f6f1'
    g.fillRect(0, 0, W, H)
    g.strokeStyle = '#1b1b1b'
    g.lineWidth = 6
    g.strokeRect(14, 14, W - 28, H - 28)
    g.fillStyle = '#1b1b1b'
    g.font = '600 34px "IBM Plex Mono", monospace'
    g.fillText('PKG', 40, 66)
    g.font = '500 28px "IBM Plex Mono", monospace'
    g.fillText(`WT ${(0.4 + rng() * 4).toFixed(2)} KG`, W - 270, 66)
    g.fillRect(14, 88, W - 28, 4)
    // the code
    g.font = '600 82px "IBM Plex Mono", monospace'
    const tw = g.measureText(code).width
    const scale = Math.min(1, (W - 80) / tw)
    g.save()
    g.translate((W - tw * scale) / 2, 210)
    g.scale(scale, 1)
    g.fillText(code, 0, 0)
    g.restore()
    g.fillRect(14, 250, W - 28, 4)
    // barcode
    let x = 60
    while (x < W - 60) {
      const w = 2 + Math.floor(rng() * 4) * 2
      if (rng() < 0.6) g.fillRect(x, 280, w, 170)
      x += w + 2 + Math.floor(rng() * 3) * 2
    }
    g.font = '500 26px "IBM Plex Mono", monospace'
    g.fillText(`${Math.floor(rng() * 9e7 + 1e7)}  ${Math.floor(rng() * 9e5 + 1e5)}`, 60, 500)
    g.fillText('ZONE ' + 'ABCDEF'[Math.floor(rng() * 6)] + (1 + Math.floor(rng() * 9)), W - 210, 500)
    return finish(c, { aniso: 16 })
  })
}

/** Chest plate of a robot: identical layout for every robot, only the letter changes. */
export function chestTexture(letter: string) {
  return memo(`chest-${letter}`, () => {
    const W = 512
    const H = 512
    const [c, g] = canvas(W, H)
    g.fillStyle = '#2a2e33'
    g.fillRect(0, 0, W, H)
    const grad = g.createLinearGradient(0, 0, 0, H)
    grad.addColorStop(0, 'rgba(255,255,255,0.06)')
    grad.addColorStop(1, 'rgba(0,0,0,0.2)')
    g.fillStyle = grad
    g.fillRect(0, 0, W, H)
    if (letter) {
      g.fillStyle = '#f4f6f8'
      g.font = '700 300px Inter, Arial, sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(letter, W / 2, H / 2 + 14)
    } else {
      g.strokeStyle = 'rgba(244,246,248,0.6)'
      g.lineWidth = 10
      g.beginPath()
      g.arc(W / 2, H / 2, 90, 0, Math.PI * 2)
      g.stroke()
    }
    return finish(c)
  })
}

/** Floor sign / dock plate. */
export function signTexture(text: string, sub: string, bg = '#f2b51d', fg = '#151515') {
  return memo(`sign-${text}-${sub}-${bg}`, () => {
    const W = 512
    const H = 256
    const [c, g] = canvas(W, H)
    g.fillStyle = bg
    g.fillRect(0, 0, W, H)
    g.fillStyle = fg
    g.textAlign = 'center'
    g.font = '700 96px Inter, Arial, sans-serif'
    g.fillText(text, W / 2, 120)
    g.font = '600 40px Inter, Arial, sans-serif'
    g.fillText(sub, W / 2, 200)
    return finish(c)
  })
}

/** Hazard stripes for floor tape. */
export function hazardTexture() {
  return memo('hazard', () => {
    const [c, g] = canvas(256, 64)
    g.fillStyle = '#f2b51d'
    g.fillRect(0, 0, 256, 64)
    g.fillStyle = '#1a1a1a'
    for (let x = -64; x < 320; x += 64) {
      g.beginPath()
      g.moveTo(x, 64)
      g.lineTo(x + 32, 64)
      g.lineTo(x + 64, 0)
      g.lineTo(x + 32, 0)
      g.fill()
    }
    return finish(c, { repeat: [8, 1] })
  })
}

/** Workstation monitor content. */
export function monitorTexture(lines: string[]) {
  const key = `monitor-${lines.join('|')}`
  return memo(key, () => {
    const W = 512
    const H = 320
    const [c, g] = canvas(W, H)
    g.fillStyle = '#0d1b24'
    g.fillRect(0, 0, W, H)
    g.fillStyle = '#123446'
    g.fillRect(0, 0, W, 54)
    g.fillStyle = '#9fe3ff'
    g.font = '600 30px "IBM Plex Mono", monospace'
    g.fillText('PACK STATION 04', 20, 38)
    g.font = '500 26px "IBM Plex Mono", monospace'
    lines.forEach((l, i) => {
      g.fillStyle = i === 0 ? '#e6f7ff' : '#7fb6cc'
      g.fillText(l, 20, 100 + i * 42)
    })
    return finish(c)
  })
}

/** Carton printing for rack stock (a few variants). */
export function stockBoxTexture(variant: number) {
  return memo(`stock-${variant}`, () => {
    const base = cardboardTexture(variant % 3).image as HTMLCanvasElement
    const [c, g] = canvas(512, 512)
    g.drawImage(base, 0, 0)
    g.fillStyle = 'rgba(40,30,20,0.55)'
    g.font = '700 54px Inter, Arial, sans-serif'
    const words = ['FRAGILE', 'THIS SIDE UP', 'LOT 2241', 'KEEP DRY', 'SKU 80-114']
    g.fillText(words[variant % words.length], 40, 120)
    g.fillStyle = '#f7f6f1'
    g.fillRect(300, 320, 170, 120)
    g.fillStyle = '#222'
    for (let x = 312; x < 460; x += 7) if ((x * 13 + variant) % 3) g.fillRect(x, 340, 3, 60)
    return finish(c)
  })
}
