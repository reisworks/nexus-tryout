// Cérebro neural 3D — Three.js puro (sem React Three Fiber) para máximo desempenho.
// Cada região = um agente. Atividade real → brilho/tamanho dos neurônios, ondas e impulsos nas conexões.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { AGENTS, AGENT_INDEX, type AgentMeta } from '../lib/agents';
import type { Quality } from '../lib/store';

const Q = {
  low: { points: 7000, links: 1600, dust: 300, pr: 1, bloom: false },
  medium: { points: 14000, links: 3200, dust: 700, pr: 1.25, bloom: true },
  high: { points: 24000, links: 5600, dust: 1200, pr: 1.6, bloom: true },
  ultra: { points: 42000, links: 9500, dust: 2200, pr: 2, bloom: true },
} as const;

const N = AGENTS.length;
const RIPPLES = 8;
const MAX_PULSES = 160;
const TRAIL = 12;

// PRNG determinístico — o cérebro é sempre o mesmo entre recargas
function mulberry(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());

const folds = (x: number, y: number, z: number) =>
  Math.sin(x * 11 + Math.sin(y * 7) * 1.6) * Math.cos(y * 10 + Math.sin(z * 6) * 1.4) * Math.sin(z * 9 + Math.sin(x * 5) * 1.2);

/** Gera pontos sobre a superfície (com leve volume) de um cérebro anatômico estilizado. */
function sampleBrain(n: number, rnd: () => number) {
  const pos = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const k = rnd();
    const d = new THREE.Vector3(gauss(rnd), gauss(rnd), gauss(rnd)).normalize();
    const depth = rnd() < 0.78 ? 1 : 0.72 + rnd() * 0.24;
    if (k < 0.84) {
      // hemisférios
      const s = d.x >= 0 ? 1 : -1;
      const c = new THREE.Vector3(s * 0.46, 0.16, 0);
      const R = new THREE.Vector3(0.6, 0.74, 1.2);
      v.set(d.x * R.x, d.y * R.y, d.z * R.z);
      if (d.y < 0) v.y *= 0.62; // base mais achatada
      if (s * d.x < 0) v.x *= 0.22; // face medial (fissura longitudinal)
      if (d.z > 0.2) v.x *= 1 - (d.z - 0.2) * 0.22; // frontal mais estreito
      // lobo temporal
      const tz = Math.exp(-Math.pow((d.z - 0.05) / 0.45, 2)) * Math.max(0, -d.y);
      v.x += s * tz * 0.18; v.y -= tz * 0.12;
      v.add(c);
      const f = 1 + 0.05 * folds(v.x, v.y, v.z);
      v.sub(c).multiplyScalar(f * depth).add(c);
      if (Math.abs(v.x) < 0.035) v.x = s * (0.035 + rnd() * 0.02);
    } else if (k < 0.96) {
      // cerebelo, com estrias horizontais
      const c = new THREE.Vector3(0, -0.5, -0.82);
      v.set(d.x * 0.66, d.y * 0.3, d.z * 0.42);
      const f = 1 + 0.06 * Math.sin((v.y + 0.5) * 70) + 0.03 * Math.sin(v.x * 18);
      v.multiplyScalar(f * depth).add(c);
    } else {
      // tronco encefálico
      const t = rnd();
      const a = rnd() * Math.PI * 2;
      const r = 0.13 * (1 - t * 0.25) * (rnd() < 0.8 ? 1 : 0.7);
      v.set(Math.cos(a) * r, -0.25 - t * 0.85, -0.3 - t * 0.22 + Math.sin(a) * r);
    }
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
  }
  return pos;
}

