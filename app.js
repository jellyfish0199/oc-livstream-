/* 直播间封面：编辑、自动取色、送礼面板 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const cover = $("#cover");
  const root = document.documentElement;

  // ---------- 界面语言 ----------
  const pickLang = (tag) => {
    if (!tag) return "en";
    if (STRINGS[tag]) return tag;
    const base = tag.split("-")[0];
    return Object.keys(STRINGS).find((k) => k.split("-")[0] === base) || "en";
  };
  const lang = pickLang(window.FORCE_LANG || new URLSearchParams(location.search).get("lang") || (navigator.language || "").startsWith("zh") && "zh-CN");
  const t = (k) => (STRINGS[lang] && STRINGS[lang][k]) || STRINGS.en[k] || k;
  $$("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));

  const toast = (msg) => {
    const el = $("#toast");
    el.textContent = msg; el.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("show"), 2600);
  };

  // ---------- 评论 ----------
  const comments = DEFAULT_COMMENTS.map((c) => Object.assign({}, c));
  const renderComments = () => {
    const ul = $("#comments");
    ul.innerHTML = "";
    comments.forEach((c) => {
      const li = document.createElement("li");
      if (c.sys) li.className = "sys";
      li.innerHTML = c.sys
        ? `<span class="tx ed" contenteditable="plaintext-only"></span>`
        : `<span class="lv ed" contenteditable="plaintext-only"></span><span class="nm ed" contenteditable="plaintext-only"></span><span class="tx ed" contenteditable="plaintext-only"></span>`;
      if (!c.sys) { $(".lv", li).textContent = c.lv; $(".nm", li).textContent = c.nm; }
      $(".tx", li).textContent = c.tx;
      ul.appendChild(li);
    });
    syncEditable();
  };
  const readComments = () => {
    $$("#comments li").forEach((li, i) => {
      if (!comments[i]) return;
      comments[i].tx = $(".tx", li).textContent;
      if (!comments[i].sys) { comments[i].lv = $(".lv", li).textContent; comments[i].nm = $(".nm", li).textContent; }
    });
  };
  $("#addComment").onclick = () => {
    readComments();
    if (comments.length >= 8) return;
    comments.push({ lv: String(5 + ((Math.random() * 40) | 0)), nm: "新朋友：", tx: "点这里改成你想要的话" });
    renderComments();
  };
  $("#delComment").onclick = () => { readComments(); if (comments.length) comments.pop(); renderComments(); };

  // ---------- 配色（跟随图片） ----------
  const { rgbToHsl, hslHex, hexToRgb } = CU;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let palette = null, accChoice = 0;

  function extractPalette(img) {
    const s = 80, r = img.naturalHeight / img.naturalWidth;
    const w = r > 1 ? Math.round(s / r) : s, h = r > 1 ? s : Math.round(s * r);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    const buckets = new Map();
    let dark = [0, 0, 0, 0], total = 0, colorful = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [hh, ss, ll] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
      total++;
      if (ll < 0.28) { dark[0] += d[i]; dark[1] += d[i + 1]; dark[2] += d[i + 2]; dark[3]++; }
      if (ss < 0.14 || ll < 0.12 || ll > 0.95) continue;
      colorful++;
      const k = Math.floor(hh / 15);
      const b = buckets.get(k) || { n: 0, h: 0, s: 0, l: 0, hx: 0, hy: 0 };
      b.n++; b.s += ss; b.l += ll;
      b.hx += Math.cos((hh * Math.PI) / 180); b.hy += Math.sin((hh * Math.PI) / 180);
      buckets.set(k, b);
    }
    const list = [...buckets.values()].map((b) => {
      const hue = ((Math.atan2(b.hy, b.hx) * 180) / Math.PI + 360) % 360;
      const sat = b.s / b.n, lig = b.l / b.n;
      return { hue, sat, lig, n: b.n, score: Math.pow(b.n, 0.62) * Math.pow(sat, 1.1) * (1 - Math.abs(lig - 0.58)) };
    }).sort((a, b) => b.score - a.score);

    const mono = colorful / total < 0.04 || !list.length;
    const swatches = [];
    if (mono) {
      swatches.push({ h: 345, s: 0.78, l: 0.66 }, { h: 20, s: 0.85, l: 0.72 }, { h: 210, s: 0.6, l: 0.62 }, { h: 270, s: 0.55, l: 0.68 });
    } else {
      for (const b of list) {
        if (swatches.every((sw) => Math.min(Math.abs(sw.h - b.hue), 360 - Math.abs(sw.h - b.hue)) > 28)) swatches.push({ h: b.hue, s: b.sat, l: b.lig });
        if (swatches.length >= 5) break;
      }
      if (swatches.length < 2) swatches.push({ h: (swatches[0].h + 40) % 360, s: swatches[0].s, l: swatches[0].l });
    }
    let ink;
    if (dark[3] > total * 0.02) {
      const [hh, ss] = rgbToHsl(dark[0] / dark[3], dark[1] / dark[3], dark[2] / dark[3]);
      ink = hslHex(hh, clamp(ss, 0.15, 0.45), 0.15);
    } else ink = hslHex(swatches[0].h, 0.35, 0.16);
    return { swatches, ink, mono };
  }

  function applyPalette() {
    if (!palette) return;
    const sw = palette.swatches;
    const a = sw[accChoice % sw.length];
    const b = sw[(accChoice + 1) % sw.length];
    setColors(hslHex(a.h, clamp(a.s, 0.45, 0.85), clamp(a.l, 0.55, 0.66)), hslHex(b.h, clamp(b.s, 0.45, 0.85), clamp(b.l, 0.72, 0.8)), palette.ink);
    renderPaletteUI();
  }

  function setColors(acc, acc2, ink) {
    const [h, s] = rgbToHsl(...hexToRgb(acc));
    const soft = hslHex(h, clamp(s, 0.3, 0.7), 0.93);
    const [ar, ag, ab] = hexToRgb(acc);
    const lum = (0.299 * ar + 0.587 * ag + 0.114 * ab) / 255;
    root.style.setProperty("--acc", acc);
    root.style.setProperty("--acc2", acc2);
    root.style.setProperty("--soft", soft);
    root.style.setProperty("--ink", ink);
    root.style.setProperty("--acc-rgb", hexToRgb(acc).join(","));
    root.style.setProperty("--acc2-rgb", hexToRgb(acc2).join(","));
    root.style.setProperty("--ink-rgb", hexToRgb(ink).join(","));
    root.style.setProperty("--acc-ink", lum > 0.72 ? ink : "#fff");
    // 标题用更饱和、更有对比的同色系
    const [h2, s2] = rgbToHsl(...hexToRgb(acc2));
    root.style.setProperty("--t1", hslHex(h, clamp(s, 0.6, 0.9), 0.62));
    root.style.setProperty("--t2", hslHex(h, clamp(s, 0.55, 0.85), 0.44));
    root.style.setProperty("--t3", hslHex(h2, clamp(s2, 0.6, 0.9), 0.68));
    $("#customAcc").value = acc;
    if (frogColor === "cover") renderFrogThumbs();
  }

  function renderPaletteUI() {
    const box = $("#palette");
    box.innerHTML = "";
    if (!palette) return;
    palette.swatches.forEach((sw, i) => {
      const b = document.createElement("button");
      b.style.background = hslHex(sw.h, clamp(sw.s, 0.45, 0.85), clamp(sw.l, 0.55, 0.66));
      if (i === accChoice) b.className = "on";
      b.onclick = () => { accChoice = i; applyPalette(); };
      box.appendChild(b);
    });
  }
  $("#customAcc").oninput = (e) => {
    const [h, s] = rgbToHsl(...hexToRgb(e.target.value));
    setColors(e.target.value, hslHex((h + 25) % 360, clamp(s, 0.4, 0.8), 0.76), getComputedStyle(root).getPropertyValue("--ink").trim() || "#1d2433");
    $$("#palette button").forEach((b) => b.classList.remove("on"));
  };
  $("#autoColor").onclick = () => { if (!palette) return toast(t("needImg")); accChoice = 0; applyPalette(); };

  // ---------- 封面图（只在本机浏览器里读取，不保存进页面） ----------
  const bgImg = $("#bgImg");
  const view = { zoom: 1, ox: 0, oy: 0 };
  let bgURL = null, avURL = null;

  function layoutBg() {
    if (!bgImg.naturalWidth) return;
    const cw = cover.clientWidth, ch = cover.clientHeight;
    const sc = Math.max(cw / bgImg.naturalWidth, ch / bgImg.naturalHeight) * view.zoom;
    const w = bgImg.naturalWidth * sc, h = bgImg.naturalHeight * sc;
    // 自由移动：图片至少留一小块在封面里，免得拖丢
    const kx = Math.min(0.15, w / cw / 2), ky = Math.min(0.15, h / ch / 2);
    view.ox = clamp(view.ox, -0.5 - w / cw / 2 + kx, 0.5 + w / cw / 2 - kx);
    view.oy = clamp(view.oy, -0.5 - h / ch / 2 + ky, 0.5 + h / ch / 2 - ky);
    let rect = { x: cw * (0.5 + view.ox) - w / 2, y: ch * (0.5 + view.oy) - h / 2, w, h };
    // 导出 9:16 时（手机满屏预览）保持看到的图片大小，上下居中裁到 9:16
    if (exportFix) rect = Object.assign({}, exportFix.rect, { y: exportFix.rect.y - (exportFix.ch - ch) / 2 });
    applyRect(rect, cw, ch);
  }
  let exportFix = null;
  function applyRect(rect, cw, ch) {
    lastRect = rect;
    if (Live.ok) Live.setRect(rect, cw, ch);
    else Object.assign(bgImg.style, { width: rect.w + "px", height: rect.h + "px", left: rect.x + "px", top: rect.y + "px", transform: "none", objectFit: "fill" });
  }
  let lastRect = null;
  new ResizeObserver(layoutBg).observe(cover);

  $("#fileBg").onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (bgURL) URL.revokeObjectURL(bgURL);
    bgURL = URL.createObjectURL(f);
    bgImg.onload = () => {
      cover.classList.add("has-img");
      view.zoom = 1; view.ox = 0; view.oy = 0; $("#zoom").value = 100;
      if (Live.ok) Live.setImage(bgImg);
      layoutBg();
      palette = extractPalette(bgImg); accChoice = 0; applyPalette();
      $("#backdrop").style.backgroundImage = `url(${bgURL})`;
      if (!avURL) setHostAvatar(bgURL, true);
    };
    bgImg.src = bgURL;
    e.target.value = "";
  };
  $("#zoom").oninput = (e) => { view.zoom = e.target.value / 100; layoutBg(); };
  const zoomMin = () => 0.2, zoomMax = 4;
  $("#zoomReset").onclick = () => { view.zoom = 1; view.ox = 0; view.oy = 0; $("#zoom").value = 100; layoutBg(); };

  function setHostAvatar(url, fromCover) {
    $$(".host-av").forEach((el) => {
      el.style.backgroundImage = `url(${url})`;
      el.style.backgroundSize = fromCover ? "250% auto" : "cover";
      el.style.backgroundPosition = fromCover ? "50% 18%" : "center";
    });
    $$(".gb .av.host-src").forEach((el) => (el.style.backgroundImage = `url(${url})`));
  }
  $("#fileAv").onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (avURL) URL.revokeObjectURL(avURL);
    avURL = URL.createObjectURL(f);
    setHostAvatar(avURL, false);
    e.target.value = "";
  };

  // 手机可视高度：编辑文字弹出键盘时保持原高度，封面不跟着缩
  let vpW = 0, vpH = 0;
  function syncVp() {
    const w = window.innerWidth, h = window.innerHeight;
    const ae = document.activeElement;
    const typing = ae && (ae.isContentEditable || /^(INPUT|TEXTAREA)$/.test(ae.tagName)) && ae.type !== "range";
    if (w !== vpW || !typing || h > vpH) { vpW = w; vpH = h; }
    document.documentElement.style.setProperty("--app-h", vpH + "px");
    document.documentElement.classList.toggle("tall-vp", vpW / vpH <= 0.625);
  }
  syncVp();
  window.addEventListener("resize", syncVp);
  document.addEventListener("focusout", () => setTimeout(syncVp, 300));

  // 比例
  $$("#ratioSeg button").forEach((b) => (b.onclick = () => {
    $$("#ratioSeg button").forEach((x) => x.classList.toggle("on", x === b));
    const [a, c] = b.dataset.r.split("/").map(Number);
    cover.style.setProperty("--ar", `${a}/${c}`);
    cover.style.setProperty("--r", a / c);
    cover.classList.toggle("r916", a / c < 0.6);
    requestAnimationFrame(layoutBg);
  }));

  // cqw 单位：旧内核不支持时（小工具）改用 --cq 变量
  const cq = (v) => (window.CQ_VAR ? "calc(" + v + " * var(--cq))" : v + "cqw");
  const hasTranslate = !!(window.CSS && CSS.supports && CSS.supports("translate", "1px"));
  function moveEl(el, nx, ny) {
    if (hasTranslate) { el.style.translate = cq(nx) + " " + cq(ny); return; }
    if (el.dataset.baseTf == null) el.dataset.baseTf = getComputedStyle(el).transform === "none" ? "" : getComputedStyle(el).transform;
    el.style.transform = "translate(" + cq(nx) + "," + cq(ny) + ") " + el.dataset.baseTf;
  }

  // ---------- 拖动：空白处拖图片，贴纸拖位置 ----------
  let drag = null;
  cover.addEventListener("pointerdown", (e) => {
    if (panelOpen && !e.target.closest("#panel")) { closePanel(); e.preventDefault(); return; }
    if (!cover.classList.contains("editing")) return;
    const mv = e.target.closest(".movable");
    if (mv) {
      const [tx, ty] = (mv.dataset.off || "0,0").split(",").map(Number);
      drag = { kind: "el", el: mv, x: e.clientX, y: e.clientY, tx, ty, moved: false, id: e.pointerId };
      return;
    }
    if (e.target.closest(".bg-wrap") && cover.classList.contains("has-img") && !e.target.closest(".placeholder")) {
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { // 双指捏合缩放
        const [a, c] = [...pts.values()];
        drag = { kind: "pinch", d0: Math.hypot(a[0] - c[0], a[1] - c[1]), z0: view.zoom, ids: [...pts.keys()], id: e.pointerId };
        cover.setPointerCapture(e.pointerId); e.preventDefault();
        return;
      }
      drag = { kind: "bg", x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy, moved: true, id: e.pointerId };
      cover.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
  });
  const pts = new Map();
  window.addEventListener("pointermove", (e) => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (drag && drag.kind === "pinch") {
      if (pts.size < 2) return;
      const [a, c] = [...pts.values()];
      view.zoom = clamp((drag.z0 * Math.hypot(a[0] - c[0], a[1] - c[1])) / Math.max(10, drag.d0), zoomMin(), zoomMax);
      $("#zoom").value = Math.round(view.zoom * 100); layoutBg();
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const cw = cover.clientWidth, ch = cover.clientHeight;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (drag.kind === "bg") {
      view.ox = drag.ox + dx / cw; view.oy = drag.oy + dy / ch; layoutBg();
      return;
    }
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) { drag.moved = true; document.activeElement && document.activeElement.blur(); getSelection().removeAllRanges(); }
    e.preventDefault();
    const nx = drag.tx + (dx / cw) * 100, ny = drag.ty + (dy / cw) * 100;
    drag.el.dataset.off = `${nx},${ny}`;
    moveEl(drag.el, nx, ny);
  });
  const endPt = (e) => { pts.delete(e.pointerId); if (drag && drag.kind === "pinch" && pts.size >= 2) return; if (drag && drag.moved) getSelection().removeAllRanges(); drag = null; };
  window.addEventListener("pointerup", endPt);
  window.addEventListener("pointercancel", endPt);
  cover.addEventListener("wheel", (e) => {
    if (!cover.classList.contains("has-img") || !cover.classList.contains("editing") || panelOpen) return;
    e.preventDefault();
    view.zoom = clamp(view.zoom * (e.deltaY < 0 ? 1.05 : 0.95), zoomMin(), zoomMax);
    $("#zoom").value = Math.round(view.zoom * 100); layoutBg();
  }, { passive: false });

  // ---------- 文字编辑 ----------
  const syncStk = () => $$(".stk").forEach((s) => (s.dataset.text = $(".fill", s).textContent));
  function syncEditable() {
    const on = cover.classList.contains("editing");
    $$("#cover .ed").forEach((el) => el.setAttribute("contenteditable", on ? "plaintext-only" : "false"));
    // 不支持 plaintext-only 的浏览器回退
    if (on && $("#cover .ed").contentEditable !== "plaintext-only") $$("#cover .ed").forEach((el) => el.setAttribute("contenteditable", "true"));
  }
  cover.addEventListener("input", (e) => { if (e.target.closest(".stk")) syncStk(); });
  cover.addEventListener("paste", (e) => {
    if (!e.target.closest(".ed")) return;
    e.preventDefault();
    document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text"));
  });
  // 标题字号：滑杆或直接拖标题右下角的圆点，可自由缩小 / 放大
  const setTs = (v) => { v = clamp(v, 0.15, 1.8); cover.style.setProperty("--ts", v); $("#titleSize").value = Math.round(v * 100); };
  $("#titleSize").oninput = (e) => setTs(e.target.value / 100);
  if (matchMedia("(hover: none)").matches) cover.classList.add("touch");
  const th = $("#titleHandle");
  th.addEventListener("pointerdown", (e) => {
    if (!cover.classList.contains("editing")) return;
    e.stopPropagation(); e.preventDefault();
    const ta = th.closest(".title-a"), r0 = ta.getBoundingClientRect();
    const ts0 = parseFloat(getComputedStyle(cover).getPropertyValue("--ts")) || 1;
    const d0 = Math.hypot(r0.width, r0.height);
    ta.classList.add("sizing"); th.setPointerCapture(e.pointerId);
    const mv = (ev) => { const w = r0.width + ev.clientX - e.clientX, h = r0.height + ev.clientY - e.clientY; setTs((ts0 * Math.max(8, (w * r0.width + h * r0.height) / d0)) / d0); };
    const up = () => { ta.classList.remove("sizing"); th.removeEventListener("pointermove", mv); th.removeEventListener("pointerup", up); th.removeEventListener("pointercancel", up); };
    th.addEventListener("pointermove", mv); th.addEventListener("pointerup", up); th.addEventListener("pointercancel", up);
  });

  // 显示/隐藏
  const parts = ["title", "danmaku", "card", "join", "acts", "comments"];
  $("#partChecks").innerHTML = parts.map((p) => `<label><input type="checkbox" data-p="${p}" checked />${t("p_" + p)}</label>`).join("");
  $$("#partChecks input").forEach((cb) => (cb.onchange = () => $$(`[data-part="${cb.dataset.p}"]`).forEach((el) => el.classList.toggle("hidden-part", !cb.checked))));

  // 预览模式
  $("#previewBtn").onclick = () => {
    const on = cover.classList.toggle("editing");
    $("#previewBtn").textContent = on ? t("preview") : t("previewOff");
    syncEditable();
    Live.updateGuide();
  };

  // ---------- 导出 PNG ----------
  /*FONTCSS-START*/
  async function fontCSS() {
    try {
      const chars = [...new Set($$(".stk .fill, .join span").map((e) => e.textContent).join("").replace(/\s/g, ""))].join("");
      if (!chars) return "";
      const css = await (await fetch(`https://fonts.googleapis.com/css2?family=ZCOOL+KuaiLe&text=${encodeURIComponent(chars)}`)).text();
      const urls = [...css.matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]);
      let out = css;
      for (const u of urls) {
        const blob = await (await fetch(u)).blob();
        const data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
        out = out.replace(u, data);
      }
      return out;
    } catch (e) { return ""; }
  }
  /*FONTCSS-END*/
  // 把封面定格成一张图（不含特效、送礼面板）；type 为 image/png 或 image/jpeg
  async function captureCover(o) {
    o = o || {};
    if (!window.htmlToImage) throw new Error("no html-to-image");
    closePanel();
    const wasEditing = cover.classList.contains("editing");
    cover.classList.remove("editing");
    document.activeElement && document.activeElement.blur();
    Live.freeze(true, null, true);
    const full = cover.classList.contains("r916") && document.documentElement.classList.contains("tall-vp") && window.innerWidth <= 820;
    if (full && lastRect) {
      exportFix = { rect: lastRect, ch: cover.clientHeight };
      cover.classList.add("exporting"); layoutBg();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      layoutBg(); Live.freeze(true, null, true);
    }
    try {
      const embed = await (window.fontEmbedCSS || fontCSS)();
      const opts = { pixelRatio: (o.width || 1080) / cover.clientWidth, filter: (n) => !(n.classList && n.classList.contains("no-export")), fontEmbedCSS: embed };
      const fn = o.type === "image/jpeg" ? (el, op) => htmlToImage.toJpeg(el, Object.assign({ quality: 0.92, backgroundColor: "#ffffff" }, op)) : htmlToImage.toPng;
      await fn(cover, opts); // 第一次让 Safari 把图片解码好
      return await fn(cover, opts);
    } finally {
      if (wasEditing) cover.classList.add("editing");
      if (exportFix) { exportFix = null; cover.classList.remove("exporting"); layoutBg(); }
      Live.freeze(false);
    }
  }
  $("#exportBtn").onclick = async () => {
    const btn = $("#exportBtn");
    btn.textContent = t("exporting"); btn.disabled = true;
    try {
      showExport(await captureCover());
      toast(t("exported"));
    } catch (e) {
      console.error(e); toast(t("exportFail"));
    } finally {
      btn.textContent = t("export"); btn.disabled = false;
    }
  };
  /*SHOWEXPORT-START*/
  function showExport(url) {
    const a = document.createElement("a");
    a.href = url; a.download = "OC直播间-封面.png";
    document.body.appendChild(a); a.click(); a.remove();
    let m = $("#exportModal");
    if (!m) {
      m = document.createElement("div");
      m.id = "exportModal";
      m.style.cssText = "position:fixed;inset:0;background:rgba(10,10,16,.85);z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:20px";
      m.innerHTML = `<img style="max-width:100%;max-height:82vh;border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.5)"/><p style="font-size:13px;opacity:.75">${lang === "en" ? "Long-press or right-click to save · tap to close" : "长按或右键即可保存图片 · 点空白处关闭"}</p>`;
      m.onclick = (e) => { if (e.target === m) m.remove(); };
      document.body.appendChild(m);
    }
    $("img", m).src = url;
  }
  /*SHOWEXPORT-END*/

  // ---------- 编辑栏开合（手机） ----------
  $("#toolsToggle").onclick = () => $("#tools").classList.add("open");
  $("#toolsClose").onclick = () => $("#tools").classList.remove("open");

  // ---------- 点赞飘心 ----------
  const heartSVG = (col) => `<svg viewBox="0 0 24 24"><path fill="${col}" d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.7 4.5 7.3 4.5c2 0 3.5 1.1 4.7 2.7 1.2-1.6 2.7-2.7 4.7-2.7 3.6 0 5.6 3.5 4.5 6.7-1.7 4.7-9.2 9.3-9.2 9.3z"/></svg>`;
  function likeOnce() {
    const cs = getComputedStyle(root);
    const col = [cs.getPropertyValue("--acc"), cs.getPropertyValue("--acc2"), "#ff7aa2", "#ffffff"][(Math.random() * 4) | 0];
    const p = document.createElement("div");
    p.className = "like-p";
    p.innerHTML = heartSVG(col.trim()) + (Math.random() < 0.6 ? "<span>+1</span>" : "");
    p.style.setProperty("--dx1", cq((Math.random() * 6 - 3).toFixed(1)));
    p.style.setProperty("--dx2", cq((Math.random() * 14 - 9).toFixed(1)));
    $("#likes").appendChild(p);
    p.addEventListener("animationend", () => p.remove());
  }
  (function ambient() {
    if (!document.hidden && $("#likes").childElementCount < 8) likeOnce();
    setTimeout(ambient, 600 + Math.random() * 900);
  })();
  const btnPos = (el) => { const r = el.getBoundingClientRect(), c = cover.getBoundingClientRect(); return [r.left - c.left + r.width / 2, r.top - c.top]; };
  $("#likeBtn").onclick = () => { for (let i = 0; i < 4; i++) setTimeout(likeOnce, i * 90); FX.heartsBurst(...btnPos($("#likeBtn"))); };
  $("#heartBtn").onclick = () => { for (let i = 0; i < 6; i++) setTimeout(likeOnce, i * 70); FX.heartsBurst(...btnPos($("#heartBtn"))); FX.heartsBurst(...btnPos($("#heartBtn"))); };

  // ---------- 送礼面板 ----------
  let panelOpen = false, tab = "frog", selFrog = 0, selGift = 0, qty = 1, frogColor = "orig", customFrog = "#ffb7d0", balance = 52000;
  const panel = $("#panel");
  const openPanel = () => { panelOpen = true; panel.classList.add("open"); panel.setAttribute("aria-hidden", "false"); };
  function closePanel() { panelOpen = false; panel.classList.remove("open"); panel.setAttribute("aria-hidden", "true"); }
  $("#giftBtn").onclick = (e) => { e.stopPropagation(); openPanel(); };
  $$(".tab").forEach((b) => (b.onclick = () => {
    tab = b.dataset.tab;
    $$(".tab").forEach((x) => x.classList.toggle("on", x === b));
    $("#frogGrid").classList.toggle("hide", tab !== "frog");
    $("#giftGrid").classList.toggle("hide", tab !== "gift");
    $("#frogColors").classList.toggle("hide", tab !== "frog");
    resetCombo();
  }));

  const coinHTML = (p) => `<span class="pr"><i class="coin"></i>${p}</span>`;
  const frogImgs = [];
  function buildFrogGrid() {
    const g = $("#frogGrid");
    g.innerHTML = "";
    FROGS.forEach((f, i) => {
      const cell = document.createElement("div");
      cell.className = "cell" + (i === selFrog ? " on" : "");
      cell.innerHTML = `<canvas width="120" height="120"></canvas><span class="nm">${f.name}</span>${coinHTML(f.price)}${f.tag ? `<span class="tag">${f.tag}</span>` : ""}`;
      cell.onclick = () => { selFrog = i; $$("#frogGrid .cell").forEach((c, k) => c.classList.toggle("on", k === i)); resetCombo(); };
      g.appendChild(cell);
    });
    Promise.all(FROGS.map((f) => FX.loadImg(`assets/frogs/${f.id}.webp`))).then((imgs) => { imgs.forEach((im, i) => (frogImgs[i] = im)); renderFrogThumbs(); });
  }
  const currentFrogColors = () => {
    const cs = getComputedStyle(root);
    if (frogColor === "rain") return FROG_COLORS.map((c) => c.k);
    if (frogColor === "cover") return [cs.getPropertyValue("--acc").trim()];
    if (frogColor === "custom") return [customFrog];
    return [frogColor];
  };
  function renderFrogThumbs() {
    const cols = currentFrogColors();
    $$("#frogGrid canvas").forEach((cv, i) => {
      const im = frogImgs[i];
      if (!im) return;
      const x = cv.getContext("2d");
      x.clearRect(0, 0, 120, 120);
      x.drawImage(FX.recolor(im, cols[i % cols.length], 120), 0, 0);
    });
  }
  function buildSwatches() {
    const box = $("#swatches");
    box.innerHTML = "";
    const mk = (cls, key, bg, title) => {
      const s = document.createElement("button");
      s.className = "sw " + cls + (frogColor === key ? " on" : "");
      if (bg) s.style.background = bg;
      s.title = title;
      s.onclick = () => { frogColor = key; $$(".sw", box).forEach((x) => x.classList.toggle("on", x === s)); renderFrogThumbs(); resetCombo(); };
      box.appendChild(s);
      return s;
    };
    FROG_COLORS.forEach((c) => mk("", c.k, c.c || c.k, c.name));
    mk("cover", "cover", null, "跟随封面");
    mk("rain", "rain", null, "彩虹混色");
    const p = mk("pick", "custom", null, "自定义");
    const inp = document.createElement("input");
    inp.type = "color"; inp.value = customFrog;
    inp.oninput = (e) => { customFrog = e.target.value; frogColor = "custom"; p.style.background = customFrog; $$(".sw", box).forEach((x) => x.classList.toggle("on", x === p)); renderFrogThumbs(); };
    p.appendChild(inp);
  }
  function buildGiftGrid() {
    const g = $("#giftGrid");
    g.innerHTML = "";
    GIFTS.forEach((gf, i) => {
      const cell = document.createElement("div");
      cell.className = "cell" + (i === selGift ? " on" : "");
      cell.innerHTML = `<img src="assets/gifts/${gf.id}.webp" alt="" /><span class="nm">${gf.name}</span>${coinHTML(gf.price)}${gf.tag ? `<span class="tag${gf.big ? " big" : ""}">${gf.tag}</span>` : ""}`;
      cell.onclick = () => { selGift = i; $$("#giftGrid .cell").forEach((c, k) => c.classList.toggle("on", k === i)); resetCombo(); };
      g.appendChild(cell);
    });
  }
  $$("#qty button").forEach((b) => (b.onclick = () => { qty = +b.dataset.q; $$("#qty button").forEach((x) => x.classList.toggle("on", x === b)); resetCombo(); }));
  $("#recharge").onclick = () => { balance += 52000; $("#balance").textContent = balance; };

  // 连击
  let combo = null;
  function resetCombo() {
    if (combo) clearTimeout(combo.timer);
    combo = null;
    const s = $("#sendBtn");
    s.classList.remove("combo"); s.textContent = "赠送";
  }
  function armCombo(key) {
    const s = $("#sendBtn");
    if (combo) clearTimeout(combo.timer);
    combo = combo && combo.key === key ? combo : { key };
    s.classList.add("combo");
    s.innerHTML = `连击<span class="ring"></span>`;
    combo.timer = setTimeout(resetCombo, 3000);
  }

  // 送礼横幅
  const banners = {};
  function banner(key, name, imgSrc, n) {
    const sender = $("#senderName").value.trim() || "打call团";
    let b = banners[key];
    if (b && b.el.isConnected) {
      b.count += n;
      const c = $(".cmb", b.el);
      c.textContent = "×" + b.count;
      c.classList.remove("bump"); void c.offsetWidth; c.classList.add("bump");
    } else {
      const el = document.createElement("div");
      el.className = "gb";
      el.innerHTML = `<span class="av" style="background-image:url(assets/frogs/f12.webp);background-size:130%;background-position:50% 70%;background-color:var(--soft)"></span><div class="gbt"><b></b><small></small></div><img class="gimg" alt="" /><span class="cmb">×${n}</span>`;
      $("b", el).textContent = sender;
      $("small", el).textContent = "送出 " + name;
      $(".gimg", el).src = imgSrc;
      const box = $("#banners");
      box.appendChild(el);
      while (box.children.length > 2) box.firstElementChild.remove();
      b = banners[key] = { el, count: n };
    }
    clearTimeout(b.timer);
    b.timer = setTimeout(() => { b.el.classList.add("out"); setTimeout(() => b.el.remove(), 420); }, 3200);
  }
  function marquee(name, imgSrc) {
    const sender = $("#senderName").value.trim() || "打call团";
    const host = $(".host-text b").textContent.trim();
    const m = document.createElement("div");
    m.className = "mq";
    m.innerHTML = `<img alt="" /><span></span>`;
    $("img", m).src = imgSrc;
    $("span", m).textContent = `${sender} 在「${host}」的直播间送出 ${name}，快来围观`;
    $("#marquee").appendChild(m);
    m.addEventListener("animationend", () => m.remove());
  }

  // 跳跳蛙雨的背景音乐：《小跳蛙》，正在放就接着放，没在放就从头放
  const song = window.makeSong ? window.makeSong() : new Audio("assets/audio/xiaotiaowa.mp3");
  song.preload = "auto"; song.volume = 0.85;
  const pill = $("#musicPill");
  function playSong() {
    if (!song.paused && !song.ended) return;
    song.currentTime = 0;
    const pr = song.play();
    if (pr && pr.catch) pr.catch(() => pill.classList.remove("on"));
    pill.classList.add("on");
  }
  song.addEventListener("ended", () => pill.classList.remove("on"));
  pill.onclick = (e) => { e.stopPropagation(); song.pause(); pill.classList.remove("on"); };
  pill.addEventListener("pointerdown", (e) => e.stopPropagation());

  $("#sendBtn").onclick = () => {
    // 打包版可在送出前检查余额（小工具：金币不够时引导评论领金币）
    const cost = tab === "frog" ? FROGS[selFrog].price * qty : GIFTS[selGift].price * qty;
    const hook = window.CoverApp && window.CoverApp.beforeSend;
    if (hook && hook(cost, balance) === false) return;
    if (tab === "frog") {
      playSong();
      const f = FROGS[selFrog];
      const cols = currentFrogColors();
      const counts = { 1: 12, 10: 22, 66: 36, 188: 52 };
      FX.frogRain(f.id, cols, counts[qty] || 12);
      const thumb = $$("#frogGrid canvas")[selFrog];
      banner("frog-" + f.id + "-" + frogColor, f.name + "雨", thumb ? thumb.toDataURL() : `assets/frogs/${f.id}.webp`, qty);
      if (qty >= 66) marquee(f.name + "雨 ×" + qty, thumb ? thumb.toDataURL() : `assets/frogs/${f.id}.webp`);
      spend(f.price * qty);
      armCombo("frog" + selFrog);
    } else {
      const g = GIFTS[selGift];
      FX.gift(g.fx, qty);
      banner("gift-" + g.id, g.name, `assets/gifts/${g.id}.webp`, qty);
      if (g.tag) marquee(g.name, `assets/gifts/${g.id}.webp`);
      spend(g.price * qty);
      armCombo("gift" + selGift);
    }
  };
  function spend(n) { setBalance(balance - n); }
  function setBalance(n) {
    balance = Math.max(0, Math.round(n));
    $("#balance").textContent = balance;
    const cb = window.CoverApp && window.CoverApp.onBalance;
    if (cb) cb(balance);
  }

  // ---------- 人物 Live2D 动态 ----------
  const setStatus = (el, key) => { $(el).textContent = t(key); };
  Live.init(cover, $("#live"), $("#eyeGuide"), $("#backCv"), (s, info) => {
    if (s === "detecting") setStatus("#liveStatus", "detecting");
    else if (s === "done") setStatus("#liveStatus", info.face && info.eyes === 2 ? "detFound" : "detPartial");
    else if (s === "failed") setStatus("#liveStatus", "detFailed");
    else if (s === "manual") setStatus("#liveStatus", "detManual");
    else if (s === "progress") $("#liveStatus").textContent = t("detProgress") + Math.round(info.p * 100) + "%";
    else if (s === "cutting") setStatus("#cutStatus", "cutting");
    else if (s === "cutDone") { setStatus("#cutStatus", "cutDone"); cover.classList.add("cut"); layoutBg(); }
    else if (s === "cutFailed") setStatus("#cutStatus", "cutFailed");
  });
  if (!Live.ok) { $("#liveSec").classList.add("off"); $("#cutSec").classList.add("off"); cover.classList.add("no-gl"); }
  Live.onLost = () => { $("#live").style.display = "none"; $("#liveSec").classList.add("off"); cover.classList.add("no-gl"); layoutBg(); };
  [["#lvOn", "on"], ["#lvBlink", "blink"], ["#lvBreath", "breath"], ["#lvLook", "look"]].forEach(([id, k]) => ($(id).onchange = (e) => Live.setOpt(k, e.target.checked)));
  $("#lvAmp").oninput = (e) => Live.setOpt("amp", e.target.value / 100);

  let eyeSel = 2;
  const sliderVal = (k, v) => (k === "sw" || k === "sh" ? Math.round(v * 100) : k === "rot" ? Math.round(v) : Math.round(v * 100));
  function syncEyeSliders() {
    const a = Live.getAdj(eyeSel);
    $$(".eyeR").forEach((r) => (r.value = sliderVal(r.dataset.k, a[r.dataset.k])));
  }
  Live.onEyeChange = syncEyeSliders;
  Live.onEyePick = (i) => { if (eyeSel !== 2) { eyeSel = i; $$("#eyeSeg button").forEach((b) => b.classList.toggle("on", +b.dataset.e === i)); Live.selectEye(i); syncEyeSliders(); } };
  $$("#eyeSeg button").forEach((b) => (b.onclick = () => {
    eyeSel = +b.dataset.e;
    $$("#eyeSeg button").forEach((x) => x.classList.toggle("on", x === b));
    Live.selectEye(eyeSel); syncEyeSliders(); showGuide(true);
  }));
  function showGuide(on) { $("#eyeGuideChk").checked = on; Live.showGuide(on); }
  $("#eyeGuideChk").onchange = (e) => Live.showGuide(e.target.checked);
  $$(".eyeR").forEach((r) => (r.oninput = () => {
    if (!Live.hasEyes()) return toast(t("needImg"));
    const k = r.dataset.k, v = +r.value;
    Live.setAdj(eyeSel, k, k === "rot" ? v : v / 100);
    if (!$("#eyeGuideChk").checked) showGuide(true);
  }));
  $("#blinkTest").onclick = () => Live.blinkNow();
  $("#eyeReset").onclick = () => { Live.resetEyes(); syncEyeSliders(); };
  $("#redetect").onclick = () => { if (!bgImg.naturalWidth) return toast(t("needImg")); Live.redetect(); };
  Live.onColors = () => { const c = Live.colors(); $("#skinCol").value = c.skin; $("#lashCol").value = c.lash; };
  $("#skinCol").oninput = (e) => Live.setSkin(e.target.value);
  $("#lashCol").oninput = (e) => Live.setLash(e.target.value);
  $("#skinAuto").onclick = () => Live.setSkin(null);
  $("#lashAuto").onclick = () => Live.setLash(null);

  // ---------- 抠图 ----------
  let brush = "";
  $$("#cutSeg button").forEach((b) => (b.onclick = () => {
    const on = b.dataset.c === "1";
    $$("#cutSeg button").forEach((x) => x.classList.toggle("on", x === b));
    Live.setCut(on);
    $("#cutMore").classList.toggle("show", on);
    cover.classList.toggle("cut", on && Live.cutReady());
    if (!on) setBrush("");
    if (on && !bgImg.naturalWidth) toast(t("needImg"));
    else if (!on) setStatus("#cutStatus", "cutTip");
    layoutBg();
  }));
  $("#cutThr").oninput = (e) => Live.setCutParam("thr", e.target.value / 100);
  $("#cutFea").oninput = (e) => Live.setCutParam("fea", e.target.value / 100);
  function setBrush(m) {
    brush = m;
    $$("#brushSeg button").forEach((x) => x.classList.toggle("on", x.dataset.b === m));
    cover.classList.toggle("brushing", !!m);
    Live.setHold(!!m);
    if (m) toast(t("brushTip"));
  }
  $$("#brushSeg button").forEach((b) => (b.onclick = () => setBrush(b.dataset.b)));
  $("#clearEdits").onclick = () => Live.clearEdits();
  $$("#backSeg button").forEach((b) => (b.onclick = () => {
    $$("#backSeg button").forEach((x) => x.classList.toggle("on", x === b));
    Live.setBack(b.dataset.k);
  }));
  let painting = null;
  cover.addEventListener("pointerdown", (e) => {
    if (!brush || !Live.cutReady() || e.target.closest("#panel")) return;
    e.stopImmediatePropagation(); e.preventDefault();
    painting = e.pointerId; cover.setPointerCapture(e.pointerId);
    paintAt(e);
  }, true);
  const paintAt = (e) => {
    const r = cover.getBoundingClientRect(), k = cover.clientWidth / r.width;
    Live.paint((e.clientX - r.left) * k, (e.clientY - r.top) * k, brush, (cover.clientWidth * $("#brushSize").value) / 100);
  };
  cover.addEventListener("pointermove", (e) => { if (painting === e.pointerId) { e.stopImmediatePropagation(); paintAt(e); } }, true);
  cover.addEventListener("pointerup", (e) => { if (painting === e.pointerId) painting = null; }, true);

  // ---------- 启动 ----------
  renderComments();
  syncStk();
  syncEditable();
  buildFrogGrid();
  buildSwatches();
  buildGiftGrid();
  // 字体加载好后再同步一次贴纸描边
  document.fonts && document.fonts.ready.then(syncStk);
  // 给打包版（小工具）用的接口
  window.CoverApp = { getBalance: () => balance, setBalance, capture: captureCover, closePanel, layoutBg, toast, t, syncStk, playSong, song, isPanelOpen: () => panelOpen };
})();
