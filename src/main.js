import { Capacitor } from "@capacitor/core";
import { BleClient } from "@capacitor-community/bluetooth-le";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithCredential, signInWithPopup, onAuthStateChanged, signOut } from "firebase/auth";
import { getFirestore, collection, addDoc, query, orderBy, limit, startAfter, getDocs, serverTimestamp } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { initSocial } from "./social.js";
import { firebaseConfig } from "./firebase-config.js";


const SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
const DEVNAME = "ATGM336H_Race_Tester";
const MIN_SATS = 6;

const isNative = Capacitor.isNativePlatform();

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let toastT;
function toast(m) { const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', 3500); }

/* ---------- Firebase ---------- */
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
const social = initSocial({ db, storage, toast, esc });
let user = null;

onAuthStateChanged(auth, u => {
  user = u;
  social.setUser(u);
  $('userChip').textContent = u ? (u.displayName || u.email) : 'Belum login';
  $('authBtn').textContent = u ? 'LOGOUT' : 'LOGIN GOOGLE';
  if (u) { if (!$('driverName').value) $('driverName').value = u.displayName || ''; if (!$('dragDriverName').value) $('dragDriverName').value = u.displayName || ''; }
  loadGlobal(true);
});

$('authBtn').onclick = async () => {
  try {
    if (user) { if (isNative) await FirebaseAuthentication.signOut(); await signOut(auth); return; }
    if (isNative) {
      const r = await FirebaseAuthentication.signInWithGoogle();
      await signInWithCredential(auth, GoogleAuthProvider.credential(r.credential.idToken));
    } else {
      await signInWithPopup(auth, new GoogleAuthProvider());
    }
  } catch (e) { toast('Login gagal: ' + (e.message || e)); }
};

/* ---------- Tabs ---------- */
document.querySelectorAll('.tabs .tab').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs .tab').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === 'page-' + b.dataset.t));
});

/* ---------- BLE ---------- */
let devId = null, webChar = null, webDevice = null, buf = '';
const dec = new TextDecoder();

function onChunk(s) {
  buf += s;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (line) handleLine(line);
  }
  if (buf.length > 2000) buf = '';
}

async function connectBLE() {
  try {
    if (isNative) {
      await BleClient.initialize({ androidNeverForLocation: true });
      // Tiada penapis nama: semua peranti BLE berdekatan disenaraikan, pilih ATGM336H_Race_Tester
      const d = await BleClient.requestDevice({ optionalServices: [SERVICE] });
      devId = d.deviceId;
      await BleClient.connect(devId, () => onDisconnected());
      await BleClient.startNotifications(devId, SERVICE, TX, v => onChunk(dec.decode(v, { stream: true })));
    } else {
      webDevice = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [SERVICE] });
      devId = webDevice.id;
      webDevice.addEventListener('gattserverdisconnected', onDisconnected);
      const server = await webDevice.gatt.connect();
      const svc = await server.getPrimaryService(SERVICE);
      webChar = await svc.getCharacteristic(RX);
      const tx = await svc.getCharacteristic(TX);
      await tx.startNotifications();
      tx.addEventListener('characteristicvaluechanged', e => onChunk(dec.decode(e.target.value, { stream: true })));
    }
    prevDragDone = null; buf = '';
    $('bleBtn').textContent = 'BLE DISAMBUNG';
    toast('BLE berjaya disambung');
  } catch (e) { toast('Ralat BLE: ' + (e.message || e)); }
}

function onDisconnected() {
  $('bleBtn').textContent = 'SAMBUNG BLE ESP32-C3';
  toast('BLE terputus');
  submitSession();
}

async function sendCmd(cmd) {
  const data = new TextEncoder().encode(cmd + '\n');
  if (isNative && devId) await BleClient.write(devId, SERVICE, RX, new DataView(data.buffer));
  else if (webChar) await webChar.writeValue(data);
}

$('bleBtn').onclick = connectBLE;
$('resetBtn').onclick = async () => { submitSession(); try { await sendCmd('RESET_DATA'); } catch (e) { toast('Gagal hantar arahan: ' + e.message); } };

/* ---------- Data dari ESP32 ---------- */
let sessionMax = 0, sessionSubmitted = false, prevDragDone = null;
let lastSats = 0, lastLock = false;
let curDragDone = false, curDragTime = 0, curDragTrap = 0;

(function buildPhaseTable() {
  let h = '';
  for (let i = 1; i <= 5; i++) h += `<tr><td>Phase ${i}</td><td id="p${i}_s">0.0</td><td id="p${i}_d">0.0m</td></tr>`;
  $('phaseTable').innerHTML = h;
})();

