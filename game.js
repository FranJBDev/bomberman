"use strict";

// ============ Constantes ============
const COLS = 13, ROWS = 11, TILE = 48;
const W = COLS * TILE, H = ROWS * TILE;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const EMPTY = 0, WALL = 1, BLOCK = 2;

// ============ Estado ============
let tiles, bombs, explosions, powerups, players, particles;
let state = 'menu';            // menu | playing | roundEnd | matchEnd
let round = 1, score = [0, 0];
let timer = 180, lastTime = 0, acc = 0;
let mode2P = false;            // false = vs IA, true = 2P local
let msgUntil = 0;

const keys = {};
addEventListener('keydown', e => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  keys[e.key] = true; // flechas / Enter mantienen su forma
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; keys[e.key] = false; });

// ============ Sonido (WebAudio, sin archivos) ============
// Los navegadores exigen un gesto del usuario antes de sonar: el
// AudioContext se crea/reanuda en el primer clic/tecla.
let audioCtx = null, soundOn = true;
function ensureAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* sin audio: el juego sigue */ }
}
function tone(freq, t0, dur, type, vol, slideTo) {
  if (!soundOn || !audioCtx) return;
  const t = audioCtx.currentTime + t0;
  const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g); g.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + dur + 0.02);
}
function noiseBurst(t0, dur, vol, freq) {
  if (!soundOn || !audioCtx) return;
  const t = audioCtx.currentTime + t0;
  const len = Math.floor(audioCtx.sampleRate * dur);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource(); src.buffer = buf;
  const filt = audioCtx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = freq;
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(filt); filt.connect(g); g.connect(audioCtx.destination);
  src.start(t);
}
const SFX = {
  place()  { tone(180, 0, 0.12, 'square', 0.12, 90); },
  boom()   { noiseBurst(0, 0.45, 0.5, 900); tone(90, 0, 0.35, 'sine', 0.4, 40); },
  power()  { tone(520, 0, 0.09, 'square', 0.14); tone(780, 0.08, 0.09, 'square', 0.14); tone(1040, 0.16, 0.14, 'square', 0.14); },
  pickup() { tone(660, 0, 0.08, 'triangle', 0.18); tone(990, 0.07, 0.12, 'triangle', 0.18); },
  die()    { tone(400, 0, 0.5, 'sawtooth', 0.18, 60); noiseBurst(0, 0.3, 0.25, 1200); },
  win()    { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.18, 'square', 0.16)); },
  lose()   { [392, 330, 262, 196].forEach((f, i) => tone(f, i * 0.15, 0.2, 'triangle', 0.18)); },
};
addEventListener('pointerdown', ensureAudio);
addEventListener('keydown', ensureAudio);
document.getElementById('soundBtn').addEventListener('click', e => {
  soundOn = !soundOn;
  e.target.textContent = soundOn ? '🔊' : '🔇';
  if (soundOn) { ensureAudio(); SFX.pickup(); }
});

// ============ Jugadores ============
function makePlayer(startGX, startGY, color, dark, isAI) {
  return {
    gx: startGX, gy: startGY,
    x: startGX * TILE + TILE/2, y: startGY * TILE + TILE/2,
    r: 15, speed: isAI ? 3.3 : 3.0, fire: 2, maxBombs: 1, activeBombs: 0,
    color, dark, isAI, alive: true, spawnShield: 1.2,
    prevX: startGX * TILE + TILE/2, prevY: startGY * TILE + TILE/2,
    ai: {
      dir: null, danger: false, target: null, repath: 0, stuckT: 0, stuck: false,
      lx: startGX * TILE + TILE/2, ly: startGY * TILE + TILE/2,
      lastPos: 0, lastX: null, lastY: null, stuckFrames: 0
    },
    animT: Math.random() * 10
  };
}

// ============ Mapa ============
function buildMap() {
  tiles = [];
  for (let y = 0; y < ROWS; y++) {
    const row = [];
    for (let x = 0; x < COLS; x++) {
      let t = EMPTY;
      if (x === 0 || y === 0 || x === COLS-1 || y === ROWS-1) t = WALL;
      else if (x % 2 === 0 && y % 2 === 0) t = WALL;
      else {
        const nearSpawn = (x <= 2 && y <= 2) || (x >= COLS-3 && y <= 2) ||
                          (x <= 2 && y >= ROWS-3) || (x >= COLS-3 && y >= ROWS-3);
        if (!nearSpawn && Math.random() < 0.72) t = BLOCK;
      }
      row.push(t);
    }
    tiles.push(row);
  }
  // esquinas de spawn siempre despejadas
  [[1,1],[2,1],[1,2],[2,2],[COLS-2,1],[COLS-3,1],[COLS-2,2],[COLS-3,2]].forEach(([x,y]) => tiles[y][x] = EMPTY);
}

