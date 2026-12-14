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
    ai: { dir: null, danger: false, target: null, repath: 0, stuckT: 0, lx: 0, ly: 0, lastPos: 0, lastX: null, lastY: null, stuckFrames: 0 },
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
               fuse: 2.2, fire: p.fire, owner: p, ghost: true });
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
    const chain = bombs.find(o => o !== b && o.gx === c.gx && o.gy === c.gy && o.fuse > 0.05);
    if (chain) chain.fuse = Math.min(chain.fuse, 0.08);
    // power-up destruido si la explosión lo toca — EXCEPTO los recién
    // revelados por ESTA explosión (t<0.05): antes, el bucle destruía en
    // el mismo frame al power-up que destroyBlock acababa de crear en la
    // casilla del bloque rompido, y nadie veía nunca ninguno (bug
    // confirmado: el test llamaba destroyBlock() a secas, sin pasar por
    // explodeBomb(), y el spawn parecía correcto al 55%).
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
  // 55% de que un bloque esconda power-up (antes era solo ~40% y aun así
  // se sentía escaso: ahora sale bastante más seguido).
  if (Math.random() >= 0.55) return;
  const kinds = ['F', 'B', 'V'];
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  powerups.push({ gx, gy, kind, t: 0 });
  SFX.power(); // ¡ha salido un power-up!
}

// ============ Movimiento y colisiones ============
function isBlockedAt(px, py, p) {
  // esquinas del cuerpo
  const pts = [[px-p.r, py-p.r],[px+p.r, py-p.r],[px-p.r, py+p.r],[px+p.r, py+p.r]];
  for (const [cx, cy] of pts) {
    const gx = Math.floor(cx / TILE), gy = Math.floor(cy / TILE);
    if (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) return true;
    if (tiles[gy][gx] !== EMPTY) return true;
    const bomb = bombs.find(b => b.gx === gx && b.gy === gy);
    if (bomb) {
      if (bomb.owner === p && bomb.ghost) {
        // Fantasma mientras el CUERPO del dueño siga pisando la casilla:
        // puede salir en cualquier dirección (también corregir una
        // alineación hacia el centro). En cuanto nadie pisa la casilla,
        // update() la vuelve sólida: ya no se puede reentrar, pero nadie
        // puede quedar atrapado dentro porque la solidificación exige
        // que el cuerpo haya abandonado la casilla.
        if (bodyOverlapsTile(p, gx, gy)) continue;
      }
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
  // alineación suave con el centro de la casilla para giros de 90°
  // SOLO si esa alineación no es bloqueada: antes, al intentar bajar,
  // el "snap" lateral empujaba contra una esquina sólida y el eje Y
  // también quedaba bloqueado → la IA "huía" quedándose quieta y
  // explotaba en su propia bomba a los ~1,9 s de plantarla.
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
  // Intentar eje principal primero; si está bloqueado, intentar el otro
  // (deslizamiento junto a esquinas): antes un eje bloqueado anulaba el otro.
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
  // Por CENTRO del jugador, no por píxel de "posición": el cuerpo ocupa
  // r=15 px, así que estar "a 2 px del borde" de una casilla en llamas
  // ya es estar dentro del fuego. Usar solo floor(px/TILE) dejaba vivas
  // a medias: la IA moría con px a 2 px de la casilla explosiva.
  const gx = Math.floor(px / TILE), gy = Math.floor(py / TILE);
  return explosions.some(e => e.gx === gx && e.gy === gy);
}

// ============ IA ============
function dangerMap() {
  // casillas peligrosas: explosiones activas + bombas a punto de explotar (alcance estimado)
  const danger = new Set();
  const add = (x, y) => danger.add(x + ',' + y);
  for (const e of explosions) add(e.gx, e.gy);
  for (const b of bombs) {
    // Toda bomba es peligro desde que se pone: con mecha de 2,2 s la IA
    // necesita verla desde el primer instante para huir a tiempo.
    if (b.fuse > 2.3) continue;
    add(b.gx, b.gy);
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      for (let i = 1; i <= b.fire; i++) {
        const nx = b.gx + dx*i, ny = b.gy + dy*i;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) break;
        const t = tiles[ny][nx];
        if (t === WALL) break;
        add(nx, ny);
        if (t === BLOCK) break;
      }
    }
  }
  return danger;
}