function handleLine(raw) {
  const parts = raw.split('|');
  if (parts.length < 7) return;
  const main = parts[0].split(',');
  if (main.length < 11) return;

  $('liveSpeed').innerText = main[0];
  sessionMax = parseFloat(main[1]) || 0;
  if (sessionMax < 1) sessionSubmitted = false;
  lastSats = parseInt(main[4]) || 0;
  lastLock = main[5] == '1';
  $('maxSpeed').innerText = sessionMax.toFixed(1) + ' km/h';
  $('satLock').innerText = lastSats + ' / ' + (lastLock ? 'YES' : 'NO');

  const isDragRun = main[6] == '1', isDragDone = main[7] == '1';
  const dragTime = parseFloat(main[8]) || 0, dragTrap = parseFloat(main[9]) || 0, dragDist = parseFloat(main[10]) || 0;
  curDragDone = isDragDone; curDragTime = dragTime; curDragTrap = dragTrap;

  $('dragDist').innerText = dragDist.toFixed(1) + 'm';
  $('dragTrap').innerText = dragTrap.toFixed(1) + ' km/h';
  if (isDragDone) { $('dragStatus').innerText = 'SELESAI (FINISH)!'; $('dragTime').innerText = dragTime.toFixed(2) + ' s'; }
  else if (isDragRun) { $('dragStatus').innerText = 'SEDANG BERLARI (DRAG 40M)...'; $('dragTime').innerText = 'Berlari...'; }
  else { $('dragStatus').innerText = 'Bersedia di Start Line...'; $('dragTime').innerText = '0.00 s'; }

  // auto-hantar drag: hanya pada peralihan "belum siap" -> "siap"
  if (prevDragDone === false && isDragDone && dragTime > 0) submitDrag(dragTime, dragTrap);
  prevDragDone = isDragDone;

  const phaseNum = main[2], isRunning = main[3] == '1';
  $('phaseStatus').innerText = isRunning ? `Phase ${phaseNum} Sedang Berjalan...` : `Menunggu Phase ${phaseNum}...`;
  for (let i = 1; i <= 5; i++) {
    const p = (parts[i] || '0,0').split(',');
    $(`p${i}_s`).innerText = (parseFloat(p[0]) || 0).toFixed(1);
    $(`p${i}_d`).innerText = (parseFloat(p[1]) || 0).toFixed(1) + 'm';
  }
  if (parts[6]) $('rawStream').innerText = parts[6];
}

/* ---------- Hantar ke ranking global ---------- */
function gpsOk() { return lastLock && lastSats >= MIN_SATS; }

async function submit(col, data) {
  if (!user) { toast('Login Google untuk hantar rekod ke ranking global'); return false; }
  if (!gpsOk()) { toast(`GPS kurang kuat (perlu lock & ${MIN_SATS}+ satelit). Rekod tidak dihantar.`); return false; }
  try {
    await addDoc(collection(db, col), {
      uid: user.uid, name: (user.displayName || 'Pelumba').slice(0, 40),
      ...data, sats: lastSats, dev: devId || 'unknown', ts: serverTimestamp()
    });
    toast('Rekod dihantar ke ranking global');
    loadGlobal(true);
    return true;
  } catch (e) { toast('Gagal hantar: ' + (e.message || e)); return false; }
}

function submitSession() {
  if (sessionSubmitted || sessionMax <= 0) return;
  sessionSubmitted = true;
  submit('speedRecords', { speed: Math.round(sessionMax * 10) / 10 });
}
function submitDrag(et, trap) {
  submit('dragRecords', { et: Math.round(et * 100) / 100, trap: Math.round(trap * 10) / 10 });
}

/* ---------- Ranking global (paparan) ---------- */
const G = {
  speed: { col: 'speedRecords', field: 'speed', dir: 'desc', last: null, done: false, rows: [] },
  drag:  { col: 'dragRecords',  field: 'et',    dir: 'asc',  last: null, done: false, rows: [] }
};
let gKind = 'speed';
const PAGE = 50;

