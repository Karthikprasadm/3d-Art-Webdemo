import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { makeBottles } from './bottles.js'
import { makeBubbles, makeJelly, makeKelp, makeShoal, shared } from './effects.js'

const clamp = THREE.MathUtils.clamp
const VIEW = 10 // world units from top to bottom of the window

/* Background: one shader that goes from sunlit shallows to the dark. */
function makeWater(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  const uniforms = { uTime: { value: 0 }, uDepth: { value: 0 }, uAspect: { value: 1 }, uScroll: { value: 0 } }
  const scene = new THREE.Scene()
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, depthTest: false,
    vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `
      varying vec2 v; uniform float uTime, uDepth, uAspect, uScroll;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
      float caustic(vec2 p){
        float t = uTime * .35; vec2 q = p;
        for(int i = 0; i < 4; i++){ float k = float(i) + 1.;
          q += vec2(sin(q.y * 1.7 + t * k * .5), cos(q.x * 1.5 - t * .6)) * .55 / k; }
        return pow(1. - abs(sin(q.x * 2.2) * cos(q.y * 2.)), 7.);
      }
      vec3 ramp(float d){
        vec3 c = mix(vec3(.72,.91,.85), vec3(.36,.75,.71), smoothstep(0., .16, d));
        c = mix(c, vec3(.03,.36,.41), smoothstep(.16, .3, d));
        c = mix(c, vec3(.016,.18,.25), smoothstep(.3, .52, d));
        return mix(c, vec3(.01,.07,.11), smoothstep(.52, .85, d));
      }
      void main(){
        vec2 p = vec2((v.x - .5) * uAspect, v.y);
        vec3 col = ramp(clamp(uDepth + (1. - v.y) * .09 - .03, 0., 1.));
        float light = 1. - smoothstep(0., .62, uDepth);
        vec2 src = p - vec2(.25, 1.55);
        float a = atan(src.x, -src.y);
        float rays = noise(vec2(a * 9. + uTime * .06, uTime * .12)) * .6 + noise(vec2(a * 23. - uTime * .09, 3.)) * .4;
        col += vec3(.75, 1., .9) * smoothstep(.45, .95, rays) * smoothstep(-.1, 1.1, v.y) * light * .24;
        float net = caustic(vec2(p.x * 2.6, p.y * 3.4 - uScroll * 1.1));
        col += vec3(.9, 1., .92) * net * (1. - smoothstep(0., .26, uDepth)) * .24;
        col += (hash(gl_FragCoord.xy + fract(uTime)) - .5) * .018;
        gl_FragColor = vec4(col, 1.);
      }`,
  })))
  const camera = new THREE.Camera()
  return {
    resize(w, h) { renderer.setPixelRatio(Math.min(devicePixelRatio, 1) * 0.5); renderer.setSize(w, h, false); uniforms.uAspect.value = w / h },
    render(t, depth, scroll) {
      uniforms.uTime.value = t; uniforms.uDepth.value = depth; uniforms.uScroll.value = scroll
      renderer.render(scene, camera)
    },
  }
}

/* Drifting specks and rising bubbles. */
function makeSpecks(count) {
  const seed = new Float32Array(count * 4).map(() => Math.random())
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4))
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uScroll: { value: 0 }, uWidth: { value: 16 }, uPx: { value: 1 } },
    vertexShader: `
      attribute vec4 seed; uniform float uTime, uScroll, uWidth, uPx; varying float vRing;
      void main(){
        vRing = step(.97, seed.w);
        float speed = mix(.012, .09, vRing) * (.5 + seed.z);
        float y = fract(seed.y + uTime * speed + uScroll * (.25 + seed.z * .5));
        float x = (seed.x - .5) * uWidth + sin(uTime * .5 + seed.w * 40.) * .15;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(x, (y - .5) * 11., (seed.z - .5) * 3., 1.);
        gl_PointSize = mix(2. + seed.z * 3., 6. + seed.x * 14., vRing) * uPx;
      }`,
    fragmentShader: `
      varying float vRing;
      void main(){
        float r = length(gl_PointCoord - .5) * 2.;
        float dot_ = 1. - smoothstep(.4, 1., r);
        float ring = smoothstep(.6, .85, r) * (1. - smoothstep(.88, 1., r)) + (1. - smoothstep(.0, .2, length(gl_PointCoord - vec2(.34, .32)) * 2.));
        gl_FragColor = vec4(vec3(.93, 1., .96), mix(dot_ * .4, ring * .7, vRing));
      }`,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.renderOrder = 10
  return points
}

