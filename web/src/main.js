import '@fontsource/chakra-petch/latin-400.css';
import '@fontsource/chakra-petch/latin-600.css';
import './style.css';
import { createMatch, startRound, step, decide, tickMs, LIVES, MAX_ENERGY, BOOST_ON, BOOST_OFF } from '../../game/sim.js';
import { createScene } from './scene.js';
import * as net from './net.js';
import { sfx, unlock, setSound, startEngine, stopEngine, drive } from './sound.js';

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('pt-BR');

let scene;
try {
  scene = createScene($('arena'));
} catch (err) {
  console.error(err);
  $('play').disabled = true;
  $('play').textContent = 'Seu navegador está sem WebGL';
}

// ------------------------------------------------------------------ estado

let sim = createMatch(Math.floor(Math.random() * 1e9)); // começa na demonstração
let game = null; // partida do jogador: { match, inputs, turns, commands }
let state = 'demo'; // demo, starting, countdown, run, between, paused ou over
let clock = 0; // tempo acumulado até o próximo passo
let record = net.load('rastro.record', 0);
let timers = [];

const later = (ms, fn) => timers.push({ ms, fn });

function banner(text, detail = '') {
  const el = $('banner');
  el.classList.toggle('on', Boolean(text));
  if (!text) return;
  el.textContent = text;
  if (detail) el.append(Object.assign(document.createElement('small'), { textContent: detail }));
}

// ----------------------------------------------------------------- partida

async function start() {
  if (state === 'starting') return;
  state = 'starting';
  unlock();
  if ($('over').open) $('over').close();
  banner('Preparando a arena');
  document.body.classList.add('playing');
  scrollTo({ top: 0, behavior: 'instant' });
  $('hud').hidden = false;
  $('arena').focus();
  scene.setMode('play');
  const match = await net.newMatch();
  sim = createMatch(match.seed);
  scene.clear();
  game = { match, inputs: [], turns: [], commands: [] };
  countdown();
}

function countdown() {
  state = 'countdown';
  clock = 0;
  timers = [];
  game.turns = [];
  hud();
  const count = (n) => {
    if (n) {
      banner(String(n), `Fase ${sim.level}`);
      sfx.count(false);
      later(550, () => count(n - 1));
    } else {
      banner('');
      sfx.count(true);
      startEngine();
      state = 'run';
    }
  };
  count(3);
}

function afterRound() {
  stopEngine();
  if (sim.phase === 'over') {
    state = 'between';
    later(1300, finish);
    return;
  }
  state = 'between';
  const won = sim.phase === 'won';
  if (won) sfx.won();
  later(won ? 500 : 900, () => banner(won ? 'Fase vencida' : 'Você bateu', won ? `Vem aí a fase ${sim.level}` : lifeText()));
  later(2300, () => {
    startRound(sim);
    scene.clear();
    countdown();
  });
}

const lifeText = () => (sim.lives === 1 ? 'Última vida' : `Restam ${sim.lives} vidas`);

function finish() {
  state = 'over';
  if (sim.score > record) { record = sim.score; net.keep('rastro.record', record); }
  hud();
  $('final-score').textContent = number.format(sim.score);
  $('final-detail').textContent = `Você chegou à fase ${sim.level} e derrubou ${sim.kills} ${sim.kills === 1 ? 'moto' : 'motos'}.`;
  $('save').hidden = false;
  $('save-button').disabled = false;
  $('save-note').textContent = '';
  $('name').value = net.load('rastro.name', '');
  $('over').showModal();
}

function leave() {
  stopEngine();
  timers = [];
  game = null;
  state = 'demo';
  banner('');
  $('hud').hidden = true;
  document.body.classList.remove('playing');
  scene.setMode('show');
  scene.clear();
  sim = createMatch(Math.floor(Math.random() * 1e9));
  showRanking();
}

function pause() {
  if (state !== 'run' && state !== 'countdown' && state !== 'between') return;
  game.resume = state;
  state = 'paused';
  release();
  stopEngine();
  $('paused').showModal();
}

