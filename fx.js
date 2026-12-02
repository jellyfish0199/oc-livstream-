/* 特效引擎：跳跳蛙雨 + 16 种礼物动效，全部画在一张透明画布上 */
(() => {
  // ---------- 颜色工具 ----------
  const CU = {
    hexToRgb(h) {
      h = h.replace("#", "");
      if (h.length === 3) h = h.split("").map((c) => c + c).join("");
      const n = parseInt(h, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    },
    rgbToHex(r, g, b) {
      return "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
    },
    rgbToHsl(r, g, b) {
      r /= 255; g /= 255; b /= 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      let h = 0, s = 0;
      const l = (mx + mn) / 2;
      if (mx !== mn) {
        const d = mx - mn;
        s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
        if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
        else if (mx === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
      }
      return [h, s, l];
    },
    hslToRgb(h, s, l) {
      h = ((h % 360) + 360) % 360 / 360;
      if (s === 0) return [l * 255, l * 255, l * 255];
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
      const f = (t) => {
        if (t < 0) t += 1; if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
    },
    hslHex(h, s, l) { return CU.rgbToHex(...CU.hslToRgb(h, s, l)); },
  };
  window.CU = CU;

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeInCubic = (t) => t * t * t;
  const env = (t, a, b, life) => clamp(Math.min(t / a, (life - t) / b), 0, 1);

  // ---------- 画布 ----------
  const cover = document.getElementById("cover");
  const cv = document.getElementById("fx");
  const ctx = cv.getContext("2d");
  let W = 1, H = 1, dpr = 1;
  const resize = () => {
    const r = cover.getBoundingClientRect();
    W = r.width; H = r.height;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  };
  new ResizeObserver(resize).observe(cover);
  resize();

  const imgCache = {};
  const loadImg = (src) => {
    if (!imgCache[src]) {
      imgCache[src] = new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
    }
    return imgCache[src];
  };

  const ents = [];
  let running = false, last = 0;
  const add = (e) => {
    e.t = -(e.delay || 0);
    e.z = e.z || 0;
    ents.push(e);
    if (!running) { running = true; last = performance.now(); requestAnimationFrame(loop); }
    return e;
  };
  function loop(now) {
    const dt = Math.min(0.04, (now - last) / 1000);
    last = now;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (let i = ents.length - 1; i >= 0; i--) {
      const e = ents[i];
      e.t += dt;
      if (e.t < 0) continue;
      if ((e.update && e.update(dt) === false) || (e.life && e.t > e.life)) ents.splice(i, 1);
    }
    ents.sort((a, b) => a.z - b.z);
    for (const e of ents) {
      if (e.t < 0) continue;
      ctx.save(); e.draw(ctx); ctx.restore();
    }
    if (ents.length) requestAnimationFrame(loop);
    else { running = false; ctx.clearRect(0, 0, W, H); }
  }

  // ---------- 形状 ----------
  const SH = {
    heart(c, s, col) {
      c.fillStyle = col;
      c.beginPath();
      const k = s / 2;
      c.moveTo(0, k * 0.85);
      c.bezierCurveTo(-k * 1.4, -k * 0.1, -k * 0.75, -k * 1.15, 0, -k * 0.45);
      c.bezierCurveTo(k * 0.75, -k * 1.15, k * 1.4, -k * 0.1, 0, k * 0.85);
      c.fill();
      c.fillStyle = "rgba(255,255,255,.55)";
      c.beginPath(); c.ellipse(-k * 0.42, -k * 0.38, k * 0.16, k * 0.1, -0.6, 0, 6.29); c.fill();
    },
    spark(c, s, col) {
      c.fillStyle = col;
      c.beginPath();
      const k = s / 2, m = k * 0.22;
      c.moveTo(0, -k); c.quadraticCurveTo(m, -m, k, 0); c.quadraticCurveTo(m, m, 0, k);
      c.quadraticCurveTo(-m, m, -k, 0); c.quadraticCurveTo(-m, -m, 0, -k); c.fill();
    },
    star(c, s, col) {
      c.fillStyle = col; c.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? s * 0.22 : s * 0.5, a = (i * Math.PI) / 5 - Math.PI / 2;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath(); c.fill();
    },
    dot(c, s, col) { c.fillStyle = col; c.beginPath(); c.arc(0, 0, s / 2, 0, 6.29); c.fill(); },
    rect(c, s, col) { c.fillStyle = col; c.fillRect(-s / 2, -s / 4, s, s / 2); },
    petal(c, s, col) {
      c.fillStyle = col; c.beginPath();
      c.moveTo(0, -s / 2); c.bezierCurveTo(s / 2, -s / 3, s / 3, s / 3, 0, s / 2);
      c.bezierCurveTo(-s / 3, s / 3, -s / 2, -s / 3, 0, -s / 2); c.fill();
      c.fillStyle = "rgba(255,255,255,.35)"; c.beginPath(); c.ellipse(-s * 0.08, -s * 0.12, s * 0.08, s * 0.2, 0.3, 0, 6.29); c.fill();
    },
    puff(c, s, col) {
      const g = c.createRadialGradient(0, 0, 0, 0, 0, s / 2);
      g.addColorStop(0, col); g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, s / 2, 0, 6.29); c.fill();
    },
  };

  // 通用粒子
  function P(o) {
    const p = Object.assign({
      x: 0, y: 0, vx: 0, vy: 0, ax: 0, ay: 0, drag: 0, rot: 0, vr: 0, size: 20, a: 1, life: 2,
      fadeIn: 0.12, fadeOut: 0.5, sway: 0, swayF: 2, ph: rand(0, 6.28), pop: 0, sx: 1, sy: 1, flipY: 0, comp: null,
    }, o);
    p.update = function (dt) {
      this.vx += this.ax * dt; this.vy += this.ay * dt;
      if (this.drag) { const k = Math.exp(-this.drag * dt); this.vx *= k; this.vy *= k; }
      this.x += this.vx * dt; this.y += this.vy * dt; this.rot += this.vr * dt;
      if (this.on) return this.on(dt);
    };
    p.draw = function (c) {
      let a = this.a * env(this.t, this.fadeIn, this.fadeOut, this.life);
      if (a <= 0) return;
      const s = this.pop ? easeOutBack(Math.min(1, this.t / this.pop)) : 1;
      const x = this.x + Math.sin(this.t * this.swayF + this.ph) * this.sway;
      c.globalAlpha = a;
      if (this.comp) c.globalCompositeOperation = this.comp;
      c.translate(x, this.y); c.rotate(this.rot);
      const fy = this.flipY ? Math.cos(this.t * this.flipY + this.ph) : 1;
      c.scale(s * this.sx, s * this.sy * fy);
      if (this.img) {
        const ar = this.ar || this.img.height / this.img.width;
        c.drawImage(this.img, -this.size / 2, -(this.size * ar) / 2, this.size, this.size * ar);
      } else if (this.shape) SH[this.shape](c, this.size, this.col);
      else if (this.paint) this.paint(c, this);
    };
    return add(p);
  }

  function text(str, o) {
    return add(Object.assign({
      x: W / 2, y: H / 2, life: 2, size: W * 0.08, col: "#fff", stroke: "rgba(0,0,0,.25)", z: 50, vy: 0,
      update(dt) { this.y += this.vy * dt; },
      draw(c) {
        const a = env(this.t, 0.2, 0.4, this.life), s = easeOutBack(Math.min(1, this.t / 0.35));
        c.globalAlpha = a; c.translate(this.x, this.y); c.rotate(this.rot || 0); c.scale(s, s);
        c.font = `${this.size}px "ZCOOL KuaiLe","PingFang SC",sans-serif`;
        c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round";
        c.lineWidth = this.size * 0.22; c.strokeStyle = "#fff"; c.strokeText(str, 0, 0);
        c.lineWidth = this.size * 0.1; c.strokeStyle = this.stroke; c.strokeText(str, 0, this.size * 0.06);
        c.fillStyle = this.col; c.fillText(str, 0, 0);
      },
    }, o));
  }

  function overlay(o) {
    return add(Object.assign({
      z: -10, life: 3, fadeIn: 0.5, fadeOut: 0.8, max: 0.4,
      draw(c) {
        c.globalAlpha = this.max * env(this.t, this.fadeIn, this.fadeOut, this.life);
        c.fillStyle = typeof this.fill === "function" ? this.fill(c) : this.fill;
        c.fillRect(0, 0, W, H);
      },
    }, o));
  }

  function burst(x, y, cols, n = 40, spd = 1, opts = {}) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rand(-0.1, 0.1), v = rand(0.6, 1) * W * 0.55 * spd;
      P(Object.assign({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, ay: H * 0.25, drag: 2.2, size: rand(W * 0.012, W * 0.024), shape: "dot", col: pick(cols), life: rand(1, 1.5), fadeOut: 0.6, comp: "lighter", z: 30 }, opts));
    }
    P({ x, y, size: W * 0.25 * spd, shape: "puff", col: "rgba(255,255,255,.9)", life: 0.35, fadeIn: 0.02, fadeOut: 0.3, pop: 0.2, z: 29, comp: "lighter" });
  }

  function sparkles(n, cols, area = [0, 0, 1, 1], o = {}) {
    for (let i = 0; i < n; i++) {
      P(Object.assign({
        x: rand(area[0], area[2]) * W, y: rand(area[1], area[3]) * H, size: rand(W * 0.02, W * 0.05), shape: "spark", col: pick(cols),
        life: rand(0.8, 1.6), delay: rand(0, o.spread || 1), fadeIn: 0.3, fadeOut: 0.5, vr: rand(-1, 1), pop: 0.4, z: 40,
      }, o));
    }
  }

  const shake = () => { cover.classList.remove("shake"); void cover.offsetWidth; cover.classList.add("shake"); };
  const theme = () => {
    const cs = getComputedStyle(cover);
    return { acc: cs.getPropertyValue("--acc").trim() || "#7aa7e6", acc2: cs.getPropertyValue("--acc2").trim() || "#f3b6cf", soft: cs.getPropertyValue("--soft").trim() || "#fff" };
  };
  const pastel = ["#ffb3c7", "#ffd59e", "#fff1a8", "#b9f0c9", "#a9d8ff", "#d4b8ff", "#ffffff"];

  // ---------- 跳跳蛙换色 ----------
  // 只改蛙身的黄绿色区域，帽子、头发、甜品等配饰保持原色
  const H0 = 56, S0 = 0.47, L0 = 0.61;
  const recolorCache = new Map();
  function recolor(img, hex, size) {
    const key = img.src + "|" + hex + "|" + size;
    if (recolorCache.has(key)) return recolorCache.get(key);
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0, size, size);
    if (hex && hex !== "orig") {
      const d = x.getImageData(0, 0, size, size), p = d.data;
      const [Ht, St, Lt] = CU.rgbToHsl(...CU.hexToRgb(hex));
      for (let i = 0; i < p.length; i += 4) {
        if (p[i + 3] < 8) continue;
        const [h, s, l] = CU.rgbToHsl(p[i], p[i + 1], p[i + 2]);
        const wh = h >= 42 && h <= 105 ? 1 : h >= 36 && h < 42 ? (h - 36) / 6 : h > 105 && h < 125 ? (125 - h) / 20 : 0;
        const ws = s < 0.08 ? 0 : s < 0.16 ? (s - 0.08) / 0.08 : s <= 0.7 ? 1 : s < 0.8 ? (0.8 - s) / 0.1 : 0;
        const w = wh * ws;
        if (w <= 0) continue;
        const ns = clamp(s * (St / S0) * 1.05, 0, 1);
        const nl = l <= L0 ? l * (Lt / L0) : Lt + ((l - L0) * (1 - Lt)) / (1 - L0);
        const [r, g, b] = CU.hslToRgb(Ht, ns, clamp(nl, 0, 1));
        p[i] = p[i] * (1 - w) + r * w; p[i + 1] = p[i + 1] * (1 - w) + g * w; p[i + 2] = p[i + 2] * (1 - w) + b * w;
      }
      x.putImageData(d, 0, 0);
    }
    recolorCache.set(key, c);
    return c;
  }

  async function frogRain(frogId, colors, count) {
    const base = await loadImg(`assets/frogs/${frogId}.webp`);
    if (!base) return;
    const th = theme();
    const sprites = colors.map((col) => recolor(base, col, 220));
    for (let i = 0; i < count; i++) {
      const depth = Math.random();
      const size = W * (0.11 + depth * 0.08) * (count > 40 ? 0.88 : 1);
      const floor = H * (0.6 + depth * 0.33);
      const f = {
        z: 10 + depth * 10, delay: i * rand(0.03, 0.09) + rand(0, 0.25), life: rand(5.2, 7.5),
        img: sprites[i % sprites.length], x: rand(size / 2, W - size / 2), y: -size * rand(0.2, 1.4),
        vx: rand(-W * 0.06, W * 0.06), vy: rand(H * 0.1, H * 0.4), floor, size, state: "air",
        rest: 0, sq: 0, face: Math.random() < 0.5 ? 1 : -1, landed: 0, gone: false,
        update(dt) {
          const g = H * 2.8;
          if (this.state === "air") {
            this.vy += g * dt; this.x += this.vx * dt; this.y += this.vy * dt;
            if (this.x < this.size / 2) { this.x = this.size / 2; this.vx = Math.abs(this.vx); this.face = 1; }
            if (this.x > W - this.size / 2) { this.x = W - this.size / 2; this.vx = -Math.abs(this.vx); this.face = -1; }
            if (this.y >= this.floor && this.vy > 0) {
              const hard = this.vy;
              this.y = this.floor; this.vy = 0; this.state = "ground"; this.sq = 0; this.rest = rand(0.2, 0.6);
              this.landed++;
              if (hard > H * 0.9) for (let k = 0; k < 4; k++) P({ x: this.x + rand(-this.size * 0.4, this.size * 0.4), y: this.y - 2, vx: rand(-W * 0.1, W * 0.1), vy: -rand(H * 0.03, H * 0.08), size: this.size * 0.22, shape: "puff", col: "rgba(255,255,255,.8)", life: 0.5, fadeOut: 0.4, z: this.z - 0.1 });
              if (this.landed === 1 && Math.random() < 0.12) text(pick(["呱~", "呱呱", "跳跳!"]), { x: this.x, y: this.y - this.size * 1.1, size: W * 0.045, life: 1, vy: -H * 0.05, col: th.acc, z: 60 });
            }
          } else {
            this.sq += dt; this.rest -= dt;
            if (this.rest <= 0 && this.t < this.life - 0.9) {
              this.state = "air";
              this.vy = -rand(H * 0.85, H * 1.35) * (0.75 + (1 - depth) * 0.35);
              const dir = Math.random() < 0.7 ? this.face : -this.face;
              this.vx = dir * rand(W * 0.12, W * 0.38); this.face = dir;
            }
          }
          if (!this.gone && this.t > this.life - 0.45) {
            this.gone = true;
            for (let k = 0; k < 5; k++) P({ x: this.x + rand(-this.size * 0.4, this.size * 0.4), y: this.y - this.size * rand(0.2, 0.8), vy: -H * 0.08, size: rand(W * 0.025, W * 0.045), shape: "spark", col: pick([th.acc, th.acc2, "#fff"]), life: 0.8, pop: 0.3, vr: 2, z: 45 });
          }
        },
        draw(c) {
          let sx = 1, sy = 1, rot = 0;
          if (this.state === "air") { sy = 1 + Math.min(0.16, Math.abs(this.vy) / (H * 7)); sx = 1 / sy; rot = (this.vx / W) * 0.25 * this.face * -1; }
          else {
            const k = Math.max(0, 1 - this.sq / 0.22);
            sy = 1 - 0.3 * k * Math.cos(this.sq * 14); sx = 1 + 0.22 * k;
            if (this.rest < 0.12) { sy *= 0.86; sx *= 1.08; }
          }
          let a = env(this.t, 0.15, 0.9, this.life);
          const fade = this.t > this.life - 0.9 ? 0.6 + 0.4 * ((this.life - this.t) / 0.9) : 1;
          // 地面影子
          const hgt = Math.max(0, this.floor - this.y);
          c.globalAlpha = a * 0.22 * Math.max(0.2, 1 - hgt / (H * 0.5));
          c.fillStyle = "#000"; c.beginPath();
          c.ellipse(this.x, this.floor, this.size * 0.36 * (1 - Math.min(0.5, hgt / H)), this.size * 0.07, 0, 0, 6.29); c.fill();
          c.globalAlpha = a;
          c.translate(this.x, this.y); c.rotate(rot);
          c.scale(-this.face * sx * fade, sy * fade); // 原图朝左，face=1 朝右
          c.drawImage(this.img, -this.size / 2, -this.size * 0.96, this.size, this.size);
        },
      };
      add(f);
    }
  }

  // ---------- 礼物特效 ----------
  const G = {};
  const gimg = (id) => loadImg(`assets/gifts/${id}.webp`);
  const coverRect = (el) => {
    const r = el.getBoundingClientRect(), c = cover.getBoundingClientRect();
    return { x: r.left - c.left + r.width / 2, y: r.top - c.top + r.height / 2 };
  };

  G.hearts = async (q, th) => {
    const im = await gimg("g01");
    const n = Math.min(60, 18 + q * 2);
    for (let i = 0; i < n; i++) {
      P({ img: im, x: W * rand(0.6, 0.95), y: H * 0.95, vy: -H * rand(0.25, 0.5), size: W * rand(0.05, 0.1), sway: W * rand(0.02, 0.06), swayF: rand(2, 4), life: rand(1.8, 2.8), delay: i * 0.05, fadeOut: 0.8, pop: 0.3, rot: rand(-0.3, 0.3), z: 20 });
    }
    P({ img: im, x: W / 2, y: H * 0.42, size: W * 0.42, life: 1.9, pop: 0.45, fadeOut: 0.5, z: 30, on() { const k = 1 + 0.06 * Math.sin(this.t * 14); this.sx = this.sy = k; } });
    sparkles(14, ["#fff", th.acc2, "#ffb3c7"], [0.25, 0.25, 0.75, 0.6], { spread: 0.8 });
  };

  G.tickets = async (q, th) => {
    const im = await gimg("g02");
    const tgt = coverRect(document.getElementById("viewerCount"));
    const n = Math.min(24, 6 + q);
    for (let i = 0; i < n; i++) {
      const sx = W * rand(0.15, 0.85), sy = H * rand(0.75, 0.95), cx = W * rand(0.1, 0.9), cy = H * rand(0.25, 0.55);
      P({
        img: im, size: W * 0.12, life: 1.1, delay: i * 0.08, fadeIn: 0.05, fadeOut: 0.15, z: 30,
        on() {
          const t = Math.min(1, this.t / 1.05), u = easeInCubic(t) * 0.6 + t * 0.4;
          this.x = (1 - u) * (1 - u) * sx + 2 * (1 - u) * u * cx + u * u * tgt.x;
          this.y = (1 - u) * (1 - u) * sy + 2 * (1 - u) * u * cy + u * u * tgt.y;
          this.sx = this.sy = 1 - u * 0.6; this.rot = Math.sin(this.t * 9) * 0.3;
          if (this.t > 1.04 && !this.hit) { this.hit = 1; burst(tgt.x, tgt.y, ["#ffe08a", "#fff"], 8, 0.25); }
        },
      });
    }
    text("+" + n + " 人气", { x: tgt.x - W * 0.08, y: tgt.y + H * 0.06, size: W * 0.06, col: "#f5b730", life: 2, delay: 0.9, vy: -H * 0.03 });
  };

  G.lolly = async (q) => {
    const im = await gimg("g03");
    const n = Math.min(70, 22 + q * 2);
    for (let i = 0; i < n; i++) {
      P({ img: im, x: rand(0, W), y: -W * 0.1, vy: H * rand(0.3, 0.55), ay: H * 0.2, vr: rand(-3, 3), rot: rand(0, 6), size: W * rand(0.07, 0.14), life: 3.4, delay: rand(0, 1.6), fadeOut: 0.6, sway: W * 0.02, z: 20 });
    }
  };

  G.petals = async (q, th) => {
    const im = await gimg("g04");
    P({ img: im, x: W / 2, y: H * 0.58, size: W * 0.4, life: 2.6, pop: 0.5, fadeOut: 0.6, z: 30, on() { this.rot = Math.sin(this.t * 3) * 0.08; } });
    const cols = ["#ffb7c9", "#ffc8b0", "#ffd9e4", "#f7a1b9", "#fff0f4"];
    const n = Math.min(110, 50 + q * 2);
    for (let i = 0; i < n; i++) {
      P({ shape: "petal", col: pick(cols), x: rand(-0.1, 1.1) * W, y: -rand(0, H * 0.3), vy: H * rand(0.12, 0.24), vx: W * rand(0.02, 0.08), size: W * rand(0.025, 0.05), vr: rand(-2, 2), flipY: rand(2, 5), sway: W * rand(0.03, 0.08), swayF: rand(1, 2.4), life: rand(4, 5.5), delay: rand(0, 1.8), fadeOut: 0.8, z: 20 });
    }
  };

  G.ducks = async (q, th) => {
    const im = await gimg("g05");
    const n = Math.min(10, 4 + Math.floor(q / 10));
    for (let i = 0; i < n; i++) {
      const base = H * rand(0.72, 0.9), size = W * rand(0.13, 0.19), spd = W * rand(0.22, 0.3);
      P({
        img: im, x: -size, y: base, vx: spd, size, life: (W + size * 2) / spd, delay: i * 0.35, fadeIn: 0.01, fadeOut: 0.01, z: 20 + base / H,
        on() { const ph = this.t * 9; this.y = base - Math.abs(Math.sin(ph)) * H * 0.04; this.rot = Math.sin(ph) * 0.12; this.sx = -1; },
      });
      if (i % 2 === 0) text(pick(["加油!", "冲鸭!", "你最棒"]), { x: W * rand(0.25, 0.75), y: base - size * 0.9, size: W * 0.05, col: "#ff9a3c", life: 1.2, delay: i * 0.35 + 1.2, vy: -H * 0.04 });
    }
  };

  G.moon = async (q, th) => {
    const im = await gimg("g06");
    overlay({ fill: "#141a3a", max: 0.55, life: 4.8, fadeIn: 0.8, fadeOut: 1 });
    for (let i = 0; i < 46; i++) P({ shape: i % 3 ? "dot" : "spark", col: i % 4 ? "#fff" : "#ffe7a3", x: rand(0, W), y: rand(0, H * 0.7), size: rand(W * 0.006, W * 0.03), life: rand(2.5, 4), delay: rand(0.3, 1.2), fadeIn: 0.6, fadeOut: 1, z: 5, on() { this.a = 0.5 + 0.5 * Math.sin(this.t * 6 + this.ph); } });
    P({ img: im, x: W * 0.62, y: H * 0.3, size: W * 0.42, life: 4.5, fadeIn: 0.6, fadeOut: 0.8, z: 30, on() { const k = Math.min(1, this.t / 1.2); this.y = H * (0.05 + 0.25 * easeOutCubic(k)) + Math.sin(this.t * 2) * H * 0.01; this.rot = Math.sin(this.t * 1.5) * 0.06; } });
    text("晚安，好梦", { x: W * 0.42, y: H * 0.52, size: W * 0.085, col: "#ffe59a", stroke: "rgba(20,26,58,.5)", life: 3.2, delay: 1 });
    ["Z", "z", "z"].forEach((s, i) => text(s, { x: W * (0.78 + i * 0.05), y: H * (0.22 - i * 0.04), size: W * (0.07 - i * 0.012), col: "#cfd8ff", life: 2.2, delay: 1.4 + i * 0.35, vy: -H * 0.04 }));
  };

  G.milk = async (q, th) => {
    const im = await gimg("g07");
    overlay({ fill: (c) => { const g = c.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, H * 0.7); g.addColorStop(0, "rgba(255,196,140,.9)"); g.addColorStop(1, "rgba(255,150,90,0)"); return g; }, max: 0.5, life: 3.8 });
    const cx = W / 2;
    P({ img: im, x: cx, size: W * 0.38, life: 3.6, fadeOut: 0.6, z: 30, on() { const k = Math.min(1, this.t / 0.7); this.y = H * 1.1 - (H * 0.5) * easeOutBack(k); } });
    for (let i = 0; i < 16; i++) P({ shape: "heart", col: pick(["#fff", "#ffd6e0", th.acc2]), x: cx + rand(-W * 0.06, W * 0.06), y: H * 0.47, vy: -H * rand(0.08, 0.16), size: W * rand(0.03, 0.06), sway: W * 0.03, life: 1.8, delay: 0.7 + i * 0.14, fadeOut: 0.8, pop: 0.3, z: 31 });
    text("趁热喝，暖一暖", { x: cx, y: H * 0.78, size: W * 0.065, col: "#c9713f", life: 2.6, delay: 0.8 });
  };

  G.confetti = async (q, th) => {
    const im = await gimg("g08");
    const cols = [th.acc, th.acc2, "#ffd36e", "#8fe3c4", "#ff9fb8", "#b9a5ff", "#fff"];
    [[0.08, -0.6, 1], [0.92, -2.55, -1]].forEach(([px, ang, dir]) => {
      P({ img: im, x: W * px, y: H * 0.9, size: W * 0.2, rot: dir > 0 ? 0.1 : -0.1, sx: dir > 0 ? -1 : 1, life: 2.2, pop: 0.3, fadeOut: 0.5, z: 30 });
      const n = Math.min(160, 80 + q);
      for (let i = 0; i < n; i++) {
        const a = ang + rand(-0.45, 0.45) - (dir > 0 ? 0.3 : -0.3), v = W * rand(0.9, 1.9);
        P({ shape: Math.random() < 0.75 ? "rect" : "spark", col: pick(cols), x: W * px, y: H * 0.86, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 1.1, ay: H * 0.75, drag: 1.6, size: W * rand(0.018, 0.035), vr: rand(-8, 8), flipY: rand(6, 14), life: rand(2.4, 3.4), delay: rand(0.15, 0.35), fadeOut: 0.6, z: 25 });
      }
    });
    shake();
  };

  G.blanket = async (q, th) => {
    const im = await gimg("g09");
    overlay({ fill: "#2a2440", max: 0.3, life: 4.2 });
    P({
      img: im, x: W / 2, size: W * 0.8, life: 4.2, fadeIn: 0.1, fadeOut: 0.4, z: 30,
      on() {
        const t = this.t;
        if (t < 0.8) this.y = -H * 0.25 + (H * 0.58) * easeOutBack(t / 0.8);
        else if (t > 3.4) this.y = H * 0.33 - H * 0.7 * easeInCubic((t - 3.4) / 0.8);
        else this.y = H * 0.33;
        const w = Math.max(0, 1 - (t - 0.8) / 1.6);
        this.sx = 1 + Math.sin(t * 10) * 0.05 * w; this.sy = 1 - Math.sin(t * 10) * 0.05 * w;
      },
    });
    text("盖好小被子，别着凉", { x: W / 2, y: H * 0.62, size: W * 0.065, col: th.acc, life: 2.6, delay: 0.9 });
    ["Z", "z", "z"].forEach((s, i) => text(s, { x: W * (0.7 + i * 0.06), y: H * (0.2 - i * 0.03), size: W * (0.07 - i * 0.012), col: "#fff", life: 2, delay: 1.2 + i * 0.3, vy: -H * 0.05 }));
  };

  G.planes = async (q, th) => {
    const im = await gimg("g11");
    const n = Math.min(7, 3 + Math.floor(q / 20));
    for (let i = 0; i < n; i++) {
      const y0 = H * rand(0.18, 0.7), amp = H * rand(0.05, 0.12), dur = rand(2.6, 3.4), trail = [];
      P({
        img: im, size: W * rand(0.15, 0.22), life: dur, delay: i * 0.45, fadeIn: 0.05, fadeOut: 0.2, z: 30,
        on() {
          const u = this.t / dur;
          const nx = -W * 0.15 + u * W * 1.3, ny = y0 + Math.sin(u * 6.28 * 1.2) * amp - u * H * 0.08;
          this.rot = Math.atan2(ny - this.y, nx - this.x) + 0.45;
          this.x = nx; this.y = ny;
          trail.push([nx, ny]); if (trail.length > 40) trail.shift();
          if (Math.random() < 0.08) P({ shape: "heart", col: th.acc2, x: nx, y: ny, vy: H * 0.1, size: W * 0.03, life: 1, fadeOut: 0.6, z: 29 });
        },
      });
      add({
        z: 28, life: dur + 0.6, delay: i * 0.45,
        draw(c) {
          if (trail.length < 2) return;
          c.globalAlpha = 0.7 * env(this.t, 0.1, 0.6, this.life);
          c.setLineDash([W * 0.015, W * 0.015]); c.lineWidth = W * 0.006; c.strokeStyle = "#fff"; c.lineCap = "round";
          c.beginPath(); trail.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
        },
      });
    }
  };

  G.glasses = async (q, th) => {
    const im = await gimg("g12");
    P({
      img: im, x: W / 2, size: W * 0.6, life: 3.2, fadeIn: 0.05, fadeOut: 0.3, z: 30,
      on() {
        const t = this.t;
        if (t < 0.7) { const k = t / 0.7; this.y = -H * 0.1 + (H * 0.52) * (1 - Math.abs(Math.cos(k * 4.7)) * (1 - k)); }
        else if (t > 2.6) this.y = H * 0.42 - H * 0.6 * easeInCubic((t - 2.6) / 0.6);
        else this.y = H * 0.42;
        this.rot = t < 0.7 ? Math.sin(t * 20) * 0.1 * (1 - t / 0.7) : 0;
        if (t > 0.7 && !this.f) { this.f = 1; shake(); overlay({ fill: "#fff", max: 0.55, life: 0.35, fadeIn: 0.02, fadeOut: 0.3, z: 40 }); sparkles(12, ["#fff", "#ffd1e3"], [0.2, 0.33, 0.8, 0.5], { spread: 1.4 }); }
      },
    });
    text("酷到发光", { x: W / 2, y: H * 0.58, size: W * 0.09, col: "#ff6fa6", life: 2, delay: 0.8, rot: -0.06 });
  };

  G.balloons = async (q, th) => {
    const im = await gimg("g10");
    const n = Math.min(16, 8 + Math.floor(q / 10));
    for (let i = 0; i < n; i++) {
      const d = Math.random();
      P({ img: im, x: rand(0.05, 0.95) * W, y: H + W * 0.2, vy: -H * (0.14 + d * 0.14), size: W * (0.1 + d * 0.16), a: 0.6 + d * 0.4, sway: W * 0.04, swayF: rand(0.8, 1.6), rot: rand(-0.1, 0.1), life: 6, delay: rand(0, 1.8), fadeOut: 1, z: 20 + d * 10 });
    }
    sparkles(16, ["#fff", th.acc2], [0, 0.1, 1, 0.7], { spread: 3 });
    marquee();
  };

  G.wheel = async (q, th) => {
    const im = await gimg("g13");
    overlay({ fill: (c) => { const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#3a2a6b"); g.addColorStop(1, "#ff9fc4"); return g; }, max: 0.5, life: 5.6 });
    P({ img: im, x: W / 2, size: W * 0.86, life: 5.4, fadeOut: 0.7, z: 30, on() { const k = Math.min(1, this.t / 1); this.y = H * 1.3 - H * 0.72 * easeOutCubic(k); this.rot = Math.sin(this.t * 1.2) * 0.03; } });
    for (let i = 0; i < 5; i++) setTimeout(() => burst(W * rand(0.15, 0.85), H * rand(0.08, 0.32), ["#ffd36e", th.acc2, "#fff", "#b9a5ff"], 36, 0.7), 900 + i * 650);
    sparkles(30, ["#fff", "#ffe59a", th.acc2], [0, 0.05, 1, 0.55], { spread: 4 });
    text("陪你转一整圈", { x: W / 2, y: H * 0.86, size: W * 0.07, col: "#fff", stroke: "rgba(80,40,120,.5)", life: 3.6, delay: 1.2 });
    shake(); marquee();
  };

  G.car = async (q, th) => {
    const im = await gimg("g14");
    overlay({ fill: "#1a1530", max: 0.25, life: 4.2 });
    for (let i = 0; i < 40; i++) P({ paint(c, p) { c.fillStyle = "rgba(255,255,255,.75)"; c.fillRect(-p.len / 2, -1, p.len, 2); }, len: W * rand(0.15, 0.4), x: W * 1.2, y: H * rand(0.3, 0.85), vx: -W * rand(2, 3.5), life: 0.9, delay: rand(0, 0.8) + (i % 2) * 2.6, fadeIn: 0.05, fadeOut: 0.2, z: 22 });
    const yy = H * 0.66;
    P({
      img: im, size: W * 0.72, y: yy, life: 4.2, fadeIn: 0.01, fadeOut: 0.2, z: 30,
      on() {
        const t = this.t;
        if (t < 1) this.x = W * 1.5 - W * 1 * easeOutCubic(t);
        else if (t < 2.7) this.x = W * 0.5;
        else this.x = W * 0.5 - W * 1.4 * easeInCubic(Math.min(1, (t - 2.7) / 0.9));
        this.y = yy + (t > 0.9 && t < 2.7 ? Math.sin((t - 0.9) * 18) * H * 0.006 * Math.max(0, 1 - (t - 0.9)) : 0);
        this.rot = t > 0.85 && t < 1.2 ? -0.05 * Math.sin((t - 0.85) * 9) : 0;
        if (t > 1 && !this.s) { this.s = 1; shake(); sparkles(10, ["#fff", "#ffd1e3"], [0.25, 0.5, 0.75, 0.72], { spread: 0.8 }); }
        if (t > 2.7 && Math.random() < 0.5) P({ shape: "puff", col: "rgba(255,255,255,.7)", x: this.x + W * 0.3, y: yy + W * 0.12, vx: W * 0.2, vy: -H * 0.03, size: W * rand(0.08, 0.16), life: 0.8, z: 29 });
      },
    });
    text("专属座驾已到达", { x: W / 2, y: H * 0.42, size: W * 0.075, col: "#ff6fa6", life: 1.8, delay: 1.05 });
    marquee();
  };

  G.rocket = async (q, th) => {
    const im = await gimg("g15");
    overlay({ fill: "#120f26", max: 0.35, life: 3.8 });
    P({
      img: im, x: W / 2, size: W * 0.4, life: 2.8, fadeIn: 0.05, fadeOut: 0.05, rot: -0.7, z: 30,
      on() {
        const t = this.t;
        const rise = t < 0.8 ? easeOutCubic(t / 0.8) * 0.3 : 0.3 + easeInCubic(Math.min(1, (t - 0.8) / 1.8)) * 1.3;
        this.y = H * 1.15 - H * rise;
        this.x = W / 2 + (t < 0.8 ? Math.sin(t * 50) * W * 0.004 : 0);
        P({ shape: "puff", col: Math.random() < 0.3 ? "rgba(255,190,120,.95)" : "rgba(255,255,255,.85)", x: this.x + rand(-W * 0.03, W * 0.03), y: this.y + W * 0.2, vx: rand(-W * 0.12, W * 0.12), vy: H * rand(0.05, 0.2), size: W * rand(0.08, 0.18), life: rand(0.7, 1.3), fadeIn: 0.05, fadeOut: 0.7, z: 25, on() { this.size *= 1.012; } });
        if (t > 2.6 && !this.b) { this.b = 1; overlay({ fill: "#fff", max: 0.7, life: 0.5, fadeIn: 0.03, fadeOut: 0.45, z: 60 }); burst(W / 2, H * 0.2, ["#fff", "#ffd36e", th.acc2, th.acc], 60, 1.2); }
      },
    });
    shake(); setTimeout(shake, 700); setTimeout(shake, 1400);
    text("一飞冲天!", { x: W / 2, y: H * 0.35, size: W * 0.09, col: "#ff6fa6", life: 1.6, delay: 2.7 });
    marquee();
  };

  G.castle = async (q, th) => {
    const im = await gimg("g16");
    overlay({ fill: (c) => { const g = c.createRadialGradient(W / 2, H * 0.5, H * 0.1, W / 2, H * 0.5, H * 0.8); g.addColorStop(0, "rgba(255,226,150,.2)"); g.addColorStop(1, "rgba(60,30,90,.95)"); return g; }, max: 0.75, life: 7, fadeIn: 0.8, fadeOut: 1.2 });
    P({ img: im, x: W / 2, size: W * 0.9, life: 6.6, fadeIn: 0.4, fadeOut: 1, z: 30, on() { const k = Math.min(1, this.t / 1.4); this.y = H * 0.62 + (1 - easeOutCubic(k)) * H * 0.3; this.sx = this.sy = 0.7 + 0.3 * easeOutBack(k); } });
    P({ shape: "puff", col: "rgba(255,230,160,.9)", x: W / 2, y: H * 0.58, size: W * 1.2, life: 6.4, fadeIn: 1.2, fadeOut: 1, a: 0.6, z: 29, comp: "lighter", on() { this.sx = this.sy = 1 + 0.06 * Math.sin(this.t * 3); } });
    const cols = ["#ffd36e", "#fff3b0", th.acc2, th.acc, "#ffffff", "#ffb3d1"];
    for (let i = 0; i < 9; i++) setTimeout(() => burst(W * rand(0.12, 0.88), H * rand(0.06, 0.34), cols, 46, rand(0.8, 1.1)), 1000 + i * 520);
    for (let i = 0; i < 50; i++) P({ shape: i % 2 ? "star" : "spark", col: pick(["#ffd36e", "#fff3b0", "#fff"]), x: rand(0, W), y: -W * 0.05, vy: H * rand(0.15, 0.3), vr: rand(-3, 3), size: W * rand(0.025, 0.05), sway: W * 0.02, life: 4, delay: rand(1.5, 4.5), fadeOut: 0.8, z: 35 });
    text("星光城堡 · 全场点亮", { x: W / 2, y: H * 0.9, size: W * 0.075, col: "#f5b730", stroke: "rgba(90,40,10,.4)", life: 4.4, delay: 1.4 });
    shake(); setTimeout(shake, 1500); marquee();
  };

  // 全站飘屏
  let mqFn = null;
  function marquee() { if (mqFn) mqFn(); }

  window.FX = {
    frogRain,
    gift(fxName, q) { const th = theme(); const f = G[fxName]; if (f) f(q, th); },
    heartsBurst(x, y) {
      const th = theme();
      for (let i = 0; i < 8; i++) P({ shape: "heart", col: pick([th.acc, th.acc2, "#ff7aa2", "#fff"]), x: x + rand(-W * 0.03, W * 0.03), y, vy: -H * rand(0.2, 0.35), vx: rand(-W * 0.08, W * 0.08), size: W * rand(0.04, 0.08), sway: W * 0.02, life: 1.6, delay: i * 0.04, fadeOut: 0.7, pop: 0.25, z: 50 });
    },
    recolor, loadImg,
    setMarquee(fn) { mqFn = fn; },
    size: () => ({ W, H }),
  };
})();