// ============ Bombas y explosiones ============
function placeBomb(p) {
  if (!p.alive || p.activeBombs >= p.maxBombs) return;
  const gx = Math.floor(p.x / TILE), gy = Math.floor(p.y / TILE);
  if (bombs.some(b => b.gx === gx && b.gy === gy)) return;
  bombs.push({ gx, gy, x: gx*TILE + TILE/2, y: gy*TILE + TILE/2,
               fuse: 2.2, fire: p.fire, owner: p, ghost: true, done: false });
  p.activeBombs++;
  SFX.place();
}

function explodeBomb(b, time) {
  SFX.boom();
  const cells = [{ gx: b.gx, gy: b.gy }];
  const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
  for (const [dx, dy] of dirs) {
    for (let i = 1; i <= b.fire; i++) {
      const nx = b.gx + dx*i, ny = b.gy + dy*i;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) break;
      const t = tiles[ny][nx];
      if (t === WALL) break;
      cells.push({ gx: nx, gy: ny });
      if (t === BLOCK) { destroyBlock(nx, ny); break; }
    }
  }
  for (const c of cells) {
    explosions.push({ gx: c.gx, gy: c.gy, t: 0.55, max: 0.55 });
    // reacción en cadena
    const chain = bombs.find(o => o !== b && !o.done && o.gx === c.gx && o.gy === c.gy && o.fuse > 0.05);
    if (chain) chain.fuse = Math.min(chain.fuse, 0.08);
    // power-up destruido si la explosión lo toca — EXCEPTO los recién
    // revelados por ESTA explosión (t<0.05)
    const pu = powerups.find(p => p.gx === c.gx && p.gy === c.gy);
    if (pu && pu.t >= 0.05) pu.dead = true;
  }
  powerups = powerups.filter(p => !p.dead);
  // partículas
  for (let i = 0; i < 16; i++) {
    particles.push({ x: b.x, y: b.y,
      vx: (Math.random()-0.5)*260, vy: (Math.random()-0.5)*260,
      t: 0.45 + Math.random()*0.25, life: 0.7,
      color: ['#ffd166','#ff8c42','#e4572e'][i % 3], r: 3 + Math.random()*4 });
  }
}

function destroyBlock(gx, gy) {
  tiles[gy][gx] = EMPTY;
  if (Math.random() >= 0.55) return;
  const kinds = ['F', 'B', 'V'];
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  powerups.push({ gx, gy, kind, t: 0, dead: false });
  SFX.power();
}

// ============ Movimiento y colisiones ============
function isBlockedAt(px, py, p) {
  const pts = [[px-p.r, py-p.r],[px+p.r, py-p.r],[px-p.r, py+p.r],[px+p.r, py+p.r]];
  for (const [cx, cy] of pts) {
    const gx = Math.floor(cx / TILE), gy = Math.floor(cy / TILE);
    if (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) return true;
    if (tiles[gy][gx] !== EMPTY) return true;
    const bomb = bombs.find(b => !b.done && b.gx === gx && b.gy === gy);
    if (bomb) {
      if (bomb.owner === p && bomb.ghost && bodyOverlapsTile(p, gx, gy)) continue;
      return true;
    }
  }
  return false;
}

function bodyOverlapsTile(p, gx, gy) {
  return p.x + p.r > gx*TILE && p.x - p.r < (gx+1)*TILE &&
         p.y + p.r > gy*TILE && p.y - p.r < (gy+1)*TILE;
}

