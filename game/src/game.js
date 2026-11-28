// Turkey Run — The Great Escape.
// You are the turkey. Thanksgiving is coming, the farmer is behind you with a
// carving fork, and the farm gate — freedom — is 1,200 metres ahead. Jump the
// ovens, fences and knife blocks, duck the hanging cleavers, grab corn for
// points, and do not let the farmer close the gap: every stumble lets him
// lunge, and three lost feathers means caught.
//
// Plain canvas 2D, no assets, no network: everything is drawn from code.
// Screenshot protocol (used by shots.json): ?shot=start|play|end&seed=N
// renders one fixed scene instead of running the game.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;
const GROUND = 452;            // y of the ground line
const FREEDOM_M = 1200;        // metres to the farm gate
const PX_PER_M = 9;            // world pixels per metre

// --- deterministic random (mulberry32) --------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 7) || 7;
let rand = mulberry32(seed);

// --- tiny synth (WebAudio blips, no files) -----------------------------------
let audioCtx = null;
function blip(freq, dur, type = 'square', vol = 0.05, slide = 0) {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t); osc.stop(t + dur);
  } catch { /* audio is a garnish, never a blocker */ }
}
const sfx = {
  jump: () => blip(420, 0.14, 'square', 0.04, 260),
  corn: () => { blip(880, 0.07, 'sine', 0.05); setTimeout(() => blip(1320, 0.09, 'sine', 0.05), 45); },
  hit: () => blip(160, 0.22, 'sawtooth', 0.06, -90),
  win: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => blip(f, 0.16, 'triangle', 0.06), i * 110)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => setTimeout(() => blip(f, 0.18, 'triangle', 0.06), i * 120)),
};

// --- game state ---------------------------------------------------------------
const S = {
  mode: 'title',           // title | play | caught | escaped
  paused: false,
  time: 0,
  distance: 0,             // metres run
  score: 0,
  corn: 0,
  speed: 3.4,              // metres per second, ramps up
  turkey: { x: 300, y: GROUND, vy: 0, duck: false, runPhase: 0, invuln: 0 },
  farmerGap: 210,          // px behind the turkey; shrinks on stumbles
  obstacles: [],           // {kind, x, w, h}
  corns: [],               // {x, y, taken}
  particles: [],           // {x, y, vx, vy, life, kind}
  nextSpawn: 260,          // world px until the next obstacle
  shake: 0,
  best: Number(localStorage.getItem('turkey-run-best') || 0),
};

function reset() {
  rand = mulberry32(seed);
  S.mode = 'play';
  S.paused = false;
  S.distance = 0; S.score = 0; S.corn = 0;
  S.speed = 3.4;
  S.turkey = { x: 300, y: GROUND, vy: 0, duck: false, runPhase: 0, invuln: 0 };
  S.farmerGap = 210;
  S.obstacles = []; S.corns = []; S.particles = [];
  S.nextSpawn = 320;
  S.shake = 0;
}

// --- input ----------------------------------------------------------------------
const keys = new Set();
function pressJump() {
  if (S.mode === 'title') { reset(); return; }
  if (S.mode === 'caught' || S.mode === 'escaped') { S.mode = 'title'; return; }
  if (S.paused) return;
  const t = S.turkey;
  if (t.y >= GROUND - 0.5) { t.vy = -865; sfx.jump(); }
}
window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') pressJump();
  if (e.code === 'Enter') {
    if (S.mode !== 'play') pressJump();
  }
  if (e.code === 'KeyP' && S.mode === 'play') S.paused = !S.paused;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('pointerdown', () => pressJump());

// --- world building ---------------------------------------------------------------
const OBSTACLES = [
  { kind: 'oven', w: 74, h: 62 },
  { kind: 'knife', w: 64, h: 44 },
  { kind: 'fence', w: 84, h: 52 },
  { kind: 'cleaver', w: 58, h: 72 },   // hangs low from above: duck under it
];
function spawnAhead() {
  const pick = OBSTACLES[Math.floor(rand() * OBSTACLES.length)];
  const x = W + 80 + rand() * 120;
  S.obstacles.push({ ...pick, x });
  // a little corn trail after some obstacles, sometimes an arc over them
  if (rand() < 0.75) {
    const n = 3 + Math.floor(rand() * 3);
    const arc = rand() < 0.5;
    for (let i = 0; i < n; i++) {
      S.corns.push({
        x: x + pick.w + 46 + i * 44,
        y: arc ? GROUND - 96 - Math.sin((i / (n - 1)) * Math.PI) * 62 : GROUND - 52,
        taken: false,
      });
    }
  }
  const speedPressure = Math.min(190, S.distance * 0.11);
  S.nextSpawn = 340 + rand() * 300 - speedPressure;
}