async function loadGlobal(reset) {
  if (!user) {
    $('globalHead').innerHTML = '';
    $('globalBody').innerHTML = '<tr><td>Login Google untuk lihat ranking global</td></tr>';
    $('moreBtn').style.display = 'none';
    return;
  }
  const g = G[gKind];
  if (reset) { g.last = null; g.done = false; g.rows = []; }
  if (g.done) return;
  try {
    const qs = [orderBy(g.field, g.dir), limit(PAGE)];
    if (g.last) qs.push(startAfter(g.last));
    const snap = await getDocs(query(collection(db, g.col), ...qs));
    snap.forEach(d => g.rows.push(d.data()));
    if (snap.docs.length) g.last = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE) g.done = true;
    renderGlobal();
  } catch (e) { toast('Gagal muat ranking: ' + (e.message || e)); }
}

function renderGlobal() {
  const g = G[gKind];
  $('globalHead').innerHTML = gKind === 'speed'
    ? '<tr><th>#</th><th>Nama</th><th>Max Speed</th></tr>'
    : '<tr><th>#</th><th>Nama</th><th>ET</th><th>Trap</th></tr>';
  let h = '';
  g.rows.forEach((r, i) => {
    const cls = [i < 3 ? 'r' + (i + 1) : '', user && r.uid === user.uid ? 'me' : ''].join(' ').trim();
    const medal = ['🥇', '🥈', '🥉'][i] || (i + 1);
    h += `<tr class="${cls}"><td>${medal}</td><td class="nm">${esc(r.name)}${user && r.uid !== user.uid ? ` <button class="dmbtn" data-uid="${esc(r.uid)}" data-name="${esc(r.name)}">✉</button>` : ''}</td>` +
      (gKind === 'speed'
        ? `<td>${Number(r.speed).toFixed(1)} km/h</td>`
        : `<td>${Number(r.et).toFixed(2)} s</td><td>${Number(r.trap).toFixed(1)} km/h</td>`) + '</tr>';
  });
  $('globalBody').innerHTML = h || '<tr><td>Belum ada rekod</td></tr>';
  $('moreBtn').style.display = g.done ? 'none' : 'block';
}

$('gk-speed').onclick = () => { gKind = 'speed'; $('gk-speed').classList.add('on'); $('gk-drag').classList.remove('on'); loadGlobal(true); };
$('gk-drag').onclick  = () => { gKind = 'drag';  $('gk-drag').classList.add('on'); $('gk-speed').classList.remove('on'); loadGlobal(true); };
$('moreBtn').onclick = () => loadGlobal(false);
$('globalBody').addEventListener('click', e => { const b = e.target.closest('.dmbtn'); if (b) social.openChat(b.dataset.uid, b.dataset.name); });

/* ---------- Ranking peribadi (localStorage) ---------- */
function loadRanking() {
  const d = JSON.parse(localStorage.getItem('speedRanking') || '[]');
  $('rankingTable').innerHTML = d.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td>${it.speed.toFixed(1)} km/h</td></tr>`).join('');
}
$('saveSpeedBtn').onclick = () => {
  const name = $('driverName').value.trim();
  if (!name) return toast('Sila masukkan nama!');
  if (sessionMax <= 0) return toast('Tiada rekod Max Speed untuk disimpan!');
  let d = JSON.parse(localStorage.getItem('speedRanking') || '[]');
  d.push({ name, speed: sessionMax }); d.sort((a, b) => b.speed - a.speed); d = d.slice(0, 10);
  localStorage.setItem('speedRanking', JSON.stringify(d)); loadRanking();
};
$('resetSpeedRank').onclick = () => { if (confirm('Padam semua data Top 10 Ranking?')) { localStorage.removeItem('speedRanking'); loadRanking(); } };

function loadDragRanking() {
  const d = JSON.parse(localStorage.getItem('dragRanking') || '[]');
  $('dragRankingTable').innerHTML = d.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.name)}</td><td>${it.time.toFixed(2)} s</td><td>${it.trap.toFixed(1)} km/h</td></tr>`).join('');
}
$('saveDragBtn').onclick = () => {
  const name = $('dragDriverName').value.trim();
  if (!name) return toast('Sila masukkan nama!');
  if (!curDragDone || !(curDragTime > 0)) return toast('Tiada rekod Drag 40M yang siap untuk disimpan!');
  let d = JSON.parse(localStorage.getItem('dragRanking') || '[]');
  d.push({ name, time: curDragTime, trap: curDragTrap }); d.sort((a, b) => a.time - b.time); d = d.slice(0, 10);
  localStorage.setItem('dragRanking', JSON.stringify(d)); loadDragRanking();
};
$('resetDragRank').onclick = () => { if (confirm('Padam semua data Top 10 Drag Ranking?')) { localStorage.removeItem('dragRanking'); loadDragRanking(); } };

loadRanking(); loadDragRanking(); loadGlobal(true);