function passable(gx, gy, self) {
  if (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) return false;
  // Solo casillas vacías: antes los bloques marrones contaban como
  // transitables en el BFS y la IA intentaba atravesarlos, se atascaba
  // y moría en su propia esquina.
  if (tiles[gy][gx] !== EMPTY) return false;
  if (bombs.some(b => b.gx === gx && b.gy === gy)) return false;
  return true;
}

// ¿Puede la IA salir de esta casilla (donde plantaría la bomba) hasta una
// casilla fuera de `sim`? BFS en la rejilla real: la propia casilla cuenta
// como punto de partida (aunque la bomba esté ahí), el resto de casillas
// deben estar libres de pared/bomba. Sin esto, la IA nunca se atrevía a soltar.
function hasEscape(gx, gy, sim, dangerNow) {
  // BFS desde la casilla de planta: solo se expande por casillas
  // físicamente transitables (vacías y sin bomba). Acierta si se puede
  // llegar a una casilla FUERA de `sim` (segura) atravesando el radio.
  // Antes aceptaba cualquier vecino fuera de sim aunque tuviera bomba o
  // fuera explosión activa → la IA "creía" que podía huir y moría.
  // `dangerNow` rechaza casillas ya peligrosas por explosiones/bombas
  // existentes (el radio de la bomba nueva aún no está en el mapa).
  const seen = new Set([gx + ',' + gy]);
  const q = [[gx, gy]];
  while (q.length) {
    const [x, y] = q.shift();
    if (!sim.has(x + ',' + y)) return true;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (seen.has(k) || !passable(nx, ny)) continue;
      if (dangerNow && dangerNow.has(k)) continue;
      seen.add(k); q.push([nx, ny]);
    }
  }
  return false;
}

// Distancia BFS desde una casilla hasta la casilla segura más cercana
// (fuera de `sim`). Infinity si no hay ruta. La casilla inicial cuenta
// como origen aunque esté dentro de `sim`.
function distToSafe(start, sim) {
  const [sx, sy] = start;
  if (!sim.has(sx + ',' + sy)) return 0;
  const dist = new Map([[sx + ',' + sy, 0]]);
  const q = [[sx, sy]];
  while (q.length) {
    const [x, y] = q.shift();
    const d = dist.get(x + ',' + y);
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (dist.has(k) || !passable(nx, ny)) continue;
      if (!sim.has(k)) return d + 1;
      dist.set(k, d + 1); q.push([nx, ny]);
    }
  }
  return Infinity;
}

// Primer paso de una ruta BFS desde (sx,sy) hasta la casilla más cercana
// que cumpla isGoal. La casilla origen es transitable aunque esté bloqueada
// (p. ej. la casilla de la propia bomba fantasma recién puesta).
function firstStepTo(sx, sy, isGoal, avoid, allowDangerThrough) {
  if (isGoal(sx, sy)) return null;
  const prev = new Map(), q = [[sx, sy]];
  const seen = new Set([sx + ',' + sy]);
  let found = null;
  while (q.length) {
    const [x, y] = q.shift();
    if (isGoal(x, y)) { found = [x, y]; break; }
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      if (seen.has(k)) continue;
      // Solo casillas vacías y sin bomba: la excepción anterior dejaba pasar
      // incluso bloques marrones como primer paso y la IA se quedaba
      // empujando contra el bloque hasta explotar su propia bomba.
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      if (tiles[ny][nx] !== EMPTY) continue;
      if (bombs.some(b => b.gx === nx && b.gy === ny)) continue;
      // Por defecto NO se atraviesa peligro ajeno (`avoid`). Con
      // allowDangerThrough (huida de la PROPIA bomba) sí se cruza el
      // radio propio `sim` —es la única salida— pero las llamadas
      // pasan `danger` como avoid SOLO cuando procede; ver usos.
      // El origen puede estar en `avoid` (p. ej. casilla propia dentro
      // del radio simulado): no bloquear el PRIMER paso por eso, o el
      // BFS nunca sale y la IA no planta jamás (bug confirmado por
      // simulación: escapeDirCheck siempre null).
      if (avoid && avoid.has(k) && !allowDangerThrough && !(x === sx && y === sy)) continue;
      seen.add(k); prev.set(k, [x, y]); q.push([nx, ny]);
    }
  }
  if (!found) return null;
  // Reconstruir hasta el hijo directo del origen y devolver ESA dirección.
  // BUG histórico: `par` es el padre de `cur`, no el primer paso; al
  // terminar el bucle par era el origen y dx/dy salían 0 → siempre null
  // salvo rutas de 1 paso. Por eso la IA nunca plantaba (escapeDirCheck
  // siempre null en simulación) aunque hasEscape dijera que sí había salida.
  let cur = found;
  while (true) {
    const par = prev.get(cur[0] + ',' + cur[1]);
    if (!par) return null;
    if (par[0] === sx && par[1] === sy) break;
    cur = par;
  }
  const dx = cur[0] - sx, dy = cur[1] - sy;
  if (dx === 1) return 'right'; if (dx === -1) return 'left';
  if (dy === 1) return 'down'; if (dy === -1) return 'up';
  return null;
}