function resume() {
  $('paused').close();
  if (game.resume === 'run') countdownResume();
  else state = game.resume;
}

// Volta com um respiro, para dar tempo de achar a moto de novo.
function countdownResume() {
  state = 'countdown';
  banner('Valendo');
  later(700, () => { banner(''); startEngine(); state = 'run'; });
}

// ----------------------------------------------------------------- quadros

function tick() {
  if (state === 'demo') {
    if (sim.phase !== 'run') return;
    for (const e of step(sim, [decide(sim, 0)])) if (e.type === 'crash') scene.crash(sim, e.rider);
    if (sim.phase !== 'run') {
      later(1600, () => {
        if (sim.phase === 'over') sim = createMatch(Math.floor(Math.random() * 1e9));
        else startRound(sim);
        scene.clear();
      });
    }
    return;
  }
  const commands = game.commands.splice(0);
  if (game.turns.length) commands.push(game.turns.shift()); // uma curva por passo
  for (const c of commands) game.inputs.push(sim.tick + 1, c);
  for (const e of step(sim, commands)) {
    if (e.type === 'turn') sfx.turn();
    if (e.type === 'crash') { scene.crash(sim, e.rider); sfx.crash(); }
  }
  hud();
  if (sim.phase !== 'run') afterRound();
}

let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const ms = Math.min(100, now - last);
  last = now;
  if (state !== 'paused') {
    const due = timers.filter((t) => (t.ms -= ms) <= 0);
    timers = timers.filter((t) => t.ms > 0);
    due.forEach((t) => t.fn());
  }
  const moving = state === 'run' || state === 'demo';
  if (moving) {
    clock += ms;
    while (clock >= tickMs(sim.level) && (state === 'run' || state === 'demo')) {
      clock -= tickMs(sim.level);
      tick();
    }
  }
  if (state === 'run') drive(sim.level, sim.boosting);
  // Depois de uma batida, `alpha` fica em 1: todos parados na posição final.
  const alpha = moving && sim.phase === 'run' ? Math.min(1, clock / tickMs(sim.level)) : state === 'paused' ? 0 : 1;
  // Só desenha quando a arena está à vista.
  if (game || scrollY < innerHeight) scene.frame(sim, alpha, ms / 1000, now);
}

const shown = {};
function show(id, value) {
  if (shown[id] !== value) { shown[id] = value; $(id).textContent = value; }
}
function hud() {
  show('score', number.format(sim.score));
  show('record', number.format(Math.max(record, sim.score)));
  // Ao vencer, o jogo já está na fase seguinte; o placar espera a contagem.
  if (sim.phase === 'run') show('level', `Fase ${sim.level}`);
  $('energy').firstElementChild.style.transform = `scaleX(${sim.energy / MAX_ENERGY})`;
  $('energy').classList.toggle('low', sim.energy < 25);
  if (shown.lives !== sim.lives) {
    shown.lives = sim.lives;
    $('lives').replaceChildren(...Array.from({ length: LIVES }, (_, i) =>
      Object.assign(document.createElement('i'), { className: i < sim.lives ? '' : 'off' })));
    $('lives').setAttribute('aria-label', `${sim.lives} de ${LIVES} vidas`);
  }
}

// --------------------------------------------------------------- controles

function steer(screenDir) {
  if (state !== 'run' || game.turns.length >= 3) return;
  const dir = scene.toArena(screenDir);
  const from = game.turns.at(-1) ?? sim.riders[0].dir;
  if (((dir ^ from) & 1) === 1) game.turns.push(dir);
}

let holding = false;
function hold() {
  if (holding || state !== 'run') return;
  holding = true;
  game.commands.push(BOOST_ON);
}
function release() {
  if (!holding) return;
  holding = false;
  game?.commands.push(BOOST_OFF);
}

