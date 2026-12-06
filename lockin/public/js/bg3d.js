// Ambient 3D backdrop: drifting particle field + a few slow wireframe solids with mouse/scroll parallax.
import * as THREE from '/vendor/three/three.module.js';
import { REDUCED, IS_MOBILE } from './util.js';

export function startBackground(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
  } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0a0f, 0.045);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 12;

  // particles
  const N = IS_MOBILE ? 450 : 1100;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const c1 = new THREE.Color('#8b7cff'), c2 = new THREE.Color('#5aa7ff');
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - .5) * 46;
    pos[i * 3 + 1] = (Math.random() - .5) * 30;
    pos[i * 3 + 2] = (Math.random() - .5) * 40 - 4;
    const c = c1.clone().lerp(c2, Math.random());
    col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({
    size: 0.07, vertexColors: true, transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  scene.add(pts);

  // floating wireframe solids
  const mat = (c) => new THREE.MeshBasicMaterial({ color: c, wireframe: true, transparent: true, opacity: .16 });
  const solids = [
    [new THREE.IcosahedronGeometry(2.1, 1), '#8b7cff', [-9, 4, -8]],
    [new THREE.OctahedronGeometry(1.7, 0), '#5aa7ff', [10, -3, -10]],
    [new THREE.TorusKnotGeometry(1.2, .32, 90, 10), '#8b7cff', [8, 6, -14]],
    [new THREE.DodecahedronGeometry(1.4, 0), '#5aa7ff', [-11, -6, -12]],
  ].map(([geo, color, p]) => {
    const m = new THREE.Mesh(geo, mat(color));
    m.position.set(...p);
    m.userData.spin = [Math.random() * .2 + .05, Math.random() * .2 + .05];
    scene.add(m);
    return m;
  });

  const mouse = { x: 0, y: 0 }, cam = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => { mouse.x = e.clientX / innerWidth - .5; mouse.y = e.clientY / innerHeight - .5; }, { passive: true });
  let scrollY = 0;
  addEventListener('scroll', () => { scrollY = window.scrollY; }, { passive: true });

  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  const t0 = performance.now();
  let raf = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    const t = (performance.now() - t0) / 1000;
    const k = REDUCED ? 0.1 : 1;
    pts.rotation.y = t * .012 * k;
    pts.rotation.x = Math.sin(t * .05) * .04 * k;
    solids.forEach((m, i) => { m.rotation.x += m.userData.spin[0] * .01 * k; m.rotation.y += m.userData.spin[1] * .01 * k; m.position.y += Math.sin(t * .4 + i) * .002 * k; });
    cam.x += (mouse.x * 2.2 - cam.x) * .035;
    cam.y += (-mouse.y * 1.4 - scrollY * .004 - cam.y) * .035;
    camera.position.x = cam.x; camera.position.y = cam.y;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }
  const start = () => { if (!raf) frame(); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  start();
  return { stop, start };
}