function findPath(sx, sy, isGoal, avoid) {
  // BFS en rejilla; devuelve la primera dirección, o null si ya está en objetivo
  if (isGoal(sx, sy)) return null;
  const prev = new Map(), q = [[sx, sy]];
  const seen = new Set([sx + ',' + sy]);
  let found = null;
  while (q.length) {
    const [x, y] = q.shift();
    if (isGoal(x, y)) { found = [x, y]; break; }
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
      const puHere = powerups.some(p => p.gx === nx && p.gy === ny);
      // `avoid` (radio de bombas activas): la persecución NUNCA debe
      // pisar peligro solo porque el destino esté al otro lado.
      if (avoid && avoid.has(k)) continue;
      if (!seen.has(k) && (passable(nx, ny) || puHere)) {
        seen.add(k); prev.set(k, [x, y]); q.push([nx, ny]);
      }
    }
  }
  if (!found) return 'none';
  // reconstruir hasta el hijo directo del origen (mismo bug que en
  // firstStepTo: usar al padre como primer paso devolvía siempre 'none'
  // excepto rutas de 1 paso → la IA "perseguía" en falso y vagaba
  // entrando en radios de bombas activas).
  let cur = found;
  while (true) {
    const par = prev.get(cur[0] + ',' + cur[1]);
    if (!par) return 'none';
    if (par[0] === sx && par[1] === sy) break;
    cur = par;
  }
  const dx = cur[0] - sx, dy = cur[1] - sy;
  if (dx === 1) return 'right'; if (dx === -1) return 'left';
  if (dy === 1) return 'down'; if (dy === -1) return 'up';
  return 'none';
}

