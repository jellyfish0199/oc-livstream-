/* 人物 Live2D 风格动态
 * - 脸部 / 眼睛定位：deepghs anime_face_detection (face_detect_v1.4_n) 与
 *   anime_eye_detection (eye_detect_v1.0_n)，均为 YOLOv8n 结构，onnxruntime-web 在浏览器本地推理
 * - 网格形变：头部随视线转动、轻微摆动、呼吸起伏
 * - 眼睛：眨眼（眼皮落下 + 睫毛线 + 眼睛压扁）、瞳孔跟随
 * - 抠图：u2netp 显著性分割 + 阈值 / 羽化 + 擦除 / 恢复画笔
 * 上传的图片只在本机浏览器里处理，不会上传，也不会写进页面。
 */
window.Live = (() => {
  /*ORTBASE-START*/const ORT_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";/*ORTBASE-END*/
  // 小工具里不能跑 WASM 模型：改成手动把眼睛框拖到位，脸的位置由两只眼推出来
  const MANUAL = !!window.LIVE_MANUAL;
  const MODELS = { face: "assets/models/face_v1.4n.onnx", eye: "assets/models/eye_v1.0n.onnx", seg: "assets/models/u2netp.onnx" };
  const THR = { face: 0.278, eye: 0.258 };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const st = {
    has: false, W: 1, H: 1, src: null,
    rect: { x: 0, y: 0, w: 1, h: 1 }, cw: 1, ch: 1,
    face: null, neck: null, eyes: null,
    adj: [mkAdj(), mkAdj()],
    skin: [0.97, 0.88, 0.84], lash: [0.16, 0.12, 0.14], skinAuto: true, lashAuto: true,
    opt: { on: true, blink: true, breath: true, look: true, amp: 1 },
    cut: { on: false, thr: 0.5, fea: 0.12, ready: false, busy: false },
    back: "blur", hold: false,
    look: [0, 0], lookT: [0, 0], lastPtr: -1e9, blinkStart: -1, nextBlink: 2, dbl: false,
  };
  function mkAdj() { return { dx: 0, dy: 0, sw: 1, sh: 1, rot: 0 }; }

  let cover, cv, gl, prog, U = {}, T = {}, nIdx = 0, onStatus = () => {}, guide, backCv;
  let maskRaw = null, eraseCv = null, restoreCv = null, editDirty = false;

  // ---------------- WebGL ----------------
  const VS = `
attribute vec2 aUV; attribute float aBody;
uniform vec2 uTex; uniform vec4 uRect; uniform vec2 uCover;
uniform vec2 uFaceC; uniform vec2 uFaceS; uniform vec2 uNeck; uniform float uHasFace;
uniform vec2 uLook; uniform float uTilt; uniform float uBreath; uniform float uAmp;
varying vec2 vUV;
void main(){
  vec2 p = aUV * uTex;
  vec2 d = vec2(0.0);
  // 呼吸：只动人物（aBody），头和肩一起上提、胸口微微扩张，越往下越少；背景不动
  float fh = uHasFace > 0.5 ? uFaceS.y : uTex.y * 0.25;
  float fw = uHasFace > 0.5 ? uFaceS.x : uTex.x * 0.2;
  float shY = uNeck.y + 0.2 * fh;
  float lift = 1.0 - smoothstep(shY, shY + 2.6 * fh, p.y);
  float chest = smoothstep(uNeck.y, uNeck.y + 0.5 * fh, p.y) * (1.0 - smoothstep(uNeck.y + 0.9 * fh, uNeck.y + 2.8 * fh, p.y));
  float shoulder = exp(-pow((p.y - shY) / (0.5 * fh), 2.0)) * smoothstep(0.35 * fw, 1.0 * fw, abs(p.x - uNeck.x));
  d.y -= uBreath * fh * (0.03 * lift + 0.014 * shoulder) * aBody;
  d.x += (p.x - uNeck.x) * uBreath * 0.013 * chest * aBody;
  if (uHasFace > 0.5) {
    vec2 q = (p - uFaceC) / (uFaceS * 0.5);
    float r = length(q * vec2(1.0, 0.92));
    float wh = 1.0 - smoothstep(0.95, 2.2, r);
    wh *= 1.0 - smoothstep(uNeck.y - 0.08 * uFaceS.y, uNeck.y + 0.32 * uFaceS.y, p.y);
    vec2 o = p - uNeck; float c = cos(uTilt), s = sin(uTilt);
    vec2 rot = vec2(c * o.x - s * o.y, s * o.x + c * o.y) - o;
    float bulge = max(0.0, 1.0 - r * r * 0.42);
    vec2 turn = uLook * uFaceS * vec2(0.05, 0.035) * bulge * uAmp;
    vec2 trans = uLook * uFaceS * vec2(0.02, 0.014) * uAmp;
    d += wh * (rot + turn + trans);
  }
  float bd = min(min(p.x, uTex.x - p.x), min(p.y, uTex.y - p.y));
  d *= smoothstep(0.0, 0.035 * min(uTex.x, uTex.y), bd);
  vec2 css = uRect.xy + (p + d) / uTex * uRect.zw;
  vec2 clip = css / uCover * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vUV = aUV;
}`;
  const FS = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uImg; uniform sampler2D uMask; uniform sampler2D uErase; uniform sampler2D uRestore;
uniform vec2 uTex; uniform float uCut; uniform float uThr; uniform float uFea;
uniform vec4 uE0; uniform vec4 uE1; uniform vec2 uRot; uniform float uEyes;
uniform float uBlink; uniform vec2 uLook; uniform vec3 uSkin; uniform vec3 uLash;
vec3 base; float aSkin; float aLash; vec2 sp;
void eye(vec2 p, vec4 E, float ang){
  vec2 o = p - E.xy; float c = cos(ang), s = sin(ang);
  vec2 l = vec2(c * o.x + s * o.y, -s * o.x + c * o.y) / E.zw;
  float r = length(l);
  if (r > 1.2) return;
  float inner = 1.0 - smoothstep(0.78, 1.0, r);
  vec2 g = uLook * vec2(0.13, 0.09) * max(0.0, 1.0 - r * r);
  vec2 ls = l - g;
  float k = uBlink;
  float line = mix(-1.15, 0.42, k) + 0.24 * k * (1.0 - l.x * l.x);
  if (k > 0.001) {
    float sq = -1.0 + (l.y - line) / max(1.0 - line, 0.05) * 2.0;
    ls.y = mix(ls.y, sq - g.y, inner * step(line, l.y));
  }
  vec2 back = vec2(c * ls.x - s * ls.y, s * ls.x + c * ls.y) * E.zw;
  sp = mix(sp, E.xy + back, smoothstep(1.05, 0.85, r));
  float m = 1.0 - smoothstep(0.86, 1.06, r);
  float lid = m * (1.0 - smoothstep(line - 0.06, line, l.y));
  float vis = 1.0 - smoothstep(0.5, 0.92, k);
  float below = m * (1.0 - vis) * step(line, l.y);
  aSkin = max(aSkin, max(lid, below) * smoothstep(0.0, 0.08, k));
  float th = 0.17 * (1.0 - 0.55 * l.x * l.x);
  float lash = (1.0 - smoothstep(th * 0.45, th, abs(l.y - line))) * (1.0 - smoothstep(0.82, 1.02, abs(l.x)));
  aLash = max(aLash, lash * smoothstep(0.04, 0.2, k) * step(r, 1.15));
}
void main(){
  vec2 p = vUV * uTex;
  sp = p; aSkin = 0.0; aLash = 0.0;
  if (uEyes > 0.5) { eye(p, uE0, uRot.x); eye(p, uE1, uRot.y); }
  vec3 col = texture2D(uImg, sp / uTex).rgb;
  col = mix(col, uSkin, aSkin);
  col = mix(col, uLash, aLash);
  float a = 1.0;
  if (uCut > 0.5) {
    float raw = texture2D(uMask, vUV).r;
    a = smoothstep(uThr - uFea, uThr + uFea, raw);
    a = max(a, texture2D(uRestore, vUV).r);
    a *= 1.0 - texture2D(uErase, vUV).r;
  }
  gl_FragColor = vec4(col * a, a);
}`;

  function initGL() {
    gl = cv.getContext("webgl", { premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: true, antialias: true });
    if (!gl) return false;
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    ["uTex", "uRect", "uCover", "uFaceC", "uFaceS", "uNeck", "uHasFace", "uLook", "uTilt", "uBreath", "uAmp", "uImg", "uMask", "uErase", "uRestore", "uCut", "uThr", "uFea", "uE0", "uE1", "uRot", "uEyes", "uBlink", "uSkin", "uLash"]
      .forEach((n) => (U[n] = gl.getUniformLocation(prog, n)));
    ["img", "mask", "erase", "restore"].forEach((k, i) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      T[k] = { t, unit: i };
    });
    gl.uniform1i(U.uImg, 0); gl.uniform1i(U.uMask, 1); gl.uniform1i(U.uErase, 2); gl.uniform1i(U.uRestore, 3);
    return true;
  }
  function upload(k, source) {
    gl.activeTexture(gl.TEXTURE0 + T[k].unit); gl.bindTexture(gl.TEXTURE_2D, T[k].t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }
  function buildMesh() {
    const gx = 72, gy = Math.round(clamp(72 * (st.H / st.W), 40, 150));
    const v = new Float32Array((gx + 1) * (gy + 1) * 2);
    let k = 0;
    for (let j = 0; j <= gy; j++) for (let i = 0; i <= gx; i++) { v[k++] = i / gx; v[k++] = j / gy; }
    const idx = new Uint16Array(gx * gy * 6);
    k = 0;
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const a = j * (gx + 1) + i, b = a + 1, c = a + gx + 1, d = c + 1;
      idx.set([a, b, c, b, d, c], k); k += 6;
    }
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aUV");
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    nIdx = idx.length;
    mesh = { gx, gy, uv: v };
    if (!bodyBuf) bodyBuf = gl.createBuffer();
    updateBody();
  }
  // 人物权重图：有分割结果（网页版）就用模糊后的人物轮廓，否则按脸和两眼推算出头、肩、躯干的范围
  let mesh = null, bodyBuf = null, bodyMask = null;
  function updateBody() {
    if (!gl || !mesh) return;
    const n = (mesh.gx + 1) * (mesh.gy + 1), w = new Float32Array(n);
    const f = st.face;
    let mk = null;
    if (bodyMask) {
      const c = document.createElement("canvas"); c.width = mesh.gx + 1; c.height = mesh.gy + 1;
      const x = c.getContext("2d");
      x.drawImage(bodyMask, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      mk = new Float32Array(n);
      for (let i = 0; i < n; i++) mk[i] = d[i * 4] / 255;
      // 两遍 3x3 平均，边缘柔和，避免撕裂
      for (let pass = 0; pass < 2; pass++) {
        const o = new Float32Array(n);
        for (let j = 0; j <= mesh.gy; j++) for (let i = 0; i <= mesh.gx; i++) {
          let sum = 0, cnt = 0;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            const jj = j + dj, ii = i + di;
            if (jj < 0 || ii < 0 || jj > mesh.gy || ii > mesh.gx) continue;
            sum += mk[jj * (mesh.gx + 1) + ii]; cnt++;
          }
          o[j * (mesh.gx + 1) + i] = sum / cnt;
        }
        mk = o;
      }
    }
    for (let k = 0; k < n; k++) {
      const px = mesh.uv[k * 2] * st.W, py = mesh.uv[k * 2 + 1] * st.H;
      let b;
      if (f) {
        const hx = (px - f.x) / (f.w * 0.85), hy = (py - f.y) / (f.h * 0.85);
        const head = 1 - smoothstep(0.85, 1.35, Math.sqrt(hx * hx + hy * hy));
        const ny = st.neck[1];
        const hw = f.w * (0.45 + Math.min(1, Math.max(0, (py - ny + 0.1 * f.h) / (0.7 * f.h))) * 1.35);
        const torso = py < ny - 0.15 * f.h ? 0 : 1 - smoothstep(hw, hw + 0.55 * f.w, Math.abs(px - st.neck[0]));
        b = Math.max(head, torso);
      } else b = 1 - smoothstep(0.3, 0.55, Math.abs(px / st.W - 0.5));
      w[k] = mk ? Math.max(smoothstep(0.15, 0.6, mk[k]), b * 0.25) : b;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, bodyBuf); gl.bufferData(gl.ARRAY_BUFFER, w, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aBody");
    if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 1, gl.FLOAT, false, 0, 0); }
  }
  function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  // ---------------- 眼睛参数 ----------------
  function eyeParams(i) {
    const b = st.eyes[i], a = st.adj[i];
    return { cx: b.x + a.dx * b.w, cy: b.y + a.dy * b.w, ra: (b.w / 2) * 1.12 * a.sw, rb: (b.h / 2) * 1.4 * a.sh, rot: (a.rot * Math.PI) / 180 };
  }

  // ---------------- 每帧 ----------------
  let t0 = performance.now();
  function blinkCurve(p) {
    if (p < 0.38) { const x = p / 0.38; return x * x * (3 - 2 * x); }
    if (p < 0.52) return 1;
    const x = (p - 0.52) / 0.48; return 1 - x * x * (3 - 2 * x);
  }
  function pose(now) {
    const t = (now - t0) / 1000;
    const o = st.opt, live = o.on && !st.hold;
    // 视线：跟随指针，闲下来就随意看看
    if (now - st.lastPtr > 2500) {
      st.lookT[0] = Math.sin(t * 0.37) * 0.45 + Math.sin(t * 0.91) * 0.2;
      st.lookT[1] = Math.sin(t * 0.29 + 1.3) * 0.25;
    }
    const lt = live && o.look ? st.lookT : [0, 0];
    st.look[0] += (lt[0] - st.look[0]) * 0.08;
    st.look[1] += (lt[1] - st.look[1]) * 0.08;
    // 眨眼
    let blink = 0;
    if (live && o.blink) {
      if (st.blinkStart < 0 && t >= st.nextBlink) { st.blinkStart = t; }
      if (st.blinkStart >= 0) {
        const p = (t - st.blinkStart) / 0.2;
        if (p >= 1) {
          st.blinkStart = -1;
          if (!st.dbl && Math.random() < 0.18) { st.dbl = true; st.nextBlink = t + 0.12; }
          else { st.dbl = false; st.nextBlink = t + 2.2 + Math.random() * 3.6; }
        } else blink = blinkCurve(p);
      }
    }
    if (st.forceBlink != null) {
      const p = (now - st.forceBlink) / 420;
      if (p < 1) blink = Math.max(blink, blinkCurve(p)); else st.forceBlink = null;
    }
    const ph = (t % 4.2) / 4.2, ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);
    const breath = live && o.breath ? (ph < 0.42 ? ease(ph / 0.42) : 1 - ease((ph - 0.42) / 0.58)) * o.amp : 0;
    const tilt = live ? ((Math.sin(t * 0.6) * 1.3 + st.look[0] * 2.6) * o.amp * Math.PI) / 180 : 0;
    return { blink, breath, tilt, look: live ? st.look : [0, 0] };
  }

  function draw(ps) {
    if (!gl || !st.has || !api.ok) return;
    if (editDirty) { upload("erase", eraseCv); upload("restore", restoreCv); editDirty = false; }
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(U.uTex, st.W, st.H);
    gl.uniform4f(U.uRect, st.rect.x, st.rect.y, st.rect.w, st.rect.h);
    gl.uniform2f(U.uCover, st.cw, st.ch);
    const f = st.face;
    gl.uniform1f(U.uHasFace, f ? 1 : 0);
    if (f) { gl.uniform2f(U.uFaceC, f.x, f.y); gl.uniform2f(U.uFaceS, f.w, f.h); }
    gl.uniform2f(U.uNeck, st.neck[0], st.neck[1]);
    gl.uniform2f(U.uLook, ps.look[0], ps.look[1]);
    gl.uniform1f(U.uTilt, ps.tilt);
    gl.uniform1f(U.uBreath, ps.breath);
    gl.uniform1f(U.uAmp, st.opt.amp);
    gl.uniform1f(U.uCut, st.cut.on && st.cut.ready ? 1 : 0);
    gl.uniform1f(U.uThr, st.cut.thr); gl.uniform1f(U.uFea, st.cut.fea);
    if (st.eyes) {
      const e0 = eyeParams(0), e1 = eyeParams(1);
      gl.uniform4f(U.uE0, e0.cx, e0.cy, e0.ra, e0.rb);
      gl.uniform4f(U.uE1, e1.cx, e1.cy, e1.ra, e1.rb);
      gl.uniform2f(U.uRot, e0.rot, e1.rot);
    }
    gl.uniform1f(U.uEyes, st.eyes ? 1 : 0);
    gl.uniform1f(U.uBlink, ps.blink);
    gl.uniform3f(U.uSkin, ...st.skin); gl.uniform3f(U.uLash, ...st.lash);
    gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0);
  }
  function loop(now) {
    requestAnimationFrame(loop);
    if (!st.has || document.hidden || st.frozen) return;
    draw(pose(now));
  }

  // ---------------- 尺寸与位置 ----------------
  function setRect(rect, cw, ch) {
    st.rect = rect; st.cw = cw; st.ch = ch;
    const dpr = window.devicePixelRatio || 1;
    const cap = window.LIVE_DPR_CAP;
    const sc = st.hiRes ? clamp(1080 / cw, 1, 2.8) : cap ? clamp(Math.min(dpr, cap), 1, cap) : clamp(Math.max(dpr, 1080 / cw), 1, 2.6);
    const w = Math.round(cw * sc), h = Math.round(ch * sc);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    drawBack();
    updateGuide();
    if (st.frozen || !st.opt.on) draw(pose(performance.now()));
  }

  // 抠图后的背景：原图虚化 / 配色渐变；没抠图但图片缩小或移开时，空处也用原图虚化铺底
  let backKey = "";
  const rectCovers = () => { const r = st.rect; return r && r.x <= 0.5 && r.y <= 0.5 && r.x + r.w >= st.cw - 0.5 && r.y + r.h >= st.ch - 0.5; };
  function drawBack() {
    if (!backCv) return;
    const cut = st.cut.on && st.cut.ready;
    const show = st.has && (cut ? st.back === "blur" : !rectCovers());
    backCv.style.display = show ? "block" : "none";
    if (!show) { if (backCv.width) { backCv.width = 0; backCv.height = 0; backKey = ""; } return; }
    const w = Math.round(st.cw * 1.5), h = Math.round(st.ch * 1.5);
    const key = w + "x" + h + ":" + st.srcId;
    if (key === backKey) return;
    backKey = key;
    backCv.width = w; backCv.height = h;
    const x = backCv.getContext("2d");
    const sc = Math.max(w / st.W, h / st.H);
    const tw = 28, th = Math.max(8, Math.round((28 * h) / w));
    const tiny = document.createElement("canvas"); tiny.width = tw; tiny.height = th;
    const tx = tiny.getContext("2d");
    tx.drawImage(st.src, (tw - st.W * sc * (tw / w)) / 2, (th - st.H * sc * (th / h)) / 2, st.W * sc * (tw / w), st.H * sc * (th / h));
    const mid = document.createElement("canvas"); mid.width = tw * 4; mid.height = th * 4;
    const mx = mid.getContext("2d"); mx.imageSmoothingQuality = "high"; mx.drawImage(tiny, 0, 0, mid.width, mid.height);
    x.imageSmoothingQuality = "high"; x.drawImage(mid, 0, 0, w, h);
    x.fillStyle = "rgba(255,255,255,.12)"; x.fillRect(0, 0, w, h);
  }

  // ---------------- 眼睛框（编辑用，不导出） ----------------
  let guideOn = false, selEye = 2;
  function toCss(px, py) { return [st.rect.x + (px / st.W) * st.rect.w, st.rect.y + (py / st.H) * st.rect.h]; }
  let bodyT = 0;
  // 手动模式：每次调眼睛都按两只眼的位置重新推算脸的位置和大小
  function refaceFromEyes() {
    if (!st.eyes) return;
    const a = eyeParams(0), b = eyeParams(1);
    const dx = Math.max(8, Math.hypot(a.cx - b.cx, a.cy - b.cy));
    st.face = { x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 + dx * 0.35, w: dx * 2.3, h: dx * 2.4 };
    st.neck = [st.face.x, st.face.y + st.face.h * 0.5];
  }
  function updateGuide() {
    if (!guide) return;
    if (st.faceDerived && st.eyes) { refaceFromEyes(); clearTimeout(bodyT); bodyT = setTimeout(updateBody, 250); }
    const show = guideOn && st.has && st.eyes && cover.classList.contains("editing");
    guide.style.display = show ? "block" : "none";
    if (!show) return;
    guide.setAttribute("viewBox", `0 0 ${st.cw} ${st.ch}`);
    const k = st.rect.w / st.W;
    [0, 1].forEach((i) => {
      const e = eyeParams(i), [x, y] = toCss(e.cx, e.cy);
      const el = guide.querySelector(`[data-eye="${i}"]`);
      el.setAttribute("transform", `translate(${x} ${y}) rotate(${(e.rot * 180) / Math.PI})`);
      const ell = el.querySelector("ellipse");
      ell.setAttribute("rx", e.ra * k); ell.setAttribute("ry", e.rb * k);
      el.classList.toggle("sel", selEye === 2 || selEye === i);
      el.querySelector("line").setAttribute("x1", -e.ra * k); el.querySelector("line").setAttribute("x2", e.ra * k);
    });
  }
  function bindGuide() {
    let drag = null;
    guide.addEventListener("pointerdown", (e) => {
      const g = e.target.closest("[data-eye]");
      if (!g) return;
      e.stopPropagation(); e.preventDefault();
      const i = +g.dataset.eye;
      drag = { i, x: e.clientX, y: e.clientY, a0: Object.assign({}, st.adj[i]), b0: Object.assign({}, st.adj[1 - i]), id: e.pointerId };
      guide.setPointerCapture(e.pointerId);
      api.onEyePick && api.onEyePick(i);
    });
    guide.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const r = cover.getBoundingClientRect();
      const kx = st.W / st.rect.w * (st.cw / r.width);
      const b = st.eyes[drag.i];
      const dx = ((e.clientX - drag.x) * kx) / b.w, dy = ((e.clientY - drag.y) * kx) / b.w;
      st.adj[drag.i].dx = clamp(drag.a0.dx + dx, -1.5, 1.5);
      st.adj[drag.i].dy = clamp(drag.a0.dy + dy, -1.5, 1.5);
      if (selEye === 2) {
        const b2 = st.eyes[1 - drag.i];
        st.adj[1 - drag.i].dx = clamp(drag.b0.dx + (dx * b.w) / b2.w, -1.5, 1.5);
        st.adj[1 - drag.i].dy = clamp(drag.b0.dy + (dy * b.w) / b2.w, -1.5, 1.5);
      }
      updateGuide();
      api.onEyeChange && api.onEyeChange();
    });
    const end = () => { if (drag) { drag = null; resample(); } };
    guide.addEventListener("pointerup", end);
    guide.addEventListener("pointercancel", end);
  }

  // ---------------- 推理 ----------------
  /*ORT-START*/
  let ortP = null; const sess = {};
  function loadOrt() {
    if (ortP) return ortP;
    ortP = new Promise((res, rej) => {
      if (window.ort) return res();
      const s = document.createElement("script");
      s.src = ORT_BASE + "ort.wasm.min.js"; s.onload = res; s.onerror = () => rej(new Error("ort"));
      document.head.appendChild(s);
    }).then(() => { ort.env.wasm.wasmPaths = ORT_BASE; ort.env.wasm.numThreads = 1; });
    ortP.catch(() => (ortP = null));
    return ortP;
  }
  async function session(k) {
    if (sess[k]) return sess[k];
    await loadOrt();
    sess[k] = ort.InferenceSession.create(MODELS[k], { executionProviders: ["wasm"] });
    sess[k].catch(() => delete sess[k]);
    return sess[k];
  }
  /*ORT-END*/
  const JSDET = !!window.LIVE_JSDET;
  async function yolo(kind, box, thr, S) {
    S = S || 640;
    const sc = S / Math.max(box.w, box.h);
    const c = document.createElement("canvas"); c.width = S; c.height = S;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.fillStyle = "rgb(114,114,114)"; x.fillRect(0, 0, S, S);
    x.drawImage(st.src, box.x, box.y, box.w, box.h, 0, 0, Math.round(box.w * sc), Math.round(box.h * sc));
    const d = x.getImageData(0, 0, S, S).data, n = S * S, f = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) { f[i] = d[i * 4] / 255; f[n + i] = d[i * 4 + 1] / 255; f[2 * n + i] = d[i * 4 + 2] / 255; }
    let D, N, chFirst;
    if (JSDET) {
      const r = await window.OCDet.run(kind, f, S, (p) => onStatus("progress", { p: (detStage + p) / detStages }));
      D = r.data; N = r.n; chFirst = true;
    } else {
      const s = await session(kind);
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", f, [1, 3, S, S]) });
      const o = out[s.outputNames[0]], [, a, b] = o.dims;
      D = o.data; chFirst = a < b; N = chFirst ? b : a;
    }
    const g = (r, i) => (chFirst ? D[r * N + i] : D[i * 5 + r]);
    let cand = [];
    for (let i = 0; i < N; i++) {
      const sco = g(4, i);
      if (sco < thr) continue;
      const cx = g(0, i), cy = g(1, i), w = g(2, i), h = g(3, i);
      cand.push({ x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2, s: sco });
    }
    cand.sort((p, q) => q.s - p.s);
    const keep = [];
    for (const c1 of cand) {
      if (keep.every((k) => {
        const iw = Math.max(0, Math.min(c1.x1, k.x1) - Math.max(c1.x0, k.x0)), ih = Math.max(0, Math.min(c1.y1, k.y1) - Math.max(c1.y0, k.y0));
        const it = iw * ih; return it / ((c1.x1 - c1.x0) * (c1.y1 - c1.y0) + (k.x1 - k.x0) * (k.y1 - k.y0) - it) < 0.5;
      })) keep.push(c1);
      if (keep.length >= 8) break;
    }
    return keep.map((k) => ({ x0: box.x + k.x0 / sc, y0: box.y + k.y0 / sc, x1: box.x + k.x1 / sc, y1: box.y + k.y1 / sc, s: k.s }));
  }

  let detStage = 0, detStages = 1;
  // 从候选里挑出最像一双眼睛的两个：高度接近、左右分开、大小相近
  function pickPair(c) {
    let best = null, bs = -1;
    for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
      const a = c[i], b = c[j], wa = a.x1 - a.x0, wb = b.x1 - b.x0, ha = a.y1 - a.y0;
      const dx = Math.abs((a.x0 + a.x1) - (b.x0 + b.x1)) / 2, dy = Math.abs((a.y0 + a.y1) - (b.y0 + b.y1)) / 2;
      const r = wa / wb;
      if (dx < 0.9 * Math.max(wa, wb) || dy > 1.6 * Math.max(ha, b.y1 - b.y0) || r < 0.45 || r > 2.2) continue;
      if (a.s + b.s > bs) { bs = a.s + b.s; best = [a, b]; }
    }
    return best || c.slice(0, 1);
  }
  // 小工具：只带眼睛模型。先全图找一双眼，再在眼睛附近放大精修一次；脸的位置由两眼推算
  async function detectJS() {
    const token = (st.token = Math.random());
    onStatus("detecting");
    let eyes = [];
    try {
      detStage = 0; detStages = 2;
      await window.OCDet.load("eye");
      if (token !== st.token) return;
      let c = await yolo("eye", { x: 0, y: 0, w: st.W, h: st.H }, THR.eye * 0.8, 320);
      if (token !== st.token) return;
      eyes = pickPair(c);
      if (eyes.length === 2) {
        const cx = (eyes[0].x0 + eyes[0].x1 + eyes[1].x0 + eyes[1].x1) / 4, cy = (eyes[0].y0 + eyes[0].y1 + eyes[1].y0 + eyes[1].y1) / 4;
        const span = Math.max(eyes[0].x1, eyes[1].x1) - Math.min(eyes[0].x0, eyes[1].x0);
        const side = Math.min(Math.max(st.W, st.H), span * 2.2);
        const bx = clamp(cx - side / 2, 0, Math.max(0, st.W - side)), by = clamp(cy - side * 0.45, 0, Math.max(0, st.H - side));
        detStage = 1;
        const r = pickPair(await yolo("eye", { x: bx, y: by, w: Math.min(side, st.W), h: Math.min(side, st.H) }, THR.eye, 320));
        if (token !== st.token) return;
        if (r.length === 2) eyes = r;
      }
    } catch (e) {
      console.warn(e);
      if (token !== st.token) return;
      setGeometry(null, []); guideOn = true; updateGuide();
      onStatus("manual");
      return;
    }
    setGeometry(null, eyes);
    if (eyes.length < 2) { guideOn = true; updateGuide(); }
    onStatus("done", { face: eyes.length === 2, eyes: Math.min(2, eyes.length) });
  }
  async function detect() {
    if (JSDET && window.OCDet) return detectJS();
    if (MANUAL) {
      setGeometry(null, []);
      guideOn = true; updateGuide();
      onStatus("manual");
      return;
    }
    const token = (st.token = Math.random());
    onStatus("detecting");
    let face = null, eyes = [];
    try {
      const faces = await yolo("face", { x: 0, y: 0, w: st.W, h: st.H }, THR.face);
      if (token !== st.token) return;
      if (faces.length) {
        const big = faces.slice(0, 3).sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) * q.s - (p.x1 - p.x0) * (p.y1 - p.y0) * p.s)[0];
        face = big;
        const m = 0.18 * (big.x1 - big.x0);
        const bx = clamp(big.x0 - m, 0, st.W), by = clamp(big.y0 - m, 0, st.H);
        const box = { x: bx, y: by, w: Math.min(st.W, big.x1 + m) - bx, h: Math.min(st.H, big.y1 + m) - by };
        eyes = await yolo("eye", box, THR.eye);
      } else {
        eyes = await yolo("eye", { x: 0, y: 0, w: st.W, h: st.H }, THR.eye);
      }
      if (token !== st.token) return;
    } catch (e) {
      console.warn(e);
      if (token !== st.token) return;
      setGeometry(null, []);
      onStatus("failed");
      return;
    }
    setGeometry(face, eyes);
    onStatus("done", { face: !!face, eyes: Math.min(2, eyes.length) });
    ensureMask(token).then(() => { if (token === st.token && maskRaw) { bodyMask = maskRaw; updateBody(); } }, () => {});
  }

  function setGeometry(face, eyes) {
    eyes = eyes.slice(0, 2).map((e) => ({ x: (e.x0 + e.x1) / 2, y: (e.y0 + e.y1) / 2, w: e.x1 - e.x0, h: e.y1 - e.y0 }));
    if (face) face = { x: (face.x0 + face.x1) / 2, y: (face.y0 + face.y1) / 2, w: face.x1 - face.x0, h: face.y1 - face.y0 };
    let derived = false;
    if (!face && eyes.length === 2) {
      derived = true;
      const dx = Math.abs(eyes[0].x - eyes[1].x);
      face = { x: (eyes[0].x + eyes[1].x) / 2, y: (eyes[0].y + eyes[1].y) / 2 + dx * 0.35, w: dx * 2.3, h: dx * 2.4 };
    }
    if (face) {
      if (eyes.length === 1) { const e = eyes[0]; eyes.push(Object.assign({}, e, { x: 2 * face.x - e.x })); }
      if (eyes.length === 0) {
        const w = face.w * 0.2, h = face.w * 0.11, y = face.y - face.h * 0.02;
        eyes = [{ x: face.x - face.w * 0.2, y, w, h }, { x: face.x + face.w * 0.2, y, w, h }];
      }
    } else if (!eyes.length) {
      const w = st.W * 0.08, h = w * 0.55;
      eyes = [{ x: st.W * 0.42, y: st.H * 0.3, w, h }, { x: st.W * 0.58, y: st.H * 0.3, w, h }];
      if (MANUAL) {
        // 手动模式的初始猜测：竖图人物的眼睛大多在画面上方三分之一附近
        const ew = Math.min(st.W, st.H) * 0.1, ey = st.H * (st.H > st.W ? 0.3 : 0.38);
        eyes = [{ x: st.W * 0.5 - ew * 1.15, y: ey, w: ew, h: ew * 0.55 }, { x: st.W * 0.5 + ew * 1.15, y: ey, w: ew, h: ew * 0.55 }];
      }
    } else if (eyes.length === 1) eyes.push(Object.assign({}, eyes[0], { x: eyes[0].x + eyes[0].w * 2.2 }));
    eyes.sort((a, b) => a.x - b.x);
    st.face = face;
    st.neck = face ? [face.x, face.y + face.h * 0.5] : [st.W / 2, st.H * 0.42];
    st.eyes = eyes;
    st.adj = [mkAdj(), mkAdj()];
    st.faceDerived = derived || !face || MANUAL;
    if (st.faceDerived) refaceFromEyes();
    updateBody();
    resample();
    updateGuide();
    api.onEyeChange && api.onEyeChange();
  }

  // 眼皮色取眼睛下方的脸颊，睫毛色取眼睛上半部最暗的像素
  let smp = null;
  function resample() {
    if (!st.eyes || !st.src) return;
    if (!smp) { smp = document.createElement("canvas"); }
    const sc = Math.min(1, 900 / Math.max(st.W, st.H));
    const w = Math.round(st.W * sc), h = Math.round(st.H * sc);
    if (smp.width !== w) { smp.width = w; smp.height = h; smp.getContext("2d", { willReadFrequently: true }).drawImage(st.src, 0, 0, w, h); smp._d = smp.getContext("2d").getImageData(0, 0, w, h).data; }
    const D = smp._d;
    const px = (x, y) => { x = clamp(Math.round(x * sc), 0, w - 1); y = clamp(Math.round(y * sc), 0, h - 1); const i = (y * w + x) * 4; return [D[i], D[i + 1], D[i + 2]]; };
    const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    const skins = [], darks = [];
    [0, 1].forEach((i) => {
      const e = eyeParams(i);
      for (let yy = 0; yy < 8; yy++) for (let xx = 0; xx < 10; xx++) {
        skins.push(px(e.cx + (xx / 9 - 0.5) * e.ra * 0.9, e.cy + e.rb * (1.35 + yy * 0.12)));
        darks.push(px(e.cx + (xx / 9 - 0.5) * e.ra * 1.6, e.cy - e.rb * (0.15 + yy * 0.1)));
      }
    });
    if (st.skinAuto) {
      const s = skins.filter((c) => lum(c) > 120).sort((a, b) => lum(b) - lum(a));
      const pick = s.length ? s.slice(Math.floor(s.length * 0.2), Math.max(Math.floor(s.length * 0.6), 1) + 1) : [[246, 226, 218]];
      st.skin = [0, 1, 2].map((k) => pick.reduce((a, c) => a + c[k], 0) / pick.length / 255);
    }
    if (st.lashAuto) {
      darks.sort((a, b) => lum(a) - lum(b));
      const pick = darks.slice(0, Math.max(3, Math.floor(darks.length * 0.1)));
      st.lash = [0, 1, 2].map((k) => (pick.reduce((a, c) => a + c[k], 0) / pick.length / 255) * 0.85);
    }
    api.onColors && api.onColors();
  }

  // ---------------- 抠图 ----------------
  let maskP = null;
  // 人物分割（u2netp）：只算一次，抠图和呼吸共用
  function ensureMask(token) {
    if (maskRaw) return Promise.resolve(maskRaw);
    if (maskP && maskP.token === st.token) return maskP;
    const tk = st.token;
    maskP = (async () => {
      const s = await session("seg");
      const S = 320, c = document.createElement("canvas"); c.width = S; c.height = S;
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(st.src, 0, 0, S, S);
      const d = x.getImageData(0, 0, S, S).data, n = S * S, f = new Float32Array(3 * n);
      const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) f[k * n + i] = (d[i * 4 + k] / 255 - mean[k]) / std[k];
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", f, [1, 3, S, S]) });
      if (tk !== st.token) throw new Error("stale");
      const m = out[s.outputNames[0]].data;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) { lo = Math.min(lo, m[i]); hi = Math.max(hi, m[i]); }
      const img = x.createImageData(S, S);
      for (let i = 0; i < n; i++) { const v = Math.round(((m[i] - lo) / (hi - lo || 1)) * 255); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
      x.putImageData(img, 0, 0);
      maskRaw = c; upload("mask", c);
      return c;
    })();
    maskP.token = tk;
    maskP.catch(() => { maskP = null; });
    return maskP;
  }
  async function runCutout() {
    if (st.cut.ready || st.cut.busy) return;
    st.cut.busy = true; onStatus("cutting");
    const token = st.token;
    try {
      await ensureMask(token);
      if (token !== st.token) return;
      st.cut.ready = true;
      onStatus("cutDone");
    } catch (e) {
      console.warn(e); onStatus("cutFailed");
    } finally {
      st.cut.busy = false; drawBack();
    }
  }
  function resetEdits() {
    const s = Math.min(1, 640 / Math.max(st.W, st.H));
    const w = Math.round(st.W * s), h = Math.round(st.H * s);
    eraseCv = document.createElement("canvas"); eraseCv.width = w; eraseCv.height = h;
    restoreCv = document.createElement("canvas"); restoreCv.width = w; restoreCv.height = h;
    [eraseCv, restoreCv].forEach((c) => { const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, w, h); });
    editDirty = true;
  }
  function paint(cssX, cssY, mode, radiusCss) {
    if (!eraseCv) return;
    const u = (cssX - st.rect.x) / st.rect.w, v = (cssY - st.rect.y) / st.rect.h;
    const w = eraseCv.width, h = eraseCv.height, x = u * w, y = v * h, r = (radiusCss / st.rect.w) * w;
    const on = mode === "erase" ? eraseCv : restoreCv, off = mode === "erase" ? restoreCv : eraseCv;
    const g1 = on.getContext("2d");
    const gr = g1.createRadialGradient(x, y, r * 0.55, x, y, r);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g1.globalCompositeOperation = "lighter"; g1.fillStyle = gr; g1.beginPath(); g1.arc(x, y, r, 0, 7); g1.fill();
    const g2 = off.getContext("2d");
    const gr2 = g2.createRadialGradient(x, y, r * 0.55, x, y, r);
    gr2.addColorStop(0, "rgba(0,0,0,1)"); gr2.addColorStop(1, "rgba(0,0,0,0)");
    g2.globalCompositeOperation = "source-over"; g2.fillStyle = gr2; g2.beginPath(); g2.arc(x, y, r, 0, 7); g2.fill();
    editDirty = true;
    if (!st.opt.on || st.frozen) draw(pose(performance.now()));
  }

  // ---------------- 对外 ----------------
  const api = {
    ok: false,
    init(coverEl, canvasEl, guideEl, backEl, statusCb) {
      cover = coverEl; cv = canvasEl; guide = guideEl; backCv = backEl; onStatus = statusCb || onStatus;
      try { api.ok = initGL(); } catch (e) { console.warn(e); api.ok = false; }
      // 显存被系统回收时停下动画，退回静态图，不反复重建
      cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); api.ok = false; gl = null; api.onLost && api.onLost(); });
      if (api.ok) requestAnimationFrame(loop);
      bindGuide();
      const ptr = (e) => {
        if (!st.has || !st.face) return;
        const r = cover.getBoundingClientRect(), k = r.width / st.cw;
        const [fx, fy] = toCss(st.face.x, st.face.y);
        st.lookT[0] = clamp((e.clientX - r.left - fx * k) / (r.width * 0.45), -1, 1);
        st.lookT[1] = clamp((e.clientY - r.top - fy * k) / (r.height * 0.4), -1, 1);
        st.lastPtr = performance.now();
      };
      window.addEventListener("pointermove", ptr);
      window.addEventListener("pointerdown", ptr);
    },
    async setImage(img) {
      const max = Math.min(2400, gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : 2400);
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      st.src = c; st.W = c.width; st.H = c.height; smp = null; st.srcId = (st.srcId || 0) + 1;
      st.cut.ready = false; maskRaw = null; bodyMask = null; maskP = null; st.token = Math.random();
      st.face = null; st.eyes = null; st.neck = [st.W / 2, st.H * 0.42];
      resetEdits();
      if (gl) { upload("img", c); buildMesh(); }
      st.has = true;
      drawBack();
      if (st.cut.on) runCutout();
      await detect();
      if (st.cut.on && !st.cut.ready) runCutout();
    },
    redetect: () => st.has && detect(),
    setOpt(k, v) { st.opt[k] = v; if (!v || k === "amp") draw(pose(performance.now())); },
    blinkNow() { st.forceBlink = performance.now(); },
    // 眼睛调节：i = 0 画面左眼，1 画面右眼，2 两眼一起
    selectEye(i) { selEye = i; updateGuide(); },
    getAdj(i) { return st.adj[i === 2 ? 0 : i]; },
    setAdj(i, k, v) {
      if (!st.eyes) return;
      if (i === 2) {
        st.adj[0][k] = v;
        st.adj[1][k] = k === "rot" ? -v : k === "dx" ? -v : v;
      } else st.adj[i][k] = v;
      updateGuide();
      clearTimeout(api._rs); api._rs = setTimeout(resample, 200);
    },
    resetEyes() { st.adj = [mkAdj(), mkAdj()]; updateGuide(); resample(); },
    // ---- 眼睛放大编辑器用：图片像素坐标下读写眼睛椭圆 ----
    eyeAbs(i) { return st.eyes ? eyeParams(i) : null; },
    setEyeAbs(i, e) {
      if (!st.eyes) return;
      const b = st.eyes[i], a = st.adj[i];
      a.dx = (e.cx - b.x) / b.w; a.dy = (e.cy - b.y) / b.w;
      a.sw = clamp(e.ra / ((b.w / 2) * 1.12), 0.2, 4); a.sh = clamp(e.rb / ((b.h / 2) * 1.4), 0.2, 4);
      a.rot = clamp((e.rot * 180) / Math.PI, -45, 45);
      updateGuide();
      if (st.frozen || !st.opt.on || st.hold) draw(pose(performance.now()));
      clearTimeout(api._rs); api._rs = setTimeout(resample, 200);
      api.onEyeChange && api.onEyeChange();
    },
    // 两眼附近的取景框（图片像素）
    eyeView() {
      if (!st.eyes) return null;
      const a = eyeParams(0), b = eyeParams(1);
      const cx = (a.cx + b.cx) / 2, cy = (a.cy + b.cy) / 2;
      const side = Math.max(Math.hypot(a.cx - b.cx, a.cy - b.cy) + (a.ra + b.ra) * 1.9, 60);
      return { x: cx - side / 2, y: cy - side * 0.4, w: side, h: side * 0.8 };
    },
    source: () => st.src,
    // 图片像素框 → 人物画布像素框（只在框完全在封面里时有用）
    toCanvasBox(bx) {
      if (!cv || !st.has) return null;
      const k = cv.width / st.cw;
      const x0 = (st.rect.x + (bx.x / st.W) * st.rect.w) * k, y0 = (st.rect.y + (bx.y / st.H) * st.rect.h) * k;
      const w = (bx.w / st.W) * st.rect.w * k, h = (bx.h / st.H) * st.rect.h * k;
      return { x: x0, y: y0, w, h, inside: x0 >= 0 && y0 >= 0 && x0 + w <= cv.width && y0 + h <= cv.height };
    },
    setHiRes(on) { if (!!on === !!st.hiRes) return; st.hiRes = !!on; if (st.has) setRect(st.rect, st.cw, st.ch); },
    canvas: () => cv,
    showGuide(on) { guideOn = on; updateGuide(); },
    updateGuide,
    hasEyes: () => !!st.eyes,
    setSkin(hex) { st.skinAuto = !hex; if (hex) st.skin = hexToV(hex); else resample(); },
    setLash(hex) { st.lashAuto = !hex; if (hex) st.lash = hexToV(hex); else resample(); },
    colors: () => ({ skin: vToHex(st.skin), lash: vToHex(st.lash) }),
    setCut(on) { st.cut.on = on; if (on && st.has) runCutout(); drawBack(); },
    cutReady: () => st.cut.ready,
    cutOn: () => st.cut.on,
    setCutParam(k, v) { st.cut[k] = v; },
    setBack(m) { st.back = m; drawBack(); },
    paint, clearEdits() { if (st.has) resetEdits(); },
    setHold(v) { st.hold = v; },
    setRect,
    // 导出前定格成睁眼、正脸的一帧
    freeze(on, ps, hi) {
      st.frozen = on;
      const wantHi = !!(on && hi);
      if (wantHi !== !!st.hiRes) { st.hiRes = wantHi; if (st.has) setRect(st.rect, st.cw, st.ch); }
      if (on) draw(Object.assign({ blink: 0, breath: 0, tilt: 0, look: [0, 0] }, ps));
    },
    drawBack,
  };
  const hexToV = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const vToHex = (v) => "#" + v.map((x) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, "0")).join("");
  return api;
})();