function regionAttrs(pos: Float32Array, n: number) {
  const region = new Float32Array(n);
  const weight = new Float32Array(n);
  const centers = AGENTS.map((a) => new THREE.Vector3(...a.pos));
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.fromArray(pos, i * 3);
    let best = 0, bd = Infinity;
    for (let j = 0; j < N; j++) { const dd = p.distanceToSquared(centers[j]); if (dd < bd) { bd = dd; best = j; } }
    region[i] = best;
    weight[i] = Math.max(0, 1 - Math.sqrt(bd) / 0.55) ** 1.4;
  }
  return { region, weight };
}

const NEURON_VERT = /* glsl */ `
  uniform float uTime; uniform float uSize; uniform float uPR; uniform float uGlobal;
  uniform float uAct[${N}]; uniform vec3 uCol[${N}]; uniform float uSel; uniform float uHover;
  uniform vec4 uRip[${RIPPLES}];
  attribute float aRegion; attribute float aWeight; attribute float aRand;
  varying vec3 vColor; varying float vAlpha;
  void main() {
    int r = int(aRegion + 0.5);
    float act = uAct[r] * aWeight;
    float sel = (abs(aRegion - uSel) < 0.5 ? 1.0 : 0.0) * aWeight;
    float hov = (abs(aRegion - uHover) < 0.5 ? 1.0 : 0.0) * aWeight;
    float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aRand * 2.2) + aRand * 50.0);
    vec3 base = vec3(0.22, 0.62, 0.86);
    vec3 col = mix(base, uCol[r], clamp(act * 1.3 + sel + hov * 0.6, 0.0, 1.0));
    float a = (0.34 + uGlobal * 0.3) * tw + act * 0.95 + sel * 0.55 + hov * 0.3;
    for (int i = 0; i < ${RIPPLES}; i++) {
      float dt = uTime - uRip[i].w;
      if (dt > 0.0 && dt < 1.8) {
        float d = distance(position, uRip[i].xyz);
        float w = exp(-pow((d - dt * 0.85) * 9.0, 2.0)) * (1.0 - dt / 1.8);
        a += w * 0.9; col = mix(col, vec3(0.85, 1.0, 1.0), w * 0.7);
      }
    }
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    #ifdef POINTS
    gl_PointSize = min(uSize * uPR * (0.55 + aRand * 0.9 + act * 1.5 + sel * 0.9) / -mv.z, uPR * (5.0 + act * 7.0 + sel * 4.0));
    #endif
    gl_Position = projectionMatrix * mv;
    vColor = col; vAlpha = a;
  }
`;
const NEURON_FRAG = /* glsl */ `
  varying vec3 vColor; varying float vAlpha; uniform float uLineAlpha;
  void main() {
    #ifdef POINTS
    vec2 c = gl_PointCoord - 0.5; float d = length(c);
    if (d > 0.5) discard;
    float g = smoothstep(0.5, 0.0, d); g *= g;
    gl_FragColor = vec4(vColor * g * vAlpha * 1.5, g * vAlpha);
    #else
    gl_FragColor = vec4(vColor * vAlpha * uLineAlpha, vAlpha * uLineAlpha);
    #endif
  }
`;

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.15, 'rgba(160,240,255,0.9)'); grd.addColorStop(0.45, 'rgba(40,180,255,0.25)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

interface Pulse { curve: THREE.Curve<THREE.Vector3>; t: number; speed: number; color: THREE.Color; size: number; key: string | null; toIdx: number; alive: boolean }
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export interface BrainOptions {
  quality: Quality; autoRotate: boolean; reducedMotion: boolean; labels: boolean;
  onSelect: (id: string | null) => void;
}

export class Brain {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private clock = new THREE.Clock();
  private root = new THREE.Group();
  private neurons: THREE.Points | null = null;
  private synapses: THREE.LineSegments | null = null;
  private dust: THREE.Points | null = null;
  private neuronMat: THREE.ShaderMaterial;
  private synapseMat: THREE.ShaderMaterial;
  private tracts = new Map<string, { curve: THREE.CatmullRomCurve3; mat: THREE.LineBasicMaterial; glow: number }>();
  private pulses: Pulse[] = [];
  private pulseGeo = new THREE.BufferGeometry();
  private markers: THREE.Sprite[] = [];
  private pickers: THREE.Mesh[] = [];
  private hud = new THREE.Group();
  private scanRing!: THREE.Line;
  private labels: HTMLDivElement[] = [];
  private act = new Float32Array(N);
  private base = new Float32Array(N);
  private boost = new Float32Array(N);
  private ripIdx = 0;
  private raf = 0;
  private tween: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t0: number; dur: number } | null = null;
  private lastInteract = -1e9;
  private frameBudget = 0; private lastFrame = 0;
  private ro: ResizeObserver;
  private pointer = new THREE.Vector2(); private ray = new THREE.Raycaster();
  private downAt = { x: 0, y: 0 };
  private disposed = false;
  private glowTex = glowTexture();
  selected = -1; hover = -1;
  opts: BrainOptions;

  constructor(private container: HTMLElement, private labelLayer: HTMLElement, opts: BrainOptions) {
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000206, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 100);
    this.camera.position.set(3.3, 1.35, 2.7);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.06, minDistance: 1.5, maxDistance: 9, rotateSpeed: 0.6, zoomSpeed: 0.8, panSpeed: 0.6, autoRotateSpeed: 0.35 });
    this.controls.target.set(0, 0, 0);
    this.controls.addEventListener('start', () => { this.lastInteract = this.clock.elapsedTime; this.tween = null; });

    const uniforms = {
      uTime: { value: 0 }, uSize: { value: 30 }, uPR: { value: 1 }, uGlobal: { value: 0 },
      uAct: { value: this.act }, uCol: { value: AGENTS.map((a) => new THREE.Color(a.color)) },
      uSel: { value: -1 }, uHover: { value: -1 }, uLineAlpha: { value: 0.4 },
      uRip: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 0, -99)) },
    };
    this.neuronMat = new THREE.ShaderMaterial({ uniforms, vertexShader: NEURON_VERT, fragmentShader: NEURON_FRAG, defines: { POINTS: 1 }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.synapseMat = new THREE.ShaderMaterial({ uniforms, vertexShader: NEURON_VERT, fragmentShader: NEURON_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

    this.scene.add(this.root);
    this.root.rotation.y = -0.35;
    this.buildStatic();
    this.buildQualityDependent();
    this.buildPulses();
    this.buildLabels();

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => { this.downAt = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointerup', (e) => { if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) < 5) this.pick(e, true); });
    el.addEventListener('pointermove', (e) => this.pick(e, false));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    document.addEventListener('visibilitychange', this.onVis);
    this.loop();
  }

  private onVis = () => { if (!document.hidden) this.clock.getDelta(); };

  // ---------- construção ----------
  private buildStatic() {
    // Tratos neurais entre agentes (caminhos de comunicação)
    for (const a of AGENTS) for (const b of a.links) this.tract(a.id, b);
    // Marcadores de região + esferas invisíveis para seleção
    AGENTS.forEach((a, i) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: a.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5 }));
      s.position.set(...a.pos); s.scale.setScalar(0.12);
      this.root.add(s); this.markers.push(s);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), new THREE.MeshBasicMaterial({ visible: false }));
      m.position.set(...a.pos); m.userData.idx = i;
      this.root.add(m); this.pickers.push(m);
    });
    // HUD holográfico: grade polar, anéis orbitais e anel de varredura
    const lineMat = (o: number) => new THREE.LineBasicMaterial({ color: 0x38d9ff, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
    const circle = (r: number, seg = 128, a0 = 0, a1 = Math.PI * 2) => new THREE.BufferGeometry().setFromPoints(Array.from({ length: seg + 1 }, (_, i) => { const a = a0 + (a1 - a0) * (i / seg); return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r); }));
    const grid = new THREE.Group();
    [0.9, 1.5, 2.2, 3.0].forEach((r, i) => grid.add(new THREE.Line(circle(r), lineMat(0.13 - i * 0.025))));
    const spokes: THREE.Vector3[] = [];
    for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; spokes.push(new THREE.Vector3(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9), new THREE.Vector3(Math.cos(a) * (i % 3 ? 2.2 : 3.0), 0, Math.sin(a) * (i % 3 ? 2.2 : 3.0))); }
    grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(spokes), lineMat(0.05)));
    grid.position.y = -1.38; grid.name = 'grid';
    this.hud.add(grid);
    [[1.62, 0.4, 2.2, 0.2], [1.74, 2.6, 4.0, -0.13], [1.68, 4.4, 5.6, 0.09]].forEach(([r, a0, a1, sp], i) => {
      const arc = new THREE.Line(circle(r, 64, a0, a1), lineMat(0.1));
      arc.rotation.x = Math.PI / 2 + (i - 1) * 0.35; arc.userData.spin = sp; arc.name = 'arc';
      this.hud.add(arc);
    });
    this.scanRing = new THREE.Line(circle(1.45, 160), lineMat(0.0));
    this.hud.add(this.scanRing);
    this.scene.add(this.hud);
  }

  private buildQualityDependent() {
    const q = Q[this.opts.quality];
    for (const o of [this.neurons, this.synapses, this.dust]) if (o) { this.root.remove(o); this.scene.remove(o); o.geometry.dispose(); }
    const rnd = mulberry(1337);
    const n = q.points;
    const pos = sampleBrain(n, rnd);
    const { region, weight } = regionAttrs(pos, n);
    const rand = new Float32Array(n).map(() => rnd());
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRegion', new THREE.BufferAttribute(region, 1));
    g.setAttribute('aWeight', new THREE.BufferAttribute(weight, 1));
    g.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
    this.neurons = new THREE.Points(g, this.neuronMat);
    this.neurons.frustumCulled = false;
    this.root.add(this.neurons);

    // Sinapses: liga pontos próximos (grade espacial para vizinhos)
    const cell = 0.09; const grid = new Map<string, number[]>();
    const key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    for (let i = 0; i < n; i++) { const k = key(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); (grid.get(k) || grid.set(k, []).get(k)!).push(i); }
    const seg: number[] = []; const sr: number[] = []; const sw: number[] = []; const sd: number[] = [];
    for (let c = 0; c < q.links; c++) {
      const i = Math.floor(rnd() * n);
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      let made = 0;
      for (let dx = -1; dx <= 1 && made < 2; dx++) for (let dy = -1; dy <= 1 && made < 2; dy++) for (let dz = -1; dz <= 1 && made < 2; dz++) {
        const arr = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!arr) continue;
        for (const j of arr) {
          if (j === i || made >= 2) continue;
          const d = Math.hypot(pos[j * 3] - x, pos[j * 3 + 1] - y, pos[j * 3 + 2] - z);
          if (d > 0.025 && d < 0.11 && rnd() < 0.3) {
            seg.push(x, y, z, pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]);
            sr.push(region[i], region[j]); sw.push(weight[i], weight[j]); sd.push(rand[i], rand[j]); made++;
          }
        }
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    lg.setAttribute('aRegion', new THREE.Float32BufferAttribute(sr, 1));
    lg.setAttribute('aWeight', new THREE.Float32BufferAttribute(sw, 1));
    lg.setAttribute('aRand', new THREE.Float32BufferAttribute(sd, 1));
    this.synapses = new THREE.LineSegments(lg, this.synapseMat);
    this.synapses.frustumCulled = false;
    this.root.add(this.synapses);

    // Poeira luminosa ambiente
    const dp = new Float32Array(q.dust * 3);
    for (let i = 0; i < q.dust; i++) { const d = new THREE.Vector3(gauss(rnd), gauss(rnd) * 0.6, gauss(rnd)).normalize().multiplyScalar(2.6 + rnd() * 6); dp.set([d.x, d.y, d.z], i * 3); }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.018, color: 0x6fdcff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, map: this.glowTex }));
    this.scene.add(this.dust);

    // Pós-processamento (bloom) conforme qualidade
    this.composer?.dispose(); this.composer = null; this.bloom = null;
    if (q.bloom) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.95, 0.55, 0.08);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.resize();
  }

  private buildPulses() {
    const n = MAX_PULSES * TRAIL;
    this.pulseGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.pulseGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.pulseGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(n), 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uPR: { value: 1 }, uMap: { value: this.glowTex } },
      vertexShader: `attribute float aSize; varying vec3 vC; uniform float uPR; void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=min(aSize*uPR*60./-mv.z, uPR*26.); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; uniform sampler2D uMap; void main(){ vec4 t=texture2D(uMap,gl_PointCoord); gl_FragColor=vec4(vC*t.rgb*1.6, t.a); }`,
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(this.pulseGeo, mat); pts.frustumCulled = false;
    this.root.add(pts);
  }

  private buildLabels() {
    this.labelLayer.innerHTML = '';
    this.labels = AGENTS.map((a, i) => {
      const d = document.createElement('div');
      d.className = 'brain-label';
      d.innerHTML = `<span class="bl-dot"></span><span class="bl-name"></span><span class="bl-state"></span>`;
      (d.querySelector('.bl-name') as HTMLElement).textContent = a.id;
      d.style.setProperty('--c', a.color);
      d.addEventListener('click', () => this.opts.onSelect(this.selected === i ? null : a.id));
      d.addEventListener('pointerenter', () => { this.hover = i; });
      d.addEventListener('pointerleave', () => { this.hover = -1; });
      this.labelLayer.appendChild(d);
      return d;
    });
  }

  private tract(a: string, b: string) {
    const k = [a, b].sort().join('|');
    if (this.tracts.has(k)) return this.tracts.get(k)!;
    const pa = this.anchor(a), pb = this.anchor(b);
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    const ext = !AGENT_INDEX.has(a) || !AGENT_INDEX.has(b);
    mid.lerp(new THREE.Vector3(0, 0.1, 0), ext ? 0.15 : 0.5).add(new THREE.Vector3(0, ext ? 0.2 : 0.05, 0));
    const curve = new THREE.CatmullRomCurve3([pa, mid, pb], false, 'centripetal');
    const mat = new THREE.LineBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: ext ? 0 : 0.06, blending: THREE.AdditiveBlending, depthWrite: false });
    mat.userData.ext = ext;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)), mat);
    this.root.add(line);
    const t = { curve, mat, glow: 0 };
    this.tracts.set(k, t);
    return t;
  }

  /** Posição de um nó: região do agente, ou porta externa em órbita (APIs/ferramentas/operador). */
  private anchor(id: string) {
    const meta = AGENTS[AGENT_INDEX.get(id) ?? -1] as AgentMeta | undefined;
    if (meta) return new THREE.Vector3(...meta.pos);
    if (id === 'OPERATOR') return new THREE.Vector3(0, 2.1, 0.6);
    let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const a = (h % 360) * (Math.PI / 180);
    return new THREE.Vector3(Math.cos(a) * 2.3, -0.2 + ((h >> 8) % 100) / 100 * 0.9, Math.sin(a) * 2.3);
  }

  // ---------- API pública ----------
  setOptions(o: Partial<BrainOptions>) {
    const qChanged = o.quality && o.quality !== this.opts.quality;
    this.opts = { ...this.opts, ...o };
    if (qChanged) this.buildQualityDependent();
    this.labelLayer.style.display = this.opts.labels ? '' : 'none';
  }

  /** Níveis de atividade de base por agente (0..1), vindos do estado real. */
  setBaseLevels(levels: Record<string, number>) {
    for (const [id, v] of Object.entries(levels)) { const i = AGENT_INDEX.get(id); if (i !== undefined) this.base[i] = v; }
  }

  setLabelStates(states: Record<string, string>) {
    AGENTS.forEach((a, i) => {
      const el = this.labels[i]; if (!el) return;
      const st = states[a.id] || 'not_connected';
      el.dataset.state = st;
      (el.querySelector('.bl-state') as HTMLElement).textContent = st === 'not_connected' ? '—' : st === 'busy' ? 'ATIVO' : st === 'idle' ? 'ESPERA' : st.toUpperCase();
    });
  }

  select(id: string | null) {
    this.selected = id ? AGENT_INDEX.get(id) ?? -1 : -1;
    this.labels.forEach((l, i) => l.classList.toggle('sel', i === this.selected));
  }

  /** Impulso luminoso percorrendo a conexão neural entre dois nós. */
  pulse(from: string, to: string | null, opts: { color?: string; intensity?: number; speed?: number } = {}) {
    const fi = AGENT_INDEX.get(from); const ti = to ? AGENT_INDEX.get(to) : undefined;
    const col = new THREE.Color(opts.color || (fi !== undefined ? AGENTS[fi].color : '#7fe9ff'));
    const inten = opts.intensity ?? 1;
    if (fi !== undefined) { this.boost[fi] = Math.min(1.2, this.boost[fi] + 0.35 * inten); }
    if (!to || from === to) { if (fi !== undefined) this.ripple(from); return; }
    const t = this.tract(from, to);
    const [a] = [from, to].sort();
    const forward = a === from;
    const curve = forward ? t.curve : new THREE.CatmullRomCurve3([...t.curve.points].reverse(), false, 'centripetal');
    const free = this.pulses.find((p) => !p.alive);
    const p: Pulse = { curve, t: 0, speed: (opts.speed ?? 1) * (0.55 + Math.random() * 0.25), color: col, size: 0.55 + inten * 0.5, key: [from, to].sort().join('|'), toIdx: ti ?? -1, alive: true };
    if (free) Object.assign(free, p); else if (this.pulses.length < MAX_PULSES) this.pulses.push(p);
  }

  ripple(id: string, strength = 1) {
    if (this.opts.reducedMotion) return;
    const i = AGENT_INDEX.get(id); if (i === undefined) return;
    const u = (this.neuronMat.uniforms.uRip.value as THREE.Vector4[])[this.ripIdx++ % RIPPLES];
    u.set(...AGENTS[i].pos, this.clock.elapsedTime);
    this.boost[i] = Math.min(1.3, this.boost[i] + 0.4 * strength);
  }

  flyTo(id: string | null, { distance = 2.5, duration = 1.8 } = {}) {
    let camTo: THREE.Vector3, tgtTo: THREE.Vector3;
    if (!id) { camTo = new THREE.Vector3(3.3, 1.35, 2.7).normalize().multiplyScalar(distance > 3.5 ? distance : 4.4); tgtTo = new THREE.Vector3(); }
    else {
      const i = AGENT_INDEX.get(id); if (i === undefined) return;
      const p = new THREE.Vector3(...AGENTS[i].pos).applyMatrix4(this.root.matrixWorld);
      const dir = p.clone().setY(p.y * 0.6 + 0.25).normalize();
      if (dir.lengthSq() < 0.01) dir.set(0, 0.3, 1).normalize();
      camTo = dir.multiplyScalar(distance); tgtTo = p.multiplyScalar(0.55);
    }
    if (this.opts.reducedMotion || duration <= 0) { this.camera.position.copy(camTo); this.controls.target.copy(tgtTo); this.tween = null; return; }
    this.tween = { from: this.camera.position.clone(), to: camTo, tFrom: this.controls.target.clone(), tTo: tgtTo, t0: this.clock.elapsedTime, dur: duration };
    this.lastInteract = this.clock.elapsedTime;
  }

  /** Coordenadas na tela de um agente (para painéis holográficos ancorados). */
  screenPos(id: string) {
    const i = AGENT_INDEX.get(id); if (i === undefined) return null;
    const v = new THREE.Vector3(...AGENTS[i].pos).applyMatrix4(this.root.matrixWorld).project(this.camera);
    const r = this.container.getBoundingClientRect();
    return { x: (v.x * 0.5 + 0.5) * r.width, y: (-v.y * 0.5 + 0.5) * r.height };
  }

  /** Taxa de quadros reduzida quando o cérebro está como fundo de outras telas. */
  setBackground(bg: boolean) { this.frameBudget = bg ? 1 / 30 : 0; this.container.classList.toggle('bg', bg); }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.onVis);
    this.controls.dispose(); this.composer?.dispose(); this.renderer.dispose();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); });
    this.renderer.domElement.remove(); this.labelLayer.innerHTML = '';
  }

  // ---------- interno ----------
  private pick(e: PointerEvent, click: boolean) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObjects(this.pickers, false)[0];
    const idx = hit ? (hit.object.userData.idx as number) : -1;
    if (click) this.opts.onSelect(idx >= 0 ? (idx === this.selected ? null : AGENTS[idx].id) : null);
    else { this.hover = idx; this.renderer.domElement.style.cursor = idx >= 0 ? 'pointer' : ''; }
  }

  private resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const pr = Math.min(window.devicePixelRatio || 1, Q[this.opts.quality].pr);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(pr); this.composer?.setSize(w, h);
    this.bloom?.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.9 ? 58 : 42; // telas verticais: enquadra o cérebro inteiro
    this.camera.updateProjectionMatrix();
    this.neuronMat.uniforms.uPR.value = pr;
    this.root.children.forEach((c) => { const m = (c as THREE.Points).material as THREE.ShaderMaterial; if (m?.uniforms?.uPR && m !== this.neuronMat) m.uniforms.uPR.value = pr; });
    this.neuronMat.uniforms.uSize.value = 30 * Math.min(1.3, Math.max(0.75, h / 900));
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (document.hidden) return;
    const now = performance.now() / 1000;
    if (this.frameBudget && now - this.lastFrame < this.frameBudget) return;
    this.lastFrame = now;
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const t = this.clock.elapsedTime;
    const u = this.neuronMat.uniforms;
    u.uTime.value = t;

    // atividade: base (estado real) + reforço por eventos, com decaimento suave
    let sum = 0;
    for (let i = 0; i < N; i++) {
      this.boost[i] *= Math.exp(-dt * 1.1);
      const target = Math.min(1.25, this.base[i] + this.boost[i]);
      this.act[i] += (target - this.act[i]) * Math.min(1, dt * 4);
      sum += this.act[i];
      const m = this.markers[i];
      const s = 0.07 + this.act[i] * 0.16 + (i === this.selected ? 0.05 + Math.sin(t * 4) * 0.015 : 0) + (i === this.hover ? 0.05 : 0);
      m.scale.setScalar(s);
      (m.material as THREE.SpriteMaterial).opacity = 0.18 + this.act[i] * 0.8 + (i === this.selected ? 0.4 : 0);
    }
    const global = sum / N;
    u.uGlobal.value = global; u.uSel.value = this.selected; u.uHover.value = this.hover;
    this.synapseMat.uniforms.uLineAlpha.value = 0.3 + global * 0.45;

    // impulsos
    const pos = this.pulseGeo.attributes.position.array as Float32Array;
    const col = this.pulseGeo.attributes.color.array as Float32Array;
    const size = this.pulseGeo.attributes.aSize.array as Float32Array;
    const tmp = new THREE.Vector3();
    for (let k = 0; k < MAX_PULSES; k++) {
      const p = this.pulses[k];
      for (let j = 0; j < TRAIL; j++) {
        const o = k * TRAIL + j;
        if (!p || !p.alive) { size[o] = 0; continue; }
        const tt = p.t - j * 0.018;
        if (tt < 0 || tt > 1) { size[o] = 0; continue; }
        p.curve.getPointAt(tt, tmp);
        pos[o * 3] = tmp.x; pos[o * 3 + 1] = tmp.y; pos[o * 3 + 2] = tmp.z;
        const f = 1 - j / TRAIL;
        col[o * 3] = p.color.r * f; col[o * 3 + 1] = p.color.g * f; col[o * 3 + 2] = p.color.b * f;
        size[o] = p.size * (j === 0 ? 1.4 : 0.9 * f);
      }
      if (p?.alive) {
        p.t += dt * p.speed;
        const tr = p.key ? this.tracts.get(p.key) : null;
        if (tr) tr.glow = Math.min(1, tr.glow + dt * 3);
        if (p.t - TRAIL * 0.018 > 1) p.alive = false;
        else if (p.t >= 1 && p.toIdx >= 0 && !(p as any).landed) { (p as any).landed = true; this.ripple(AGENTS[p.toIdx].id, 0.7); }
        if (p.t < 0.05) (p as any).landed = false;
      }
    }
    this.pulseGeo.attributes.position.needsUpdate = true;
    this.pulseGeo.attributes.color.needsUpdate = true;
    this.pulseGeo.attributes.aSize.needsUpdate = true;
    for (const tr of this.tracts.values()) {
      tr.glow *= Math.exp(-dt * 1.5);
      const baseOp = tr.mat.userData.ext ? 0 : 0.05 + global * 0.05;
      tr.mat.opacity = baseOp + tr.glow * 0.45;
    }

    // HUD
    const rm = this.opts.reducedMotion;
    this.hud.children.forEach((c) => { if (c.name === 'arc') c.rotation.z += dt * (c.userData.spin as number) * (rm ? 0 : 1 + global * 2); if (c.name === 'grid') c.rotation.y += dt * 0.02 * (rm ? 0 : 1); });
    const scanT = (t % 7) / 7;
    this.scanRing.position.y = -1.0 + scanT * 2.2;
    const sr = Math.sin(Math.acos(Math.max(-1, Math.min(1, (this.scanRing.position.y - 0.1) / 1.2)))) * 1.35 + 0.05;
    this.scanRing.scale.setScalar(Math.max(0.2, sr));
    (this.scanRing.material as THREE.LineBasicMaterial).opacity = rm ? 0 : Math.sin(scanT * Math.PI) * 0.22;
    if (this.dust) this.dust.rotation.y += dt * 0.01;

    // câmera
    if (this.tween) {
      const k = Math.min(1, (t - this.tween.t0) / this.tween.dur); const e = ease(k);
      this.camera.position.lerpVectors(this.tween.from, this.tween.to, e);
      this.controls.target.lerpVectors(this.tween.tFrom, this.tween.tTo, e);
      if (k >= 1) this.tween = null;
    }
    this.controls.autoRotate = this.opts.autoRotate && !rm && !this.tween && t - this.lastInteract > 8;
    this.controls.update();

    // rótulos HTML ancorados às regiões
    if (this.opts.labels) {
      const w = this.container.clientWidth, h = this.container.clientHeight;
      this.root.updateMatrixWorld();
      AGENTS.forEach((a, i) => {
        const el = this.labels[i];
        tmp.set(...a.pos).applyMatrix4(this.root.matrixWorld);
        const camDir = tmp.clone().sub(this.camera.position);
        const facing = tmp.clone().sub(this.controls.target).normalize().dot(camDir.normalize()) < 0.25;
        tmp.project(this.camera);
        el.style.transform = `translate3d(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px, 0)`;
        el.style.opacity = String(i === this.selected || i === this.hover ? 1 : facing ? 0.95 : 0.28);
      });
    }

    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  };
}
