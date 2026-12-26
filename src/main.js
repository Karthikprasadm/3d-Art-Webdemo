import Lenis from 'lenis'
import { createScene } from './scene.js'

let lenis = null

const $ = (s) => document.querySelector(s)
const root = document.documentElement

/* Age gate: asked once per visit */
const gate = $('#gate')
const wasIn = () => { try { return sessionStorage.getItem('of-age') === '1' } catch { return false } }
if (!wasIn()) {
  gate.showModal()
  root.style.overflow = 'hidden'
}
gate.addEventListener('cancel', (e) => e.preventDefault())
$('#gate-yes').addEventListener('click', () => {
  try { sessionStorage.setItem('of-age', '1') } catch { /* private mode: ask again next time */ }
  root.style.overflow = ''
  lenis?.start()
  gate.classList.add('leaving')
  gate.addEventListener('animationend', () => gate.close(), { once: true })
})
$('#gate-no').addEventListener('click', () => {
  $('#gate-title').innerHTML = 'The sea<br>can wait'
  $('#gate-text').textContent = 'Come back when you’re of legal drinking age. We’ll still be down here.'
  $('.gate-actions').hidden = true
  $('.gate-actions').style.display = 'none'
})

/* Wordmark fills the window edge to edge */
const h1 = $('h1')
function fit() {
  const pad = parseFloat(getComputedStyle(root).getPropertyValue('--pad')) || h1.offsetLeft
  h1.style.fontSize = '100px'
  if (!h1.offsetWidth) return
  h1.style.fontSize = `${(100 * (root.clientWidth - 2 * Math.max(pad, h1.offsetLeft))) / h1.offsetWidth}px`
}
addEventListener('resize', fit)

/* Reveals */
document.querySelectorAll('.idea-copy, .copy, .method ol, .serve-copy, .hero-copy, .foot').forEach((group) => {
  ;[...group.children].filter((el) => el.tagName !== 'H2').forEach((el, i) => {
    el.classList.add('rise')
    el.style.setProperty('--i', i)
  })
})
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target) }
}, { rootMargin: '0px 0px -12% 0px' })
document.querySelectorAll('.rise, main h2').forEach((el) => (el.closest('.hero') ? el.classList.add('in') : seen.observe(el)))

/* Text colour, depth gauge. Layout is read once per resize, not while scrolling. */
const FATHOMS = [['.hero', 0], ['#three', 3], ['#nine', 9], ['#thirty', 30]]
const gauge = $('.line'), rod = $('.line i'), tag = $('.line b'), depthText = $('#depth')
let lay = null, lastY = -1, turnY = 0
function measure() {
  const top = (el) => el.getBoundingClientRect().top + scrollY
  lay = {
    vh: innerHeight,
    max: Math.max(1, root.scrollHeight - innerHeight),
    line: gauge.clientHeight,
    footer: top($('footer')),
    sections: [...document.querySelectorAll('section')].map((el) => ({ top: top(el), dark: el.dataset.theme === 'dark' })),
    stops: FATHOMS.map(([q, f]) => [top($(q)) + $(q).offsetHeight / 2, f]),
  }
  lastY = -1
}
function onScroll() {
  const y = scrollY
  if (!lay || y === lastY) return
  lastY = y
  const mid = y + lay.vh / 2
  const now = lay.sections.findLast((x) => x.top <= mid) ?? lay.sections[0]
  const flags = document.body.classList
  flags.toggle('dark', now.dark)
  if (Math.abs(y - turnY) > 6) {
    flags.toggle('going-down', y > turnY && y > 80)
    turnY = y
  }
  flags.toggle('past-hero', y > lay.vh * 0.6)
  flags.toggle('at-floor', lay.footer < y + lay.vh)
  const p = Math.min(1, y / lay.max)
  rod.style.transform = `scaleY(${p})`
  tag.style.transform = `translateY(${p * lay.line}px) translateY(-100%)`
  // The gauge reads exactly 3, 9 and 30 as each bottle reaches the middle of the window.
  let f = y <= 0 ? 0 : 30
  if (y > 0) for (let i = 0; i < 3; i++) {
    const [a, fa] = lay.stops[i], [b, fb] = lay.stops[i + 1]
    if (b > mid) { f = fa + (fb - fa) * Math.min(1, Math.max(0, (mid - a) / (b - a))); break }
  }
  f = Math.round(f)
  const text = `${f} ${f === 1 ? 'fathom' : 'fathoms'}`
  if (depthText.textContent !== text) depthText.textContent = text
}

