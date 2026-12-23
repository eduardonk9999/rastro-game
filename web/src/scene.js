// Desenha a arena em 3D. Só lê o estado do jogo, nunca o altera.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { W, H, DX, DY } from '../../game/sim.js';

const COLORS = ['#22e4ff', '#ff7a00', '#ff2414', '#ff1f8a'].map((c) => new THREE.Color(c));
const WALL = 2.1; // altura da parede de luz
const MAX_WALLS = 3000;
const SPARKS = 900;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const wx = (x) => x - W / 2 + 0.5;
const wz = (y) => y - H / 2 + 0.5;
const mix = (a, b, t) => a + (b - a) * t;

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#020b10');
  scene.fog = new THREE.Fog('#020b10', 90, 260);
  const camera = new THREE.PerspectiveCamera(42, 1, 1, 500);
  const composer = new EffectComposer(renderer);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.38, 0.45, 0.62);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const floor = makeFloor();
  const city = makeCity();
  scene.add(floor.mesh, makeBorder(), city);
  const walls = makeWalls();
  scene.add(walls.mesh, walls.mirror);
  const bikes = COLORS.map(makeBike);
  bikes.forEach((b) => scene.add(b));
  const sparks = makeSparks();
  scene.add(sparks.points);

  // Enquadramento: `play` mostra a arena inteira; `show` gira perto do chão.
  let portrait = false;
  let fit = 80;
  let mode = 'show';
  const eye = new THREE.Vector3(0, 30, 70);
  const look = new THREE.Vector3();
  const goalEye = new THREE.Vector3();
  const goalLook = new THREE.Vector3();
  let shake = 0;

  function playPose(distance, out) {
    // Em telas em pé, a câmera olha pela lateral para a arena caber melhor.
    out.set(portrait ? distance * 0.5 : 0, distance * 0.86, portrait ? 0 : distance * 0.5);
  }

  let width = 0;
  let height = 0;
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    width = w;
    height = h;
    portrait = h > w;
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2.6e6 / (w * h)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Afasta a câmera até os quatro cantos caberem, com espaço para o placar.
    const probe = camera.clone();
    const top = 1 - 150 / h;
    const bottom = 1 - (portrait ? 230 : 120) / h;
    for (fit = 40; fit < 240; fit += 1) {
      playPose(fit, probe.position);
      probe.lookAt(0, 0, 0);
      probe.updateMatrixWorld();
      const ok = [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([x, z]) => {
        const p = new THREE.Vector3(x * (W / 2 + 1), WALL, z * (H / 2 + 1)).project(probe);
        return Math.abs(p.x) < 0.97 && p.y < top && p.y > -bottom;
      });
      if (ok) break;
    }
  }

  const ghosts = []; // paredes de quem bateu, sumindo

  function frame(s, alpha, dt, now) {
    resize();
    walls.begin();
    s.riders.forEach((r, i) => {
      const bike = bikes[i];
      bike.visible = r.alive;
      const x = wx(mix(r.px, r.x, alpha));
      const z = wz(mix(r.py, r.y, alpha));
      if (r.alive) {
        runs(r, (x0, z0, x1, z1) => walls.add(x0, z0, x1, z1, 1, COLORS[i]), x, z);
        bike.position.set(x, 0, z);
        const target = -r.dir * Math.PI / 2;
        const turn = Math.atan2(Math.sin(target - bike.rotation.y), Math.cos(target - bike.rotation.y));
        bike.rotation.y += turn * Math.min(1, dt * 28);
        bike.children[0].rotation.z = turn * 0.45; // inclina na curva
        floor.light(i, x, z, i === 0 && s.boosting ? 1.8 : 1);
        if (i === 0 && s.boosting) sparks.trail(x, z, r.dir, COLORS[0]);
      } else {
        floor.light(i, x, z, 0);
      }
    });
    for (let i = s.riders.length; i < bikes.length; i++) {
      bikes[i].visible = false;
      floor.light(i, 0, 0, 0);
    }
    for (let i = ghosts.length - 1; i >= 0; i--) {
      const g = ghosts[i];
      g.life -= dt * 1.7;
      if (g.life <= 0) { ghosts.splice(i, 1); continue; }
      for (const run of g.runs) walls.add(...run, g.life ** 2, g.color);
    }
    walls.end();
    sparks.update(dt);

    if (mode === 'play') {
      playPose(fit, goalEye);
      goalLook.set(0, 0, 0);
    } else {
      const a = calm ? 0.5 : now * 0.00006;
      goalEye.set(Math.sin(a) * 54, 19, Math.cos(a) * 54);
      // O texto ocupa a parte de baixo da página: a arena fica mais acima.
      goalLook.set(0, -8, 0);
    }
    const ease = 1 - Math.exp(-dt * 3.2);
    eye.lerp(goalEye, ease);
    look.lerp(goalLook, ease);
    camera.position.copy(eye);
    shake = calm ? 0 : Math.max(0, shake - dt * 2.2);
    if (shake) {
      camera.position.x += Math.sin(now * 0.09) * shake * shake;
      camera.position.y += Math.cos(now * 0.11) * shake * shake;
    }
    camera.lookAt(look);
    city.visible = eye.y < 45; // vista de cima, só apareceria cortada nos cantos
    composer.render(dt);
  }

  return {
    frame,
    setMode(m) { mode = m; },
    /** Converte "cima da tela" para a direção na arena (câmera pode estar de lado). */
    toArena: (dir) => (portrait ? (dir + 3) & 3 : dir),
    crash(s, i) {
      const r = s.riders[i];
      const list = [];
      runs(r, (...run) => list.push(run), wx(r.x), wz(r.y));
      ghosts.push({ runs: list, life: 1, color: COLORS[i] });
      sparks.burst(wx(r.x), wz(r.y), COLORS[i]);
      shake = i === 0 ? 1.2 : 0.7;
    },
    clear() { ghosts.length = 0; },
  };
}

