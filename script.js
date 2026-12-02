/* ===================== PENGATURAN ===================== */
const CFG = {
  HOLD: 0.8,                  // gerakan ditahan segini lama (detik) sebelum efek muncul
  KEEP: 4,                    // efek tetap jalan segini lama (detik) setelah gerakan lepas
  DARK: 0.6,                  // gelap latar saat kembang api / laser (0 - 1)
  DIM: 0.05,                  // gelap tipis di badanmu (0 = badan tidak digelapkan)
  FIREWORK_RATE: 1.0,         // ledakan per detik
  FIREWORK_SIZE: 1,           // 1 = normal (mengikuti ukuran layar), 1.4 = lebih besar
  HEART_COUNT: 7,             // jumlah hati tiap kali gerakan hati dibuat
  HEART_GAP: 0.25,            // jeda antar hati (detik)
  RIM: 0.9,                   // kuat pantulan cahaya di tepi badan (0 = mati)
  RIM_WIDTH: 4,               // lebar pantulan cahaya (makin besar makin tebal)
  HEART_SIZE: [0.08, 0.2],    // ukuran akhir hati (pecahan dari sisi layar terpendek)
  HEART_SPIN: 4,              // kecepatan putar seperti koin (0 = tidak berputar)
  LASER_BEAMS: 9              // jumlah sinar laser
};
const BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const GEST_MODEL = "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";
const SEG_MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";
/* ====================================================== */

const $ = id => document.getElementById(id);
const video = $("cam"), cv = $("fx"), g = cv.getContext("2d"), dim = $("dim");
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

let cw = 0, ch = 0, dpr = 1, mirror = true;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cw = innerWidth; ch = innerHeight;
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
}
addEventListener("resize", resize);
function toScreen(p, vw, vh) {   // landmark 0..1 -> layar (cover + cermin)
  const s = Math.max(cw / vw, ch / vh);
  const x = p.x * vw * s + (cw - vw * s) / 2, y = p.y * vh * s + (ch - vh * s) / 2;
  return [mirror ? cw - x : x, y];
}

/* ---------------- deteksi gerakan ---------------- */
function classify(res, vw, vh) {
  const out = { mode: null, center: null };
  if (!res || !res.landmarks) return out;
  const L = res.landmarks, G = (res.gestures || []).map(x => x[0] && x[0].categoryName);
  const d = (a, b) => Math.hypot((a.x - b.x) * vw, (a.y - b.y) * vh);
  if (L.length === 2) {                    // hati: jempol bertemu jempol & telunjuk bertemu telunjuk
    const size = (d(L[0][0], L[0][9]) + d(L[1][0], L[1][9])) / 2;
    if (d(L[0][4], L[1][4]) < size * 0.7 && d(L[0][8], L[1][8]) < size * 0.7) {
      out.mode = "hearts";
      out.center = { x: (L[0][4].x + L[1][4].x + L[0][8].x + L[1][8].x) / 4, y: (L[0][4].y + L[1][4].y + L[0][8].y + L[1][8].y) / 4 };
    }
  }
  if (!out.mode && G.includes("ILoveYou")) out.mode = "laser";
  if (!out.mode && G.filter(n => n === "Thumb_Up").length >= 2) out.mode = "fireworks";
  return out;
}

/* ---------------- kembang api ---------------- */
let sparks = [];
function burst(x, y) {
  const U = Math.min(cw, ch), pal = [[0, 0], [130, 100], [320, 100], [180, 100], [50, 100]], [hue, sat] = pal[(Math.random() * pal.length) | 0];
  const n = 220, sp = rand(0.38, 0.52) * U * CFG.FIREWORK_SIZE;
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n + rand(-0.03, 0.03), v = sp * rand(0.5, 1), glitter = Math.random() < 0.3;
    sparks.push({ x, y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: glitter ? rand(1.8, 2.6) : rand(1, 1.6),
      hue: hue + rand(-12, 12), sat, glitter, tw: rand(0, 6.28) });
  }
}
function drawSparks(dt, k) {
  const U = Math.min(cw, ch), f = Math.exp(-1.1 * dt);          // gerak sama di semua kecepatan frame
  g.lineCap = "round";
  for (const s of sparks) {
    s.age += dt; s.px = s.x; s.py = s.y;
    s.vx *= f; s.vy = s.vy * f + (s.glitter ? 0.25 : 0.1) * U * dt;
    s.x += s.vx * dt; s.y += s.vy * dt;
    let a = Math.pow(1 - s.age / s.life, 1.2);
    if (s.glitter) a *= 0.55 + 0.45 * Math.sin(s.age * 18 + s.tw);
    g.strokeStyle = `hsla(${s.hue},${s.sat}%,${s.sat ? 70 : 96}%,${Math.max(0, a).toFixed(2)})`; g.lineWidth = (s.glitter ? 1.7 : 1.4) * k;
    g.beginPath(); g.moveTo(s.px, s.py); g.lineTo(s.x, s.y); g.stroke();
  }
  sparks = sparks.filter(s => s.age < s.life);
}