function movePlayer(p, dx, dy, dt) {
  if (!p.alive) return;
  p.prevX = p.x; p.prevY = p.y;
  const sp = p.speed * dt * 60;
  let mx = dx * sp, my = dy * sp;

  const cx = Math.floor(p.x / TILE)*TILE + TILE/2;
  const cy = Math.floor(p.y / TILE)*TILE + TILE/2;
  if (dx !== 0 && dy === 0) {
    const snap = (cy - p.y) * 0.6;
    if (Math.abs(snap) > 0 && !isBlockedAt(p.x, p.y + snap, p)) my = snap;
  }
  if (dy !== 0 && dx === 0) {
    const snap = (cx - p.x) * 0.6;
    if (Math.abs(snap) > 0 && !isBlockedAt(p.x + snap, p.y, p)) mx = snap;
  }

  const horiz = dx !== 0;
  const firstOk = horiz ? !isBlockedAt(p.x + mx, p.y, p) : !isBlockedAt(p.x, p.y + my, p);
  if (horiz) {
    if (firstOk) p.x += mx; else if (my !== 0 && !isBlockedAt(p.x, p.y + my, p)) p.y += my;
    if (my !== 0 && !isBlockedAt(p.x, p.y + my, p)) p.y += my;
  } else {
    if (firstOk) p.y += my; else if (mx !== 0 && !isBlockedAt(p.x + mx, p.y, p)) p.x += mx;
    if (mx !== 0 && !isBlockedAt(p.x + mx, p.y, p)) p.x += mx;
  }
  p.x = Math.max(p.r, Math.min(W - p.r, p.x));
  p.y = Math.max(p.r, Math.min(H - p.r, p.y));
  p.gx = Math.floor(p.x / TILE); p.gy = Math.floor(p.y / TILE);
}

function inExplosion(px, py) {
  const gx = Math.floor(px / TILE), gy = Math.floor(py / TILE);
  return explosions.some(e => e.gx === gx && e.gy === gy);
}

function neighborCoords(p, d) {
  if (d === 'up') return [p.gx, p.gy - 1];
  if (d === 'down') return [p.gx, p.gy + 1];
  if (d === 'left') return [p.gx - 1, p.gy];
  return [p.gx + 1, p.gy];
}

// ============ IA Mejorada ============
function inBounds(gx, gy) {
  return gx >= 0 && gy >= 0 && gx < COLS && gy < ROWS;
}

function isTileOpen(gx, gy) {
  if (!inBounds(gx, gy)) return false;
  if (tiles[gy][gx] !== EMPTY) return false;
  if (bombs.some(b => !b.done && b.gx === gx && b.gy === gy)) return false;
  return true;
}

function flameCellsFor(gx, gy, fire) {
  const cells = [{ gx, gy, hitBlock: false }];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (let i = 1; i <= fire; i++) {
      const nx = gx + dx * i, ny = gy + dy * i;
      if (!inBounds(nx, ny)) break;
      const t = tiles[ny][nx];
      if (t === WALL) break;
      if (t === BLOCK) {
        cells.push({ gx: nx, gy: ny, hitBlock: true });
        break;
      }
      cells.push({ gx: nx, gy: ny, hitBlock: false });
    }
  }
  return cells;
}

function buildDangerMap(extraBomb = null) {
  const active = bombs
    .filter(b => !b.done)
    .map(b => ({ gx: b.gx, gy: b.gy, fire: b.fire, fuse: b.fuse }));
  if (extraBomb) {
    active.push({ gx: extraBomb.gx, gy: extraBomb.gy, fire: extraBomb.fire, fuse: 2.2 });
  }

  for (let pass = 0; pass < active.length; pass++) {
    let changed = false;
    for (const b of active) {
      for (const c of flameCellsFor(b.gx, b.gy, b.fire)) {
        for (const other of active) {
          if (other === b) continue;
          if (other.gx === c.gx && other.gy === c.gy) {
            const chainFuse = Math.min(other.fuse, b.fuse + 0.08);
            if (chainFuse < other.fuse - 1e-4) {
              other.fuse = chainFuse;
              changed = true;
            }
          }
        }
      }
    }
    if (!changed) break;
  }

  const danger = new Map();
  const mark = (x, y, t) => {
    const key = x + ',' + y;
    if (!danger.has(key) || t < danger.get(key)) danger.set(key, t);
  };

  for (const e of explosions) mark(e.gx, e.gy, 0);
  for (const b of active) {
    for (const c of flameCellsFor(b.gx, b.gy, b.fire)) {
      mark(c.gx, c.gy, b.fuse);
    }
  }
  return danger;
}

