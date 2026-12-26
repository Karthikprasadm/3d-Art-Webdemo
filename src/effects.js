import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Shared by every material, so one write per frame updates them all.
export const shared = { uTime: { value: 0 }, uSun: { value: 1 } }

export const rand = (i, n) => { const s = Math.sin(i * 127.1 + n * 311.7) * 43758.5; return s - Math.floor(s) }

/* Ripples of sunlight sliding over a surface, fading out with depth. */
export function addCaustics(mat, strength = 1) {
  const before = mat.onBeforeCompile
  mat.onBeforeCompile = (s, r) => {
    Object.assign(s.uniforms, shared)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSea;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSea = (modelMatrix * vec4(position, 1.)).xyz;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSea; uniform float uTime, uSun;
        float ripple(vec2 p){ float t = uTime * .55;
          for(int i = 0; i < 3; i++){ float k = float(i) + 1.; p += vec2(sin(p.y * 1.6 + t), cos(p.x * 1.4 - t * .8)) * .6 / k; }
          return pow(1. - abs(sin(p.x * 1.5) * cos(p.y * 1.4)), 6.); }`)
      .replace('#include <opaque_fragment>', `outgoingLight += vec3(.8, 1., .9) * ripple(vSea.xy * 1.1 + vSea.z * .9) * uSun * ${strength.toFixed(2)};
        #include <opaque_fragment>`)
    before?.call(mat, s, r)
  }
  const key = `caustic-${strength}-${mat.userData.kind ?? 'plain'}`
  mat.customProgramCacheKey = () => key
  return mat
}

/* Liquid whose surface stays level with the world and rocks when the bottle moves. */
export function liquidMaterial(color, opacity, fill) {
  const uniforms = { uFill: { value: fill }, uSlosh: { value: new THREE.Vector2() }, uTop: { value: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.3) } }
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, transparent: true, opacity, emissive: color, emissiveIntensity: 0.28, side: THREE.DoubleSide })
  m.userData = { kind: 'liquid', uniforms }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRel; uniform float uFill;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRel = (modelMatrix * vec4(position, 1.)).xyz - (modelMatrix * vec4(0., uFill, 0., 1.)).xyz;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRel; uniform vec2 uSlosh; uniform vec3 uTop;')
      .replace('#include <clipping_planes_fragment>', `
        float level = dot(uSlosh, vRel.xz) - vRel.z * .16 + sin(vRel.x * 5. + uTime * 2.4) * .014 * (1. + length(uSlosh) * 5.);
        if (vRel.y > level) discard;
        #include <clipping_planes_fragment>`)
      // Seen through the cut, the far inner wall reads as the liquid's top surface.
      .replace('#include <opaque_fragment>', `if (!gl_FrontFacing) outgoingLight = uTop;
        else outgoingLight += uTop * smoothstep(-.05, 0., vRel.y - level) * .45;
        #include <opaque_fragment>`)
  }
  return addCaustics(m, 0.22)
}

/* Bubbles that stream off a bottle. All motion happens on the graphics card. */
export function makeBubbles(count) {
  const geo = new THREE.InstancedBufferGeometry().copy(new THREE.IcosahedronGeometry(1, 3))
  geo.instanceCount = count
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(count * 4).map(() => Math.random()), 4))
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...shared, uRush: { value: 0 } },
    vertexShader: `attribute vec4 seed; uniform float uTime, uRush; varying vec3 vN, vV; varying float vA;
      void main(){
        float life = fract(seed.y + uTime * (.05 + seed.z * .07));
        float a = seed.x * 6.283 + life * 3.;
        float r = .32 + seed.w * .5 + life * .25;
        vec3 at = vec3(sin(a) * r, mix(-1.1, 2.2, life), cos(a) * r);
        at.x += sin(uTime * 2. + seed.w * 30.) * .04;
        float size = (.012 + seed.z * seed.z * .05) * (.5 + life) * (1. + uRush * .8);
        vec3 p = position * size; p.y *= 1. - .18 * sin(uTime * 6. + seed.x * 20.);
        vec4 mv = modelViewMatrix * vec4(at + p, 1.);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        vA = smoothstep(0., .12, life) * (1. - smoothstep(.75, 1., life));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vN, vV; varying float vA;
      void main(){
        float rim = pow(1. - max(dot(vN, vV), 0.), 2.2);
        float glint = smoothstep(.93, .98, dot(vN, normalize(vec3(-.45, .6, .65))));
        gl_FragColor = vec4(vec3(.9, 1., .97), (rim * .75 + glint * .95 + .04) * vA);
      }`,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  return mesh
}