/* ---------------- laser (memancar dari bawah) ---------------- */
function drawLasers(t, a) {
  const hue = (340 + 60 * Math.sin(t * 0.4) + 360) % 360, ox = cw / 2 + Math.sin(t * 0.35) * cw * 0.05, oy = ch * 1.04, N = CFG.LASER_BEAMS;
  const wash = g.createRadialGradient(ox, oy, 0, ox, oy, ch * 1.3);
  wash.addColorStop(0, `hsla(${hue},100%,55%,${(0.65 * a).toFixed(3)})`); wash.addColorStop(1, `hsla(${hue},100%,55%,0)`);
  g.fillStyle = wash; g.fillRect(0, 0, cw, ch);
  const end = i => { const th = (i / (N - 1) - 0.5) * 2.5 + Math.sin(t * 0.7 + i * 1.3) * 0.1; return [ox + Math.sin(th) * ch * 2, oy - Math.cos(th) * ch * 2]; };
  for (let i = 0; i < N; i++) {                       // kabut cahaya di antara sinar
    if (i % 2) continue;
    const [x1, y1] = end(i), [x2, y2] = end(Math.min(N - 1, i + 1));
    g.fillStyle = `hsla(${(hue + i * 6) % 360},100%,60%,${(0.14 * a).toFixed(3)})`;
    g.beginPath(); g.moveTo(ox, oy); g.lineTo(x1, y1); g.lineTo(x2, y2); g.closePath(); g.fill();
  }
  g.lineCap = "round";
  for (let i = 0; i < N; i++) {
    const [x1, y1] = end(i), col = (hue + i * 6) % 360;
    g.strokeStyle = `hsla(${col},100%,60%,${(0.16 * a).toFixed(3)})`; g.lineWidth = 12;
    g.beginPath(); g.moveTo(ox, oy); g.lineTo(x1, y1); g.stroke();
    g.strokeStyle = `hsla(${col},100%,74%,${(0.95 * a).toFixed(3)})`; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(ox, oy); g.lineTo(x1, y1); g.stroke();
  }
}

/* ---------------- hati merah ---------------- */
const heartImg = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d"); x.translate(64, 62);
  x.beginPath(); x.moveTo(0, 40); x.bezierCurveTo(-62, -5, -42, -52, 0, -22); x.bezierCurveTo(42, -52, 62, -5, 0, 40); x.closePath();
  const gr = x.createLinearGradient(0, -40, 0, 40); gr.addColorStop(0, "#ff5a6e"); gr.addColorStop(1, "#d1001f");
  x.shadowColor = "rgba(255,40,60,.9)"; x.shadowBlur = 14; x.fillStyle = gr; x.fill();
  x.shadowBlur = 0; x.fillStyle = "rgba(255,255,255,.55)"; x.beginPath(); x.ellipse(-22, -18, 9, 5, -0.6, 0, 6.3); x.fill();
  return c;
})();
let hearts = [];
function addHeart(x, y) {
  const U = Math.min(cw, ch);
  hearts.push({ x, y, size: rand(CFG.HEART_SIZE[0], CFG.HEART_SIZE[1]) * U, v: rand(0.17, 0.27) * ch, vx: rand(-0.04, 0.04) * cw,
    ph: rand(0, 6.28), fr: rand(1.2, 2.2), amp: rand(0.01, 0.03) * U, rot: rand(-0.3, 0.3),
    sp: rand(0.6, 1) * CFG.HEART_SPIN * (Math.random() < 0.5 ? -1 : 1), sph: rand(0, 6.28), life: rand(2.6, 3.6), age: 0 });
}
function drawHearts(dt) {
  for (const h of hearts) {
    h.age += dt; h.y -= h.v * dt; h.x += h.vx * dt;
    const a = smooth(h.age / 0.2) * smooth((h.life - h.age) / 0.8);
    const s = h.size * (0.12 + 0.88 * smooth(h.age / (h.life * 0.85)));              // kecil -> besar saat naik
    const sx = Math.max(0.1, Math.abs(Math.cos(h.sph + h.age * h.sp)));              // berputar seperti koin
    g.save(); g.globalAlpha = a; g.translate(h.x + Math.sin(h.ph + h.age * h.fr) * h.amp, h.y); g.rotate(h.rot); g.scale(sx, 1);
    g.drawImage(heartImg, -s / 2, -s / 2, s, s); g.restore();
  }
  hearts = hearts.filter(h => h.age < h.life);
}