// Percorre os trechos retos da parede de uma moto, até a posição (x, z).
function runs(r, add, x, z) {
  const p = r.path;
  for (let k = 0; k < p.length; k += 2) {
    const last = k + 2 >= p.length;
    add(wx(p[k]), wz(p[k + 1]), last ? x : wx(p[k + 2]), last ? z : wz(p[k + 3]));
  }
}

function makeWalls() {
  const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying float h; varying vec3 c;
      void main() {
        h = position.y; c = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float strength; varying float h; varying vec3 c;
      void main() {
        float edge = smoothstep(0.86, 0.95, h) * 1.3 + smoothstep(0.12, 0.0, h) * 0.5;
        gl_FragColor = vec4((c * (0.2 + 0.16 * h + edge) + vec3(0.14) * smoothstep(0.9, 1.0, h)) * strength, 1.0);
      }`,
    uniforms: { strength: { value: 1 } },
  });
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_WALLS);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_WALLS * 3), 3);
  mesh.frustumCulled = false;
  // Reflexo no chão: as mesmas paredes, de cabeça para baixo e mais fracas.
  const dim = material.clone();
  dim.uniforms.strength.value = 0.16;
  const mirror = new THREE.InstancedMesh(geometry, dim, MAX_WALLS);
  mirror.instanceMatrix = mesh.instanceMatrix;
  mirror.instanceColor = mesh.instanceColor;
  mirror.frustumCulled = false;
  mirror.scale.y = -1;

  const m = new THREE.Matrix4();
  let n = 0;
  return {
    mesh, mirror,
    begin() { n = 0; },
    add(x0, z0, x1, z1, height, color) {
      if (n >= MAX_WALLS) return;
      const t = 0.28;
      m.makeScale(Math.abs(x1 - x0) + t, WALL * height, Math.abs(z1 - z0) + t);
      m.setPosition((x0 + x1) / 2, 0, (z0 + z1) / 2);
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n++, color);
    },
    end() {
      mesh.count = mirror.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    },
  };
}

function makeFloor() {
  const lights = COLORS.map(() => new THREE.Vector3());
  const material = new THREE.ShaderMaterial({
    uniforms: { lights: { value: lights }, colors: { value: COLORS } },
    transparent: true,
    vertexShader: `
      varying vec2 p;
      void main() { p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 lights[4]; uniform vec3 colors[4]; varying vec2 p;
      float grid(float size, float width) {
        vec2 g = abs(fract(p / size - 0.5) - 0.5) * size;
        vec2 w = fwidth(p);
        vec2 l = 1.0 - smoothstep(vec2(width), vec2(width) + w * 1.5, g);
        return max(l.x, l.y);
      }
      void main() {
        vec3 glow = vec3(0.0);
        for (int i = 0; i < 4; i++) {
          float d = distance(p, lights[i].xy);
          glow += colors[i] * lights[i].z * (0.5 / (1.0 + d * d * 0.09));
        }
        float major = grid(8.0, 0.05);
        float minor = grid(2.0, 0.02);
        vec3 c = vec3(0.004, 0.026, 0.036) + glow * 0.07;
        c += (vec3(0.01, 0.12, 0.155) + glow * 0.9) * major;
        c += (vec3(0.004, 0.035, 0.045) + glow * 0.35) * minor;
        gl_FragColor = vec4(c, 0.86);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), material);
  // O reflexo é desenhado antes e aparece através do chão.
  mesh.renderOrder = -1;
  return { mesh, light(i, x, z, power) { lights[i].set(x, z, power); } };
}

function makeBorder() {
  const group = new THREE.Group();
  const body = new THREE.MeshBasicMaterial({ color: '#06303b' });
  const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color('#2fd9f0').multiplyScalar(1.1) });
  const add = (w, h, d, x, y, z, material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    group.add(m);
  };
  for (const side of [-1, 1]) {
    add(W + 3, 1.6, 1.2, 0, 0.8, side * (H / 2 + 0.7), body);
    add(1.2, 1.6, H + 3, side * (W / 2 + 0.7), 0.8, 0, body);
    add(W + 1.4, 0.16, 0.22, 0, 1.68, side * (H / 2 + 0.7), strip);
    add(0.22, 0.16, H + 1.4, side * (W / 2 + 0.7), 1.68, 0, strip);
  }
  return group;
}

