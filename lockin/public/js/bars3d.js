// Interactive 3D bar chart (Three.js): bars grow in with a stagger, drag to rotate, hover for details.
import * as THREE from '/vendor/three/three.module.js';
import { REDUCED } from './util.js';

function label(text, { size = 56, color = '#8b91a6', weight = 600 } = {}) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const x = c.getContext('2d');
  x.font = `${weight} ${size}px Inter, system-ui, sans-serif`;
  x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 128, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(1.4, .52, 1);
  return s;
}

export function createBars(host, tooltipEl) {
  let renderer;
  try {
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    host.prepend(canvas);
  } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, .1, 200);
  scene.add(new THREE.AmbientLight(0xffffff, .75));
  const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(6, 12, 9); scene.add(key);
  const rim = new THREE.PointLight(0x8b7cff, 60, 40); rim.position.set(-10, 6, -6); scene.add(rim);

  const root = new THREE.Group();
  scene.add(root);

  let bars = [], dyn = [], hoverIdx = -1, built = 0;
  const view = { az: 0, el: .42, tAz: 0, tEl: .42, dist: 18, auto: true };
  let span = 10, maxH = 6;

  function clearDyn() {
    dyn.forEach((o) => { root.remove(o); o.traverse?.((n) => { n.geometry?.dispose?.(); n.material?.map?.dispose?.(); n.material?.dispose?.(); }); });
    dyn = []; bars = [];
  }

  function setData(items, { targetValue = null, unit = 'h', labelEvery = 1, colorFor, tipFor } = {}) {
    clearDyn();
    const n = items.length;
    const peak = Math.max(targetValue || 0, ...items.map((i) => i.value), 1);
    const niceMax = Math.ceil(peak / 2) * 2;
    maxH = 6;
    const unitH = maxH / niceMax;
    const gap = .35, w = .78;
    span = n * (w + gap);
    const x0 = -span / 2 + (w + gap) / 2;

    // floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(span + 3, 6), new THREE.MeshBasicMaterial({ color: '#12131a', transparent: true, opacity: .9 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -.01;
    const grid = new THREE.GridHelper(span + 3, Math.round((span + 3) / 1.2), 0x2a2e40, 0x1c1f2b);
    grid.scale.z = 6 / (span + 3); grid.material.transparent = true; grid.material.opacity = .55;
    root.add(floor, grid); dyn.push(floor, grid);

    // y axis labels + guide lines on the back wall
    const step = niceMax <= 8 ? 2 : niceMax <= 20 ? 4 : niceMax <= 60 ? 10 : 50;
    for (let v = 0; v <= niceMax; v += step) {
      const l = label(`${v}${unit}`, { size: 50 });
      l.position.set(-span / 2 - .9, v * unitH, 0); root.add(l); dyn.push(l);
      if (v > 0) {
        const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-span / 2, v * unitH, -3), new THREE.Vector3(span / 2, v * unitH, -3)]);
        const ln = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#242735', transparent: true, opacity: .8 }));
        root.add(ln); dyn.push(ln);
      }
    }

    // target plane
    if (targetValue) {
      const y = targetValue * unitH;
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(span, 6), new THREE.MeshBasicMaterial({ color: '#46d19a', transparent: true, opacity: .07, side: THREE.DoubleSide, depthWrite: false }));
      pl.rotation.x = -Math.PI / 2; pl.position.y = y;
      const edge = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-span / 2, y, 3), new THREE.Vector3(span / 2, y, 3), new THREE.Vector3(span / 2, y, -3), new THREE.Vector3(-span / 2, y, -3), new THREE.Vector3(-span / 2, y, 3)]),
        new THREE.LineBasicMaterial({ color: '#46d19a', transparent: true, opacity: .65 }));
      const tl = label(`target ${targetValue}${unit}`, { size: 46, color: '#46d19a' });
      tl.position.set(span / 2 + 1.2, y, 0);
      root.add(pl, edge, tl); dyn.push(pl, edge, tl);
    }

    items.forEach((it, i) => {
      const h = Math.max(.04, it.value * unitH);
      const color = new THREE.Color(colorFor ? colorFor(it) : '#8b7cff');
      const geo = new THREE.BoxGeometry(w, 1, w * 1.9);
      geo.translate(0, .5, 0);
      const mat = new THREE.MeshStandardMaterial({ color, roughness: .38, metalness: .25, emissive: color.clone().multiplyScalar(.18) });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x0 + i * (w + gap), 0, 0);
      m.scale.y = .001;
      m.userData = { i, h, item: it, base: color, delay: i * (REDUCED ? 0 : 26), tip: tipFor ? tipFor(it) : null };
      root.add(m); dyn.push(m); bars.push(m);
      if (i % labelEvery === 0) {
        const l = label(it.label, { size: 46 });
        l.position.set(m.position.x, -.55, 3.3); root.add(l); dyn.push(l);
      }
    });
    built = performance.now();
    hoverIdx = -1;
  }

  // interaction
  const el = renderer.domElement;
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  let drag = null;
  el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, az: view.tAz, el: view.tEl }; view.auto = false; el.setPointerCapture?.(e.pointerId); });
  el.addEventListener('pointerup', () => { drag = null; });
  el.addEventListener('pointercancel', () => { drag = null; });
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    if (drag) {
      view.tAz = Math.max(-.95, Math.min(.95, drag.az - (e.clientX - drag.x) * .006));
      view.tEl = Math.max(.12, Math.min(1.1, drag.el + (e.clientY - drag.y) * .005));
    }
    pick(e.clientX - r.left, e.clientY - r.top);
  });
  el.addEventListener('pointerleave', () => { setHover(-1); });
  el.addEventListener('dblclick', () => { view.tAz = 0; view.tEl = .42; view.auto = true; });

  function pick(px, py) {
    ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects(bars, false)[0];
    setHover(hit ? hit.object.userData.i : -1, px, py);
  }
  function setHover(i, px, py) {
    hoverIdx = i;
    if (!tooltipEl) return;
    if (i < 0) { tooltipEl.classList.remove('on'); el.style.cursor = ''; return; }
    const d = bars[i].userData;
    tooltipEl.innerHTML = d.tip || `<b>${d.item.value}</b>${d.item.label}`;
    tooltipEl.style.left = `${px}px`; tooltipEl.style.top = `${py}px`;
    tooltipEl.classList.add('on');
    el.style.cursor = 'pointer';
  }

  function resize() {
    const w = host.clientWidth || 600, h = host.clientHeight || 400;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(host); resize();

  const ease = (t) => 1 - Math.pow(1 - t, 3);
  let raf = 0, visible = true;
  const t0 = performance.now();
  function frame() {
    raf = requestAnimationFrame(frame);
    const t = (performance.now() - t0) / 1000;
    if (view.auto && !REDUCED) view.tAz = Math.sin(t * .35) * .22;
    view.az += (view.tAz - view.az) * .08;
    view.el += (view.tEl - view.el) * .08;
    const half = span / 2 + 2.5;
    const d = Math.max(14, half / (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect)) * 1.02;
    camera.position.set(Math.sin(view.az) * Math.cos(view.el) * d, Math.sin(view.el) * d + 2, Math.cos(view.az) * Math.cos(view.el) * d);
    camera.lookAt(0, maxH * .4, 0);

    const since = performance.now() - built;
    bars.forEach((b, i) => {
      const u = REDUCED ? 1 : Math.max(0, Math.min(1, (since - b.userData.delay) / 750));
      const target = b.userData.h * ease(u);
      const hov = i === hoverIdx;
      b.scale.y += (Math.max(.001, target) - b.scale.y) * (REDUCED ? 1 : .25);
      const sx = hov ? 1.12 : 1;
      b.scale.x += (sx - b.scale.x) * .2; b.scale.z += (sx - b.scale.z) * .2;
      b.material.emissive.copy(b.userData.base).multiplyScalar(hov ? .6 : .18);
    });
    renderer.render(scene, camera);
  }
  const run = () => { if (!raf && visible && !document.hidden) frame(); };
  const halt = () => { cancelAnimationFrame(raf); raf = 0; };
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? run() : halt(); }); io.observe(host);
  const vis = () => (document.hidden ? halt() : run());
  document.addEventListener('visibilitychange', vis);
  run();

  return {
    setData,
    destroy() {
      halt(); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', vis);
      clearDyn(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