/* ---------------- pemisah orang (efek di belakang badan) ---------------- */
let segmenter = null, maskC = document.createElement("canvas"), mg = maskC.getContext("2d"), rimC = document.createElement("canvas"), rg = rimC.getContext("2d"), segAl = null, maskReady = false, polar = null, segAcc = null, segTick = 0;
function rimColor(t) {                          // warna pantulan = warna efek yang sedang jalan
  const fw = lastMode === "fireworks", h = fw ? 190 : (340 + 60 * Math.sin(t * 0.4) + 360) % 360, s = fw ? 0.5 : 1, l = fw ? 0.8 : 0.62;
  const c = (1 - Math.abs(2 * l - 1)) * s, hp = h / 60, x = c * (1 - Math.abs((hp % 2) - 1)), m = l - c / 2;
  const [cr, cg, cb] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  return [((cr + m) * 255) | 0, ((cg + m) * 255) | 0, ((cb + m) * 255) | 0];
}
function runSeg(t) {
  try {
    const r = segmenter.segmentForVideo(video, performance.now()), cms = r.confidenceMasks, m = cms[cms.length > 1 ? 1 : 0];
    const w = m.width, h = m.height, a = m.getAsFloat32Array();
    if (maskC.width !== w) { maskC.width = w; maskC.height = h; rimC.width = w; rimC.height = h; }
    if (polar === null) {                         // tengah-bawah layar biasanya badanmu -> tentukan nilai mana yang "orang"
      let c = 0, n = 0;
      for (let y = (h * 0.6) | 0; y < h * 0.9; y += 4) for (let x = (w * 0.35) | 0; x < w * 0.65; x += 4) { n++; c += a[y * w + x]; }
      if (c / n > 0.7) polar = true; else if (c / n < 0.3) polar = false;
    }
    const pol = polar === null ? true : polar, first = !segAcc || segAcc.length !== a.length;
    if (first) segAcc = new Float32Array(a.length);
    const img = mg.createImageData(w, h), d = img.data;
    if (!segAl || segAl.length !== a.length) segAl = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const p = pol ? a[i] : 1 - a[i];
      segAcc[i] = first ? p : segAcc[i] * 0.5 + p * 0.5;                   // rata-rata antarframe -> tepi tidak berkedip
      segAl[i] = smooth((segAcc[i] - 0.25) / 0.5);                         // peralihan lebar -> tepi memudar halus
      d[i * 4 + 3] = segAl[i] * 255;
    }
    mg.putImageData(img, 0, 0);
    const [cr, cg, cb] = rimColor(t), R = CFG.RIM_WIDTH, rim = rg.createImageData(w, h), q = rim.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {              // pita tipis di sepanjang tepi dalam badan
      const i = y * w + x, mn = Math.min(segAl[y * w + Math.max(0, x - R)], segAl[y * w + Math.min(w - 1, x + R)],
        segAl[Math.max(0, y - R) * w + x], segAl[Math.min(h - 1, y + R) * w + x]);
      q[i * 4] = cr; q[i * 4 + 1] = cg; q[i * 4 + 2] = cb; q[i * 4 + 3] = segAl[i] * (1 - mn) * 255;
    }
    rg.putImageData(rim, 0, 0); maskReady = true; cms.forEach(x => x.close());
  } catch (e) {}
}
function drawMaskImg(src, vw, vh) {                 // hapus bagian orang dari lapisan efek -> efek tampak di belakang badan
  const s = Math.max(cw / vw, ch / vh), w = vw * s, h = vh * s;
  g.save(); if (mirror) { g.translate(cw, 0); g.scale(-1, 1); }
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(src, (cw - w) / 2, (ch - h) / 2, w, h); g.restore();
}