/* Solid fish that bend as they swim. */
export function makeShoal(count) {
  const body = new THREE.SphereGeometry(0.5, 18, 12)
  body.scale(1, 0.34, 0.2)
  const fin = (pts) => {
    const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))))
    return g
  }
  const geo = mergeGeometries([
    body,
    fin([[-0.42, 0], [-0.74, 0.2], [-0.66, 0], [-0.74, -0.2]]),
    fin([[0.12, 0.14], [-0.16, 0.27], [-0.18, 0.12]]),
  ])
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.35, side: THREE.DoubleSide })
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = shared.uTime
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.z += sin(position.x * 4.5 + uTime * 8. + float(gl_InstanceID) * 1.7) * .11 * (.5 - position.x);`)
  }
  const mesh = new THREE.InstancedMesh(geo, mat, count)
  mesh.frustumCulled = false
  const tones = [0x9fd8d0, 0x5fa7a8, 0xd9efe6, 0xff5a3c]
  for (let i = 0; i < count; i++) mesh.setColorAt(i, new THREE.Color(tones[i % 23 === 0 ? 3 : i % 3]))
  const o = new THREE.Object3D(), p = new THREE.Vector3(), q = new THREE.Vector3()
  const at = (i, t, w, h, v) => {
    const a = t * 0.3 + (i / count) * Math.PI * 2
    const spread = Math.sin(i * 12.9) * 0.24
    return v.set(
      Math.cos(a) * w * (0.4 + spread * 0.32),
      Math.sin(a * 2 + 0.6) * h * 0.24 + Math.sin(i * 7.3) * h * 0.17 + Math.sin(t + i) * 0.05,
      Math.sin(a) * 3 + spread * 4,
    )
  }
  return {
    mesh,
    update(t, w, h) {
      for (let i = 0; i < count; i++) {
        at(i, t, w, h, p)
        at(i, t + 0.05, w, h, q).sub(p)
        o.position.copy(p)
        o.rotation.set(0, Math.atan2(-q.z, q.x), Math.atan2(q.y, Math.hypot(q.x, q.z)) * 0.8, 'YZX')
        o.scale.setScalar(0.32 + (Math.sin(i * 3.7) + 1) * 0.15)
        o.updateMatrix()
        mesh.setMatrixAt(i, o.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}

/* A jellyfish: pulsing bell, inner glow and trailing ribbons. */
export function makeJelly(tint, phase) {
  const group = new THREE.Group()
  const uniforms = { ...shared, uTint: { value: new THREE.Color(tint) }, uPhase: { value: phase } }
  const beat = 'uniform float uTime, uPhase; float beat(float d){ return sin(uTime * 1.7 + uPhase - d); }'
  const bellGeo = new THREE.SphereGeometry(1, 56, 28, 0, Math.PI * 2, 0, Math.PI * 0.56)
  const bell = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `${beat} varying vec3 vN, vV; varying vec2 vUv2;
      void main(){ vec3 p = position; float low = 1. - clamp(p.y, 0., 1.);
        float squeeze = 1. - beat(low * 1.2) * .16 * low;
        p.xz *= squeeze; p.y *= .82 + beat(0.) * .06;
        p.y += sin(atan(p.x, p.z) * 12.) * .035 * smoothstep(.75, 1.15, low);
        vUv2 = vec2(atan(position.x, position.z), low);
        vec4 mv = modelViewMatrix * vec4(p, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uTint; varying vec3 vN, vV; varying vec2 vUv2;
      void main(){ float rim = pow(1. - abs(dot(vN, vV)), 1.7);
        float ribs = pow(abs(cos(vUv2.x * 8.)), 14.) * smoothstep(.1, .9, vUv2.y);
        float heart = smoothstep(.55, .0, vUv2.y) * .22;
        gl_FragColor = vec4(mix(uTint, vec3(1.), rim * .5), rim * .62 + ribs * .2 + heart + .05); }`,
  })
  group.add(new THREE.Mesh(bellGeo, bell))

  const ribbon = new THREE.PlaneGeometry(1, 1, 1, 40)
  ribbon.translate(0, -0.5, 0)
  const n = 14
  const geo = new THREE.InstancedBufferGeometry().copy(ribbon)
  geo.instanceCount = n
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(n * 4).map((_, i) => rand(i + phase * 9, 1)), 4))
  const arms = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `${beat} attribute vec4 seed; varying float vL; varying float vX;
      void main(){ float l = -position.y; vL = l; vX = position.x;
        bool inner = seed.w > .7; float len = inner ? 1.7 : 2.4 + seed.y * 1.8;
        float a = seed.x * 6.283; float r = inner ? .2 : .78 - .1 * beat(1.2);
        float w = inner ? .2 : .035;
        vec3 p = vec3(sin(a) * r, -l * len, cos(a) * r);
        p.x += position.x * w * (1. - l * .7) * (1. + (inner ? sin(l * 30. + uTime * 2.) * .35 : 0.));
        p.x += sin(l * 5. - uTime * 1.5 + seed.z * 6.) * .24 * l;
        p.z += cos(l * 4. - uTime * 1.2 + seed.x * 6.) * .24 * l;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform vec3 uTint; varying float vL, vX;
      void main(){ gl_FragColor = vec4(mix(uTint, vec3(1.), .25), (1. - vL) * .5 * (1. - abs(vX) * 1.2)); }`,
  }))
  arms.frustumCulled = false
  group.add(arms)
  group.children.forEach((c) => { c.renderOrder = -1 })
  return group
}

/* Kelp rooted in the sea floor. */
export function makeKelp(count) {
  const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1, 4, 40).translate(0, 0.5, 0))
  geo.instanceCount = count
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(count * 4).map((_, i) => rand(i, 2)), 4))
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...shared, uWide: { value: 16 }, uPush: { value: 0 } },
    vertexShader: `attribute vec4 seed; uniform float uTime, uWide, uPush; varying float vH, vS, vX;
      void main(){ float h = position.y; vH = h; vX = position.x; vS = seed.w;
        float tall = 2.4 + seed.y * 4.2;
        float w = (.2 + seed.z * .22) * sin(min(h * 1.06 + .06, 1.) * 3.1416) * (1. + .25 * sin(h * 38. + seed.x * 9.));
        float tw = h * 4. + seed.x * 6. + sin(uTime * .5) * .4;
        vec3 p = vec3((float(gl_InstanceID) + seed.x) / ${count.toFixed(1)} * uWide - uWide * .5, h * tall, -1.2 - seed.z * 4.);
        p.x += cos(tw) * position.x * w; p.z += sin(tw) * position.x * w;
        float sway = h * h;
        p.x += (sin(uTime * .7 + h * 3. + seed.w * 6.) * .5 + uPush * 1.4) * sway;
        p.z += cos(uTime * .5 + h * 2. + seed.y * 6.) * .4 * sway;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `varying float vH, vS, vX;
      void main(){ vec3 c = mix(vec3(.012, .1, .12), vec3(.05, .33, .3), vH * (.5 + vS * .5));
        c *= 1. - smoothstep(.06, .0, abs(vX)) * .35;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  return mesh
}