function bfsFirstStep(sx, sy, isGoal, blockedSet) {
  if (isGoal(sx, sy)) return null;
  const startKey = sx + ',' + sy;
  const seen = new Set([startKey]);
  const prev = new Map();
  const q = [[sx, sy]];
  let goal = null;

  while (q.length) {
    const [x, y] = q.shift();
    if (isGoal(x, y)) { goal = [x, y]; break; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      const key = nx + ',' + ny;
      if (seen.has(key) || !isTileOpen(nx, ny)) continue;
      if (blockedSet && blockedSet.has(key) && key !== startKey) continue;
      seen.add(key);
      prev.set(key, [x, y]);
      q.push([nx, ny]);
    }
  }

  if (!goal) return null;
  let cur = goal;
  while (true) {
    const par = prev.get(cur[0] + ',' + cur[1]);
    if (!par) return null;
    if (par[0] === sx && par[1] === sy) break;
    cur = par;
  }

  const dx = cur[0] - sx, dy = cur[1] - sy;
  if (dx === 1) return 'right';
  if (dx === -1) return 'left';
  if (dy === 1) return 'down';
  if (dy === -1) return 'up';
  return null;
}

function hasSafeExit(sx, sy, dangerMap) {
  if (!dangerMap.has(sx + ',' + sy)) return true;
  return bfsFirstStep(sx, sy, (x, y) => !dangerMap.has(x + ',' + y), null) !== null;
}

function reachableSafeArea(x, y, dangerMap, limit = 16) {
  if (!isTileOpen(x, y) || dangerMap.has(x + ',' + y)) return 0;
  const seen = new Set([x + ',' + y]);
  const q = [[x, y]];
  let count = 0;
  while (q.length && count < limit) {
    const [cx, cy] = q.shift();
    count++;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy, key = nx + ',' + ny;
      if (!seen.has(key) && isTileOpen(nx, ny) && !dangerMap.has(key)) {
        seen.add(key);
        q.push([nx, ny]);
      }
    }
  }
  return count;
}

function scoreBombPlacement(p, enemy, dangerNow) {
  if (p.spawnShield > 0 || p.activeBombs >= p.maxBombs) return -Infinity;

  const simDanger = buildDangerMap({ gx: p.gx, gy: p.gy, fire: p.fire });
  if (!hasSafeExit(p.gx, p.gy, simDanger)) return -Infinity;

  const escapeDir = bfsFirstStep(p.gx, p.gy, (x, y) => !simDanger.has(x + ',' + y), dangerNow);
  if (!escapeDir) return -Infinity;

  const [ex, ey] = neighborCoords(p, escapeDir);
  if (reachableSafeArea(ex, ey, simDanger, 8) < 2) return -Infinity;

  let scoreVal = 0;
  const cells = flameCellsFor(p.gx, p.gy, p.fire);

  for (const c of cells) {
    if (c.hitBlock) scoreVal += 12;

    if (enemy && enemy.alive) {
      const distToEnemy = Math.abs(c.gx - enemy.gx) + Math.abs(c.gy - enemy.gy);
      if (c.gx === enemy.gx && c.gy === enemy.gy) scoreVal += 65;
      else if (distToEnemy <= 1) scoreVal += 35;
    }

    const pu = powerups.find(item => item.gx === c.gx && item.gy === c.gy && item.t >= 0.05);
    if (pu) scoreVal -= 20;
  }

  if (enemy && enemy.alive) {
    const enemyExits = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
      const nx = enemy.gx + dx, ny = enemy.gy + dy;
      return isTileOpen(nx, ny) && !simDanger.has(nx + ',' + ny);
    }).length;
    const manhattan = Math.abs(enemy.gx - p.gx) + Math.abs(enemy.gy - p.gy);
    if (manhattan <= 4 && enemyExits <= 1) scoreVal += 28;
  }

  return scoreVal;
}

function pickPursuitGoal(p, enemy) {
  const pu = powerups.find(item => Math.abs(item.gx - p.gx) + Math.abs(item.gy - p.gy) <= 5);
  if (pu) return (x, y) => x === pu.gx && y === pu.gy;

  if (!enemy || !enemy.alive) return null;

  const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => ({ x: enemy.gx + dx, y: enemy.gy + dy }))
    .filter(pt => isTileOpen(pt.x, pt.y));

  if (adj.length) {
    adj.sort((a, b) =>
      (Math.abs(a.x - p.gx) + Math.abs(a.y - p.gy)) -
      (Math.abs(b.x - p.gx) + Math.abs(b.y - p.gy))
    );
    const best = adj[0];
    return (x, y) => x === best.x && y === best.y;
  }

  return (x, y) => x === enemy.gx && y === enemy.gy;
}

function moveByDir(p, dir, dt) {
  if (dir === 'up') movePlayer(p, 0, -1, dt);
  else if (dir === 'down') movePlayer(p, 0, 1, dt);
  else if (dir === 'left') movePlayer(p, -1, 0, dt);
  else if (dir === 'right') movePlayer(p, 1, 0, dt);
}