/* ---------------- model ---------------- */
let recognizer = null, makeRec = null, fell = false;
async function loadModel() {
  const { GestureRecognizer, ImageSegmenter, FilesetResolver } = await import(BASE + "/vision_bundle.mjs");
  const fileset = await FilesetResolver.forVisionTasks(BASE + "/wasm");
  makeRec = d => GestureRecognizer.createFromOptions(fileset, { baseOptions: { modelAssetPath: GEST_MODEL, delegate: d }, runningMode: "VIDEO", numHands: 2 });
  try { recognizer = await makeRec("GPU"); } catch (e) { recognizer = await makeRec("CPU"); fell = true; }
  const makeSeg = d => ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: SEG_MODEL, delegate: d },
    runningMode: "VIDEO", outputCategoryMask: false, outputConfidenceMasks: true });
  try { segmenter = await makeSeg("GPU"); } catch (e) { try { segmenter = await makeSeg("CPU"); } catch (e2) { segmenter = null; } }   // gagal -> efek di depan
}

/* ---------------- loop utama ---------------- */
let prev = 0, lastVT = -1, info = { mode: null, center: null };
let cand = null, candSince = 0, lastSeen = 0, mode = null;
const I = { fireworks: 0, hearts: 0, laser: 0 };
let fwAcc = 0, hrAcc = 0, hc = null, heartOn = false, heartLeft = 0, heartSeen = 0, lastMode = null;

function frame(t) {
  requestAnimationFrame(frame);
  const now = t / 1000, dt = clamp(now - prev, 1 / 240, 0.1); prev = now;
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || video.readyState < 2) return;

  const newFrame = video.currentTime !== lastVT;
  if (recognizer && newFrame) {
    lastVT = video.currentTime; let res = null;
    try { res = recognizer.recognizeForVideo(video, performance.now()); }
    catch (e) { if (!fell) { fell = true; makeRec("CPU").then(r => { recognizer = r; }); } }
    info = classify(res, vw, vh);
  }

  if (info.mode) {                              // tahan HOLD detik -> aktif; lepas KEEP detik -> hilang
    if (info.mode !== cand) { cand = info.mode; candSince = now; }
    lastSeen = now;
    if (info.mode !== mode && now - candSince >= CFG.HOLD) mode = info.mode;
  } else { cand = null; if (mode && now - lastSeen >= CFG.KEEP) mode = null; }
  for (const k in I) { I[k] += ((mode === k ? 1 : 0) - I[k]) * (1 - Math.exp(-dt / 0.3)); if (I[k] < 0.003) I[k] = 0; }

  if (mode) lastMode = mode;
  const kk = clamp(ch / 720, 0.8, 1.5), bg = Math.max(I.fireworks, I.laser);
  dim.style.opacity = (CFG.DIM * smooth(bg)).toFixed(3);

  if (info.center) { const p = toScreen(info.center, vw, vh); hc = hc ? [hc[0] + (p[0] - hc[0]) * 0.35, hc[1] + (p[1] - hc[1]) * 0.35] : p; }
  fwAcc += CFG.FIREWORK_RATE * I.fireworks * dt;
  while (fwAcc >= 1) { fwAcc -= 1; if (sparks.length < 1800) burst(rand(cw * 0.1, cw * 0.9), rand(ch * 0.1, ch * 0.5)); }
  if (info.mode === "hearts") {                 // satu gerakan hati = 7 hati, keluar satu per satu dari tengah lingkaran tangan
    if (!heartOn) { heartOn = true; heartLeft = CFG.HEART_COUNT; hrAcc = CFG.HEART_GAP; }
    heartSeen = now;
  } else if (heartOn && now - heartSeen > 0.6) heartOn = false;      // baru bisa dipicu lagi setelah gerakan lepas
  if (heartLeft > 0 && hc) {
    hrAcc += dt;
    while (hrAcc >= CFG.HEART_GAP && heartLeft > 0) {
      hrAcc -= CFG.HEART_GAP; heartLeft--;
      addHeart(hc[0] + rand(-0.02, 0.02) * Math.min(cw, ch), hc[1] + rand(-0.015, 0.015) * Math.min(cw, ch));
    }
  }

  if (segmenter && (bg > 0.003 || sparks.length) && newFrame && (segTick++ % (cw < 700 ? 2 : 1) === 0)) runSeg(now);

  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
  if (bg > 0.003 || sparks.length) {            // lapisan latar: gelap + laser + kembang api, lalu badan "dilubangi"
    g.globalCompositeOperation = "source-over"; g.fillStyle = `rgba(0,0,0,${(CFG.DARK * smooth(bg)).toFixed(3)})`; g.fillRect(0, 0, cw, ch);
    g.globalCompositeOperation = "lighter";
    if (I.laser > 0) drawLasers(now, I.laser);
    drawSparks(dt, kk);
    if (segmenter && maskReady) {
      g.globalCompositeOperation = "destination-out"; drawMaskImg(maskC, vw, vh);                 // badan "dilubangi"
      g.globalCompositeOperation = "lighter"; g.globalAlpha = clamp(CFG.RIM * smooth(bg), 0, 1);  // pantulan cahaya di tepi badan
      drawMaskImg(rimC, vw, vh); g.globalAlpha = 1;
    }
  }
  g.globalCompositeOperation = "source-over";
  drawHearts(dt);
}