/* Serves */
const SERVES = [
  { name: 'Low Water', how: 'Build over ice in a tall glass. Finish with a strip of cucumber.', mix: [[50, 'Three Fathom', '#8fe0c4'], [20, 'lemon juice', '#f3e58a'], [100, 'cold soda', '#d9f1ec']] },
  { name: 'Red Flag', how: 'Pour over one large piece of ice. Finish with a slice of orange.', mix: [[50, 'Nine Fathom', '#ff5a3c'], [75, 'dry sparkling wine', '#f6dc9a'], [25, 'cold soda', '#d9f1ec']] },
  { name: 'Lights Out', how: 'Stir with ice until very cold. Strain into a small glass, no garnish.', mix: [[60, 'Thirty Fathom', '#6b2a12', 1], [20, 'sweet vermouth', '#b8452b'], [10, 'cold espresso', '#2a120a', 1]] },
]
let poured = false
function pour(i) {
  poured = true
  const { name, how, mix } = SERVES[i]
  $('#serve-name').textContent = name
  $('#serve-how').textContent = how
  $('#serve-list').replaceChildren(...mix.map(([ml, what]) => Object.assign(document.createElement('li'), { textContent: `${ml} ml ${what}` })))
  document.querySelectorAll('[data-serve]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.serve === i)))
  const box = $('#pour')
  while (box.children.length < 3) box.append(document.createElement('div'))
  mix.forEach(([ml, what, color, deep], k) => {
    const el = box.children[k]
    el.style.height = `${ml / 2}%` // a full glass is 200 ml
    el.style.background = color
    el.className = deep ? 'deep' : ''
    el.textContent = `${ml} ml`
  })
}
document.querySelectorAll('[data-serve]').forEach((b) => b.addEventListener('click', () => pour(+b.dataset.serve)))
new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { if (!poured) pour(0); o.disconnect() } }, { threshold: 0.4 }).observe($('.glass'))

/* Underwater sound, synthesised so there is no file to load */
let audio
$('#sound').addEventListener('click', async (e) => {
  try {
    if (!audio) {
      const ctx = new AudioContext()
      const out = ctx.createGain()
      out.gain.value = 0
      out.connect(ctx.destination)
      const buf = ctx.createBuffer(1, ctx.sampleRate * 6, ctx.sampleRate)
      const d = buf.getChannelData(0)
      for (let i = 0, last = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3 }
      const noise = Object.assign(ctx.createBufferSource(), { buffer: buf, loop: true })
      const low = Object.assign(ctx.createBiquadFilter(), { type: 'lowpass' })
      low.frequency.value = 340
      const swell = ctx.createOscillator(), amt = ctx.createGain()
      swell.frequency.value = 0.08
      amt.gain.value = 170
      swell.connect(amt).connect(low.frequency)
      noise.connect(low).connect(out)
      for (const f of [55, 82.6]) {
        const o = ctx.createOscillator(), g = ctx.createGain()
        o.frequency.value = f
        g.gain.value = 0.09
        o.connect(g).connect(out)
        o.start()
      }
      noise.start()
      swell.start()
      audio = { ctx, out, on: false }
    }
    await audio.ctx.resume()
    audio.on = !audio.on
    audio.out.gain.setTargetAtTime(audio.on ? 0.5 : 0, audio.ctx.currentTime, 0.4)
    e.target.setAttribute('aria-pressed', String(audio.on))
    e.target.textContent = audio.on ? 'Sound on' : 'Sound off'
  } catch (err) {
    console.warn('Audio unavailable', err)
    e.target.disabled = true
    e.target.setAttribute('aria-pressed', 'false')
    e.target.textContent = 'Sound unavailable'
  }
})

/* Label textures and measurements both need the fonts first */
await Promise.all(['900 100px "Anybody Variable"', '600 60px "Schibsted Grotesk Variable"'].map((f) => document.fonts.load(f))).catch(() => {})
fit()
measure()
new ResizeObserver(measure).observe(document.body)
addEventListener('resize', measure)

// Wheel and link scrolling glide; touch keeps the phone's own momentum.
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
if (!still) {
  lenis = new Lenis({ lerp: 0.1, anchors: true })
  if (gate.open) lenis.stop()
}

let draw = null
try {
  draw = createScene({ water: $('#water'), stage: $('#stage'), still })
} catch (err) {
  // No WebGL: the page still reads, on flat water.
  console.warn('3D scene unavailable', err)
  root.style.background = '#0b4a57'
  root.style.setProperty('--ink', '#eef6ee')
}

// One loop: scroll first, then page, then 3D, so all three agree on every frame.
requestAnimationFrame(function loop(now) {
  lenis?.raf(now)
  onScroll()
  draw?.(now)
  requestAnimationFrame(loop)
})
