// Effets de la salle du Futur : lumières qui s'éteignent, salle en feu, œuvres en noir et blanc, coups de contraste.
// Chaque canal glisse vers une cible ; des séquences changent ces cibles au fil du temps.
// Les éclats durent au moins 180 ms : jamais plus de 3 clignotements par seconde.

const FLASH = 180;
const RATES = { light: 30, fire: 14, gray: 3, contrast: 60 };
const REST = { light: 1, fire: 0, gray: 0, contrast: 0 };
const random = (min, max) => min + Math.random() * (max - min);

// Grésillement, coupure franche, puis retour de la lumière.
async function blackout(wait, put, kick) {
  const steps = [[0, FLASH], [1, FLASH], [.35, FLASH], [1, 450], [0, random(1300, 2800)],
    [.6, FLASH], [0, FLASH * 1.5], [1, 0]];
  for (const [level, ms] of steps) {
    put(level);
    if (Math.random() < .5) kick(random(120, 260));
    if (ms && !await wait(ms)) return false;
  }
  return true;
}

// Salle normale ↔ salle en feu : d'abord des bascules courtes et rapides, puis des phases longues.
async function fireCycle(wait, put, calm, kick) {
  for (;;) {
    const quick = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < quick; i++) {
      kick(FLASH);
      put(1, 40);
      if (!await wait(FLASH)) return;
      put(0, 40);
      if (!await wait(FLASH)) return;
    }
    kick(random(250, 450));
    put(1, 6);
    if (!await wait(random(2600, 4600))) return;
    kick(random(200, 400));
    put(0, 6);
    if (!await wait(random(...calm))) return;
  }
}

// Œuvres qui passent en noir et blanc : parfois un fondu lent, parfois trois bascules sèches.
async function grayMoments(wait, put, pause) {
  for (;;) {
    if (!await wait(random(...pause))) return;
    if (Math.random() < .4) {
      for (let i = 0; i < 3; i++) {
        put(1, 30);
        if (!await wait(FLASH * 2)) return;
        put(0, 30);
        if (!await wait(FLASH * 2)) return;
      }
    } else {
      put(1, 2.5);
      if (!await wait(random(2500, 4500))) return;
      put(0, 2.5);
    }
  }
}

// Rafales de contraste : un à trois coups brefs, puis une pause.
async function contrastBursts(wait, put, pause) {
  for (;;) {
    if (!await wait(random(...pause))) return;
    const hits = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < hits; i++) {
      put(random(.55, 1));
      if (!await wait(random(90, 350))) return;
      put(0);
      if (!await wait(random(80, 240))) return;
    }
  }
}

