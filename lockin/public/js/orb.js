// Interactive 3D focus orb. Reacts to the timer: colour, spin speed, pulse on each second,
// and a progress ring that fills with today's study progress. Drag to spin, click to pulse.
import * as THREE from '/vendor/three/three.module.js';
import { REDUCED } from './util.js';

const PALETTE = {
  idle:    { a: '#4b3fd0', b: '#8b7cff', speed: .35, glow: .55 },
  running: { a: '#6f5cff', b: '#5aa7ff', speed: 1.0, glow: 1.0 },
  paused:  { a: '#b9770e', b: '#ffb454', speed: .25, glow: .6 },
  break:   { a: '#1d7fb8', b: '#46d1d1', speed: .5, glow: .8 },
};

const vert = `
uniform float uTime; uniform float uDisp; uniform float uKick;
varying vec3 vN; varying vec3 vView; varying float vD;
void main(){
  vec3 p = position;
  float n = sin(p.x*2.1+uTime*1.3)*sin(p.y*2.4-uTime*1.1)*sin(p.z*2.0+uTime*.9);
  float d = n*uDisp + uKick*.05;
  p += normal*d;
  vD = d;
  vec4 mv = modelViewMatrix*vec4(p,1.0);
  vN = normalize(normalMatrix*normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix*mv;
}`;
const frag = `
uniform vec3 uA; uniform vec3 uB; uniform float uGlow; uniform float uTime;
varying vec3 vN; varying vec3 vView; varying float vD;
void main(){
  float f = pow(1.0 - max(dot(normalize(vN), normalize(vView)), 0.0), 2.2);
  vec3 base = mix(uA, uB, smoothstep(-.2,.35,vD*3.0 + vN.y*.5 + .35));
  float bands = .5+.5*sin(vN.y*9.0 - uTime*1.5);
  vec3 col = base*(.35+.45*bands*.35) + uB*f*1.6*uGlow;
  gl_FragColor = vec4(col, 1.0);
}`;