const KEYS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
addEventListener('keydown', (e) => {
  if (!game || document.querySelector('dialog[open]')) return;
  if (e.code in KEYS) { e.preventDefault(); if (!e.repeat) steer(KEYS[e.code]); }
  else if (e.code === 'Space') { e.preventDefault(); hold(); }
  else if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); pause(); }
});
addEventListener('keyup', (e) => {
  if (e.code !== 'Space') return;
  if (game && !document.querySelector('dialog[open]')) e.preventDefault();
  release();
});

// Deslizar: cada 24 px em uma direção vale uma curva, sem tirar o dedo da tela.
let touch = null;
const arena = $('arena');
arena.addEventListener('pointerdown', (e) => { touch = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
arena.addEventListener('pointermove', (e) => {
  if (touch?.id !== e.pointerId) return;
  const dx = e.clientX - touch.x;
  const dy = e.clientY - touch.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
  touch.x = e.clientX;
  touch.y = e.clientY;
});
for (const type of ['pointerup', 'pointercancel']) arena.addEventListener(type, () => { touch = null; });

$('boost').addEventListener('pointerdown', (e) => { e.preventDefault(); hold(); });
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) $('boost').addEventListener(type, release);
$('boost').addEventListener('contextmenu', (e) => e.preventDefault());

addEventListener('blur', () => { if (game) pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && game) pause(); });

// ------------------------------------------------------------------- botões

$('play').addEventListener('click', start);
$('again').addEventListener('click', start);
$('home').addEventListener('click', () => { $('over').close(); leave(); });
$('pause').addEventListener('click', pause);
$('resume').addEventListener('click', resume);
$('quit').addEventListener('click', () => { $('paused').close(); leave(); });
$('paused').addEventListener('cancel', (e) => { e.preventDefault(); resume(); });
$('over').addEventListener('cancel', (e) => { e.preventDefault(); $('over').close(); leave(); });

let sound = net.load('rastro.sound', true);
function paintSound() {
  $('sound').textContent = sound ? 'Som ligado' : 'Som desligado';
  $('sound').setAttribute('aria-pressed', sound);
  setSound(sound);
}
$('sound').addEventListener('click', () => { sound = !sound; net.keep('rastro.sound', sound); paintSound(); });
paintSound();

$('save').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (!name) return;
  net.keep('rastro.name', name);
  $('save-button').disabled = true;
  $('save-note').textContent = 'Salvando...';
  const { match, inputs } = game;
  try {
    const r = await net.save(match, name, inputs, { score: sim.score, level: sim.level, kills: sim.kills });
    $('save').hidden = true;
    $('save-note').textContent = r.online
      ? `Você ficou em ${r.position}º lugar.`
      : `${r.position}º lugar neste navegador. O ranking geral está fora do ar.`;
  } catch (err) {
    // Erros 4xx não mudam se tentar de novo; os outros, talvez.
    const final = err.status >= 400 && err.status < 500;
    $('save-button').disabled = final;
    $('save-note').textContent = final ? err.message : 'Não deu para salvar agora. Tente de novo em instantes.';
  }
});

async function showRanking() {
  const { online, rows } = await net.ranking();
  $('ranking-note').textContent = online
    ? 'As dez melhores partidas, uma por nome.'
    : 'O ranking geral está fora do ar. Estas são as partidas salvas neste navegador.';
  const cell = (cls, text) => Object.assign(document.createElement('span'), { className: cls, textContent: text });
  $('ranking-list').replaceChildren(...rows.map((r, i) => {
    const li = document.createElement('li');
    li.append(cell('p', `${i + 1}º`), cell('n', r.name), cell('l', `Fase ${r.level}`), cell('s', number.format(r.score)));
    return li;
  }));
  if (!rows.length) {
    $('ranking-list').append(Object.assign(document.createElement('li'),
      { className: 'empty', textContent: 'Ninguém pontuou ainda. O primeiro lugar está livre.' }));
  }
}

showRanking();
if (scene) requestAnimationFrame(loop);
