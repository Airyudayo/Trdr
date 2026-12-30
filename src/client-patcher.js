/**
 * Patches TETR.IO's /js/tetrio.js using structural regex matching so it works
 * across TETR.IO updates even when minified variable names change.
 */

/**
 * Old Attack Style effects, ported from TETR.IO's 2020-21 client (6.x): its attack sparks (pixi-particles
 * emitters following a spiral path, function "wn"/"kn" there) and the ultra streaks of the attack/cancel
 * shouts and the spike splash ("nn"/"rn"/"on"), plus the white dust of a spike ("sn"). Emitters behave like
 * pixi-particles 4 did (spawn timer, position lerp, shared start scale/speed). Old values were screen pixels
 * at 1080p (board cell 34.875 px), so they're scaled to this board's cell size. This function is injected
 * into tetrio.js as source text: it must not use anything from this file.
 */
function oldAttackFxFactory(getPixi, getFront, getRt, zs, getIc, xc) {
  // PIXI is looked up on first use (this runs while tetrio.js is still loading)
  let o = null;
  const pixi = () => o || (o = getPixi());
  const OLD_CELL = 34.875;
  // Texture size correction for today's spark.png / flare.png (1 = matches the reference footage)
  const TEX_FIX = { spark: 1, flare: 1 };
  const textures = {};
  const tex = (n) => textures[n] || (textures[n] = pixi().Texture.from(`/res/particles/${n}.png`));
  const emitters = new Set();
  const sparks = new Set();
  const pool = [];
  let layer = null;
  let hooked = false;
  const rnd = (a, b) => a + Math.random() * (b - a);

  function bezier(x1, y1, x2, y2) {
    const bx = (t) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
    const by = (t) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 30; i++) {
        const m = (lo + hi) / 2;
        if (bx(m) < x) lo = m;
        else hi = m;
      }
      return by((lo + hi) / 2);
    };
  }
  const SHAPE = bezier(1, 0.02, 0.75, 0.81);
  const MOVE = bezier(0.02, 0.6, 0.89, 0.78);

  function hsl(h, s, l) {
    s /= 100;
    l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return (f(0) << 16) | (f(8) << 8) | f(4);
  }

  function getLayer() {
    const front = getFront();
    if (!front) return null;
    if (!layer || layer.destroyed) layer = new (pixi().Container)();
    if (layer.parent !== front) front.addChild(layer);
    return layer;
  }

  function cellScale(game) {
    return (zs(getIc().x) * game.hm.S()) / OLD_CELL;
  }

  function makeEmitter(c, x, y) {
    return { c, x, y, px: x, py: y, prevOk: false, moved: false, timer: 0, life: -1, emit: false, ps: new Set(), sScale: c.scale.s, sSpeed: c.speed.s };
  }
  function play(e) {
    e.emit = true;
    e.life = e.c.el > 0 ? e.c.el : -1;
    emitters.add(e);
    hook();
  }
  function move(e, x, y) {
    e.x = x;
    e.y = y;
    e.moved = true;
  }

  function alphaAt(c, l) {
    const A = c.alpha;
    if (!A.list) return A.s + (A.e - A.s) * l;
    for (let i = 1; i < A.list.length; i++) {
      const [v1, t1] = A.list[i];
      const [v0, t0] = A.list[i - 1];
      if (l <= t1) return v0 + ((v1 - v0) * (l - t0)) / (t1 - t0 || 1);
    }
    return A.list[A.list.length - 1][0];
  }

  function kill(p) {
    const s = p.s;
    s.visible = false;
    if (s.parent) s.parent.removeChild(s);
    pool.push(s);
    p.e.ps.delete(p);
  }

  function pUpdate(p, dt) {
    p.age += dt;
    if (p.age >= p.life || p.age < 0) {
      kill(p);
      return -1;
    }
    const c = p.e.c;
    const s = p.s;
    const l = p.age / p.life;
    s.alpha = Math.min(1, alphaAt(c, l) * p.am);
    if (p.doScale) s.scale.set((p.e.sScale + (c.scale.e - p.e.sScale) * l) * p.sm * c.ks);
    if (p.doMove) {
      let dx;
      let dy;
      if (p.doSpeed) {
        const sp = (p.e.sSpeed + (c.speed.e - p.e.sSpeed) * l) * p.spm * c.k;
        const len = Math.hypot(p.vx, p.vy);
        if (len > 0) {
          p.vx = (p.vx / len) * sp;
          p.vy = (p.vy / len) * sp;
        }
        dx = p.vx * dt;
        dy = p.vy * dt;
      } else if (p.doAcc) {
        const ovx = p.vx;
        const ovy = p.vy;
        p.vx += c.acc[0] * c.k * dt;
        p.vy += c.acc[1] * c.k * dt;
        dx = ((ovx + p.vx) / 2) * dt;
        dy = ((ovy + p.vy) / 2) * dt;
      } else {
        dx = p.vx * dt;
        dy = p.vy * dt;
      }
      p.x += dx;
      p.y += dy;
      s.x = p.x;
      s.y = p.y;
    }
    if (p.rs) {
      p.rot += p.rs * dt;
      s.rotation = p.rot;
    } else if (p.doAcc) {
      s.rotation = Math.atan2(p.vy, p.vx);
    }
    return l;
  }

  function spawn(e, x, y, life, age) {
    const c = e.c;
    const L = getLayer();
    if (!L) return;
    const s = pool.pop() || new (pixi().Sprite)();
    s.texture = tex(c.t);
    s.anchor.set(0.5);
    s.blendMode = c.blend === 'screen' ? pixi().BLEND_MODES.SCREEN : pixi().BLEND_MODES.NORMAL;
    s.tint = c.tint;
    s.visible = true;
    const p = {
      s,
      e,
      life,
      age: 0,
      spm: c.speed.min < 1 ? rnd(c.speed.min, 1) : 1,
      sm: c.scale.min < 1 ? rnd(c.scale.min, 1) : 1,
      am: c.alpha.min < 1 ? rnd(c.alpha.min, 1) : 1,
    };
    const rot = ((c.rot[0] === c.rot[1] ? c.rot[0] : rnd(c.rot[0], c.rot[1])) * Math.PI) / 180;
    p.x = x;
    p.y = y;
    if (c.rect) {
      p.x += c.rect[0] + Math.random() * c.rect[2];
      p.y += c.rect[1] + Math.random() * c.rect[3];
    }
    p.rs = c.rs ? (rnd(c.rs[0], c.rs[1]) * Math.PI) / 180 : 0;
    p.rot = rot;
    p.doAcc = Boolean(c.acc && (c.acc[0] || c.acc[1]));
    // pixi-particles drops the speed curve when there is an acceleration
    p.doSpeed = !p.doAcc && c.speed.s !== c.speed.e;
    p.doScale = c.scale.s !== c.scale.e;
    p.doMove = p.doSpeed || e.sSpeed !== 0 || p.doAcc;
    const sp = e.sSpeed * p.spm * c.k;
    p.vx = Math.cos(rot) * sp;
    p.vy = Math.sin(rot) * sp;
    s.rotation = rot;
    s.x = p.x;
    s.y = p.y;
    s.alpha = alphaAt(c, 0) * p.am;
    s.scale.set(e.sScale * c.ks);
    L.addChild(s);
    e.ps.add(p);
    pUpdate(p, age);
  }

  function eUpdate(e, dt) {
    for (const p of e.ps) pUpdate(p, dt);
    const c = e.c;
    const prevX = e.px;
    const prevY = e.py;
    const curX = e.x;
    const curY = e.y;
    if (e.emit) {
      e.timer -= dt < 0 ? 0 : dt;
      while (e.timer <= 0) {
        if (e.life > 0) {
          e.life -= c.freq;
          if (e.life <= 0) {
            e.timer = 0;
            e.life = 0;
            e.emit = false;
            break;
          }
        }
        if (e.ps.size >= c.max) {
          e.timer += c.freq;
          continue;
        }
        const life = c.life[0] === c.life[1] ? c.life[0] : rnd(c.life[0], c.life[1]);
        if (-e.timer < life) {
          let ex = curX;
          let ey = curY;
          if (e.prevOk && e.moved && dt > 0) {
            const l = 1 + e.timer / dt;
            ex = (curX - prevX) * l + prevX;
            ey = (curY - prevY) * l + prevY;
          }
          const n = Math.min(c.wave || 1, c.max - e.ps.size);
          for (let i = 0; i < n; i++) spawn(e, ex, ey, life, -e.timer);
        }
        e.timer += c.freq;
      }
    }
    if (e.moved) {
      e.px = curX;
      e.py = curY;
      e.prevOk = true;
      e.moved = false;
    }
    if (!e.emit && e.ps.size === 0) emitters.delete(e);
  }

  function tick(d) {
    if (!sparks.size && !emitters.size) return;
    // Spark paths first, then the emitters (the old client's ticker order)
    for (const a of sparks) {
      a.et += d;
      if (a.et > a.T) {
        if (a.im) play(a.im);
        sparks.delete(a);
        continue;
      }
      const q = a.et / a.T;
      const mv = MOVE(q);
      const sh = SHAPE(q);
      const ang = a.p * a.et;
      const sx = a.x1 + a.a1 * Math.cos(ang);
      const sy = a.y1 + a.a1 * Math.sin(ang);
      const ex = a.x2 + a.a2 * Math.cos(ang);
      const ey = a.y2 + a.a2 * Math.sin(ang);
      const X = sx + (ex - sx) * mv;
      const Y = sy + (ey - sy) * mv;
      move(a.h, X, Y);
      a.h.sSpeed = 25 * a.s1 + 25 * (a.s2 - a.s1) * sh;
      a.h.sScale = 1 + 0.1 * a.s1 + 0.1 * (a.s2 - a.s1) * sh;
      move(a.f, X, Y);
      a.f.sScale = a.h.sScale;
      if (a.im) move(a.im, X, Y);
    }
    const dt = d / 60;
    for (const e of emitters) eUpdate(e, dt);
  }

  function hook() {
    if (hooked) return;
    hooked = true;
    pixi().Ticker.shared.add(tick);
  }

  // Old "wn": one spark (s1/s2 = size at start/end, T = travel frames, a1/a2 = orbit radius around the
  // start/end points, p = orbit speed in rad/frame)
  function spark(x1, y1, x2, y2, s1, s2, T, col, a1, a2, p, impact, simple, k) {
    const g = getRt().video.graphics;
    if (g === 'minimal') return;
    if (g !== 'medium' && g !== 'high' && g !== 'ultra') simple = true;
    T = Math.max(1, T);
    const h = makeEmitter({ t: 'spark', blend: 'screen', tint: col, alpha: { s: 1, e: 0, min: 0.6 }, scale: { s: 1 + 0.1 * s1, e: 0.5 + 0.05 * s2, min: 0.6 }, speed: { s: 25 * s1, e: 10, min: 0.2 }, rot: [0, 360], life: [0.1, 0.2], freq: simple ? 0.1 : 0.0085, el: T / 60, max: 100, k, ks: k * TEX_FIX.spark }, x1, y1);
    const f = makeEmitter({ t: 'flare', blend: 'screen', tint: col, alpha: { s: 1, e: 0, min: 0.9 }, scale: { s: 1 + 0.1 * s1, e: 0.3, min: 0.8 }, speed: { s: 0, e: 0, min: 1 }, rot: [-2, 2], life: [0.01, 0.01], freq: 0.002, el: T / 60, max: 100, k, ks: k * TEX_FIX.flare }, x1, y1);
    let im = null;
    if (impact && !simple) {
      im = makeEmitter({ t: 'spark', blend: 'screen', tint: col, alpha: { s: 1, e: 0, min: 0.8 }, scale: { s: 2 + 0.2 * s2, e: 1 + 0.1 * s2, min: 0.6 }, speed: { s: 150 + 40 * s2, e: 0, min: 0.5 }, rot: [0, 360], life: [0.1, 0.4], freq: 0.001, el: 0.05, max: 30, wave: Math.min(30, 4 + 2 * s2), k, ks: k * TEX_FIX.spark }, x2 + a2 * Math.cos(p * T), y2 + a2 * Math.sin(p * T));
    }
    sparks.add({ h, f, im, x1, y1, x2, y2, s1, s2, a1, a2, p, T, et: 0 });
    play(h);
    play(f);
  }

  // Old "nn" (bokeh) / "rn" (ricegrain) / "on" (ricegrain, flat scale) streak emitters
  function streak(t, x, y, col, s, n, mn, w, h, l, c0, c1, p, m, u, g, acc, f, life, flat, k) {
    const P = getRt().video.particles || 0.6;
    const tn = (v) => v * (2.2 - Math.max(0, 2.2 * (1 - P)));
    play(makeEmitter({ t, blend: 'screen', tint: col, alpha: { list: [[0, 0], [l, 0.2], [0, 1]], min: 1 }, scale: { s: tn(n), e: flat ? tn(n) : 0.999 * tn(n), min: mn }, speed: { s: m, e: u, min: f }, acc: [0, m * acc], rot: [c0, c1], rs: [0, p], life, freq: 0.05 / s / P, el: g, max: 500, rect: [(-w * k) / 2, (-h * k) / 2, w * k, h * k], k, ks: k }, x, y));
  }

  const Q = 1.1625; // the old client's resolution scale at 1080p (its "Qt" values)
  const SHOUTS = {
    offence: (x, y, k) => {
      for (const [dir, a0, a1] of [[-1, 175, 185], [1, -5, 5]]) {
        streak('bokeh', x, y, 0xffc600, 1, 1.5, 0.5, 0, 10 * Q, 0.02, a0, a1, 0, 200, 50, 0.2, 0, 0.1, [0.8, 2.5], false, k);
        streak('ricegrain', x, y, 0xffc600, 1, 1.5, 0.5, 0, 10 * Q, 0.02, a0, a1, 0, 200, 50, 0.2, 0, 0.1, [0.8, 2.5], false, k);
        streak('ricegrain', x + dir * 20 * k, y, 0xffc600, 1.5, 0.18, 0.14, 0, 10 * Q, 0.5, a0, a1, 0, 200, 50, 0.1, 0, 0.9, [0.35, 1], true, k);
      }
    },
    defense: (x, y, k) => {
      for (const [dir, a0, a1] of [[-1, 265, 275], [1, 85, 95]]) {
        streak('bokeh', x, y, 0x4ab2d0, 1, 1.5, 0.5, 0, 10 * Q, 0.02, a0, a1, 0, 200, 50, 0.2, 0, 0.1, [0.8, 2.5], false, k);
        streak('ricegrain', x, y, 0x4ab2d0, 1, 1.5, 0.5, 0, 10 * Q, 0.02, a0, a1, 0, 200, 50, 0.2, 0, 0.1, [0.8, 2.5], false, k);
        streak('ricegrain', x, y + dir * 20 * k, 0x4ab2d0, 1.5, 0.18, 0.14, 0, 10 * Q, 0.5, a0, a1, 0, 200, 50, 0.1, 0, 0.9, [0.35, 1], true, k);
      }
    },
    spike: (x, y, k) => {
      streak('bokeh', x, y, 0xffff00, 3, 1.5, 0.5, 0, 40 * Q, 0.02, 175, 185, 0, 300, 150, 0.5, 0, 0.1, [0.8, 2.5], false, k);
      streak('ricegrain', x, y, 0xffff00, 3, 1.5, 0.5, 0, 40 * Q, 0.02, 175, 185, 0, 300, 150, 0.5, 0, 0.1, [0.8, 2.5], false, k);
      streak('ricegrain', x, y, 0xffff00, 1, 0.18, 0.14, 0, 80 * Q, 0.8, 179, 181, 0, 300, 250, 0.5, 0, 0.9, [0.35, 1], true, k);
    },
  };

  // Old impending-garbage bar (pbm "UpdateBar" in the old client): one solid colour per 20 lines. A full
  // layer stops at the board's height and the next 20 lines start again from the bottom in the next
  // colour, drawn over the previous layer. The shown count eases toward the real one (0.9^frames) and
  // the part still moving is drawn see-through in red.
  const BAR_COLS = [0xff0000, 0xffc000, 0x1fbb00, 0x006cff, 0x6c00ff, 0xff72fd];
  const BAR_MAX = 20;
  const IsF = (v) => (v * 92) / 30;
  function barCells(lines) {
    const e = (lines / BAR_MAX) * 20;
    return Math.min(20, e) + (e - Math.min(20, e)) / 20 / 3;
  }
  function barLines(b) {
    let n = 0;
    for (const g of b.d.segments.values()) n += g.size || 0;
    return Math.round(n * b.parent.ctx.H * 1000) / 1000;
  }
  function barDraw(b) {
    const P = pixi();
    const C = b.container;
    if (!C || C.destroyed) return;
    b.d.dirty = false;
    for (const c of C.removeChildren()) c.destroy();
    let t = b.d.oldCount || 0;
    let a = b.d.oldTarget ?? t;
    const M = BAR_MAX;
    const W = IsF(b.parent.barWidth);
    const full = IsF(getIc().x * b.parent.ctx.H);
    const hOf = (n) => (full * barCells(n)) / 20;
    const rect = (col, al, h) => {
      const r = new P.Sprite(P.Texture.WHITE);
      r.tint = col;
      r.alpha = al;
      r.width = W;
      r.height = h;
      r.position.set(0, full - h);
      C.addChild(r);
    };
    if (t > 12 * M) t = 6 * M + (t % M) * 6;
    if (a > 12 * M) a = 6 * M + (a % M) * 6;
    let i = Math.min(t, a);
    let l = Math.min(Math.max(t, a), M);
    if (l === i || i >= M) l = 0;
    if (l !== i && l !== 0) rect(BAR_COLS[0], t > a ? 0.33 : 0.66, hOf(l));
    for (let n = 0; i > 0; n++, i -= M) rect(BAR_COLS[n % 6], 1, hOf(i));
  }
  function barTick(b, dT) {
    const C = b.container;
    if (!C || C.destroyed) return false;
    const target = barLines(b);
    b.d.oldTarget = target;
    let c = b.d.oldCount ?? 0;
    const g = getRt().video.graphics;
    if (c !== target) {
      if (g === 'minimal') c = target;
      else {
        c = target + (c - target) * Math.pow(0.9, dT);
        if (Math.abs(c - target) / BAR_MAX < 0.01) c = target;
      }
      b.d.oldCount = c;
      barDraw(b);
    } else if (b.d.dirty) barDraw(b);
    // Ultra: red streaks rising through the filled part every 5 frames
    if (g === 'ultra' && c > 0 && b.parent.S?.playing && b.parent.IsFullMode() && getFront()) {
      b.d.oldSparkT = (b.d.oldSparkT || 0) + dT;
      if (b.d.oldSparkT >= 5) {
        b.d.oldSparkT %= 5;
        const P = pixi();
        const full = IsF(getIc().x * b.parent.ctx.H);
        const cells = barCells(c);
        const hc = (full * cells) / 20;
        const W = IsF(b.parent.barWidth);
        const wt = C.worldTransform;
        const p0 = wt.apply(new P.Point(W / 2, full - hc / 2));
        const p1 = wt.apply(new P.Point(W / 2, full - hc + hc / 16));
        const q0 = wt.apply(new P.Point(0, 0));
        const q1 = wt.apply(new P.Point(0, full / 20));
        const k = Math.hypot(q1.x - q0.x, q1.y - q0.y) / OLD_CELL;
        const hOld = cells * OLD_CELL;
        const wOld = OLD_CELL / 1.8;
        streak('bokeh', p0.x, p0.y, 0xff0000, 2, 0.5, 0.03, wOld, hOld, 0.04, 265, 275, 0, 100, 0, 0.05, 0, 0.1, [0.8, 2.5], false, k);
        streak('bokeh', p1.x, p1.y, 0xff0000, 2, 0.5, 0.03, wOld, hOld / 8, 0.06, 260, 280, 0, 125, 0, 0.05, 0, 0.1, [0.8, 2.5], false, k);
      }
      // and red dust puffing up from the top of the bar every 25 frames (old "sn")
      b.d.oldDustT = (b.d.oldDustT || 0) + dT;
      if (b.d.oldDustT >= 25) {
        b.d.oldDustT %= 25;
        const P = pixi();
        const full = IsF(getIc().x * b.parent.ctx.H);
        const hc = (full * barCells(c)) / 20;
        const W = IsF(b.parent.barWidth);
        const wt = C.worldTransform;
        const top = wt.apply(new P.Point(W / 2, full - hc));
        const q0 = wt.apply(new P.Point(0, 0));
        const q1 = wt.apply(new P.Point(0, full / 20));
        const k = Math.hypot(q1.x - q0.x, q1.y - q0.y) / OLD_CELL;
        const Pp = getRt().video.particles || 0.6;
        const tn = (v) => v * (2.2 - Math.max(0, 2.2 * (1 - Pp)));
        const w = (OLD_CELL / 1.8) * k;
        play(makeEmitter({ t: 'particle', blend: 'normal', tint: 0xff0000, alpha: { s: 1, e: 0, min: 1 }, scale: { s: tn(0.08), e: tn(0.01), min: 1 }, speed: { s: 250, e: 25, min: 0.25 }, acc: [0, 250 * 2.25], rot: [265, 275], rs: [0, 0], life: [0.2, 0.8], freq: 0.05 / 2 / Pp, el: 0.05, max: 500, rect: [-w / 2, 0, w, 0], k, ks: k }, top.x, top.y));
      }
    }
    return false;
  }

  // Old action-text streaks (Ultra): ho.splashStyles[*].ultra in the old client. [streak height, ricegrain
  // width or 0, colour or null = the text's own colour] in old 1080p px.
  const SPLASH = {
    clear: [45, 0, 0xffffff],
    tspin: [20, 40, null],
    also: [20, 40, 0xffd964],
    combo: [50, 70, 0xffffff],
  };
  function splashStreaks(x, y, col, h, w, k) {
    streak('bokeh', x, y, col, 3, 1.5, 0.5, 0, h * Q, 0.02, 175, 185, 0, 300, 150, 0.5, 0, 0.1, [0.8, 2.5], false, k);
    streak('ricegrain', x, y, col, 3, 1.5, 0.5, 0, h * Q, 0.02, 175, 185, 0, 300, 150, 0.5, 0, 0.1, [0.8, 2.5], false, k);
    if (w) streak('ricegrain', x, y, col, 1, 0.18, 0.14, 0, w * Q, 0.8, 179, 181, 0, 300, 250, 0.5, 0, 0.9, [0.35, 1], true, k);
  }

  return {
    bar: { draw: barDraw, tick: barTick },
    // A board's action text (TRIPLE, T-SPIN, B2B, COMBO...) just appeared: the old streaks fly out to its left
    splash(fx) {
      if (getRt().video.graphics !== 'ultra' || !fx?.text || fx.text.destroyed) return;
      let name = null;
      for (const [key, v] of fx.parent?.effects || []) if (v === fx) name = key;
      const st = SPLASH[name];
      const E = fx.parent?.ctx;
      if (!st || !E?.hm) return;
      const b = fx.text.getBounds();
      const k = cellScale(E);
      const left = xc(E.hm.H.stackobj, 0, 0, E.hm.S()).x;
      const col = st[2] ?? (typeof fx.text.tint === 'number' ? fx.text.tint : 0xffffff);
      splashStreaks(left - 25 * k, b.y + b.height / 2, col, st[0], st[1], k);
    },
    // Outgoing attack (TETR.IO's own beam is skipped when this returns true). The old client drew the
    // match from the player's point of view: the left board is "you". Your attacks fly out as up to 8 small
    // sparks; the opponent's attacks arrive on your board as one spark that grows with the attack.
    attack(E, S, N, O, I) {
      if (!getFront() || !I || !I.pos) return false;
      const Ic = getIc();
      const k = cellScale(E);
      const T = S.setoptions.garbagespeed / (E.lm.H.playbackSpeed || 1);
      const col = hsl(360 * Math.random(), 100, 80);
      const me = xc(E.hm.H.stackobj, zs(Ic.x * E.Wh), zs(Ic.x * E.Hh), E.hm.H.holderstate.cos);
      if (me.x <= I.pos.x) {
        for (let i = 0; i < Math.min(8, N); i++) {
          spark(O.x, O.y, I.pos.x, I.pos.y, 4, 2, T, col, (10 + 30 * Math.random()) * k, (20 + 60 * Math.random()) * k, N * (0.2 * Math.random() - 0.1), true, false, k);
        }
      } else {
        spark(me.x, me.y, I.pos.x, I.pos.y, Math.min(40, 2 * N), Math.min(40, 4 * N), T, col, (5 + 15 * Math.random()) * k, (10 + 30 * Math.random()) * k, N * (0.1 * Math.random() - 0.05), true, false, k);
      }
      return true;
    },
    // Streaks of an attack/cancel number or the spike splash (ultra only), at the text's centre
    shout(kind, x, y, k) {
      if (getRt().video.graphics !== 'ultra' || !SHOUTS[kind]) return;
      SHOUTS[kind](x, y, k);
    },
    spikeUltra(E) {
      if (getRt().video.graphics !== 'ultra') return;
      const txt = E.hm.H.board.fx('spike')?.text;
      if (!txt || txt.destroyed) return;
      const b = txt.getBounds();
      const k = cellScale(E);
      const left = xc(E.hm.H.stackobj, 0, 0, E.hm.S()).x;
      SHOUTS.spike(left - 25 * k, b.y + b.height / 2, k);
    },
    // White dust rising over the whole board for 2 s on every spike hit (old "sn")
    spikeDust(E) {
      const g = getRt().video.graphics;
      if (g !== 'high' && g !== 'ultra') return;
      const Ic = getIc();
      const k = cellScale(E);
      const cell = zs(Ic.x) * E.hm.S();
      const c = xc(E.hm.H.stackobj, zs(Ic.x * E.Wh), zs(Ic.x * (E.Hh + 1)), E.hm.S());
      const P = getRt().video.particles || 0.6;
      const tn = (v) => v * (2.2 - Math.max(0, 2.2 * (1 - P)));
      const w = cell * 2 * E.Wh;
      const h = cell * 2 * E.Hh;
      play(makeEmitter({ t: 'particle', blend: 'normal', tint: 0xffffff, alpha: { s: 1, e: 0, min: 1 }, scale: { s: tn(0.08), e: tn(0.01), min: 1 }, speed: { s: 50, e: 200, min: 1 }, acc: [0, 50], rot: [250, 290], rs: [0, 0], life: [0.2, 0.8], freq: 0.005 / P, el: 2, max: 500, rect: [-w / 2, -h / 2, w, h], k, ks: k }, c.x, c.y));
    },
  };
}