// --- simulation -------------------------------------------------------------------
function burst(x, y, kind, n) {
  for (let i = 0; i < n; i++) {
    S.particles.push({
      x, y,
      vx: (rand() - 0.5) * 260,
      vy: -rand() * 240 - 40,
      life: 0.55 + rand() * 0.5,
      kind,
    });
  }
}

function stumble() {
  const t = S.turkey;
  t.invuln = 1.4;
  S.shake = 9;
  S.farmerGap -= 74;                       // the farmer lunges closer
  burst(t.x, t.y - 60, 'feather', 9);
  sfx.hit();
  if (S.farmerGap <= 26) return endRun(false);
}

function endRun(escaped) {
  S.mode = escaped ? 'escaped' : 'caught';
  if (escaped) sfx.win(); else sfx.lose();
  const finalScore = Math.floor(S.score);
  if (finalScore > S.best) {
    S.best = finalScore;
    localStorage.setItem('turkey-run-best', String(finalScore));
  }
}

function turkeyBox() {
  const t = S.turkey;
  const h = t.duck ? 40 : 62;
  return { x: t.x - 30, y: t.y - h, w: 66, h };
}

function update(dt) {
  S.time += dt;
  const t = S.turkey;
  const scroll = S.speed * PX_PER_M * dt;   // world px this frame

  // distance, score, difficulty ramp
  S.distance += S.speed * dt;
  S.score += S.speed * dt * 10;
  S.speed = Math.min(8.6, 3.4 + S.distance * 0.0042);
  if (S.distance >= FREEDOM_M) return endRun(true);

  // turkey physics: gravity, duck (fast-fall + low profile), run cycle
  t.duck = (keys.has('ArrowDown') || keys.has('KeyS')) && S.mode === 'play';
  t.vy += (t.duck && t.y < GROUND ? 3400 : 2050) * dt;
  t.y += t.vy * dt;
  if (t.y >= GROUND) { t.y = GROUND; t.vy = 0; }
  if (t.y >= GROUND) t.runPhase += dt * (6 + S.speed * 1.6);
  if (t.invuln > 0) t.invuln -= dt;

  // the farmer slowly loses ground while you run clean, and drifts back
  S.farmerGap = Math.min(215, S.farmerGap + dt * 7.5);

  // spawning
  S.nextSpawn -= scroll;
  if (S.nextSpawn <= 0) spawnAhead();

  // obstacles move with the world; collide as boxes (forgiving edges)
  const tb = turkeyBox();
  for (const o of S.obstacles) {
    o.x -= scroll;
    const oy = o.kind === 'cleaver' ? 326 : GROUND - o.h;
    const ob = { x: o.x + 7, y: oy + 4, w: o.w - 14, h: o.h - 6 };
    const hit = t.invuln <= 0 &&
      tb.x < ob.x + ob.w && tb.x + tb.w > ob.x &&
      tb.y < ob.y + ob.h && tb.y + tb.h > ob.y;
    if (hit) { o.x = -9999; stumble(); if (S.mode !== 'play') return; }
  }
  S.obstacles = S.obstacles.filter((o) => o.x > -140);

  // corn: collect for points
  for (const c of S.corns) {
    c.x -= scroll;
    if (!c.taken && Math.abs(c.x - t.x) < 46 && Math.abs(c.y - (t.y - 34)) < 52) {
      c.taken = true;
      S.corn += 1;
      S.score += 25;
      burst(c.x, c.y, 'spark', 6);
      sfx.corn();
    }
  }
  S.corns = S.corns.filter((c) => !c.taken && c.x > -60);

  // particles
  for (const p of S.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vy += 620 * dt; p.life -= dt;
  }
  S.particles = S.particles.filter((p) => p.life > 0);
  if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 26);
}