function updateAI(p, enemy, dt) {
  const ai = p.ai;
  ai.repath -= dt;
  ai.stuckT -= dt;
  ai.stuckFrames = (ai.stuckFrames || 0) + 1;
  const moved = Math.abs(p.x - ai.lx) + Math.abs(p.y - ai.ly);
  const movedCum = Math.abs(p.x - ai.lastX) + Math.abs(p.y - ai.lastY);
  if (movedCum < 2) ai.stuckFrames++; else ai.stuckFrames = 0;
  ai.lastX = p.x; ai.lastY = p.y;
  if (ai.stuckT <= 0) { ai.stuckT = 0.6; ai.stuck = moved < 6; ai.lx = p.x; ai.ly = p.y; }
  // Si lleva >1s sin moverse de verdad, fuerzo una dirección libre ya:
  // sin esto la IA se quedaba "empujando" una esquina/bloque hasta morir.
  if (ai.stuckFrames > 60) {
    const free = ['up','down','left','right'].filter(dcheck => {
      const [nx, ny] = neighborCoords(p, dcheck);
      return nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS &&
             tiles[ny][nx] === EMPTY &&
             !bombs.some(b => b.gx === nx && b.gy === ny);
    });
    if (free.length) { ai.dir = free[Math.floor(Math.random() * free.length)]; ai.stuckFrames = 0; }
  }

  const danger = dangerMap();
  // dangerMap() YA incluye el radio completo de TODA bomba activa
  // (fuse <= 2.3 cubre la mecha entera de 2,2 s). El peligroso invento
  // anterior (`dangerSoon` solo a <1,0 s) hacía que la IA, tras huir a
  // una casilla segura, volviera a vagar/perseguir DENTRO del radio de
  // su propia bomba recién puesta y muriera a los ~3,4 s cuando esa
  // bomba (o la segunda, en cadena) explotaba. Confirmado con traza:
  // la explosión letal era la suya, plantada en otra casilla.
  // Por eso dangerSoon == danger: memoria total mientras haya bomba viva.
  const dangerSoon = danger;
  // ¡Fuego activo = peligro SIEMPRE, y el BFS de huida lo AVOIDea de verdad!
  // dangerMap() ya mete las explosiones en `danger`, pero la huida llamaba
  // a firstStepTo SIN avoid, así que "huía" atravesando llamas y moría
  // dentro de ellas (traza: peligro=false/dir=left cruzando (10,2) en fuego).
  // Ahora: peligro de huida = danger ∪ fuego activo, y avoid = ese mismo
  // conjunto. Cruzar el radio de la PROPIA bomba aún sin explotar sí está
  // permitido porque esa bomba NO está en `danger` hasta que explota...
  // salvo que ya esté en el mapa de peligro: en ese caso el primer paso
  // desde el origen queda exento (ver firstStepTo).
  const fireSet = new Set(explosions.map(e => e.gx + ',' + e.gy));
  const dangerAll = new Set([...danger, ...fireSet]);
  const inDanger = dangerAll.has(p.gx + ',' + p.gy) || inExplosion(p.x, p.y);
  // ¡Bomba bajo los pies! huir YA, sin esperar al plan de ruta.
  const onOwnBomb = bombs.some(b => b.gx === p.gx && b.gy === p.gy);
  // NOTA: no hay atajo "vecina segura inmediata" ni "salida aleatoria si
  // estoy atascado": ambas elegían direcciones sin ruta completa y la IA
  // moría a los ~3,4 s (primera bomba propia). La huida la decide SOLO el
  // BFS a la casilla segura más cercana, más abajo.

  if (inDanger) {
    // huir a la casilla segura más cercana
    // Evita apoyar la ruta en casillas ya peligrosas por otras
    // bombas/explosiones: antes el BFS saltaba por encima y la IA
    // "huía" a través del fuego... y moría en la esquina.
    // Sin `avoid`: huir DEBE poder cruzar su propio radio ya en peligro
    // (toda la condición de salida es llegar a una casilla fuera de
    // `danger` atravesando las peligrosas). Con avoid=danger el BFS no
    // encontraba ningún primer paso y la IA moría en su bomba (~3,4 s).
    // Objetivo: casilla fuera de `dangerSoon` (incluye radios a <1 s).
    // Si ya está en una segura, se QUEDA QUIETA: antes oscilaba
    // arriba/abajo "persiguiendo sombras" y pisaba el fuego al oscilar.
    // Objetivo: casilla fuera de dangerAll (bombas + fuego activo).
    // avoid=dangerAll: el BFS nunca cruza llamas; el origen queda exento
    // para el primer paso (puede estar pisando su propia bomba).
    const dir = firstStepTo(p.gx, p.gy, (x, y) => !dangerAll.has(x + ',' + y), dangerAll);
    if (dir && dir !== 'none') ai.dir = dir;
    else {
      const opts = ['up','down','left','right'].filter(d => !danger.has(neighbor(p, d)));
      ai.dir = opts.length ? opts[Math.floor(Math.random()*opts.length)] : ai.dir;
    }
    p.ai.danger = true;
  } else {
    p.ai.danger = false;
    // ¡Refugio tranquilo! Si hay alguna bomba a <1,5 s de explotar y la
    // IA ya está en una casilla segura, se queda QUIETA (ni persigue ni
    // vaga). Antes vagaba junto al radio y a los 3,4 s pisaba el fuego
    // de su propia bomba (confirmado en traza frame a frame).
    const bombSoon = bombs.some(b => b.fuse < 2.3);
    if (bombSoon && !dangerSoon.has(p.gx + ',' + p.gy)) {
      ai.dir = null;
      return;
    }
    // ¿puedo poner una bomba útil? cerca del enemigo o junto a un bloque rompible
    const distE = Math.abs(enemy.gx - p.gx) + Math.abs(enemy.gy - p.gy);
    const nearBlock = [[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy]) => {
      const nx = p.gx + dx, ny = p.gy + dy;
      return nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && tiles[ny][nx] === BLOCK;
    });
    const canBomb = p.activeBombs < p.maxBombs;
    // Solo planta si, tras soltar, tendría una ruta de escape real fuera del radio de explosión.
    if (canBomb && (distE <= 4 || nearBlock) && p.spawnShield <= 0) {
      // simula el peligro de la bomba que pondría ahora
      const sim = new Set(danger);
      sim.add(p.gx + ',' + p.gy);
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        for (let i = 1; i <= p.fire; i++) {
          const nx = p.gx + dx*i, ny = p.gy + dy*i;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) break;
          const t = tiles[ny][nx];
          if (t === WALL) break;
          sim.add(nx + ',' + ny);
          if (t === BLOCK) break;
        }
      }
      // Además de tener ruta de escape, exige que el PRIMER PASO de la
      // ruta sea una casilla vacía real (no solo "alguna vecina vacía"):
      // si la única ruta pasa por un bloque o por la propia casilla de la
      // bomba, no plantar. Esto es lo que mataba a la IA en su esquina.
      // La ruta de escape SÍ puede cruzar el radio propio (sim), porque
      // es la única forma de salir... pero NUNCA a través del peligro
      // ajeno (`danger`): eso era lo que mataba a la IA en su esquina.
      // firstStepTo con avoid=danger bloquea el radio ajeno; el radio
      // propio se cruza porque no está en `danger` hasta plantar.
      // La ruta debe existir cruzando el radio propio (`sim`) pero sin
      // pisar peligro ajeno (`danger`). Sin avoid=danger, firstStepTo
      // devolvía rutas por casillas ya en llamas y la IA no plantaba
      // nunca tras el endurecimiento; con solo-danger, planta cuando
      // hay salida real y huye cruzando su propio radio.
      // OJO: `sim` = danger ∪ radio propio. La ruta debe llegar a una
      // casilla FUERA de sim cruzando el radio propio, pero SIN pisar
      // peligro ajeno. Por eso el avoid es SOLO `danger` (el radio propio
      // aún no está en `danger` hasta plantar); evitar `sim` haría la
      // condición imposible y la IA no plantaría nunca.
      const escapeDirCheck = firstStepTo(p.gx, p.gy, (x, y) => !sim.has(x + ',' + y), danger, true);
      const hasRealNeighbor = escapeDirCheck !== null &&
        ((() => { const [nx, ny] = neighborCoords(p, escapeDirCheck);
          return nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && tiles[ny][nx] === EMPTY; })());
      if (escapeDirCheck !== null && hasRealNeighbor) {
        placeBomb(p);
        const d2 = dangerMap();
        // Huir de SU propia bomba recién puesta: sim incluye su radio real.
        // La casilla de la bomba es transitable para SALIR (fantasma);
        // findPath la bloquea, así que la salida se elige entre vecinas
        // seguras con ruta propia. Fallback: la vecina no-pared menos mala.
        // Ruta completa BFS hasta la casilla segura más cercana y primer
        // paso: en una esquina todas las vecinas están dentro del radio,
        // así que buscar una vecina "segura" siempre fallaba.
        // Tras plantar, la ruta debe evitar además las casillas ya
        // peligrosas por bombas/explosiones existentes (`danger`).
        const escapeDir = firstStepTo(p.gx, p.gy, (x, y) => !sim.has(x + ',' + y), danger, true);
        if (escapeDir) ai.dir = escapeDir;
        else {
          const anyDir = ['up','down','left','right'].find(dcheck => {
            const [nx, ny] = neighborCoords(p, dcheck);
            return nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && tiles[ny][nx] === EMPTY;
          });
          if (anyDir) ai.dir = anyDir;
        }
        return;
      }
    }
    // perseguir al enemigo, o ir a por un power-up cercano
    if (ai.repath <= 0) {
      ai.repath = 0.35;
      const nearPU = powerups.find(pu => Math.abs(pu.gx - p.gx) + Math.abs(pu.gy - p.gy) <= 4);
      let dir;
      // Perseguir/recoger SIN pisar el radio de ninguna bomba activa
      // (`danger`): antes findPath cruzaba fuego y la IA moría a los
      // ~3,4 s con su propia bomba plantada en la casilla vecina.
      if (nearPU) dir = findPath(p.gx, p.gy, (x, y) => x === nearPU.gx && y === nearPU.gy, danger);
      else dir = findPath(p.gx, p.gy, (x, y) => x === enemy.gx && y === enemy.gy, danger);
      if (dir === null) ai.dir = null;              // ya encima del objetivo
      else if (dir === 'none' || ai.stuck) {          // sin ruta: vagar
        // Vagar NUNCA hacia el radio de una bomba activa.
        const opts = ['up','down','left','right'].filter(d => {
          const [nx, ny] = neighborCoords(p, d);
          return passable(nx, ny) && !danger.has(nx + ',' + ny);
        });
        ai.dir = opts.length ? opts[Math.floor(Math.random()*opts.length)] : null;
      } else ai.dir = dir;
    }
  }

  const d = ai.dir;
  if (d === 'up') movePlayer(p, 0, -1, dt);
  else if (d === 'down') movePlayer(p, 0, 1, dt);
  else if (d === 'left') movePlayer(p, -1, 0, dt);
  else if (d === 'right') movePlayer(p, 1, 0, dt);
}
function neighbor(p, d) { const [x, y] = neighborCoords(p, d); return x + ',' + y; }
function neighborCoords(p, d) {
  if (d === 'up') return [p.gx, p.gy - 1];
  if (d === 'down') return [p.gx, p.gy + 1];
  if (d === 'left') return [p.gx - 1, p.gy];
  return [p.gx + 1, p.gy];
}