function updateAI(p, enemy, dt) {
  if (!p || !p.alive) return;
  const ai = p.ai;
  ai.repath -= dt;
  ai.stuckT -= dt;

  const cumMove = Math.abs(p.x - (ai.lastX ?? p.x)) + Math.abs(p.y - (ai.lastY ?? p.y));
  ai.stuckFrames = cumMove < 1.5 ? (ai.stuckFrames || 0) + 1 : 0;
  ai.lastX = p.x;
  ai.lastY = p.y;

  if (ai.stuckT <= 0) {
    ai.stuckT = 0.5;
    ai.stuck = Math.abs(p.x - ai.lx) + Math.abs(p.y - ai.ly) < 5;
    ai.lx = p.x;
    ai.ly = p.y;
  }

  const danger = buildDangerMap();
  const hereKey = p.gx + ',' + p.gy;
  const dangerHere = danger.has(hereKey) || inExplosion(p.x, p.y);

  if (dangerHere) {
    ai.danger = true;
    const fleeDir = bfsFirstStep(p.gx, p.gy, (x, y) => !danger.has(x + ',' + y), danger)
      || bfsFirstStep(p.gx, p.gy, (x, y) => !danger.has(x + ',' + y), null);
    if (fleeDir) ai.dir = fleeDir;
    moveByDir(p, ai.dir, dt);
    return;
  }
  ai.danger = false;

  const bombScore = scoreBombPlacement(p, enemy, danger);
  if (bombScore >= 12) {
    placeBomb(p);
    const afterDanger = buildDangerMap();
    const escapeDir = bfsFirstStep(p.gx, p.gy, (x, y) => !afterDanger.has(x + ',' + y), afterDanger)
      || bfsFirstStep(p.gx, p.gy, (x, y) => !afterDanger.has(x + ',' + y), null);
    if (escapeDir) {
      ai.dir = escapeDir;
      ai.repath = 0.25;
      moveByDir(p, ai.dir, dt);
      return;
    }
  }

  if (ai.repath <= 0 || ai.stuck) {
    ai.repath = 0.25;
    const goalFn = pickPursuitGoal(p, enemy);
    let dir = goalFn ? bfsFirstStep(p.gx, p.gy, goalFn, danger) : null;

    if (!dir || ai.stuck) {
      const safeOpts = ['up', 'down', 'left', 'right'].filter(d => {
        const [nx, ny] = neighborCoords(p, d);
        return isTileOpen(nx, ny) && !danger.has(nx + ',' + ny);
      });
      if (safeOpts.length) {
        if (ai.stuck && safeOpts.length > 1) {
          const filtered = safeOpts.filter(d => d !== ai.dir);
          const pool = filtered.length ? filtered : safeOpts;
          dir = pool[Math.floor(Math.random() * pool.length)];
        } else {
          dir = safeOpts[Math.floor(Math.random() * safeOpts.length)];
        }
        ai.stuckFrames = 0;
      } else {
        dir = null;
      }
    }
    ai.dir = dir;
  }

  moveByDir(p, ai.dir, dt);
}

// ============ Entrada jugador ============
function humanInput(p1, p2, dt) {
  let dx = 0, dy = 0;
  if (keys['ArrowLeft']) dx -= 1; if (keys['ArrowRight']) dx += 1;
  if (keys['ArrowUp']) dy -= 1; if (keys['ArrowDown']) dy += 1;
  movePlayer(p1, dx, dy, dt);
  if (keys[' ']) placeBomb(p1);

  if (mode2P && p2) {
    let dx2 = 0, dy2 = 0;
    if (keys['a']) dx2 -= 1; if (keys['d']) dx2 += 1;
    if (keys['w']) dy2 -= 1; if (keys['s']) dy2 += 1;
    movePlayer(p2, dx2, dy2, dt);
    if (keys['f']) placeBomb(p2);
  }
}

// táctil (solo P1)
const touchDir = { up:false, down:false, left:false, right:false };
let touchBombHeld = false;
document.querySelectorAll('#touchPad [data-dir]').forEach(btn => {
  const d = btn.dataset.dir;
  const on = e => { e.preventDefault(); touchDir[d] = true; };
  const off = e => { e.preventDefault(); touchDir[d] = false; };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('pointercancel', off);
});
const tb = document.getElementById('touchBomb');
tb.addEventListener('pointerdown', e => { e.preventDefault(); touchBombHeld = true; });
tb.addEventListener('pointerup', () => touchBombHeld = false);
tb.addEventListener('pointerleave', () => touchBombHeld = false);