// --- drawing ------------------------------------------------------------------------
function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#ffd98e');
  sky.addColorStop(0.55, '#ffb35c');
  sky.addColorStop(1, '#f08a4b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // low sun
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(W - 170, 108, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255, 220, 150, 0.35)';
  ctx.beginPath(); ctx.arc(W - 170, 108, 66, 0, Math.PI * 2); ctx.fill();

  // far hills + barn silhouette (slow parallax from distance)
  const off = (S.distance * 14) % 480;
  ctx.fillStyle = '#d97b4a';
  for (let i = -1; i < 3; i++) {
    const x = i * 480 - off;
    ctx.beginPath();
    ctx.moveTo(x, GROUND);
    ctx.quadraticCurveTo(x + 240, GROUND - 190, x + 480, GROUND);
    ctx.closePath(); ctx.fill();
  }
  const barnX = 620 - ((S.distance * 30) % 1500);
  ctx.fillStyle = '#a33b2e';
  ctx.fillRect(barnX, GROUND - 128, 128, 128);
  ctx.beginPath();
  ctx.moveTo(barnX - 10, GROUND - 128); ctx.lineTo(barnX + 64, GROUND - 178); ctx.lineTo(barnX + 138, GROUND - 128);
  ctx.closePath(); ctx.fillStyle = '#7e2a20'; ctx.fill();
  ctx.fillStyle = '#f5e8d8';
  ctx.fillRect(barnX + 46, GROUND - 74, 36, 74);

  // fence line (faster parallax)
  const foff = (S.distance * PX_PER_M * 0.55) % 92;
  ctx.strokeStyle = '#8a5a33';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(0, GROUND - 66); ctx.lineTo(W, GROUND - 66); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, GROUND - 34); ctx.lineTo(W, GROUND - 34); ctx.stroke();
  ctx.fillStyle = '#77512e';
  for (let x = -foff; x < W; x += 92) ctx.fillRect(x, GROUND - 82, 9, 82);

  // ground
  ctx.fillStyle = '#9c6b3d';
  ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = '#7c4f27';
  ctx.fillRect(0, GROUND, W, 7);
  const goff = (S.distance * PX_PER_M) % 56;
  ctx.fillStyle = 'rgba(60, 35, 15, 0.35)';
  for (let x = -goff; x < W; x += 56) ctx.fillRect(x, GROUND + 26 + (x % 3) * 9, 22, 5);
}

