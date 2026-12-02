/* 眼睛对位编辑器：把人物两眼附近放大到整屏，直接拖眼睛框对齐
 * - 拖框中间：移动；拖 ↔ 圆点：宽度；拖 ↕ 圆点：高度；拖顶上的圆点：倾斜
 * - 拖空白处：挪动视野；＋／－：放大缩小；两眼对称：改一只，另一只镜像跟着改
 * - 画面取自人物动态层本身（定格不动），所以“试眨一下”能直接看到眨眼效果
 */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var NS = "http://www.w3.org/2000/svg";
  var ed = document.createElement("div");
  ed.className = "ee no-export";
  ed.innerHTML =
    '<div class="ee-head"><div><b>对着人物调整眼睛</b><small>框要刚好盖住眼睛（含上下睫毛）</small></div><button class="ee-done" id="eeDone">完成</button></div>' +
    '<div class="ee-stage" id="eeStage"><canvas id="eeCv"></canvas><svg id="eeSvg"></svg></div>' +
    '<p class="ee-tip">拖框中间移动 · <i class="d w"></i> 改宽 · <i class="d h"></i> 改高 · <i class="d r"></i> 转角度 · 拖空白处挪画面</p>' +
    '<div class="ee-bar">' +
    '<label class="ee-chk"><input type="checkbox" id="eeMirror" />两眼对称</label>' +
    '<button id="eeOut" aria-label="zoom out">－</button><button id="eeIn" aria-label="zoom in">＋</button>' +
    '<button id="eeBlink">试眨一下</button><button id="eeReset">复位</button></div>';
  document.body.appendChild(ed);

  var stage = $("#eeStage", ed), cvs = $("#eeCv", ed), svg = $("#eeSvg", ed), ctx = cvs.getContext("2d");
  var view = null, raf = 0, open = false, sel = -1, drag = null, k = 1;
  var toast = function (m) { if (window.CoverApp && CoverApp.toast) CoverApp.toast(m); };

  // 两只眼的图形：椭圆 + 三个手柄
  var groups = [0, 1].map(function (i) {
    var g = document.createElementNS(NS, "g");
    g.setAttribute("data-eye", i);
    g.innerHTML =
      '<line class="rl" x1="0" y1="0" x2="0" y2="0"/>' +
      '<ellipse class="body" data-h="move" cx="0" cy="0" rx="10" ry="6"/>' +
      '<line class="ax" x1="0" y1="0" x2="0" y2="0"/>' +
      '<text class="lb" x="0" y="0">' + (i === 0 ? "左" : "右") + "</text>" +
      '<circle class="hd w" data-h="w" r="11"/><circle class="hd h" data-h="h" r="11"/><circle class="hd r" data-h="rot" r="11"/>';
    svg.appendChild(g);
    return g;
  });

  function eye(i) { return Live.eyeAbs(i); }
  function toStage(px, py) { return [(px - view.x) * k, (py - view.y) * k]; }
  function fromStage(sx, sy) { return [sx / k + view.x, sy / k + view.y]; }

  function layout() {
    var avail = window.innerHeight - 250;
    stage.style.height = Math.max(200, Math.min(stage.clientWidth * 1.0, avail)) + "px";
    var r = stage.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    cvs.width = Math.round(r.width * dpr); cvs.height = Math.round(r.height * dpr);
    svg.setAttribute("viewBox", "0 0 " + r.width + " " + r.height);
    // 视野按舞台比例补齐
    var want = r.width / r.height, cx = view.x + view.w / 2, cy = view.y + view.h / 2;
    if (view.w / view.h > want) view.h = view.w / want; else view.w = view.h * want;
    view.w = Math.max(view.w, 1); view.h = Math.max(view.h, 1);
    view.x = cx - view.w / 2; view.y = cy - view.h / 2;
    k = r.width / view.w;
  }
  function drawOverlay() {
    [0, 1].forEach(function (i) {
      var e = eye(i), g = groups[i];
      if (!e) return;
      var p = toStage(e.cx, e.cy), rx = e.ra * k, ry = e.rb * k, deg = (e.rot * 180) / Math.PI;
      g.setAttribute("transform", "translate(" + p[0] + " " + p[1] + ") rotate(" + deg + ")");
      g.setAttribute("class", sel === i ? "on" : "");
      var el = g.querySelector(".body"); el.setAttribute("rx", Math.max(4, rx)); el.setAttribute("ry", Math.max(3, ry));
      var ax = g.querySelector(".ax"); ax.setAttribute("x1", -rx); ax.setAttribute("x2", rx);
      g.querySelector(".hd.w").setAttribute("cx", rx + 14); g.querySelector(".hd.w").setAttribute("cy", 0);
      g.querySelector(".hd.h").setAttribute("cx", 0); g.querySelector(".hd.h").setAttribute("cy", ry + 14);
      g.querySelector(".hd.r").setAttribute("cx", 0); g.querySelector(".hd.r").setAttribute("cy", -ry - 26);
      var rl = g.querySelector(".rl"); rl.setAttribute("y1", -ry); rl.setAttribute("y2", -ry - 26);
      var lb = g.querySelector(".lb"); lb.setAttribute("y", -ry - 6); lb.setAttribute("x", -rx + 2);
    });
  }
  function frame() {
    if (!open) return;
    raf = requestAnimationFrame(frame);
    var W = cvs.width, H = cvs.height, s = W / stage.clientWidth;
    ctx.fillStyle = "#15141a"; ctx.fillRect(0, 0, W, H);
    var box = Live.toCanvasBox(view), lc = Live.canvas();
    if (box && box.inside && lc && lc.width) ctx.drawImage(lc, box.x, box.y, box.w, box.h, 0, 0, W, H);
    else {
      var src = Live.source();
      if (src) ctx.drawImage(src, view.x, view.y, view.w, view.h, 0, 0, W, H);
    }
    void s;
  }

  function show() {
    if (!window.Live || !Live.eyeAbs(0)) { toast("先上传一张图片，等眼睛框出现后再来调整"); return; }
    if (window.CoverApp && CoverApp.closePanel) CoverApp.closePanel();
    var tools = document.getElementById("tools"); if (tools) tools.classList.remove("open");
    open = true; sel = -1;
    view = Live.eyeView();
    Live.setHold(true); Live.setHiRes(true);
    ed.classList.add("on");
    requestAnimationFrame(function () { layout(); drawOverlay(); frame(); });
  }
  function hide() {
    open = false; cancelAnimationFrame(raf);
    ed.classList.remove("on");
    Live.setHold(false); Live.setHiRes(false);
  }
  $("#eeDone", ed).addEventListener("click", hide);
  $("#eeBlink", ed).addEventListener("click", function () { Live.blinkNow(); });
  $("#eeReset", ed).addEventListener("click", function () { Live.resetEyes(); drawOverlay(); if (Live.onEyeChange) Live.onEyeChange(); });
  function zoom(f) {
    var cx = view.x + view.w / 2, cy = view.y + view.h / 2;
    view.w /= f; view.h /= f; view.x = cx - view.w / 2; view.y = cy - view.h / 2;
    k = stage.clientWidth / view.w; drawOverlay();
  }
  $("#eeIn", ed).addEventListener("click", function () { zoom(1.25); });
  $("#eeOut", ed).addEventListener("click", function () { zoom(0.8); });
  window.addEventListener("resize", function () { if (open) { layout(); drawOverlay(); } });

  // 改一只眼；两眼对称时另一只镜像跟着改
  function apply(i, e, prev) {
    Live.setEyeAbs(i, e);
    if ($("#eeMirror", ed).checked) {
      var o = eye(1 - i);
      Live.setEyeAbs(1 - i, { cx: o.cx - (e.cx - prev.cx), cy: o.cy + (e.cy - prev.cy), ra: e.ra, rb: e.rb, rot: -e.rot });
    }
    drawOverlay();
  }
  function pt(ev) { var r = stage.getBoundingClientRect(); return fromStage(ev.clientX - r.left, ev.clientY - r.top); }
  stage.addEventListener("pointerdown", function (ev) {
    var h = ev.target.getAttribute && ev.target.getAttribute("data-h");
    var g = ev.target.closest && ev.target.closest("g[data-eye]");
    stage.setPointerCapture(ev.pointerId);
    ev.preventDefault();
    if (h && g) {
      sel = +g.getAttribute("data-eye");
      drag = { mode: h, i: sel, p0: pt(ev), e0: eye(sel), id: ev.pointerId };
    } else drag = { mode: "pan", x: ev.clientX, y: ev.clientY, v0: { x: view.x, y: view.y }, id: ev.pointerId };
    drawOverlay();
  });
  stage.addEventListener("pointermove", function (ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    if (drag.mode === "pan") { view.x = drag.v0.x - (ev.clientX - drag.x) / k; view.y = drag.v0.y - (ev.clientY - drag.y) / k; drawOverlay(); return; }
    var p = pt(ev), e0 = drag.e0, cur = eye(drag.i);
    var e = { cx: e0.cx, cy: e0.cy, ra: e0.ra, rb: e0.rb, rot: e0.rot };
    var c = Math.cos(e0.rot), s = Math.sin(e0.rot), ox = p[0] - e0.cx, oy = p[1] - e0.cy;
    if (drag.mode === "move") { e.cx = e0.cx + p[0] - drag.p0[0]; e.cy = e0.cy + p[1] - drag.p0[1]; }
    else if (drag.mode === "w") e.ra = Math.max(4, Math.abs(c * ox + s * oy) - 14 / k);
    else if (drag.mode === "h") e.rb = Math.max(3, Math.abs(-s * ox + c * oy) - 14 / k);
    else if (drag.mode === "rot") {
      var a = Math.atan2(oy, ox) + Math.PI / 2;
      if (a > Math.PI) a -= 2 * Math.PI;
      e.rot = Math.max(-0.78, Math.min(0.78, a));
    }
    apply(drag.i, e, cur);
  });
  function end(ev) { if (drag && ev.pointerId === drag.id) drag = null; }
  stage.addEventListener("pointerup", end);
  stage.addEventListener("pointercancel", end);

  window.EyeEditor = { show: show, hide: hide };
  var btn = document.getElementById("eyeEditBtn");
  if (btn) btn.addEventListener("click", show);
})();