/* ---------------- kamera ---------------- */
let stream = null, camIds = [], camIdx = 0, started = false;
const VIRTUAL = /droidcam|obs|virtual|iriun|epoccam|ivcam|manycam|camo/i;
async function openCamera(id) {
  if (stream) stream.getTracks().forEach(t => t.stop());
  const v = { width: { ideal: 1280 }, height: { ideal: 720 } };
  if (id) v.deviceId = { exact: id }; else v.facingMode = "user";
  stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: false });
  const tr = stream.getVideoTracks()[0], st = tr.getSettings();
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
  if (!id && VIRTUAL.test(tr.label)) {
    const real = devs.find(d => d.deviceId !== st.deviceId && !VIRTUAL.test(d.label));
    if (real) return openCamera(real.deviceId);
  }
  video.srcObject = stream; await video.play();
  lastVT = -1; polar = null; segAcc = null; maskReady = false; mirror = st.facingMode !== "environment";
  video.style.transform = "scaleX(" + (mirror ? -1 : 1) + ")";
  camIds = devs.map(d => d.deviceId); camIdx = Math.max(0, camIds.indexOf(st.deviceId));
  $("swap").hidden = camIds.length < 2;
}
$("swap").onclick = () => { camIdx = (camIdx + 1) % camIds.length; openCamera(camIds[camIdx]).catch(() => openCamera().catch(() => {})); };

async function init() {
  const notice = $("notice"), msg = $("msg"), retry = $("retry");
  const fail = text => { msg.textContent = text; retry.hidden = false; notice.hidden = false; };
  retry.hidden = true; notice.hidden = false; msg.textContent = "Memuat kamera dan model tangan…";
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
    return fail("Kamera hanya bisa dipakai lewat HTTPS (atau localhost). Buka halaman ini dari alamat https://.");
  try { await openCamera(); }
  catch (err) {
    return fail(err && err.name === "NotAllowedError" ? "Izin kamera ditolak. Izinkan kamera di pengaturan browser, lalu tekan Coba lagi."
      : err && err.name === "NotFoundError" ? "Tidak ada kamera yang terdeteksi di perangkat ini."
      : "Kamera tidak bisa dibuka. Tutup aplikasi lain yang memakai kamera, lalu tekan Coba lagi.");
  }
  try { if (!recognizer) await loadModel(); }
  catch (err) { return fail("Model gagal dimuat. Periksa koneksi internet, lalu tekan Coba lagi."); }
  notice.hidden = true;
  if (!started) { started = true; requestAnimationFrame(t => { prev = t / 1000; frame(t); }); }
}
$("retry").onclick = init;
resize();
init();
