import * as THREE from 'three'
import { addCaustics, liquidMaterial } from './effects.js'

// Silhouettes are [radius, height] pairs. Every bottle is 2 units tall and centred on 0.
const SPECS = [
  { // Plummet: the lead weight on a sounding line
    profile: [[0.27, -1], [0.33, -0.96], [0.4, -0.72], [0.4, -0.5], [0.34, -0.12], [0.24, 0.24], [0.15, 0.48], [0.115, 0.62], [0.115, 0.76]],
    fill: 0.3, label: [-0.68, -0.08], glass: 0xa8efd8, liquid: 0x4fd0a4, liquidOpacity: 0.6,
    paper: '#eef6ee', ink: '#04202c', number: '3', name: 'Shoreline gin', barnacles: 0,
  },
  { // Float: a round marker buoy
    profile: [[0.28, -0.8], [0.4, -0.75], [0.56, -0.48], [0.6, -0.2], [0.55, 0.08], [0.4, 0.3], [0.2, 0.42], [0.14, 0.52], [0.14, 0.72]],
    fill: 0.22, label: [-0.46, 0.06], glass: 0xffc0a8, liquid: 0xf0351c, liquidOpacity: 0.94,
    paper: '#ffd9c9', ink: '#7a1206', number: '9', name: 'Bitter red', barnacles: 10,
  },
  { // Bell: ribbed like a diving helmet's air hose
    profile: [[0.44, -0.94], [0.48, -0.9], [0.47, -0.5], [0.45, 0], [0.43, 0.2], [0.33, 0.37], [0.18, 0.47], [0.15, 0.56], [0.15, 0.74]],
    fill: 0.2, label: [-0.55, 0.02], glass: 0xd99a5b, liquid: 0x3a1206, liquidOpacity: 0.96, ribs: true,
    paper: '#ff5a3c', ink: '#04202c', number: '30', name: 'Black rum', barnacles: 46,
  },
]

function smooth(points, ribs) {
  const curve = new THREE.CatmullRomCurve3(points.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'centripetal')
  return curve.getPoints(150).map(({ x, y }) => {
    const inRibs = ribs && ((y > -0.88 && y < -0.6) || (y > 0.06 && y < 0.24))
    return new THREE.Vector2(x + (inRibs ? Math.sin(y * 75) * 0.012 : 0), y)
  })
}

const radiusAt = (pts, y) => pts.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a)).x

// Glass that is clear face-on and dense at the edges, so page type shows through it.
function glassMaterial(color) {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color).multiplyScalar(0.45), roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.6, transparent: true, depthWrite: false,
  })
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      float rim = 1.0 - abs(dot(normalize(vViewPosition), normal));
      float shine = smoothstep(0.55, 1.6, max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)));
      diffuseColor.a = clamp(mix(0.05, 0.82, pow(rim, 2.4)) + shine * 0.75, 0.0, 1.0);
      #include <opaque_fragment>`)
  }
  m.userData.kind = 'glass'
  return addCaustics(m, 0.5)
}