function drawCorn(c) {
  ctx.save();
  ctx.translate(c.x, c.y + Math.sin(S.time * 3 + c.x * 0.05) * 3);
  ctx.rotate(0.5);
  ctx.fillStyle = '#ffcf3f';
  ctx.beginPath(); ctx.ellipse(0, 0, 9, 17, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#d99a16';
  ctx.lineWidth = 1.4;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(-8, i * 6); ctx.lineTo(8, i * 6); ctx.stroke();
  }
  ctx.fillStyle = '#58a34c';
  ctx.beginPath(); ctx.ellipse(-7, 12, 8, 4, -0.7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(7, 12, 8, 4, 0.7, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawObstacle(o) {
  const base = GROUND;
  ctx.save();
  ctx.translate(o.x, base);
  if (o.kind === 'oven') {
    ctx.fillStyle = '#3d3f45';
    ctx.fillRect(0, -o.h, o.w, o.h);
    ctx.fillStyle = '#232429';
    ctx.fillRect(8, -o.h + 10, o.w - 16, 30);
    ctx.fillStyle = '#ff7b39';
    ctx.fillRect(12, -o.h + 15, o.w - 24, 20);            // fire glow in the window
    ctx.fillStyle = '#c9ccd4';
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(14 + i * 22, -o.h + 50, 4, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#2c2e33';
    ctx.fillRect(-4, -o.h - 6, o.w + 8, 8);               // stovetop lip
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('HOT', o.w / 2, -o.h - 10);
  } else if (o.kind === 'knife') {
    ctx.fillStyle = '#8a5a33';                            // chopping block
    ctx.fillRect(0, -22, o.w, 22);
    ctx.fillStyle = '#6f4525';
    ctx.fillRect(0, -22, o.w, 5);
    ctx.save();                                           // the carving knife, blade down in the block
    ctx.translate(o.w / 2, -22);
    ctx.rotate(0.5);
    ctx.fillStyle = '#d7dbe2';
    ctx.beginPath();
    ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.lineTo(2, -34); ctx.quadraticCurveTo(0, -42, -3, -34);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5b3a22';
    ctx.fillRect(-4, -52, 8, 20);                         // handle
    ctx.restore();
  } else if (o.kind === 'fence') {
    ctx.fillStyle = '#a5713d';
    for (let i = 0; i < 3; i++) ctx.fillRect(6 + i * 28, -o.h, 10, o.h);
    ctx.fillRect(0, -o.h + 10, o.w, 8);
    ctx.fillRect(0, -o.h + 30, o.w, 8);
    ctx.fillStyle = '#8a5a33';
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(6 + i * 28, -o.h); ctx.lineTo(11 + i * 28, -o.h - 8); ctx.lineTo(16 + i * 28, -o.h); ctx.closePath(); ctx.fill(); }
  } else if (o.kind === 'cleaver') {
    // Hung from a rope at the top of the frame, blade low enough that a standing
    // turkey runs into it and a ducking one slips under. Drawn in absolute Y:
    // this branch undoes the ground translate the other obstacles use.
    ctx.save();
    ctx.translate(0, -base);
    const hangY = 326;                                    // blade top; blade is o.h tall
    ctx.strokeStyle = '#5b4632';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(o.w / 2, 0); ctx.lineTo(o.w / 2, hangY - 14); ctx.stroke();
    ctx.save();
    ctx.translate(o.w / 2, hangY - 14);
    ctx.rotate(Math.sin(S.time * 2.2 + o.x * 0.01) * 0.07);   // it swings, slightly
    ctx.fillStyle = '#5b3a22';                            // handle
    ctx.fillRect(-5, 0, 10, 16);
    ctx.fillStyle = '#d7dbe2';                            // blade
    ctx.fillRect(-26, 14, 52, o.h - 8);
    ctx.fillStyle = '#aeb4bf';
    ctx.fillRect(-26, 14 + o.h - 14, 52, 6);              // the edge
    ctx.restore();
    ctx.fillStyle = 'rgba(60, 30, 5, 0.85)';
    ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('DUCK!', o.w / 2, hangY + o.h + 22);
    ctx.restore();
  }
  ctx.restore();
}

function drawFarmer(x) {
  const base = GROUND;
  const bob = Math.sin(S.time * 11) * 4;
  ctx.save();
  ctx.translate(x, base + bob * 0.3);
  // legs (running)
  ctx.strokeStyle = '#3c4a6b';
  ctx.lineWidth = 9; ctx.lineCap = 'round';
  const lp = Math.sin(S.time * 11) * 16;
  ctx.beginPath(); ctx.moveTo(0, -52); ctx.lineTo(-8 + lp, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -52); ctx.lineTo(-8 - lp, 0); ctx.stroke();
  // body: overalls + shirt
  ctx.fillStyle = '#4a5f8f';
  ctx.fillRect(-17, -104, 34, 56);
  ctx.fillStyle = '#c9452c';
  ctx.fillRect(-19, -110, 38, 18);
  // arms, front one reaching with the carving fork
  ctx.strokeStyle = '#e8b48c';
  ctx.lineWidth = 8;
  ctx.beginPath(); ctx.moveTo(8, -100); ctx.lineTo(34, -84 + bob * 0.4); ctx.stroke();
  ctx.strokeStyle = '#d7dbe2';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(34, -84 + bob * 0.4); ctx.lineTo(58, -90 + bob * 0.4);
  ctx.moveTo(58, -90 + bob * 0.4); ctx.lineTo(66, -98 + bob * 0.4);
  ctx.moveTo(58, -90 + bob * 0.4); ctx.lineTo(67, -88 + bob * 0.4);
  ctx.stroke();
  // head + straw hat
  ctx.fillStyle = '#e8b48c';
  ctx.beginPath(); ctx.arc(0, -124, 15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8c35a';
  ctx.fillRect(-24, -136, 48, 6);
  ctx.fillRect(-13, -148, 26, 13);
  ctx.restore();
}

function drawTurkey() {
  const t = S.turkey;
  const blink = t.invuln > 0 && Math.floor(S.time * 14) % 2 === 0;
  ctx.save();
  ctx.translate(t.x, t.y);
  if (blink) ctx.globalAlpha = 0.35;
  const air = t.y < GROUND - 2;
  const legSwing = air ? 0.5 : Math.sin(t.runPhase) * 0.85;
  const duckK = t.duck && !air ? 1 : 0;

  // tail fan
  ctx.save();
  ctx.translate(-30, -44 + duckK * 12);
  const fan = ['#8a5a33', '#a5713d', '#c98d4b', '#a5713d', '#8a5a33'];
  fan.forEach((col, i) => {
    ctx.save();
    ctx.rotate(-0.85 + i * 0.42 + Math.sin(S.time * 6 + i) * 0.03);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.ellipse(-24, 0, 26, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  });
  ctx.restore();

  // legs
  ctx.strokeStyle = '#e8963c';
  ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-6, -18 + duckK * 8); ctx.lineTo(-6 + Math.sin(legSwing) * 15, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, -18 + duckK * 8); ctx.lineTo(10 - Math.sin(legSwing) * 15, 0); ctx.stroke();

  // body
  ctx.fillStyle = '#7c4f27';
  ctx.beginPath(); ctx.ellipse(0, -40 + duckK * 13, 36, 25 - duckK * 6, -0.12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#96682f';
  ctx.beginPath(); ctx.ellipse(3, -44 + duckK * 13, 27, 18 - duckK * 4, -0.12, 0, Math.PI * 2); ctx.fill();

  // wing (flaps hard in the air)
  const flap = air ? Math.sin(S.time * 26) * 0.55 : Math.sin(t.runPhase * 0.5) * 0.12;
  ctx.save();
  ctx.translate(2, -44 + duckK * 12);
  ctx.rotate(flap);
  ctx.fillStyle = '#5f3d1f';
  ctx.beginPath(); ctx.ellipse(-4, 4, 19, 10, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // neck + head
  const bob = air ? 0 : Math.sin(t.runPhase * 2) * 2.4;
  ctx.strokeStyle = '#7c4f27';
  ctx.lineWidth = 11;
  ctx.beginPath(); ctx.moveTo(26, -52 + duckK * 14); ctx.quadraticCurveTo(38, -64 + duckK * 10, 40, -72 + duckK * 8 + bob); ctx.stroke();
  ctx.fillStyle = '#8a5a33';
  ctx.beginPath(); ctx.arc(42, -74 + duckK * 8 + bob, 11.5, 0, Math.PI * 2); ctx.fill();
  // eye (wide, determined)
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(46, -77 + duckK * 8 + bob, 4.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1d130a';
  ctx.beginPath(); ctx.arc(47.5, -77 + duckK * 8 + bob, 2.4, 0, Math.PI * 2); ctx.fill();
  // beak
  ctx.fillStyle = '#f2a007';
  ctx.beginPath();
  ctx.moveTo(52, -76 + duckK * 8 + bob); ctx.lineTo(66, -72 + duckK * 8 + bob); ctx.lineTo(52, -69 + duckK * 8 + bob);
  ctx.closePath(); ctx.fill();
  // wattle
  ctx.fillStyle = '#d63c2f';
  ctx.beginPath(); ctx.ellipse(50, -64 + duckK * 8 + bob, 3.6, 6.5, 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawParticles() {
  for (const p of S.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.8));
    if (p.kind === 'feather') {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.x * 0.05 + S.time * 3);
      ctx.fillStyle = '#e8dcc8';
      ctx.beginPath(); ctx.ellipse(0, 0, 8, 3.4, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#ffe066';
      ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function panel(x, y, w, h, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fill();
}

function drawHud() {
  // score + corn, top-left
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(30, 18, 8, 0.55)';
  ctx.beginPath(); ctx.roundRect(14, 12, 252, 62, 10); ctx.fill();
  ctx.fillStyle = '#fff7e8';
  ctx.font = 'bold 21px "Avenir Next", sans-serif';
  ctx.fillText(`SCORE ${Math.floor(S.score)}`, 26, 40);
  ctx.font = '15px "Avenir Next", sans-serif';
  ctx.fillStyle = '#ffd98e';
  ctx.fillText(`🌽 ${S.corn} corn`, 26, 63);
  ctx.fillText(`${Math.floor(S.distance)} m`, 128, 63);

  // freedom progress, top-centre
  const pw = 330;
  ctx.fillStyle = 'rgba(30, 18, 8, 0.55)';
  ctx.beginPath(); ctx.roundRect(W / 2 - pw / 2, 12, pw, 34, 10); ctx.fill();
  ctx.fillStyle = '#58a34c';
  const frac = Math.min(1, S.distance / FREEDOM_M);
  if (frac > 0.01) { ctx.beginPath(); ctx.roundRect(W / 2 - pw / 2 + 4, 16, (pw - 8) * frac, 26, 7); ctx.fill(); }
  ctx.fillStyle = '#fff7e8';
  ctx.font = 'bold 14px "Avenir Next", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`FREEDOM GATE — ${Math.max(0, Math.ceil(FREEDOM_M - S.distance))} m to go`, W / 2, 35);
  ctx.textAlign = 'left';

  // farmer gap meter, top-right: how close dinner is
  ctx.fillStyle = 'rgba(30, 18, 8, 0.55)';
  ctx.beginPath(); ctx.roundRect(W - 216, 12, 202, 34, 10); ctx.fill();
  ctx.fillStyle = S.farmerGap < 90 ? '#ff7a66' : '#ffd98e';
  ctx.font = 'bold 13.5px "Avenir Next", sans-serif';
  const gapM = Math.max(0, Math.round(S.farmerGap / PX_PER_M));
  ctx.fillText(S.farmerGap < 90 ? `⚠ FARMER: ${gapM} m — RUN!` : `Farmer: ${gapM} m behind`, W - 202, 35);
}

function drawTitle() {
  drawBackground();
  // the chase, frozen as a poster: farmer left, turkey mid-stride right
  S.turkey.x = 560; S.turkey.y = GROUND; S.turkey.runPhase = 2.2;
  drawFarmer(300);
  drawTurkey();
  panel(W / 2 - 330, 64, 660, 218, 'rgba(24, 14, 6, 0.78)');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffb224';
  ctx.font = 'bold 58px "Avenir Next", sans-serif';
  ctx.fillText('TURKEY RUN', W / 2, 138);
  ctx.fillStyle = '#fff7e8';
  ctx.font = 'bold 21px "Avenir Next", sans-serif';
  ctx.fillText('THE GREAT ESCAPE', W / 2, 172);
  ctx.font = '16.5px "Avenir Next", sans-serif';
  ctx.fillStyle = '#f0ddba';
  ctx.fillText('Thanksgiving is coming. The farmer has a fork with your name on it.', W / 2, 208);
  ctx.fillText(`Run ${FREEDOM_M} m to the farm gate. Jump the ovens, fences and knife blocks,`, W / 2, 232);
  ctx.fillText('duck the cleavers, grab the corn — and never let him close the gap.', W / 2, 254);
  ctx.fillStyle = '#ffb224';
  ctx.font = 'bold 19px "Avenir Next", sans-serif';
  ctx.fillText('Press SPACE or click to run', W / 2, 330);
  if (S.best > 0) {
    ctx.fillStyle = '#f0ddba';
    ctx.font = '15px "Avenir Next", sans-serif';
    ctx.fillText(`Best score: ${S.best}`, W / 2, 358);
  }
  ctx.textAlign = 'left';
}

function drawEnd(escaped) {
  drawBackground();
  S.turkey.x = 480;
  if (escaped) {
    S.turkey.y = GROUND; S.turkey.runPhase = 5.2;
    drawTurkey();
    // open gate ahead
    ctx.fillStyle = '#6f4525';
    ctx.fillRect(700, GROUND - 130, 12, 130);
    ctx.fillRect(856, GROUND - 130, 12, 130);
    ctx.save();
    ctx.translate(700, GROUND - 130); ctx.rotate(-0.5);
    ctx.fillStyle = '#8a5a33'; ctx.fillRect(0, 0, 150, 10);
    ctx.fillRect(0, 44, 150, 10);
    ctx.restore();
  } else {
    // caught: the farmer finally has his bird (gently, by the tail feathers)
    drawFarmer(392);
    S.turkey.y = GROUND; S.turkey.runPhase = 0;
    drawTurkey();
  }
  panel(W / 2 - 300, 70, 600, 208, 'rgba(24, 14, 6, 0.8)');
  ctx.textAlign = 'center';
  ctx.fillStyle = escaped ? '#3ecf6e' : '#ff7a66';
  ctx.font = 'bold 50px "Avenir Next", sans-serif';
  ctx.fillText(escaped ? 'ESCAPED!' : 'CAUGHT!', W / 2, 138);
  ctx.fillStyle = '#fff7e8';
  ctx.font = '17px "Avenir Next", sans-serif';
  ctx.fillText(escaped
    ? 'You cleared the farm gate with feathers to spare. No gravy today.'
    : 'The farmer got his Thanksgiving after all. The corn was worth it.', W / 2, 176);
  ctx.font = 'bold 20px "Avenir Next", sans-serif';
  ctx.fillText(`Score ${Math.floor(S.score)} · ${Math.floor(S.distance)} m · 🌽 ${S.corn}`, W / 2, 214);
  ctx.font = '15px "Avenir Next", sans-serif';
  ctx.fillStyle = '#f0ddba';
  ctx.fillText(`Best score: ${S.best}`, W / 2, 240);
  ctx.fillStyle = '#ffb224';
  ctx.font = 'bold 18px "Avenir Next", sans-serif';
  ctx.fillText('Press SPACE or click to play again', W / 2, 330);
  ctx.textAlign = 'left';
}

function render() {
  ctx.save();
  if (S.shake > 0) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);
  if (S.mode === 'title') {
    drawTitle();
  } else if (S.mode === 'caught' || S.mode === 'escaped') {
    drawEnd(S.mode === 'escaped');
  } else {
    drawBackground();
    for (const c of S.corns) drawCorn(c);
    for (const o of S.obstacles) drawObstacle(o);
    drawFarmer(S.turkey.x - S.farmerGap - 46);
    drawTurkey();
    drawParticles();
    drawHud();
    if (S.paused) {
      panel(W / 2 - 130, H / 2 - 44, 260, 88, 'rgba(24, 14, 6, 0.8)');
      ctx.fillStyle = '#fff7e8';
      ctx.font = 'bold 30px "Avenir Next", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', W / 2, H / 2 + 10);
      ctx.textAlign = 'left';
    }
  }
  ctx.restore();
}

// --- fixed scenes for screenshots (?shot=start|play|end) --------------------------
function shotScene(name) {
  rand = mulberry32(seed);
  S.distance = 0; S.score = 0; S.corn = 0; S.obstacles = []; S.corns = []; S.particles = [];
  if (name === 'start') { S.mode = 'title'; return; }
  if (name === 'end') {
    S.mode = 'caught';
    S.score = 1875; S.distance = 486; S.corn = 14; S.best = Math.max(S.best, 1875);
    return;
  }
  // play: a mid-run moment — turkey leaping an oven, cleaver ahead, corn arc above
  S.mode = 'play';
  S.distance = 342; S.score = 1240; S.corn = 8; S.speed = 4.8;
  S.farmerGap = 168;
  S.turkey.x = 330; S.turkey.y = GROUND - 118; S.turkey.vy = -160; S.turkey.runPhase = 3.4;
  S.obstacles = [
    { kind: 'oven', w: 74, h: 62, x: 306 },
    { kind: 'cleaver', w: 58, h: 72, x: 700 },
    { kind: 'fence', w: 84, h: 52, x: 856 },
  ];
  S.corns = [0, 1, 2, 3].map((i) => ({
    x: 420 + i * 46,
    y: GROUND - 150 - Math.sin((i / 3) * Math.PI) * 54,
    taken: false,
  }));
  S.time = 2.4;
}

// --- main loop ----------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  if (S.mode === 'play' && !S.paused) update(dt);
  else if (S.mode === 'title' || S.mode === 'caught' || S.mode === 'escaped') S.time += dt;
  render();
  requestAnimationFrame(frame);
}

const shot = params.get('shot');
if (shot) {
  shotScene(shot);
  render();
} else {
  requestAnimationFrame(frame);
}