export function createOrb(host) {
  let renderer;
  try {
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    host.prepend(canvas);
  } catch {
    host.insertAdjacentHTML('afterbegin', '<div class="orb-fallback"></div>');
    return { update() {}, pulse() {}, destroy() {} };
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, .1, 50);
  camera.position.set(0, 0, 7.4);

  const group = new THREE.Group();
  scene.add(group);

  // core
  const uni = {
    uTime: { value: 0 }, uDisp: { value: .12 }, uKick: { value: 0 }, uGlow: { value: .6 },
    uA: { value: new THREE.Color(PALETTE.idle.a) }, uB: { value: new THREE.Color(PALETTE.idle.b) },
  };
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 5), new THREE.ShaderMaterial({ uniforms: uni, vertexShader: vert, fragmentShader: frag }));
  group.add(core);

  // wire shell
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.62, 1), new THREE.MeshBasicMaterial({ color: '#8b7cff', wireframe: true, transparent: true, opacity: .28 }));
  group.add(shell);

  // progress ring (track + fill + tip)
  const R = 2.25;
  const track = new THREE.Mesh(new THREE.TorusGeometry(R, .022, 12, 160), new THREE.MeshBasicMaterial({ color: '#2a2e40' }));
  const ring = new THREE.Group();
  ring.add(track);
  const fillMat = new THREE.MeshBasicMaterial({ color: '#8b7cff' });
  let fill = new THREE.Mesh(new THREE.TorusGeometry(R, .06, 14, 2, .0001), fillMat);
  ring.add(fill);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(.1, 16, 16), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  ring.add(tip);
  // 3h / 6h markers
  const marks = [.5, 1].map((p) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(.05, .26, .05), new THREE.MeshBasicMaterial({ color: '#5d6377' }));
    const a = Math.PI / 2 - p * Math.PI * 2;
    m.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
    m.rotation.z = a - Math.PI / 2;
    ring.add(m);
    return m;
  });
  ring.rotation.x = -.35;
  group.add(ring);

  // orbiting particles
  const N = 260;
  const pp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const r = 2.6 + Math.random() * 1.6, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    pp.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * .7, r * Math.sin(ph) * Math.sin(th)], i * 3);
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const pm = new THREE.PointsMaterial({ color: '#b3a8ff', size: .045, transparent: true, opacity: .8, depthWrite: false, blending: THREE.AdditiveBlending });
  const dust = new THREE.Points(pg, pm);
  group.add(dust);

  // state
  const target = { ...PALETTE.idle };
  const curA = new THREE.Color(PALETTE.idle.a), curB = new THREE.Color(PALETTE.idle.b);
  const tA = new THREE.Color(), tB = new THREE.Color();
  let status = 'idle', progress = 0, drawnProgress = -1, shownProgress = 0, done = false;
  let kick = 0, spinV = 0, dragging = false, lastX = 0, lastY = 0;
  const rot = { x: 0, y: 0 }, vel = { x: 0, y: 0 }, hover = { x: 0, y: 0 };

  function setProgress(p) {
    const arc = Math.max(.0001, p * Math.PI * 2);
    fill.geometry.dispose();
    fill.geometry = new THREE.TorusGeometry(R, .06, 14, Math.max(2, Math.ceil(160 * p)), arc);
    // start at 12 o'clock, go clockwise
    fill.rotation.z = Math.PI / 2 - arc;
    const a = Math.PI / 2 - arc;
    tip.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
    tip.visible = p > .002;
    marks.forEach((m, i) => { m.material.color.set(p >= (i ? 1 : .5) - 1e-6 ? '#46d19a' : '#5d6377'); });
  }
  setProgress(0.0001);

  // pointer interaction
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; el.setPointerCapture?.(e.pointerId); kick = Math.max(kick, .6); });
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    hover.x = (e.clientX - r.left) / r.width - .5; hover.y = (e.clientY - r.top) / r.height - .5;
    if (!dragging) return;
    vel.y = (e.clientX - lastX) * .008; vel.x = (e.clientY - lastY) * .008;
    lastX = e.clientX; lastY = e.clientY;
    rot.y += vel.y; rot.x += vel.x;
  });
  const up = () => { dragging = false; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', () => { hover.x = 0; hover.y = 0; });

  function resize() {
    const w = host.clientWidth || 400, h = host.clientHeight || 400;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    camera.position.z = w / h < .9 ? 9.2 : 7.4;
  }
  const ro = new ResizeObserver(resize); ro.observe(host); resize();

  let last = performance.now(), elapsed = 0;
  let raf = 0, visible = true;
  function frame() {
    raf = requestAnimationFrame(frame);
    const nowT = performance.now();
    const dt = Math.min(.05, (nowT - last) / 1000); last = nowT; elapsed += dt;
    const t = elapsed;
    const k = REDUCED ? .15 : 1;

    // ease colour/speed toward state
    tA.set(target.a); tB.set(target.b);
    curA.lerp(tA, .06); curB.lerp(tB, .06);
    uni.uA.value.copy(curA); uni.uB.value.copy(curB);
    uni.uGlow.value += (target.glow - uni.uGlow.value) * .06;
    uni.uTime.value = t * k;
    uni.uDisp.value += ((status === 'running' ? .075 : status === 'idle' ? .045 : .03) - uni.uDisp.value) * .05;
    shell.material.color.copy(curB);
    pm.color.copy(curB).lerp(new THREE.Color('#ffffff'), .35);
    fillMat.color.copy(done ? new THREE.Color('#46d19a') : curB);

    kick *= .92;
    uni.uKick.value = kick;
    spinV += (target.speed - spinV) * .05;
    core.rotation.y += dt * .25 * spinV * k;
    shell.rotation.y -= dt * .18 * spinV * k; shell.rotation.x += dt * .08 * spinV * k;
    dust.rotation.y += dt * .06 * (spinV + .3) * k;
    ring.rotation.z = Math.sin(t * .3) * .04 * k;

    if (!dragging) { vel.x *= .94; vel.y *= .94; rot.x += vel.x; rot.y += vel.y; rot.x *= .985; rot.y *= .985; }
    group.rotation.x += ((rot.x + hover.y * .5) - group.rotation.x) * .08;
    group.rotation.y += ((rot.y + hover.x * .7) - group.rotation.y) * .08;
    const s = 1 + kick * .09;
    core.scale.setScalar(s); shell.scale.setScalar(1 + kick * .05);
    group.position.y = Math.sin(t * .8) * .06 * k;

    // smooth ring growth
    shownProgress += (progress - shownProgress) * .08;
    if (Math.abs(shownProgress - drawnProgress) > .0012) { setProgress(shownProgress); drawnProgress = shownProgress; }

    renderer.render(scene, camera);
  }
  const run = () => { if (!raf && visible && !document.hidden) { last = performance.now(); frame(); } };
  const halt = () => { cancelAnimationFrame(raf); raf = 0; };
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? run() : halt(); });
  io.observe(host);
  const vis = () => (document.hidden ? halt() : run());
  document.addEventListener('visibilitychange', vis);
  run();

  return {
    update({ status: s, progress: p, complete }) {
      if (s !== status) { status = s; Object.assign(target, PALETTE[s] || PALETTE.idle); kick = 1; }
      progress = Math.max(0, Math.min(1, p));
      done = Boolean(complete);
    },
    pulse(strength = .45) { kick = Math.max(kick, strength); },
    destroy() {
      halt(); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', vis);
      renderer.dispose(); renderer.domElement.remove();
      scene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    },
  };
}