// ============ Power-ups recogidos ============
function collectPowerups(p) {
  for (const pu of powerups) {
    if (pu.gx === p.gx && pu.gy === p.gy) {
      pu.dead = true;
      SFX.pickup();
      if (pu.kind === 'F') p.fire = Math.min(6, p.fire + 1);
      if (pu.kind === 'B') p.maxBombs = Math.min(5, p.maxBombs + 1);
      if (pu.kind === 'V') p.speed = Math.min(4.6, p.speed + 0.35);
      for (let i = 0; i < 10; i++)
        particles.push({ x: pu.gx*TILE+TILE/2, y: pu.gy*TILE+TILE/2,
          vx: (Math.random()-0.5)*140, vy: -Math.random()*140,
          t: 0.5, life: 0.5, color: '#7bf1a8', r: 3 });
    }
  }
  powerups = powerups.filter(p => !p.dead);
}

// ============ Rondas / partida ============
function setMsg(text, secs) {
  document.getElementById('msg').innerHTML = text;
  msgUntil = performance.now() + (secs || 4) * 1000;
}
function updateHUD() {
  document.getElementById('score1').textContent = score[0];
  document.getElementById('score2').textContent = score[1];
  document.getElementById('roundNum').textContent = round;
  document.getElementById('timer').textContent = Math.max(0, Math.ceil(timer));
}
function newRound() {
  buildMap();
  bombs = []; explosions = []; powerups = []; particles = [];
  players = [
    makePlayer(1, 1, '#3fa7ff', '#1c5f9e', false),
    makePlayer(COLS-2, 1, '#ff5e4d', '#b03224', !mode2P)
  ];
  timer = 180;
  state = 'playing';
  document.getElementById('startBtn').textContent = 'Reiniciar ronda';
  setMsg(mode2P ? '¡Ronda ' + round + '! Jugador 1 vs Jugador 2. ¡A por ellos!' : '¡Ronda ' + round + '! Tú contra la IA. ¡No te quedes en la explosión!', 3);
  updateHUD();
}
function endRound(winnerIdx, reason) {
  if (state !== 'playing') return;
  score[winnerIdx]++;
  state = 'roundEnd';
  setTimeout(() => {
    if (score[winnerIdx] >= 3) {
      state = 'matchEnd';
      const names = mode2P ? ['¡Jugador 1 gana la partida! 🏆', '¡Jugador 2 gana la partida! 🏆']
                           : ['🏆 ¡GANAS LA PARTIDA! La IA ha sido derrotada.', '💥 La IA gana la partida. ¡Revancha!'];
      if (mode2P || winnerIdx === 0) SFX.win(); else SFX.lose();
      setMsg(names[winnerIdx] + ' Pulsa «Reiniciar partida» para jugar otra vez.', 9999);
      document.getElementById('startBtn').textContent = '¡A jugar!';
    } else {
      round++;
      newRound();
    }
    updateHUD();
  }, 2200);
  const who = mode2P ? (winnerIdx === 0 ? 'Jugador 1' : 'Jugador 2') : (winnerIdx === 0 ? '¡Tú ganas la ronda!' : 'La IA gana la ronda');
  setMsg(who + ' ' + reason + ' · Marcador ' + score[0] + ' – ' + score[1], 9999);
  updateHUD();
}
function killPlayer(idx, cause) {
  const p = players[idx];
  if (!p.alive) return;
  p.alive = false;
  SFX.die();
  for (let i = 0; i < 26; i++)
    particles.push({ x: p.x, y: p.y, vx: (Math.random()-0.5)*300, vy: (Math.random()-0.5)*300,
      t: 0.7, life: 0.7, color: p.color, r: 3 + Math.random()*4 });
  endRound(1 - idx, cause);
}