// ============ Entrada jugador ============
// NOTA: esta función quedó sin usar cuando la entrada se movió a
// update(). Se conserva actualizada a los controles vigentes por si
// se reutiliza: P1 flechas+Espacio, P2 WASD+F.
function humanInput(p1, p2, dt) {
  let dx = 0, dy = 0;
  if (keys['ArrowLeft']) dx -= 1; if (keys['ArrowRight']) dx += 1;
  if (keys['ArrowUp']) dy -= 1; if (keys['ArrowDown']) dy += 1;
  if (dx && dy) { /* prioridad a la última tecla no detectable: se mueve en diagonal suave */ }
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

  // entrada humana (+ táctil)
  // Jugador 1 (tú): FLECHAS del cursor + Espacio para la bomba.
  // Jugador 2 (solo modo 2P): WASD + F. (Antes era al revés.)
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

  // escudo de spawn
  for (const p of players) if (p.spawnShield > 0) p.spawnShield -= dt;

  // La bomba deja de ser fantasma para su dueño en cuanto su CUERPO
  // abandona por completo la casilla (entonces ya no podrá reentrar).
  for (const b of bombs) {
    if (b.ghost) {
      const o = b.owner;
      if (!bodyOverlapsTile(o, b.gx, b.gy)) b.ghost = false;
    }
  }

  // bombas
  for (const b of bombs) {
    b.fuse -= dt;
    if (b.fuse <= 0 && !b.done) { b.done = true; explodeBomb(b, dt); b.owner.activeBombs--; }
  }
  bombs = bombs.filter(b => !b.done);

  // explosiones
  for (const e of explosions) e.t -= dt;
  explosions = explosions.filter(e => e.t > 0);

  // power-ups
  for (const pu of powerups) pu.t += dt;
  for (const p of players) if (p.alive) collectPowerups(p);

  // muertes
  players.forEach((p, i) => {
    // La casilla de la PROPIA bomba recién plantada (fantasma) NO mata:
    // en el frame en que explota una bomba anterior, la IA planta otra
    // en su casilla y el kill-test la alcanzaba antes de que pudiera
    // huir (confirmado en traza: (11,2) recién plantada → muerte).
    // El fuego ajeno y el de bombas ya sólidas sí mata con normalidad.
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
  // borde rejilla suave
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
  // mecha
  ctx.strokeStyle = '#c9a45c'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(6, -20, 10, -18); ctx.stroke();
  // chispa: parpadea más rápido al final de la mecha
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
  // sombra
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(0, 14, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
  // cuerpo
  ctx.fillStyle = p.color;
  ctx.beginPath(); ctx.roundRect(-14, -8, 28, 24, 9); ctx.fill();
  ctx.fillStyle = p.dark;
  ctx.beginPath(); ctx.roundRect(-14, 8, 28, 8, 4); ctx.fill();
  // cabeza
  ctx.fillStyle = '#ffe3c2';
  ctx.beginPath(); ctx.arc(0, -12, 12, 0, Math.PI * 2); ctx.fill();
  // antena con bola (color del equipo)
  ctx.strokeStyle = p.color; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(0, -30); ctx.stroke();
  ctx.fillStyle = p.color;
  ctx.beginPath(); ctx.arc(0, -33, 5, 0, Math.PI * 2); ctx.fill();
  // ojos
  ctx.fillStyle = '#222';
  ctx.beginPath(); ctx.arc(-4.5, -13, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(4.5, -13, 2.2, 0, Math.PI * 2); ctx.fill();
  // escudo de spawn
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
  // jugadores muertos dibujan una X (su partícula ya salió al morir)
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