// Torres em volta da arena, vistas na página inicial.
function makeCity() {
  const n = 220;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
    fog: false,
    vertexShader: `
      varying vec3 q; varying vec3 size; varying float far;
      void main() {
        q = position;
        size = vec3(length(instanceMatrix[0]), length(instanceMatrix[1]), length(instanceMatrix[2]));
        vec4 v = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        far = -v.z; gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      varying vec3 q; varying vec3 size; varying float far;
      void main() {
        vec3 e = (0.5 - abs(vec3(q.x, q.y - 0.5, q.z))) * size;
        float a = min(max(e.x, e.y), min(max(e.y, e.z), max(e.x, e.z)));
        float line = 1.0 - smoothstep(0.08, 0.32, a);
        float rows = step(0.86, fract(q.y * size.y / 3.0)) * step(q.y, 0.94);
        vec3 c = vec3(0.004, 0.03, 0.04) + vec3(0.03, 0.42, 0.5) * line + vec3(0.02, 0.14, 0.17) * rows;
        gl_FragColor = vec4(mix(c, vec3(0.0007, 0.0033, 0.005), smoothstep(60.0, 230.0, far)), 1.0);
      }`,
  }), n);
  const m = new THREE.Matrix4();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 95 + rnd() * 110;
    const size = 6 + rnd() * 9;
    m.makeScale(size, 5 + rnd() ** 2 * 48, size);
    m.setPosition(Math.round(Math.cos(a) * d / 16) * 16, -6, Math.round(Math.sin(a) * d / 16) * 16);
    mesh.setMatrixAt(i, m);
  }
  mesh.frustumCulled = false;
  return mesh;
}