// ============ Update ============
function update(dt) {
  if (state !== 'playing') { updateParticles(dt); return; }

  timer -= dt;
  if (timer <= 0) { timer = 0; endRound(0, 'por tiempo (nadie explotó)'); }

  const [p1, p2] = players;

  let dx = 0, dy = 0;
  if (keys['ArrowLeft'] || touchDir.left) dx -= 1;
  if (keys['ArrowRight'] || touchDir.right) dx += 1;
  if (keys['ArrowUp'] || touchDir.up) dy -= 1;
  if (keys['ArrowDown'] || touchDir.down) dy += 1;
  movePlayer(p1, dx, dy, dt);
  if (keys[' '] || touchBombHeld) placeBomb(p1);

  if (mode2P) {
    let dx2 = 0, dy2 = 0;
    if (keys['a']) dx2 -= 1; if (keys['d']) dx2 += 1;
    if (keys['w']) dy2 -= 1; if (keys['s']) dy2 += 1;
    movePlayer(p2, dx2, dy2, dt);
    if (keys['f']) placeBomb(p2);
  } else {
    updateAI(p2, p1, dt);
  }

  for (const p of players) if (p.spawnShield > 0) p.spawnShield -= dt;

  for (const b of bombs) {
    if (b.ghost) {
      const o = b.owner;
      if (!bodyOverlapsTile(o, b.gx, b.gy)) b.ghost = false;
    }
  }

  for (const b of bombs) {
    b.fuse -= dt;
    if (b.fuse <= 0 && !b.done) { b.done = true; explodeBomb(b, dt); b.owner.activeBombs--; }
  }
  bombs = bombs.filter(b => !b.done);

  for (const e of explosions) e.t -= dt;
  explosions = explosions.filter(e => e.t > 0);

  for (const pu of powerups) pu.t += dt;
  for (const p of players) if (p.alive) collectPowerups(p);

  players.forEach((p, i) => {
    const ownGhostBomb = bombs.some(b => b.owner === p && b.ghost && b.gx === p.gx && b.gy === p.gy);
    if (p.alive && p.spawnShield <= 0 && !ownGhostBomb && inExplosion(p.x, p.y)) killPlayer(i, '💥 explotó');
  });

  updateParticles(dt);
  for (const p of players) p.animT += dt * 8;
  updateHUD();
}
function updateParticles(dt) {
  for (const pt of particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 260 * dt; pt.t -= dt; }
  particles = particles.filter(p => p.t > 0);
}

// ============ Dibujo ============
function drawTile(gx, gy) {
  const x = gx * TILE, y = gy * TILE, t = tiles[gy][gx];
  ctx.fillStyle = (gx + gy) % 2 === 0 ? '#2b1f4a' : '#271b44';
  ctx.fillRect(x, y, TILE, TILE);
  if (t === WALL) {
    ctx.fillStyle = '#5b4a86'; ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
    ctx.fillStyle = '#7d68b3'; ctx.fillRect(x + 3, y + 3, TILE - 6, 8);
    ctx.fillStyle = '#3d2f63'; ctx.fillRect(x + 3, y + TILE - 11, TILE - 6, 8);
  } else if (t === BLOCK) {
    ctx.fillStyle = '#a9743f'; ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
    ctx.fillStyle = '#c98d52'; ctx.fillRect(x + 3, y + 3, TILE - 6, 8);
    ctx.fillStyle = '#8a5a2e'; ctx.fillRect(x + 3, y + TILE - 11, TILE - 6, 8);
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 8, y + 14); ctx.lineTo(x + TILE - 8, y + 14);
    ctx.moveTo(x + 8, y + 30); ctx.lineTo(x + TILE - 8, y + 30); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
}