function labelTexture({ paper, ink, number, name }) {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 768
  const g = c.getContext('2d')
  g.fillStyle = paper
  g.fillRect(0, 0, 1024, 768)
  g.fillStyle = ink
  g.textAlign = 'center'
  g.font = '900 500px "Anybody Variable"'
  g.fillText(number, 512, 450)
  g.font = '800 104px "Anybody Variable"'
  g.fillText('MARROWTIDE', 512, 590, 900)
  g.font = '600 66px "Schibsted Grotesk Variable"'
  g.fillText(name, 512, 690)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function makeBottle(spec) {
  const group = new THREE.Group()
  const pts = smooth(spec.profile, spec.ribs)
  const shell = [new THREE.Vector2(0, pts[0].y), ...pts]
  const add = (geo, mat, order = 0) => {
    const mesh = new THREE.Mesh(geo, mat)
    mesh.renderOrder = order
    group.add(mesh)
    return mesh
  }

  const liquid = liquidMaterial(spec.liquid, spec.liquidOpacity, spec.fill)
  group.userData.slosh = liquid.userData.uniforms.uSlosh.value
  const wet = pts.filter((p) => p.y < spec.fill + 0.2).map((p) => new THREE.Vector2(p.x * 0.92, p.y + 0.03))
  add(
    new THREE.LatheGeometry([new THREE.Vector2(0, wet[0].y), ...wet, new THREE.Vector2(0, wet.at(-1).y)], 72),
    liquid, 1,
  )

  const [lo, hi] = spec.label
  const band = pts.filter((p) => p.y >= lo && p.y <= hi).map((p) => new THREE.Vector2(p.x + 0.008, p.y))
  const arc = 2
  add(
    new THREE.LatheGeometry(band, 48, -arc / 2, arc),
    addCaustics(new THREE.MeshStandardMaterial({ map: labelTexture(spec), roughness: 0.75, side: THREE.DoubleSide }), 0.16), 2,
  )

  add(new THREE.LatheGeometry(shell, 96), glassMaterial(spec.glass), 3)

  // Wax seal, with an uneven lower edge
  const top = pts.at(-1)
  const wax = new THREE.LatheGeometry([
    [radiusAt(pts, top.y - 0.17) + 0.016, top.y - 0.15], [radiusAt(pts, top.y - 0.08) + 0.026, top.y - 0.08], [top.x + 0.026, top.y + 0.02], [top.x + 0.04, top.y + 0.06],
    [top.x + 0.04, top.y + 0.2], [top.x + 0.01, top.y + 0.235], [0, top.y + 0.24],
  ].map(([r, y]) => new THREE.Vector2(r, y)), 64)
  const pos = wax.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    if (y > top.y - 0.12) continue
    const a = Math.atan2(pos.getZ(i), pos.getX(i))
    pos.setY(i, y + 0.012 * (Math.sin(a * 3) + Math.sin(a * 5 + 1)))
  }
  wax.computeVertexNormals()
  add(wax, addCaustics(new THREE.MeshPhysicalMaterial({ color: 0xff5a3c, roughness: 0.38, clearcoat: 0.5, side: THREE.DoubleSide }), 0.2), 4)

  // Rope whipping round the neck
  const rope = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.95 })
  for (let i = 0; i < 5; i++) {
    const y = top.y - 0.19 - i * 0.026
    const ring = add(new THREE.TorusGeometry(radiusAt(pts, y) + 0.01, 0.0145, 10, 48), rope, 4)
    ring.position.y = y
    ring.rotation.x = Math.PI / 2 + (i % 2 ? 0.03 : -0.03)
  }

  if (spec.barnacles) {
    const shellGeo = new THREE.CylinderGeometry(0.45, 1, 0.9, 9, 1, true)
    const mesh = new THREE.InstancedMesh(shellGeo, new THREE.MeshStandardMaterial({ color: 0xe6e2d2, roughness: 1, side: THREE.DoubleSide, flatShading: true }), spec.barnacles)
    const o = new THREE.Object3D()
    const up = new THREE.Vector3(0, 1, 0)
    for (let i = 0; i < spec.barnacles; i++) {
      // Deterministic scatter, thickest at the base and kept off the label
      const h = (n) => { const s = Math.sin(i * 127.1 + n * 311.7) * 43758.5; return s - Math.floor(s) }
      const y = pts[0].y + 0.05 + h(1) ** 2 * 0.8
      const a = y > lo - 0.05 ? 1.3 + h(2) * (Math.PI * 2 - 2.6) : h(2) * Math.PI * 2
      const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a))
      o.position.copy(dir).multiplyScalar(radiusAt(pts, y) + 0.008).setY(y)
      o.quaternion.setFromUnitVectors(up, dir)
      o.scale.setScalar(0.016 + h(3) * 0.034)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    }
    mesh.renderOrder = 4
    group.add(mesh)
  }
  return group
}

export const makeBottles = () => SPECS.map(makeBottle)