/* Everything in front of the water: bottles, fish, jellyfish, kelp. */
export function createScene({ water: waterCanvas, stage, still = false }) {
  const small = innerWidth < 800
  const water = makeWater(waterCanvas)
  const renderer = new THREE.WebGLRenderer({ canvas: stage, alpha: true, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.NeutralToneMapping

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = new RoomEnvironment()
  scene.environment = pmrem.fromScene(env, 0.03).texture
  env.dispose()
  pmrem.dispose()
  scene.environmentIntensity = 0.55
  const camera = new THREE.PerspectiveCamera(18, 1, 1, 80)
  const camZ = VIEW / 2 / Math.tan(THREE.MathUtils.degToRad(9))

  const key = new THREE.DirectionalLight(0xf2fff6, 1.7)
  key.position.set(3, 7, 6)
  const rim = new THREE.DirectionalLight(0x6fe0d8, 1.8)
  rim.position.set(-6, 1, -3)
  scene.add(key, rim)

  const bottles = makeBottles().map((body, i) => {
    const holder = new THREE.Group()
    const trail = makeBubbles(small ? 16 : 30)
    holder.add(body)
    scene.add(holder, trail)
    return { holder, body, trail, slosh: body.userData.slosh, sv: new THREE.Vector2(), lastX: 0, lastR: 0, wasVisible: false, spin: 0, vel: 0, phase: i * 2.1, slots: [] }
  })
  const specks = makeSpecks(small ? 110 : 240)
  const shoal = makeShoal(small ? 44 : 90)
  const kelp = makeKelp(small ? 16 : 34)
  const jellies = [...document.querySelectorAll('.jelly')].map((el, i) => {
    const mesh = makeJelly(el.dataset.tint, i * 1.9)
    scene.add(mesh)
    return { el, mesh, phase: i * 1.9 }
  })
  scene.add(specks, shoal.mesh, kelp)

  let vw = 1, vh = 1, max = 1, shoalBox, floorY = 0, ratio = Math.min(devicePixelRatio, 1.5)
  // Positions are measured only when the layout changes, never per frame.
  function measure() {
    vw = document.documentElement.clientWidth
    vh = innerHeight
    max = Math.max(1, document.documentElement.scrollHeight - vh)
    const box = (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + scrollY + r.height / 2, w: r.width, h: r.height, chain: !!el.dataset.chain }
    }
    bottles.forEach((b, i) => { b.slots = [...document.querySelectorAll(`.slot[data-bottle="${i}"]`)].map(box).filter((k) => k.h > 0) })
    shoalBox = box(document.getElementById('shoal'))
    for (const j of jellies) j.box = box(j.el)
    floorY = document.querySelector('footer').getBoundingClientRect().top + scrollY + 110
    resize()
  }
  function resize() {
    renderer.setPixelRatio(ratio)
    renderer.setSize(vw, vh, false)
    camera.aspect = vw / vh
    camera.updateProjectionMatrix()
    water.resize(vw, vh)
    const wide = VIEW * camera.aspect
    specks.material.uniforms.uWidth.value = wide * 1.1
    specks.material.uniforms.uPx.value = ratio
    kelp.material.uniforms.uWide.value = wide * 1.3
  }

  // Where a bottle sits on screen at scroll position s.
  function place(b, s) {
    const mid = s + vh / 2
    const chain = vw > 800 ? b.slots.filter((k) => k.chain) : [] // on phones it would drift over the text
    const last = chain.at(-1)
    if (chain.length > 1 && mid <= last.y) {
      let j = 0
      while (j < chain.length - 2 && mid > chain[j + 1].y) j++
      const a = chain[j], c = chain[j + 1]
      let u = clamp((mid - a.y) / (c.y - a.y), 0, 1)
      u = u * u * u * (u * (u * 6 - 15) + 10)
      const mix = (k) => a[k] + (c[k] - a[k]) * u
      // One full turn while it travels from one section to the next.
      return { x: mix('x'), y: vh / 2 + Math.max(0, a.y - mid), h: mix('h'), w: mix('w'), turn: u * Math.PI * 2, roll: Math.sin(u * Math.PI) * -0.3 }
    }
    const k = b.slots.reduce((p, c) => (Math.abs(c.y - mid) < Math.abs(p.y - mid) ? c : p))
    const off = clamp((k.y - mid) / vh, -1.2, 1.2)
    const far = Math.sign(off) * Math.max(0, Math.abs(off) - 0.08) // faces you square-on near the middle
    return { x: k.x, y: k.y - s, h: k.h, w: k.w, turn: far * 2.6, roll: far * 0.3 }
  }

  const aim = new THREE.Vector2(), look = new THREE.Vector2()
  let dragX = null
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') aim.set(e.clientX / vw - 0.5, e.clientY / vh - 0.5)
    if (dragX === null) return
    for (const b of bottles) b.vel += (e.clientX - dragX) * 0.09
    dragX = e.clientX
  }, { passive: true })
  addEventListener('pointerdown', (e) => { if (!e.target.closest('a,button,dialog')) dragX = e.clientX })
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { dragX = null })

  // If frames run slow, try fewer pixels. Keep that only if it actually helped.
  const pace = { n: 0, sum: 0, was: 0, done: false }
  function tune(ms) {
    if (pace.done || ms > 100) return
    pace.sum += ms
    if (++pace.n < 90) return
    const avg = pace.sum / pace.n
    pace.n = pace.sum = 0
    if (pace.was && avg > pace.was * 0.92) { ratio /= 0.75; pace.done = true; resize(); return }
    if (avg < 19 || ratio < 0.8) { pace.done = true; return }
    pace.was = avg
    ratio *= 0.75
    resize()
  }

  let s = scrollY, prev = performance.now(), lean = 0
  function frame(now) {
    const ms = now - prev
    const dt = clamp(ms / 1000, 0.001, 0.05)
    prev = now
    tune(ms)
    const t = still ? 0 : now / 1000
    const damp = THREE.MathUtils.damp
    const before = s
    s = still ? scrollY : damp(s, scrollY, 16, dt)
    lean = damp(lean, still ? 0 : clamp((s - before) / vh / dt * 0.16, -0.4, 0.4), 5, dt)
    look.set(damp(look.x, still ? 0 : aim.x, 4, dt), damp(look.y, still ? 0 : aim.y, 4, dt))
    const depth = clamp(s / max, 0, 1)
    const unit = VIEW / vh
    const onScreen = (y, h) => y > -h && y < vh + h
    const toX = (x) => (x - vw / 2) * unit
    const toY = (y) => (vh / 2 - y) * unit

    shared.uTime.value = t
    shared.uSun.value = 1 - THREE.MathUtils.smoothstep(depth, 0.05, 0.6)
    key.intensity = 1.7 - depth * 0.5
    // A small camera move gives near and far things different speeds.
    camera.position.set(look.x * 2.2, -look.y * 1.3, camZ)
    camera.lookAt(0, 0, 0)

    water.render(t, depth, s / vh)
    for (const b of bottles) {
      const p = place(b, s)
      const visible = onScreen(p.y, p.h)
      b.vel *= Math.exp(-3.2 * dt)
      b.spin = damp(b.spin + b.vel * dt, Math.round(b.spin / (Math.PI * 2)) * Math.PI * 2, Math.abs(b.vel) > 0.6 ? 0 : 1.4, dt)
      b.holder.visible = b.trail.visible = visible
      if (!visible) { b.wasVisible = false; continue }
      const scale = Math.min(p.h / 2, p.w / 1.05) * unit
      const x = toX(p.x), y = toY(p.y) + Math.sin(t * 0.9 + b.phase) * 0.07
      const roll = p.roll + Math.sin(t * 0.6 + b.phase) * 0.045 - lean * 0.45
      b.holder.position.set(x, y, 0)
      b.holder.scale.setScalar(scale)
      b.holder.rotation.set(lean * 0.9 + look.y * 0.22, 0, roll - look.x * 0.06)
      b.body.rotation.y = b.spin + p.turn + Math.sin(t * 0.35 + b.phase) * 0.22 + look.x * 0.7

      // The liquid is a damped spring pushed by the bottle's own movement.
      if (!b.wasVisible) { b.lastX = x; b.lastR = roll; b.wasVisible = true }
      const push = clamp((x - b.lastX) / dt * 0.03 + (roll - b.lastR) / dt * 0.12, -0.6, 0.6)
      b.lastX = x; b.lastR = roll
      b.sv.x += ((push - b.slosh.x) * 70 - b.sv.x * 3.2) * dt
      b.sv.y += ((lean * 0.5 - b.slosh.y) * 70 - b.sv.y * 3.2) * dt
      b.slosh.addScaledVector(b.sv, dt).clampScalar(-0.3, 0.3)

      b.trail.position.set(x, y, 0)
      b.trail.scale.setScalar(scale)
      b.trail.material.uniforms.uRush.value = Math.abs(lean) * 3
    }

    const fy = shoalBox.y - s
    shoal.mesh.visible = onScreen(fy, shoalBox.h)
    if (shoal.mesh.visible) {
      shoal.mesh.position.y = toY(fy)
      shoal.update(t, vw * unit, shoalBox.h * unit)
    }
    for (const j of jellies) {
      const y = j.box.y - s
      j.mesh.visible = onScreen(y, j.box.h * 1.6)
      if (!j.mesh.visible) continue
      const beat = Math.sin(t * 1.7 + j.phase)
      j.mesh.position.set(toX(j.box.x) + Math.sin(t * 0.3 + j.phase) * 0.35, toY(y - j.box.h * 0.22) + beat * 0.08 + Math.sin(t * 0.4) * 0.15, -2)
      j.mesh.rotation.set(0.28 + lean * 0.8, t * 0.12, Math.sin(t * 0.35 + j.phase) * 0.2 + look.x * 0.3)
      j.mesh.scale.setScalar(j.box.h * unit * 0.24)
    }
    const ky = floorY - s
    kelp.visible = ky < vh * 1.8
    kelp.position.y = toY(ky)
    kelp.material.uniforms.uPush.value = look.x * 0.5 + lean

    specks.material.uniforms.uTime.value = t
    specks.material.uniforms.uScroll.value = s / vh
    renderer.render(scene, camera)
  }

  measure()
  const watch = new ResizeObserver(measure)
  watch.observe(document.body)
  watch.observe(document.documentElement)
  addEventListener('resize', measure)
  // Draw everything once now, so no shader has to compile in the middle of a scroll.
  camera.position.z = camZ
  renderer.render(scene, camera)
  return frame
}