function drawBomb(b) {
  const pulse = 1 + Math.sin(performance.now() / 90) * 0.08;
  const r = 15 * pulse;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.fillStyle = '#191925';
  ctx.beginPath(); ctx.arc(0, 2, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a3a52';
  ctx.beginPath(); ctx.arc(-4, -3, r * 0.45, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#c9a45c'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(6, -20, 10, -18); ctx.stroke();
  const urgent = b.fuse < 0.6;
  if (!urgent || Math.floor(performance.now() / 70) % 2 === 0) {
    ctx.fillStyle = b.fuse < 0.6 ? '#ff5252' : '#ffd166';
    ctx.beginPath(); ctx.arc(11, -19, 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawExplosion(e) {
  const x = e.gx * TILE, y = e.gy * TILE;
  const life = e.t / e.max;
  const a = Math.min(1, life * 2.2);
  ctx.save();
  ctx.globalAlpha = a;
  const g = ctx.createRadialGradient(x+TILE/2, y+TILE/2, 4, x+TILE/2, y+TILE/2, TILE*0.62);
  g.addColorStop(0, '#fff3b0'); g.addColorStop(0.45, '#ffb340'); g.addColorStop(1, 'rgba(228,87,46,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x+TILE/2, y+TILE/2, TILE*0.62, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawPowerup(pu) {
  const x = pu.gx * TILE, y = pu.gy * TILE;
  const bob = Math.sin(pu.t * 5) * 2;
  const colors = { F: '#ff8c42', B: '#5eb1ff', V: '#7bf1a8' };
  ctx.save();
  ctx.translate(x + TILE/2, y + TILE/2 + bob);
  ctx.fillStyle = colors[pu.kind];
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(-15, -15, 30, 30, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#1d1430'; ctx.font = 'bold 19px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(pu.kind === 'B' ? '💣' : pu.kind, 0, 1);
  ctx.restore();
}

function drawPlayer(p) {
  if (!p.alive) return;
  const bob = Math.sin(p.animT) * 1.5;
  ctx.save();
  ctx.translate(p.x, p.y + bob);
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(0, 14, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.color;
  ctx.beginPath(); ctx.roundRect(-14, -8, 28, 24, 9); ctx.fill();
  ctx.fillStyle = p.dark;
  ctx.beginPath(); ctx.roundRect(-14, 8, 28, 8, 4); ctx.fill();
  ctx.fillStyle = '#ffe3c2';
  ctx.beginPath(); ctx.arc(0, -12, 12, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = p.color; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(0, -30); ctx.stroke();
  ctx.fillStyle = p.color;
  ctx.beginPath(); ctx.arc(0, -33, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#222';
  ctx.beginPath(); ctx.arc(-4.5, -13, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(4.5, -13, 2.2, 0, Math.PI * 2); ctx.fill();
  if (p.spawnShield > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -4, 24, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  if (!tiles) return;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTile(x, y);
  for (const pu of powerups) drawPowerup(pu);
  for (const b of bombs) drawBomb(b);
  for (const e of explosions) drawExplosion(e);
  for (const p of players) {
    if (p.alive) drawPlayer(p);
    else {
      ctx.save(); ctx.translate(p.x, p.y);
      ctx.strokeStyle = p.color; ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-13,-13); ctx.lineTo(13,13); ctx.moveTo(13,-13); ctx.lineTo(-13,13);
      ctx.stroke(); ctx.restore();
    }
  }
  for (const pt of particles) {
    ctx.globalAlpha = Math.max(0, pt.t / pt.life);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (state === 'menu') {
    ctx.fillStyle = 'rgba(13,9,26,.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#f2ede4'; ctx.textAlign = 'center';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('💣 BOMBERMAN', W/2, H/2 - 30);
    ctx.font = '19px sans-serif'; ctx.fillStyle = '#cfc6ea';
    ctx.fillText(mode2P ? 'Jugador 1: flechas + Espacio · Jugador 2: WASD + F' : 'Tú: flechas del cursor + Espacio contra la IA', W/2, H/2 + 8);
    ctx.fillText('Pulsa «¡A jugar!» para empezar', W/2, H/2 + 44);
  }
}

// ============ Bucle ============
function loop(ts) {
  requestAnimationFrame(loop);
  if (!lastTime) lastTime = ts;
  let dt = (ts - lastTime) / 1000;
  lastTime = ts;
  if (dt > 0.05) dt = 0.05;
  acc += dt;
  const step = 1/60;
  while (acc >= step) { update(step); acc -= step; }
  draw();
}

// ============ Botones ============
document.getElementById('startBtn').addEventListener('click', () => {
  if (state === 'playing') { round = Math.max(1, round); newRound(); return; }
  if (state === 'matchEnd' || state === 'roundEnd') { score = [0,0]; round = 1; }
  newRound();
});
document.getElementById('restartBtn').addEventListener('click', () => { score = [0,0]; round = 1; newRound(); });
document.getElementById('modeBtn').addEventListener('click', e => {
  mode2P = !mode2P;
  e.target.textContent = mode2P ? 'Modo: 2 jugadores local' : 'Modo: Tú vs IA';
  score = [0,0]; round = 1;
  if (state === 'menu') { buildMap(); bombs=[]; explosions=[]; powerups=[]; particles=[];
    players = [makePlayer(1,1,'#3fa7ff','#1c5f9e',false), makePlayer(COLS-2,1,'#ff5e4d','#b03224',!mode2P)]; }
  else newRound();
  updateHUD();
});

// ============ Arranque (menú con arena de fondo) ============
buildMap(); bombs = []; explosions = []; powerups = []; particles = [];
players = [makePlayer(1,1,'#3fa7ff','#1c5f9e',false), makePlayer(COLS-2,1,'#ff5e4d','#b03224',true)];
updateHUD();
requestAnimationFrame(loop);