function patchTetrioClient(source, { appearance = null, graphicsPreset = null, videoOverrides: extraVideo = null } = {}) {
  function replaceOne(pattern, replacer, label) {
    const matches = [...source.matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'))];
    if (matches.length !== 1) {
      throw new Error(`TETR.IO patch mismatch for "${label}" (expected 1 match, found ${matches.length})`);
    }
    const m = matches[0];
    const replacement = typeof replacer === 'function' ? replacer(m) : replacer;
    source = source.slice(0, m.index) + replacement + source.slice(m.index + m[0].length);
  }

  // Discover dynamic minified identifiers
  const loginMatch = source.match(/(\w+)\.login\(e\.token,e\.userid,\w+,!1\)/);
  if (!loginMatch) throw new Error('TETR.IO patch mismatch: login identifier not found');
  const authVar = loginMatch[1];

  const pixiMatch = source.match(/(\w+)=new (\w+)\.Application\(\{width:256,height:256,view:(\w+)\("pixi"\),antialias:"low"!==(\w+)\.video\.graphics/);
  if (!pixiMatch) throw new Error('TETR.IO patch mismatch: main Pixi app not found');
  const [, appVar, pixiNsVar, domFnVar, settingsVar] = pixiMatch;

  const fgMatch = source.match(/(\w+)=new \w+\.Application\(\{width:256,height:256,view:\w+\("pixi-fg"\)/);
  const fgVar = fgMatch ? fgMatch[1] : 'null';

  const audioMatch = source.match(/\b(\w+)=\(\(\)=>\{const e=new AudioContext/);
  if (!audioMatch) throw new Error('TETR.IO patch mismatch: audio manager not found');
  const audioVar = audioMatch[1];

  // 1.7.10 removed DEVHOOK_LOAD_REPLAY_RAW: fall back to the .ttr file-drop handler
  const soloMatch = source.match(/window\.DEVHOOK_LOAD_REPLAY_RAW=e=>\{(\w+)\.loadReplay\(/) ||
    source.match(/\.test\(\w+\.name\)\?\((\w+)\.loadReplay\(\w+,\{back:"home"\}\)/);
  if (!soloMatch) throw new Error('TETR.IO patch mismatch: solo replay controller not found');
  const soloVar = soloMatch[1];

  const multiplexMatch = source.match(/(\w+)\.ENTERMIDGAME_LOCKED=!1/);
  const multiplexVar = multiplexMatch ? multiplexMatch[1] : null;

  const preloadMatch = source.match(/(\w+)\.finish\(\)\);const \w+=\w+\.shift\(\)/);
  if (!preloadMatch) throw new Error('TETR.IO patch mismatch: preload controller not found');
  const preloadVar = preloadMatch[1];

  const trMatch = source.match(/(\w+)\.Zenith=class extends \1/);
  const trVar = trMatch ? trMatch[1] : null;
  const profileMatch = source.match(/function (\w+)\(e\)\{const t=document\.createElement\("div"\);t\.classList\.add\("oob_modal"\),t\.classList\.add\("tetra_modal"\)/);
  const profileVar = profileMatch ? profileMatch[1] : null;

  // Minified top-level names change between TETR.IO builds (1.7.10 renamed most of them), so the code
  // below is written with the 1.7.9 names and ren() swaps in the names found in this build.
  const pick = (re, i = 1) => { const mm = source.match(re); return mm ? mm[i] : null; };
  const animM = source.match(/([\w$]+)\.animate\(this\.self\.hm\.H\.holder,\{0:\{"pivot\.y":([\w$]+)\(([\w$]+)\.x\*this\.H\+1600\)\},1:\{"pivot\.y":\2\(\3\.x\*this\.Hh\)\}\},\.5,([\w$]+)\(/);
  const nsM = source.match(/([\w$]+)\.generic\.ns\.popup_defense=class extends ([\w$]+)\{/);
  const textM = source.match(/new ([\w$]+)\.Text\([^,]{1,20},\{font:([\w$]+)\.get\("hun"\)/);
  const N = {
    o: pixiNsVar, rt: settingsVar,
    Tc: animM?.[1], zs: animM?.[2], Ic: animM?.[3], a: animM?.[4],
    tp: nsM?.[1], Qc: nsM?.[2], m: textM?.[1], sc: textM?.[2],
    Rl: pick(/([\w$]+)\.play\("bgcircle"/),
    Vl: pick(/([\w$]+)\.create\(\{pointA:/),
    Hl: pick(/[,;]([\w$]+)=new [\w$]+\.Container,\1\.name="fxContainer"/),
    xc: pick(/const i=([\w$]+)\(e\.hm\.H\.stackobj,[\w$]+\([\w$]+\.x\*\(e\.Wh\+e\.Wh\*\(Math\.random\(\)-/),
    Cc: pick(/_updateContents\(\)\{([\w$]+)\(this\.container\)/),
    wa: pick(/i\.loop=([\w$]+)\[t\]\.loop/),
  };
  for (const k of Object.keys(N)) if (!N[k]) N[k] = k;
  // Works on code and on RegExp sources (names followed by . ( [ { or an escaped \. \( \[ \{)
  const ren = (code) => code.replace(/(?<![\w$.])(tp|Qc|rt|zs|Ic|Tc|Rl|Vl|Hl|xc|sc|Cc|wa|m|o|a)(?=\\?[.([{])/g, (k) => N[k].replace(/\$/g, '\\$'));
  const renCode = (code) => code.replace(/(?<![\w$.])(tp|Qc|rt|zs|Ic|Tc|Rl|Vl|Hl|xc|sc|Cc|wa|m|o|a)(?=[.([{])/g, (k) => N[k]);
  const renRe = (re) => new RegExp(ren(re.source), re.flags);

  // 1. Offline anonymous entry bypass
  replaceOne(
    new RegExp(`${domFnVar}\\("entry_button"\\)\\.addEventListener\\("click",\\(function\\(e\\)\\{let t=`),
    `${domFnVar}("entry_button").addEventListener("click",(window.__offlineEntryBound=true,function(e){if(window.__offlineMode){${authVar}.login("offline","000000000000000000000000","offline-replay",!1);document.body.classList.add("anon");${domFnVar}("entry_form").classList.add("hidden");${preloadVar}.finish();return}let t=`,
    'entry_button'
  );

  // 2. Expose WebAudio context on audio manager
  replaceOne(
    /const (\w+)=\{get id\(\)\{return (\w+)\.id\},get state\(\)/,
    (m) => `const ${m[1]}={get _ctx(){return ${m[2]}},get id(){return ${m[2]}.id},get state()`,
    'audio_ctx_getter'
  );

  // 3. Capture Pixi namespace
  replaceOne(
    new RegExp(`${appVar}=new ${pixiNsVar}\\.Application\\(\\{width:256,height:256,view:${domFnVar}\\("pixi"\\)`),
    `window.__nativePixi=${pixiNsVar},${appVar}=new ${pixiNsVar}.Application({width:256,height:256,view:${domFnVar}("pixi")`,
    'pixi_app'
  );

  // 4. Expose internal engine objects on window.__native
  const gamesGetter = multiplexVar ? `(${multiplexVar}?.games||[])` : '[]';
  const nativeObj = `window.__native={get games(){return ${gamesGetter}},get soloReplay(){return ${soloVar}},get app(){return ${appVar}},get foreground(){return ${fgVar}},get pixi(){return window.__nativePixi},get settings(){return ${settingsVar}},get audio(){return ${audioVar}},openProfile:${profileVar || 'null'}};`;
  if (/window\.DEVHOOK_LOAD_REPLAY_RAW=e=>/.test(source)) {
    replaceOne(/window\.DEVHOOK_LOAD_REPLAY_RAW=e=>/, `${nativeObj}window.DEVHOOK_LOAD_REPLAY_RAW=e=>`, 'native_hook');
  } else {
    // 1.7.10+: recreate the removed dev hook (client-cache waits for it)
    replaceOne(
      /(\w+)\("menus"\)\.addEventListener\("drop",/,
      (m) => `${nativeObj}window.DEVHOOK_LOAD_REPLAY_RAW=e=>{${soloVar}.loadReplay(e,{back:"home",isClientSide:!0}),${m[1]}("results").classList.add("fakereplay")};${m[0]}`,
      'native_hook'
    );
  }

  // 5. Fix countdown opening slide position in replay mode
  replaceOne(
    /case"slow":(\w+)\.animate\(this\.self\.hm\.H\.holder,\{0:\{"pivot\.y":(\w+)\((\w+)\.x\*this\.H\+1600\)\},1:\{"pivot\.y":\2\(\3\.x\*this\.Hh\)\}\},\.5,a\(\.06,\.18,\.42,1\.16\)\);break;/,
    (m) => {
      const [, animVar, scaleFn, constVar] = m;
      return `case "slow": {
        const holder = this.self.hm.H.holder;
        const startPivot = ${scaleFn}(${constVar}.x * this.H + 1600);
        if (this.options.display_replay) holder.pivot.y = startPivot;
        ${animVar}.animate(holder, {0: {"pivot.y": startPivot}, 1: {"pivot.y": ${scaleFn}(${constVar}.x * this.Hh)}}, .5, a(.06, .18, .42, 1.16));
        break;
      }`;
    },
    'slow_countdown_slide'
  );

  // 6. Capture SFX events for deterministic offline audio mixing (sounds named in window.__trdrMuteSfx, or played inside
  // window.__trdrMuteWindow [from, to] timeline seconds except the countdown, are skipped)
  // SePlay's pan/rate params and its playing-sounds map were renamed in 1.7.10 (s->n pan, C->y map)
  const sePlayM = source.match(/SePlay:function\(t,\w+=1,(\w+)=0,(\w+)=1\)/);
  const sePan = sePlayM ? sePlayM[1] : 's', seRate = sePlayM ? sePlayM[2] : 'i';
  const seMap = pick(/const p=\{\};return (\w+)\.set\(p,r\),p\},SeStop:/) || 'C';
  replaceOne(
    new RegExp(`if\\(a<=0\\)return null;const r=e\\.createBufferSource\\(\\);r\\.buffer=b;`),
    `if(a<=0)return null;if(window.__trdrMuteSfx&&window.__trdrMuteSfx.has(t))return null;{const mw=window.__trdrMuteWindow;if(mw&&e.currentTime>=mw[0]&&e.currentTime<=mw[1]&&!/^(countdown|go$)/.test(t))return null}const __tpCustom=window.__tpResolveCustomSfx?window.__tpResolveCustomSfx(t):null;if(window.__offlineSfx){const __cb=__tpCustom?__tpCustom.buffer:b;const __co=__tpCustom?__tpCustom.offset:o.offset;const __cl=__tpCustom?__tpCustom.len:o.len;const q={buffer:__cb,offset:__co,length:__cl,gain:a,pan:"minimal"!==${settingsVar}.video.graphics?${sePan}:0,rate:"minimal"!==${settingsVar}.video.graphics?${seRate}:1,time:e.currentTime,stop:Infinity};window.__offlineSfx.push(q);const token={};${seMap}.set(token,{stop:(t=0)=>{q.stop=Math.min(q.stop,t||e.currentTime)}});return token}if(__tpCustom){const __res=window.__tpPlayResolvedSfx?window.__tpPlayResolvedSfx(e,__tpCustom,a,"minimal"!==${settingsVar}.video.graphics?${sePan}:0,"minimal"!==${settingsVar}.video.graphics?${seRate}:1):null;if(__res)return __res;}const r=e.createBufferSource();r.buffer=b;`,
    'sfx_hook'
  );

  // 7. Expose AudioContext & track BGM async jobs + decoded cache
  replaceOne(
    /BgmKill:(\w+),BgmFadeOut:(\w+)/,
    (m) => `_context:e,BgmKill:${m[1]},BgmFadeOut:${m[2]}`,
    'bgm_kill_context'
  );
  replaceOne(
    /async function p\(t,l,p\)\{if\(o===t\)return;/,
    'function p(...args){const task=__offlinePlayBgm(...args),jobs=window.__offlineBgmJobs??=new Set;jobs.add(task);task.then(()=>jobs.delete(task),()=>jobs.delete(task));return task}async function __offlinePlayBgm(t,l,p){if(o===t)return;',
    'bgm_play_wrap'
  );
  replaceOne(
    /if\((\w+)\[t\]\.type===(\w+)\.DYNAMIC\)return void async function\(t,(\w+)\)/,
    (m) => `if(${m[1]}[t].type===${m[2]}.DYNAMIC)return await async function(t,${m[3]})`,
    'bgm_dyn_await'
  );
  let bgmFileMap = 's';
  replaceOne(
    /await (\w+)\(t\);const (\w+)=await e\.decodeAudioData\((\w+)\.get\(t\)\.slice\(0\)\)/,
    (m) => { bgmFileMap = m[3]; return `await ${m[1]}(t);const ${m[2]}=window.__offlineDecodedBgm?.get(t)??await e.decodeAudioData(${m[3]}.get(t).slice(0))`; },
    'bgm_decode_cache'
  );
  replaceOne(
    /BgmLoadFile:(\w+),BgmSetVolume:/,
    (m) => `BgmLoadFile:${m[1]},BgmPreloadDecoded:async t=>{await ${m[1]}(t);const buffers=window.__offlineDecodedBgm??=new Map;if(!buffers.has(t))buffers.set(t,await e.decodeAudioData(${bgmFileMap}.get(t).slice(0)))},BgmSetVolume:`,
    'bgm_preload'
  );
  replaceOne(
    /BgmDynSetParam:function\((\w+),(\w+)\)\{if\(null==(\w+)\)return;/,
    (m) => `BgmDynSetParam:function(${m[1]},${m[2]}){(window.__offlineDynParams??=new Map).set(${m[1]},${m[2]});if(null==${m[3]})return;`,
    'bgm_dyn_param_remember'
  );
  replaceOne(
    /(\w+)\.primaryGain\.connect\((\w+)\),(\w+)=(\w+),(\w+)=\1,(\w+)\.push\(\1\)/,
    (m) =>
      `${m[1]}.primaryGain.connect(${m[2]}),${m[3]}=${m[4]},window.__offlineDynParams?.forEach((v,k)=>{const i=${m[1]}.comp.paramsMapping.get(k);null!=i&&(${m[1]}.params[i]=v)}),${m[5]}=${m[1]},${m[6]}.push(${m[1]})`,
    'bgm_dyn_param_apply'
  );
  replaceOne(
    /async function (\w+)\((\w+),(\w+)\)\{if\(\2\.audioFiles\.has\(\3\)\)return;if\(\2\.currentlyLoading\.has\(\3\)\)return;/,
    (m) => {
      const [fn, a1, a2] = [m[1], m[2], m[3]];
      return `function ${fn}(${a1},${a2}){const task=__offlineDynFetch(${a1},${a2}),jobs=window.__offlineBgmJobs??=new Set;jobs.add(task);task.then(()=>jobs.delete(task),()=>jobs.delete(task));return task}async function __offlineDynFetch(${a1},${a2}){if(${a1}.audioFiles.has(${a2}))return;if(${a1}.currentlyLoading.has(${a2}))return;`;
    },
    'bgm_dyn_fetch_wrap'
  );
  replaceOne(
    /async function (\w+)\((\w+),(\w+)\)\{\2\.audioFiles\.has\(\3\)&&\(\2\.currentlyDecoding\.has\(\3\)\|\|\2\.audioBuffers\.has\(\3\)\|\|/,
    (m) => {
      const [fn, a1, a2] = [m[1], m[2], m[3]];
      return `function ${fn}(${a1},${a2}){const task=__offlineDynDecode(${a1},${a2}),jobs=window.__offlineBgmJobs??=new Set;jobs.add(task);task.then(()=>jobs.delete(task),()=>jobs.delete(task));return task}async function __offlineDynDecode(${a1},${a2}){${a1}.audioFiles.has(${a2})&&(${a1}.currentlyDecoding.has(${a2})||${a1}.audioBuffers.has(${a2})||`;
    },
    'bgm_dyn_decode_wrap'
  );

  // 8. Disable online multiplayer server connection
  replaceOne(
    /document\.body\.classList\.contains\("banstatus_restrict"\)\|\|(\w+)\.connect\(\)/,
    'document.body.classList.contains("banstatus_restrict")||void 0',
    'disable_ws_connect'
  );

  // 9. Apply optional video config / graphics preset
  const videoOverrides = { ...(appearance?.video || {}), ...(extraVideo || {}) };
  if (graphicsPreset) {
    videoOverrides.graphics = graphicsPreset;
  }
  if (Object.keys(videoOverrides).length > 0) {
    replaceOne(
      /function (\w+)\(\)\{const e=localStorage\.getItem\("userConfig"\);/,
      (m) => {
        const fnName = m[1];
        return `function ${fnName}(){__offlineLoadConfig();Object.assign(${settingsVar}.video,${JSON.stringify(videoOverrides)});}function __offlineLoadConfig(){const e=localStorage.getItem("userConfig");`;
      },
      'userConfig_override'
    );
  }

  // 10. Apply connected skins if provided by .tpse / Tetrio+
  const hasConnectedMinos = Boolean(appearance?.assets?.['/res/skins/minos/connected.png']);
  const hasConnectedGhost = Boolean(appearance?.assets?.['/res/skins/ghost/connected.png']);
  const wantConnected = appearance?.useConnectedSkin !== undefined
    ? Boolean(appearance.useConnectedSkin)
    : (hasConnectedMinos || hasConnectedGhost);
  if (wantConnected && (hasConnectedMinos || hasConnectedGhost)) {
    replaceOne(
      /window\.DEVHOOK_CONNECTED_SKIN=\(\)=>\{([^}]+)\};/,
      (m) => `${m[0]}window.__tpWantConnectedSkin=true;`,
      'connected_skin'
    );
  }

  // 10b. Custom SFX atlas (.tpse) and/or individual audio files (.mp3/.ogg/.wav)
  if ((appearance?.sfxAtlas?.atlasDataUrl && appearance?.sfxAtlas?.sprites) || appearance?.sfxFiles) {
    source += `\n;window.__tpCustomSfx=${JSON.stringify(appearance.sfxAtlas || null)};` +
      `window.__tpCustomSfxFiles=${JSON.stringify(appearance.sfxFiles || null)};` +
      `(function(){` +
      `let __atlasBuf=null,__loading=null;const __fileBufs=Object.create(null);` +
      `window.__tpEnsureCustomSfx=async function(ctx){` +
      `if(!ctx)return null;` +
      `if(__loading)return __loading;` +
      `__loading=(async()=>{` +
      `const tasks=[];` +
      `if(window.__tpCustomSfx?.atlasDataUrl&&!__atlasBuf){` +
      `tasks.push((async()=>{try{const r=await fetch(window.__tpCustomSfx.atlasDataUrl);const ab=await r.arrayBuffer();__atlasBuf=await ctx.decodeAudioData(ab);}catch{}})());` +
      `}` +
      `if(window.__tpCustomSfxFiles){` +
      `for(const [name,url] of Object.entries(window.__tpCustomSfxFiles)){` +
      `tasks.push((async()=>{try{const r=await fetch(url);const ab=await r.arrayBuffer();const buf=await ctx.decodeAudioData(ab);__fileBufs[name]=buf;__fileBufs[name.toLowerCase()]=buf;}catch{}})());` +
      `}` +
      `}` +
      `await Promise.all(tasks);return true;` +
      `})();` +
      `return __loading;` +
      `};` +
      `window.__tpResolveCustomSfx=function(name){` +
      `if(!name)return null;` +
      `const key=String(name);` +
      `const fb=__fileBufs[key]||__fileBufs[key.toLowerCase()];` +
      `if(fb)return{buffer:fb,offset:0,len:fb.duration};` +
      `const sp=window.__tpCustomSfx?.sprites?.[key]||window.__tpCustomSfx?.sprites?.[key.toLowerCase()];` +
      `if(!sp||!__atlasBuf)return null;` +
      `const off=(Array.isArray(sp)?Number(sp[0]):Number(sp.offset||0))/1000;` +
      `const dur=(Array.isArray(sp)?Number(sp[1]):Number(sp.duration||0))/1000;` +
      `if(!(dur>0))return null;` +
      `return{buffer:__atlasBuf,offset:Math.max(0,off),len:dur};` +
      `};` +
      `window.__tpPlayResolvedSfx=function(ctx,resolved,vol,pan,rate){` +
      `if(!ctx||!resolved?.buffer||!(resolved.len>0))return null;` +
      `try{const src=ctx.createBufferSource();src.buffer=resolved.buffer;` +
      `if(typeof rate==='number'&&Number.isFinite(rate)&&rate>0)src.playbackRate.value=rate;` +
      `const g=ctx.createGain();g.gain.value=Math.max(0,Number(vol??1));` +
      `if(typeof ctx.createStereoPanner==='function'&&pan){const p=ctx.createStereoPanner();p.pan.value=Math.max(-1,Math.min(1,Number(pan)||0));src.connect(p);p.connect(g);}else{src.connect(g);}` +
      `g.connect(ctx.destination);src.start(ctx.currentTime,resolved.offset,resolved.len);return src;}catch{return null;}` +
      `};` +
      `})();`;
  }

  // 11. Optional 3-2-1 countdown before GO! in replay mode (GO! always plays)
  replaceOne(
    /this\.PlayZoomInto\(\),e\.countdown\)\)\{const t=e\.stride\?e\.mission\?500:0:e\.precountdown;/,
    'this.PlayZoomInto(),((e.countdown&&!window.__disableReplayCountdown)||window.__enableReplayCountdown))){const t=e.stride?(e.mission?500:0):(window.__enableReplayCountdown?(window.__trdrPrecountdown||400):(window.__disableReplayCountdown?0:e.precountdown));',
    'countdown_enable'
  );
  replaceOne(
    /for\(let t=e\.countdown_count;t>0;t--\)/,
    'for(let t=(window.__enableReplayCountdown?3:(window.__disableReplayCountdown?0:e.countdown_count));t>0;t--)',
    'countdown_count_3'
  );

  // 12. Enable Zenith Tower dynamic background & music from frame 0 when replaying Quick Play 2 (zenith / zenithex)
  if (trVar) {
    const soloStartRe = new RegExp(
      `([a-zA-Z_$][\\w$]*)=new [a-zA-Z_$][\\w$]*\\("replay",\\{replay:\\w+\\}\\),[^;]*\\1\\.on\\("start",\\(function\\(\\)\\{${domFnVar}\\("replaytools"\\)\\.classList\\.remove\\("disabled"\\),${audioVar}\\.BgmPlaySmoothly\\("shiroi-hyoutan"\\);`
    );
    const soloMatchStart = source.match(soloStartRe);
    if (soloMatchStart) {
      const gameVar = soloMatchStart[1];
      replaceOne(
        soloStartRe,
        (m) => {
          const zenithInit =
            `(${gameVar}.__zenithInit={gamemode:e.gamemode,mods:e.replay?.options?.zenith_mods||[],elf:Boolean(e.replay?.options?.zenith_elf||(e.replay?.options?.zenith_mods||[]).includes("elf"))}),` +
            `(window.__trdrIsElfRun=Boolean(${gameVar}.__zenithInit.elf)),` +
            `((e.gamemode==="zenith"||e.gamemode==="zenithex")&&(` +
            `${audioVar}.BgmPlaySmoothlyWithRandom(${gameVar}.__zenithInit.elf?"cross-strike-dispatch":"zenith"),` +
            `${audioVar}.BgmDynSetParam("state",2),` +
            `${audioVar}.BgmDynSetParam("isExpert",e.gamemode==="zenithex"||${gameVar}.__zenithInit.mods.includes("expert")?1:0),` +
            `${audioVar}.BgmDynSetParam("isReverse",${gameVar}.__zenithInit.mods.some(mod=>String(mod).endsWith("_reversed"))?1:0),` +
            `((!${gameVar}.__zenithPres||window.__zenithPres!==${gameVar}.__zenithPres)&&(${gameVar}.__zenithPres=new ${trVar}.Zenith({active:[${gameVar}],inactive:[],primary:${gameVar}},{games:{self:${gameVar},spec:null,get:()=>null,set:()=>{},delete:()=>{}},Find:()=>null,SetSpectate:()=>{},SetPresentation:()=>{}}),window.__zenithPres=${gameVar}.__zenithPres,${gameVar}.__zenithPres._panelSoil?.darkover&&(${gameVar}.__zenithPres._panelSoil.darkover.alpha=0)))` +
            `)),` +
            `${gameVar}.on("start",`;
          const zenithStart =
            `;const __zi=${gameVar}.__zenithInit;` +
            `if(__zi&&(__zi.gamemode==="zenith"||__zi.gamemode==="zenithex")){` +
            // Workshop Crafting (1.7.10 "elf" mod) has its own song instead of the dynamic tower music
            `${audioVar}.BgmPlaySmoothlyWithRandom(__zi.elf?"cross-strike-dispatch":"zenith");` +
            `${audioVar}.BgmDynSetParam("state",2);` +
            `}else{${audioVar}.BgmPlaySmoothly("shiroi-hyoutan");}`;
          return m[0]
            .replace(`${gameVar}.on("start",`, zenithInit)
            .replace(`,${audioVar}.BgmPlaySmoothly("shiroi-hyoutan");`, zenithStart);
        },
        'zenith_replay_start'
      );
      const soloEndRe = new RegExp(
        `(${domFnVar}\\("replaytools"\\)\\.classList\\.add\\("disabled"\\),[a-zA-Z_$][\\w$]*\\.setUnsafeTimeout\\(\\(\\(\\)=>\\{[a-zA-Z_$][\\w$]*\\(!0\\),)(${audioVar}\\.BgmPlaySmoothly\\(.*?\\))(,${domFnVar}\\("replay"\\)\\.classList\\.add\\("hidden"\\))`
      );
      replaceOne(
        soloEndRe,
        (m) =>
          `${m[1]}(window.__zenithPres?(${audioVar}.BgmDynSetParam("state",0),(window.__zenithPres.primary=null),(window.__zenithPres.multiplex?.games&&(window.__zenithPres.multiplex.games.self=null))):${m[2]})${m[3]}`,
        'zenith_replay_end'
      );
    }
  }

  // 13. Ensure getZenithStats().speedrun.splits always exists for Zenith speedrun mode replays
  replaceOne(
    /getZenithStats:\(\)=>([a-zA-Z_$][\w$]*),/,
    (m) =>
      `getZenithStats:()=>((${m[1]}||(${m[1]}={})),${m[1]}.speedrun||(${m[1]}.speedrun={splits:{pb:[0,0,0,0,0,0,0,0,0],gold:[0,0,0,0,0,0,0,0,0]}}),${m[1]}),`,
    'zenith_speedrun_stats'
  );

  // 14. Fix B2B counter stuck at the surge position after a surge break.
  replaceOne(
    /update\((\w+),(\w+)\)\{if\(!this\.parent\.IsFullMode\(\)\)return;if\(!this\.text\)\{if\(!\["set","up","up_large","up_charged"\]\.includes\(\1\)\)return;if\(this\.create\(\2\),!this\.text\)return\}this\._anims\.forEach\(\((\w+)=>(\w+)\.stop\(\3,1\)\)\),this\._anims\.length=0;/,
    (m) =>
      `${m[0]}if(0===this._knownamt&&["set","up","up_large","up_charged"].includes(${m[1]})){if(this.delete(),this.create(${m[2]}),!this.text)return}`,
    'b2b_stuck_surge_position'
  );

  // 15. Bigger B2B counter for Season 1 rules (chaining, no surge); the Big B2B Counter toggle turns it off
  replaceOne(
    /(new \w+\.generic\.ns\.b2b\(this,\{texture:new (\w+)\.Texture\(t,new \2\.Rectangle\(2,214,92,92\)\),font_opts:\{\},size:)22(,y:220\}\))/,
    (m) => `${m[1]}(this.S.setoptions.b2bchaining&&!this.S.setoptions.b2bcharging&&window.__trdrBigB2B===true?30:22)${m[3]}`,
    'b2b_season1_size'
  );

  // 15b. Expose TETR.IO's built-in Now Playing popup function ($i)
  {
    const npMatch = [...source.matchAll(/function ([\w$]+)\((\w+)\)\{if\(!(\w+)\.volume\.music\)return;const (\w+)=(\w+)\("now_playing"\)/g)];
    if (npMatch.length === 1) {
      source = source.replace(npMatch[0][0], `window.__trdrShowNowPlaying=${npMatch[0][1]};${npMatch[0][0]}`);
    }
  }

  // 16. Expose TETR.IO's "apply settings" & "rebuild filters" so the Engine preview can change settings live
  //     (background, invert, bloom, chromatic aberration are only applied by these). Optional: skipped if not found.
  // 17. Replay "next round" delay (1 s after the KO) can be stretched, so the Round Score Screen
  //     plays after the KO animation like in a live match. Optional: skipped if not found.
  {
    const nr = /"next"===(\w+)\?50:500\),void (\w+)\.setUnsafeTimeout\(\(\(\)=>\{(\w+)\.endNow\(\),(\w+)\(\)\}\),"next"===\1\?100:1e3\)/g;
    const found = [...source.matchAll(nr)];
    if (found.length === 1) {
      const [all, mode, timer, game, next] = found[0];
      const rep = `"next"===${mode}?50:(window.__trdrNextRoundDelay||1e3)-500),void ${timer}.setUnsafeTimeout((()=>{${game}.endNow(),${next}()}),"next"===${mode}?100:(window.__trdrNextRoundDelay||1e3))`;
      source = source.slice(0, found[0].index) + rep + source.slice(found[0].index + all.length);
    }
  }

  for (const [pattern, hook] of [
    // 1.7.10 put the Christmas skin swap in front: if(Hc.tetrio_original||(...),Hc.tetrio=...,Ct(),rt.handling...
    [/function (\w+)\(\)\{if\([^{};]{0,200}?\w+\.handling\.arr=parseFloat\(/g, '__trdrApplySettings'],
    [/function (\w+)\(\)\{if\((\w+)\)\{if\("ultra"!==\w+\.video\.graphics\)return \2\.filters=null/g, '__trdrRebuildFilters'],
  ]) {
    const found = [...source.matchAll(pattern)];
    if (found.length !== 1) continue;
    const m = found[0];
    const inject = `window.${hook}=()=>${m[1]}();`;
    source = source.slice(0, m.index) + inject + source.slice(m.index);
  }

  // 1.7.10 bug: a Quick Play replay opened from a file has no record, and the results screen reads
  // record.extras.zenith.mods for the Workshop "TOYS BUILT" line, which throws and fails the whole load
  source = source.replace(
    /([\w$]+)\.extras\.zenith\.mods\.includes\("elf"\)&&([\w$]+)\(([\w$]+),"TOYS BUILT",([\w$]+)\.zenith\.toys_built\)/,
    (m, r, w, x, u) => `(${r}?.extras?.zenith?.mods?${r}.extras.zenith.mods.includes("elf"):Boolean(window.__trdrIsElfRun||${u}.zenith?.toys_built>0))&&${w}(${x},"TOYS BUILT",${u}.zenith.toys_built)`
  );

  // 18. Pro Mode in replays: TETR.IO hides the big objective number behind the board when watching a
  // replay; show it when Trdr's Pro Mode is on
  {
    const find = '!this.parent.S.setoptions.pro&&!this.parent.S.setoptions.zenith||this.parent.S.setoptions.display_replay||(';
    if (source.split(find).length === 2) {
      source = source.replace(find, '!this.parent.S.setoptions.pro&&!this.parent.S.setoptions.zenith||this.parent.S.setoptions.display_replay&&!window.__trdrPro||(');
    } else {
      console.warn('[client-patcher] pro_backer: pattern not found');
    }
  }

  // 19. Background Music "Blitz": hyper velocity doesn't loop in TETR.IO (Blitz is 2 minutes); the runner
  // names it in window.__trdrLoopTrack so it starts over from the beginning in longer replays
  {
    const find = renCode('i.loop=wa[t].loop,i.loopStart=wa[t].loopStart,i.loopEnd=wa[t].loopEnd,');
    if (source.split(find).length === 2) {
      source = source.replace(
        find,
        () => renCode('i.loop=wa[t].loop||window.__trdrLoopTrack===t,i.loopStart=window.__trdrLoopTrack===t?0:wa[t].loopStart,i.loopEnd=window.__trdrLoopTrack===t?0:wa[t].loopEnd,')
      );
    } else {
      console.warn('[client-patcher] bgm_loop_track: pattern not found');
    }
  }

  // 20. Old Attack Style (Season 1 floating per-clear counter: "3 + 1" or "4" at clear position)
  {
    const pdKey = renCode('tp.generic.ns.popup_defense=class extends Qc{');
    const pdIdx = source.indexOf(pdKey);
    if (pdIdx >= 0) {
      // The old client's attack/cancel shouts: SCREEN-blended numbers with a dim SCREEN "shadow" copy that
      // grows (and, for attack, sinks), the old keyframes and easing, and on Ultra the old streak particles.
      // Size, colours, spacing and position stay as tuned against the reference footage. y offsets are the
      // old pivot keyframes turned into movement of the number's centre (old units x1.14 for this size).
      const oldAtkClass = renCode(
        `tp.generic.ns.old_attack=class extends Qc{` +
        `create(d,off,t={}){` +
        `if("off"===rt.video.actiontext||"some"===rt.video.actiontext)return;` +
        `if(!this.parent.IsFullMode())return;` +
        `if(!d&&!off)return;` +
        `this.activeContainers||(this.activeContainers=new Set);` +
        `const px=zs(Ic.x*(t.x??this.parent.ctx.Wh));` +
        `const py=zs(Ic.x*(Math.min((t.top??t.y??20)-.5,39)-(this.parent.ctx.B-.5)));` +
        `const parts=[];` +
        `if(d>0)parts.push({t:String(d),c:3841227,s:1,k:"defense"});` +
        `if(d>0&&off>0)parts.push({t:"+",c:11842740,s:.6,k:"plus"});` +
        `if(off>0)parts.push({t:String(off),c:16301056,s:1,k:"offence"});` +
        `const c=new o.Container;` +
        `const fSize=zs(Ic.x*1.9);` +
        `const gap=zs(Ic.x*.42);` +
        `const flat="minimal"===rt.video.graphics;` +
        `let curX=0;const items=[];` +
        `for(const p of parts){` +
        `const fo={font:sc.get("hun"),rasterize:flat,fontSize:Math.round(fSize*p.s),weight:700,anchor:[.5,.5]};` +
        `const txt=new m.Text(p.t,{...fo,tint:p.c});` +
        `const w=txt.width;const by="+"===p.t?-Ic.x*.06:0;` +
        `let sh=null;` +
        `if("plus"!==p.k&&!flat){sh=new m.Text(p.t,{...fo,tint:"offence"===p.k?2432256:2375761});sh.blendMode=o.BLEND_MODES.SCREEN;sh.alpha=.8;sh.x=curX+w/2;sh.y=zs(by);c.addChild(sh);}` +
        `txt.blendMode=o.BLEND_MODES.SCREEN;txt.x=curX+w/2;txt.y=zs(by);txt.alpha=flat?1:0;c.addChild(txt);` +
        `items.push({txt,sh,k:p.k,by});` +
        `curX+=w+gap;` +
        `}` +
        `c.pivot.x=Math.max(0,(curX-gap)/2);` +
        `c.x=px;c.y=py;c.zIndex=1e3;` +
        `this.parent.H.holder.addChild(c);` +
        `this.activeContainers.add(c);` +
        `const kill=()=>{this.activeContainers?.delete(c);try{c.destroy({children:!0})}catch{}};` +
        `if(flat){setTimeout(kill,750);return}` +
        `const ease=a(.1,.38,0,.88);` +
        `const Y=(b,v)=>b+1.14*v+"r";` +
        `const S=(s,y,al,wt)=>({"scale.x":s,"scale.y":s,y,alpha:al,weight:wt});` +
        `items.forEach(({txt,sh,k,by},i)=>{` +
        `const main="offence"===k?{0:S(.8,Y(by,12),0,650),.1:S(1.5,Y(by,-2),1,700),.6:S(1,Y(by,0),.95,700),1:S(.9,Y(by,1.3),0,0)}:{0:S(1.4,Y(by,-2),0,650),.1:S(.9,Y(by,1.3),1,700),.6:S(1,Y(by,0),.95,700),1:S(1.1,Y(by,-1.8),0,0)};` +
        `Tc.animate(txt,main,2,ease,0===i?kill:void 0);` +
        `if(sh)Tc.animate(sh,"offence"===k?{0:S(1,Y(by,0),.8,560),.6:S(2.2,Y(by,29),.5,350),1:S(3,Y(by,70),0,0)}:{0:S(.9,Y(by,1.3),.8,560),.6:S(1.6,Y(by,0),.5,350),1:S(.9,Y(by,1.3),0,0)},1,ease);` +
        `});` +
        `if("ultra"===rt.video.graphics&&window.__trdrOldFX){const kk=zs(Ic.x)*this.parent.ctx.hm.S()/34.875;items.forEach(({txt,k})=>{if("plus"===k)return;const g=txt.getGlobalPosition(new o.Point,!1);window.__trdrOldFX.shout(k,g.x,g.y,kk)})}` +
        `}` +
        `delete(){if(this.activeContainers){for(const c of this.activeContainers)try{c.destroy({children:!0})}catch{}this.activeContainers.clear();}}` +
        `},`);
      source = source.slice(0, pdIdx) + oldAtkClass + source.slice(pdIdx);
    }
    // Old Attack Style: the old client's attack sparks (oldAttackFxFactory above) instead of the beam line
    {
      const vlKey = `const ${N.Vl}=(()=>{`;
      const outPat = renRe(/Vl\.create\(\{pointA:\[(\w+)\.x,\1\.y\],pointB:\[(\w+)\.pos\.x\+\(Math\.random\(\)-\.5\)\*\(\2\.scale\*zs\(Ic\.x\*(\w+)\.Wh\)\),\2\.pos\.y\+\(Math\.random\(\)-\.5\)\*\(\2\.scale\*zs\(Ic\.x\*\3\.Hh\)\)\],duration:(\w+)\.setoptions\.garbagespeed\/\(\3\.lm\.H\.playbackSpeed\|\|1\)\/60,intensity:(\w+)\*\3\.hm\.H\.holderstate\.cos,layer:\3\.hm\.IsFullMode\(\)\?"front":"sub"\}\)/g);
      const outFound = [...source.matchAll(outPat)];
      if (source.split(vlKey).length === 2 && outFound.length === 1) {
        const [all, pt, tgt, game, gsm, lines] = outFound[0];
        source =
          source.slice(0, outFound[0].index) +
          `(window.__trdrOldAttackStyle&&window.__trdrOldFX&&window.__trdrOldFX.attack(${game},${gsm},${lines},${pt},${tgt})||${all})` +
          source.slice(outFound[0].index + all.length);
        source = source.replace(
          vlKey,
          () => `window.__trdrOldFX=(${oldAttackFxFactory.toString()})(()=>${N.o},()=>${N.Hl},()=>${N.rt},(v)=>${N.zs}(v),()=>${N.Ic},(...v)=>${N.xc}(...v));${vlKey}`
        );
      } else {
        console.warn('[client-patcher] old_attack_sparks: pattern not found');
      }
    }
    // Old Attack Style: the old layered impending-garbage bar (oldAttackFxFactory "bar")
    {
      const segUpd = renCode('_updateContents(){Cc(this.container);let e=0;for(const t of this.d.segments.values()){const ');
      const segProg = renCode('this.d.dirty&&this._updateContents(),["medium","high","ultra"].includes(rt.video.graphics)))for(const t of this.d.segments.values()){if("corruption"');
      if (source.split(segUpd).length === 2 && source.split(segProg).length === 2) {
        source = source.replace(segUpd, () => segUpd.replace('_updateContents(){', '_updateContents(){if(window.__trdrOldAttackStyle&&window.__trdrOldFX)return window.__trdrOldFX.bar.draw(this);'));
        source = source.replace(
          segProg,
          () => renCode('(window.__trdrOldAttackStyle&&window.__trdrOldFX?window.__trdrOldFX.bar.tick(this,e):(this.d.dirty&&this._updateContents(),["medium","high","ultra"].includes(rt.video.graphics)))))for(const t of this.d.segments.values()){if("corruption"')
        );
      } else {
        console.warn('[client-patcher] old_garbage_bar: pattern not found');
      }
    }
    // Old Attack Style: old action-text streaks (Ultra) when a TRIPLE / T-SPIN / B2B / COMBO text appears
    {
      const splEnd = renCode('e===this.text&&this.delete()}),5e3)}}delete(){this.text&&(this.text.destroy(),this.text=null)}},tp.generic.ns.shout');
      if (source.split(splEnd).length === 2) {
        source = source.replace(splEnd, () => splEnd.replace('5e3)}}delete(){', '5e3)};window.__trdrOldAttackStyle&&window.__trdrOldFX&&this.text&&window.__trdrOldFX.splash(this)}delete(){'));
      } else {
        console.warn('[client-patcher] old_splash_streaks: pattern not found');
      }
    }
    // Old Attack Style: the B2B background ring with the old client's numbers (200 particles at speed 250)
    {
      const ringPat = renRe(/(\w+)\.hm\.IsFullMode\(\)&&0!==\1\.lm\.H\.soundSkipRate&&Rl\.play\("bgcircle"\),(\w+)\.stats\.btb>1&&/g);
      const ringFound = [...source.matchAll(ringPat)];
      if (ringFound.length === 1) {
        const m = ringFound[0];
        source = source.slice(0, m.index) + m[0].replace(`${N.Rl}.play("bgcircle")`, () => `${N.Rl}.play("bgcircle",window.__trdrOldAttackStyle?{amt:200,speed:250}:{})`) + source.slice(m.index + m[0].length);
      } else {
        console.warn('[client-patcher] old_b2b_ring: pattern not found');
      }
    }
    const bounceKey = renCode('case"bounce":Tc.animate(');
    const bounceIdx = source.indexOf(bounceKey);
    if (bounceIdx >= 0) {
      source =
        source.slice(0, bounceIdx) +
        renCode('case"bounce_fast":Tc.animate(this.text,{0:{y:`${this.options.y}r`,alpha:1,weight:600},.1:{y:this.options.y-10+"r",alpha:1,weight:600},.2:{y:`${this.options.y}r`,alpha:1,weight:600},.52:{y:`${this.options.y}r`,alpha:.95,weight:570},.94:{y:`${this.options.y}r`,alpha:0,weight:0},1:{y:`${this.options.y}r`,alpha:0,weight:0}},6,a(.1,.38,0,.88),(()=>{this.delete()}));break;') +
        source.slice(bounceIdx);
    }
    const fxCombo = renCode('this.effects.set("combo",new tp.generic.ns.splash(this,{size:60,color:16777215,y:255,animation:"bounce",font_opts:{}}))');
    if (source.split(fxCombo).length === 2) {
      source = source.replace(
        fxCombo,
        () => `${fxCombo},` + renCode(`this.effects.set("spike",new tp.generic.ns.splash(this,{size:39,color:16767332,y:332,animation:"bounce_fast",font_opts:{}})),this.effects.set("old_attack",new tp.generic.ns.old_attack(this,{}))`)
      );
    }
    const atkPat = /!(\w+)\.c\.IsServer\(\)&&\((\w+)\.lastoffensive\.defense&&\1\.hm\.H\.board\.fx\("popup_defense"\)\.create\(\2\.lastoffensive\.defense,\{x:\2\.lastoffensive\.x,y:\2\.lastoffensive\.y,evasive:\1\.iom\.IsLocal\(\)\}\),\2\.lastoffensive\.offence\)\)\{([\s\S]*?)\1\.hm\.H\.board\.fx\("popup_offence"\)\.create\(\2\.spike\.count,\{x:\2\.lastoffensive\.x,y:\2\.lastoffensive\.y,evasive:\1\.iom\.IsLocal\(\)\}\)\}/g;
    const found = [...source.matchAll(atkPat)];
    if (found.length === 1) {
      const [all, eVar, tVar] = found[0];
      // Old Attack Style spike: the old white dust over the board instead of today's star burst
      const inner = found[0][3].replace(
        /[\w$]+\.play\("spike_flair",\{x:(\w+)\.x,y:\1\.y,w:(\w+)\.W\*\2\.hm\.S\(\),h:\2\.H\*\2\.hm\.S\(\)\}\)/,
        (m) => `(window.__trdrOldAttackStyle&&window.__trdrOldFX?window.__trdrOldFX.spikeDust(${eVar}):${m})`
      );
      const cleanRep = `!${eVar}.c.IsServer()&&(window.__trdrOldAttackStyle?((${tVar}.lastoffensive.defense||${tVar}.lastoffensive.offence)&&(${eVar}.hm.H.board.fx("old_attack")?.create(${tVar}.lastoffensive.defense||0,${tVar}.lastoffensive.offence||0,{x:${tVar}.lastoffensive.x,y:${tVar}.lastoffensive.y,top:${tVar}.lastoffensive.top})),${tVar}.lastoffensive.offence):(${tVar}.lastoffensive.defense&&${eVar}.hm.H.board.fx("popup_defense").create(${tVar}.lastoffensive.defense,{x:${tVar}.lastoffensive.x,y:${tVar}.lastoffensive.y,evasive:${eVar}.iom.IsLocal()}),${tVar}.lastoffensive.offence))){${inner}(window.__trdrOldAttackStyle?(${tVar}.spike.count>=10&&(${eVar}.hm.H.board.fx("spike")?.create(${tVar}.spike.count+" \\fb3SPIKE"),window.__trdrOldFX?.spikeUltra(${eVar}))):${eVar}.hm.H.board.fx("popup_offence").create(${tVar}.spike.count,{x:${tVar}.lastoffensive.x,y:${tVar}.lastoffensive.y,evasive:${eVar}.iom.IsLocal()}))}`;
      source = source.slice(0, found[0].index) + cleanRep + source.slice(found[0].index + all.length);
    }
    // Old Attack Style sits above the TOP cleared line (TETR.IO's own popups use the middle one)
    source = source.replace(
      /(\w+)\.lastoffensive\.y=Math\.round\((\w+)\.length\?\2\[Math\.round\(\(\2\.length-1\)\/2\)\]:\1\.falling\.y\)/,
      (m, t, n) => `${m},${t}.lastoffensive.top=${n}.length?Math.min(...${n}):${t}.falling.y`
    );
  }

  // Guard multiplayer replay frame callback when `ta` is cleared by exit_replay's 500ms cleanup timer
  source = source.replace(
    /\.on\("frame",\(function\((\w+),(\w+)\)\{if\(!(\w+)\)if\(\1===(\w+)\[1\]\.frames\)/,
    '.on("frame",(function($1,$2){if(!$3)if($4[1]&&$1===$4[1].frames)'
  );

  // Expose TETR.IO's built-in identicon avatar generator for players without a custom avatar
  source = source.replace(
    /function (\w+)\((\w+)\)\{if\((\w+)\.has\(\2\)\)return \3\.get\(\2\);const (\w+)=`data:image\/svg\+xml;base64,\$\{new \w+\(\w+\(\2\),\{background:\[0,0,0,200\],margin:\.15,size:300,brightness:\.48,saturation:\.65,format:"svg"\}\)\.toString\(\)\}`;/,
    (m, fnName) => `window.__trdrDefaultAvatar=${fnName};${m}`
  );

  // Track active Board instances so HUD layout overrides can target individual board-side elements
  // (counters like PPS/TIME/ATTACK/VS/LINES/SCORE/FINESSE, hold, next, username, b2b, action text, bars)
  source = source.replace(
    /class (\w+)\{constructor\((\w+)\)\{this\.textures=new Map,this\.elements=new Map,this\.actorfactories=new Map,this\.effects=new Map,this\.progressive=new Map,this\.ctx=\2,this\._init\(\)\}/,
    (m) => `${m.slice(0, -1)},(window.__trdrBoards||(window.__trdrBoards=new Set)).add(this)}`
  );

  return source;
}

/**
 * CSS injected into TETR.IO to completely hide the replay tool UI and non-game chrome
 * while keeping DOM state intact for TETR.IO's internal replay controller.
 */
const HIDE_REPLAY_UI_CSS = `
  #replaytools,
  #replaytools *,
  #replaytools_bar,
  #data_replay,
  #exit_replay,
  #replay .keystone,
  .watch_header .keystone,
  .watch_header .exit,
  #watch_header,
  #chat,
  #social_tray,
  #notifications,
  #sig_bar,
  #corner_links,
  .patchnotes,
  .tooltip {
    display: none !important;
    visibility: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
`;

module.exports = {
  patchTetrioClient,
  HIDE_REPLAY_UI_CSS,
};