// Moto apontando para -z: rodas grandes com aros acesos e uma carenagem baixa.
function makeBike(color) {
  const bike = new THREE.Group();
  const lean = new THREE.Group();
  bike.add(lean);
  const shell = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.1) });
  const glow = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.6) });
  const white = new THREE.MeshBasicMaterial({ color: color.clone().lerp(new THREE.Color('#fff'), 0.7).multiplyScalar(2) });
  const part = (geometry, material, y, z) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(0, y, z);
    lean.add(m);
  };
  for (const z of [0, 2.7]) {
    part(new THREE.CylinderGeometry(0.72, 0.72, 0.8, 24).rotateZ(Math.PI / 2), shell, 0.76, z);
    for (const x of [-0.42, 0.42]) {
      part(new THREE.TorusGeometry(0.72, 0.09, 8, 28).rotateY(Math.PI / 2).translate(x, 0, 0), glow, 0.76, z);
    }
  }
  const side = new THREE.Shape();
  side.moveTo(-0.5, 0.9);
  side.quadraticCurveTo(0.3, 1.95, 1.5, 1.75);
  side.quadraticCurveTo(2.6, 1.7, 3.3, 1.15);
  side.lineTo(2.2, 0.6);
  side.lineTo(0.7, 0.55);
  side.closePath();
  const body = new THREE.ExtrudeGeometry(side, { depth: 0.9, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 2 });
  part(body.translate(0, 0, -0.45).rotateY(-Math.PI / 2), shell, 0, 0);
  part(new THREE.BoxGeometry(0.22, 0.12, 2.4), white, 1.92, 1.3);
  part(new THREE.BoxGeometry(1.35, 0.12, 1.9), glow, 1.05, 1.35);
  part(new THREE.BoxGeometry(0.8, 0.2, 0.14), white, 1.2, -0.62);
  lean.scale.setScalar(1.45); // maior que a parede, para se achar na arena
  bike.visible = false;
  return bike;
}

function makeSparks() {
  const position = new Float32Array(SPARKS * 3);
  const color = new Float32Array(SPARKS * 3);
  const tint = new Float32Array(SPARKS * 3);
  const speed = new Float32Array(SPARKS * 3);
  const life = new Float32Array(SPARKS);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 0.7, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.frustumCulled = false;
  let next = 0;
  const emit = (x, y, z, vx, vy, vz, c, time) => {
    const k = next * 3;
    position.set([x, y, z], k);
    speed.set([vx, vy, vz], k);
    tint.set([c.r * 3, c.g * 3, c.b * 3], k);
    life[next] = time;
    next = (next + 1) % SPARKS;
  };
  return {
    points,
    burst(x, z, c) {
      for (let i = 0; i < 260; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 4 + Math.random() ** 2 * 34;
        emit(x, 1, z, Math.cos(a) * v, 4 + Math.random() * 22, Math.sin(a) * v, c, 0.6 + Math.random() * 0.9);
      }
    },
    trail(x, z, dir, c) {
      for (let i = 0; i < 2; i++) {
        emit(x - DX[dir] * 3, 0.6, z - DY[dir] * 3, (Math.random() - 0.5) * 9 - DX[dir] * 12,
          Math.random() * 6, (Math.random() - 0.5) * 9 - DY[dir] * 12, c, 0.35);
      }
    },
    update(dt) {
      for (let i = 0; i < SPARKS; i++) {
        const k = i * 3;
        if (life[i] <= 0) { color[k] = color[k + 1] = color[k + 2] = 0; continue; }
        life[i] -= dt;
        speed[k + 1] -= 32 * dt;
        for (let a = 0; a < 3; a++) position[k + a] += speed[k + a] * dt;
        if (position[k + 1] < 0.1) { position[k + 1] = 0.1; speed[k + 1] *= -0.4; }
        const f = Math.min(1, Math.max(0, life[i]) * 2);
        for (let a = 0; a < 3; a++) color[k + a] = tint[k + a] * f;
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
  };
}