export function createEffects(onChange, hooks = {}) {
  const channels = Object.fromEntries(Object.keys(REST).map(name =>
    [name, { value: REST[name], target: REST[name], rate: RATES[name] }]));
  const loops = new Map();
  let kickTimer = null;

  function set(name, target, rate = RATES[name]) {
    Object.assign(channels[name], { target, rate });
    onChange();
  }

  function stop(name) {
    const token = loops.get(name);
    if (!token) return;
    token.stopped = true;
    for (const [timer, resolve] of token.pending) {
      clearTimeout(timer);
      resolve(false);
    }
    loops.delete(name);
  }

  function run(name, kind, body) {
    stop(name);
    const token = { kind, stopped: false, pending: new Map() };
    loops.set(name, token);
    const wait = ms => new Promise(resolve => {
      if (token.stopped) return resolve(false);
      const timer = setTimeout(() => {
        token.pending.delete(timer);
        resolve(!token.stopped);
      }, ms);
      token.pending.set(timer, resolve);
    });
    const put = (target, rate) => { if (!token.stopped) set(name, target, rate); };
    body(wait, put, kick).finally(() => {
      if (loops.get(name) !== token) return;
      loops.delete(name);
      onChange();
    });
    onChange();
  }

  // Coup de contraste bref, déclenché par un autre effet ou par le bouton « Contraste ».
  function kick(ms = 380, level = 1) {
    if (loop('contrast') === 'rafales' && channels.contrast.target > 0) return;
    set('contrast', Math.max(level, channels.contrast.target), RATES.contrast);
    clearTimeout(kickTimer);
    kickTimer = setTimeout(() => {
      if (!(loop('contrast') && channels.contrast.target > 0)) set('contrast', 0, RATES.contrast);
    }, ms);
  }

  function manual(name, target, rate) {
    stop(name);
    set(name, target, rate);
  }

  const loop = name => loops.get(name)?.kind;

  // Séquence d'entrée dans la salle du Futur :
  // 20 s de calme, puis des anomalies de 0,2 s de plus en plus rapprochées,
  // puis une anomalie qui ne s'arrête plus : le musée prend feu, flash blanc et texte.
  async function scenario(wait) {
    const anomaly = async () => {
      set('fire', 1, 40);
      set('contrast', 1, 60);
      set('light', .4, 30);
      if (!await wait(200)) return false;
      set('fire', 0, 40);
      set('contrast', 0, 60);
      set('light', 1, 30);
      return true;
    };
    if (!await wait(20000)) return;
    // La durée reste de 0,2 s ; c'est l'écart entre deux anomalies qui raccourcit.
    for (let gap = 6000; gap > 170; gap *= .72) {
      if (!await anomaly() || !await wait(gap)) return;
    }
    for (let i = 0; i < 6; i++) if (!await anomaly() || !await wait(170)) return;
    // L'anomalie dure : la salle s'embrase.
    set('fire', 1, 6);
    set('light', .55, 5);
    set('contrast', .55, 8);
    if (!await wait(3200)) return;
    set('contrast', 1, 30);
    if (!await wait(500)) return;
    hooks.flash?.();
    set('contrast', .25, 3);
    set('light', 1, 3);
    if (!await wait(700)) return;
    hooks.text?.(true);
  }

  return {
    update(dt) {
      for (const channel of Object.values(channels)) {
        const gap = channel.target - channel.value;
        channel.value += Math.sign(gap) * Math.min(Math.abs(gap), channel.rate * dt);
      }
    },
    values: () => ({ light: channels.light.value, fire: channels.fire.value, gray: channels.gray.value,
      contrast: channels.contrast.value }),
    // Vrai tant qu'il faut redessiner : séquence en cours, transition, ou flammes qui vacillent.
    busy: () => loops.size > 0 || channels.fire.value > 0 || channels.contrast.value > 0
      || Object.values(channels).some(channel => channel.value !== channel.target),
    state: () => ({
      auto: [...loops.values()].some(token => token.kind === 'auto'),
      scenario: loop('scenario') === 'scenario',
      lightOff: !loop('light') && channels.light.target === 0,
      blackout: loop('light') === 'panne',
      fire: !loop('fire') && channels.fire.target === 1,
      fireCycle: loop('fire') === 'alternance',
      gray: !loop('gray') && channels.gray.target === 1,
      grayCycle: loop('gray') === 'alternance',
      contrastBursts: loop('contrast') === 'rafales',
    }),
    toggleLight: () => manual('light', channels.light.target === 0 && !loop('light') ? 1 : 0, 3),
    blackout: () => run('light', 'panne', blackout),
    contrast: () => kick(450),
    cycleContrast: () => loop('contrast') === 'rafales'
      ? manual('contrast', 0)
      : run('contrast', 'rafales', (wait, put) => contrastBursts(wait, put, [500, 1600])),
    toggleFire: () => manual('fire', channels.fire.target === 1 && !loop('fire') ? 0 : 1, 5),
    cycleFire: () => loop('fire') === 'alternance'
      ? manual('fire', 0, 5)
      : run('fire', 'alternance', (wait, put, kick) => fireCycle(wait, put, [2000, 3800], kick)),
    toggleGray: () => manual('gray', channels.gray.target === 1 && !loop('gray') ? 0 : 1, 2.5),
    cycleGray: () => loop('gray') === 'alternance'
      ? manual('gray', 0, 2.5)
      : run('gray', 'alternance', (wait, put) => grayMoments(wait, put, [900, 1800])),
    startScenario() {
      for (const name of Object.keys(channels)) manual(name, REST[name], 40);
      hooks.text?.(false);
      run('scenario', 'scenario', scenario);
    },
    stopScenario() {
      if (loop('scenario')) stop('scenario');
      hooks.text?.(false);
    },
    // Mode automatique : les trois effets surgissent « à certains moments ».
    auto() {
      run('light', 'auto', async (wait, put, kick) => {
        while (await wait(random(5000, 11000))) if (!await blackout(wait, put, kick)) return;
      });
      run('fire', 'auto', async (wait, put, kick) => {
        if (await wait(random(2500, 5000))) await fireCycle(wait, put, [5000, 9000], kick);
      });
      run('gray', 'auto', (wait, put) => grayMoments(wait, put, [3500, 8000]));
      run('contrast', 'auto', (wait, put) => contrastBursts(wait, put, [2500, 6500]));
    },
    stopAll() {
      clearTimeout(kickTimer);
      stop('scenario');
      hooks.text?.(false);
      for (const name of Object.keys(channels)) manual(name, REST[name], 4);
    },
  };
}
