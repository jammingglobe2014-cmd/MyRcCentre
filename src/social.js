import { collection, doc, addDoc, setDoc, deleteDoc, getDoc, getDocs, getCountFromServer, query, orderBy, limit, startAfter, where, onSnapshot, serverTimestamp } from "firebase/firestore";
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from "firebase/storage";

const MAX_VIDEO_SEC = 30, MAX_MB = 50, PAGE = 10;
const URL_OK = /^https:\/\/firebasestorage\.googleapis\.com\//;

export function initSocial({ db, storage, toast, esc }) {
  const $ = id => document.getElementById(id);
  let user = null, picked = null, feedLast = null, feedDone = false, unsubChat = null, curChat = null;

  const fmt = ts => { try { return ts ? ts.toDate().toLocaleString('ms-MY', { dateStyle: 'short', timeStyle: 'short' }) : 'sekarang'; } catch { return ''; } };
  const myName = () => (user.displayName || 'Pelumba').slice(0, 40);

  /* ---------- Pilih & sediakan media ---------- */
  function resizeImage(file, max) {
    return new Promise((res, rej) => {
      const img = new Image(), u = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        c.toBlob(b => b ? res(b) : rej(new Error('Gagal proses gambar')), 'image/jpeg', 0.82);
      };
      img.onerror = () => rej(new Error('Gambar tak boleh dibaca'));
      img.src = u;
    });
  }

  async function prepare(f) {
    if (f.type.startsWith('image/')) {
      const blob = await resizeImage(f, 1280);
      return { blob, type: 'image', ext: 'jpg', ct: 'image/jpeg', url: URL.createObjectURL(blob) };
    }
    if (f.type.startsWith('video/')) {
      if (f.size > MAX_MB * 1024 * 1024) throw new Error(`Video terlalu besar (maks ${MAX_MB}MB). Rakam pada resolusi lebih rendah (720p).`);
      const url = URL.createObjectURL(f);
      const dur = await new Promise((res, rej) => {
        const v = document.createElement('video'); v.preload = 'metadata';
        v.onloadedmetadata = () => res(v.duration);
        v.onerror = () => rej(new Error('Video tak boleh dibaca'));
        v.src = url;
      });
      if (dur > MAX_VIDEO_SEC + 0.5) { URL.revokeObjectURL(url); throw new Error(`Video ${Math.round(dur)} saat. Maksimum ${MAX_VIDEO_SEC} saat.`); }
      const ext = ((f.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)) || 'mp4';
      return { blob: f, type: 'video', ext, ct: f.type || 'video/mp4', duration: isFinite(dur) ? Math.round(dur * 10) / 10 : undefined, url };
    }
    throw new Error('Hanya gambar atau video dibenarkan');
  }

  function clearPick() { picked = null; $('postPreview').innerHTML = ''; }
  function showPreview() {
    $('postPreview').innerHTML = (picked.type === 'image'
      ? `<img src="${picked.url}" style="width:100%;max-height:260px;object-fit:contain;border-radius:6px;">`
      : `<video src="${picked.url}" controls playsinline style="width:100%;max-height:260px;border-radius:6px;"></video>`)
      + `<button class="btn btn-grey" id="clearPick" style="margin-top:6px;">BUANG LAMPIRAN</button>`;
    $('clearPick').onclick = clearPick;
  }

  $('pickBtn').onclick = () => $('postFile').click();
  $('postFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { picked = await prepare(f); showPreview(); } catch (err) { toast(err.message); clearPick(); }
  };

  /* ---------- Hantar post ---------- */
  $('postBtn').onclick = async () => {
    if (!user) return toast('Login Google dahulu');
    const text = $('postText').value.trim();
    if (!text && !picked) return toast('Tulis sesuatu atau pilih gambar/video');
    $('postBtn').disabled = true;
    try {
      const data = { uid: user.uid, name: myName(), text: text.slice(0, 500) };
      if (picked) {
        const path = `posts/${user.uid}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${picked.ext}`;
        const r = ref(storage, path);
        const task = uploadBytesResumable(r, picked.blob, { contentType: picked.ct });
        await new Promise((res, rej) => task.on('state_changed',
          s => { $('postProg').textContent = 'Memuat naik ' + Math.round(100 * s.bytesTransferred / s.totalBytes) + '%'; }, rej, res));
        data.mediaUrl = await getDownloadURL(r); data.mediaPath = path; data.mediaType = picked.type;
        if (picked.duration) data.duration = picked.duration;
      }
      data.ts = serverTimestamp();
      await addDoc(collection(db, 'posts'), data);
      $('postText').value = ''; clearPick();
      toast('Post dihantar');
      loadFeed(true);
    } catch (e) { toast('Gagal hantar: ' + (e.message || e)); }
    finally { $('postBtn').disabled = false; $('postProg').textContent = ''; }
  };

  /* ---------- Feed ---------- */
  function setLiked(el, on) {
    const b = el.querySelector('[data-act=like]');
    b.dataset.on = on ? '1' : ''; b.firstChild.textContent = on ? '♥ ' : '♡ ';
    b.classList.toggle('liked', on);
  }
  async function fillCounts(el, id) {
    try {
      const [lc, cc, mine] = await Promise.all([
        getCountFromServer(collection(db, 'posts', id, 'likes')),
        getCountFromServer(collection(db, 'posts', id, 'comments')),
        getDoc(doc(db, 'posts', id, 'likes', user.uid))]);
      el.querySelector('.lc').textContent = lc.data().count;
      el.querySelector('.cc').textContent = cc.data().count;
      setLiked(el, mine.exists());
    } catch { /* abaikan */ }
  }

  function postEl(id, p) {
    const mine = p.uid === user.uid;
    const div = document.createElement('div');
    div.className = 'card post'; div.dataset.id = id; div.dataset.uid = p.uid; div.dataset.name = p.name || ''; div.dataset.path = p.mediaPath || '';
    const media = p.mediaUrl && URL_OK.test(p.mediaUrl)
      ? (p.mediaType === 'video'
        ? `<video src="${esc(p.mediaUrl)}" controls playsinline preload="metadata"></video>`
        : `<img src="${esc(p.mediaUrl)}" loading="lazy" alt="">`) : '';
    div.innerHTML =
      `<div class="ph"><b>${esc(p.name)}</b><span class="pt">${fmt(p.ts)}</span></div>` +
      (p.text ? `<div class="ptxt">${esc(p.text)}</div>` : '') + media +
      `<div class="pa"><button data-act="like">♡ <span class="lc">0</span></button>` +
      `<button data-act="cm">💬 <span class="cc">0</span></button>` +
      (mine ? '<button data-act="delpost">🗑 Padam</button>' : '<button data-act="dm">✉ Mesej</button>') +
      `</div><div class="cbox" style="display:none"></div>`;
    fillCounts(div, id);
    return div;
  }

  async function loadFeed(reset) {
    const list = $('feedList');
    if (!user) { list.innerHTML = '<div class="card">Login Google untuk lihat feed</div>'; $('feedMore').style.display = 'none'; return; }
    if (reset) { feedLast = null; feedDone = false; list.innerHTML = ''; }
    if (feedDone) return;
    try {
      const qs = [orderBy('ts', 'desc'), limit(PAGE)];
      if (feedLast) qs.push(startAfter(feedLast));
      const snap = await getDocs(query(collection(db, 'posts'), ...qs));
      snap.forEach(d => list.appendChild(postEl(d.id, d.data())));
      if (snap.docs.length) feedLast = snap.docs[snap.docs.length - 1];
      if (snap.size < PAGE) feedDone = true;
      $('feedMore').style.display = feedDone ? 'none' : 'block';
      if (!list.children.length) list.innerHTML = '<div class="card">Belum ada post. Jadi yang pertama!</div>';
    } catch (e) { toast('Gagal muat feed: ' + (e.message || e)); }
  }
  $('feedMore').onclick = () => loadFeed(false);

  /* ---------- Komen ---------- */
  function commentEl(id, c) {
    const el = document.createElement('div');
    el.className = 'cmt'; el.dataset.id = id;
    el.innerHTML = `<b>${esc(c.name)}</b> ${esc(c.text)} <span class="pt">${fmt(c.ts)}</span>` +
      (c.uid === user.uid ? ' <button data-act="cdel">✕</button>' : '');
    return el;
  }
  async function openComments(post, id) {
    const box = post.querySelector('.cbox');
    if (box.style.display === 'block') { box.style.display = 'none'; return; }
    box.style.display = 'block';
    if (box.dataset.ready) return;
    box.innerHTML = '<div class="cl"></div><div class="crow"><input type="text" class="ci" maxlength="300" placeholder="Tulis komen..."><button class="btn btn-green" data-act="csend" style="width:auto;">HANTAR</button></div>';
    try {
      const snap = await getDocs(query(collection(db, 'posts', id, 'comments'), orderBy('ts', 'asc'), limit(100)));
      const cl = box.querySelector('.cl');
      snap.forEach(d => cl.appendChild(commentEl(d.id, d.data())));
      box.dataset.ready = '1';
    } catch (e) { toast('Gagal muat komen: ' + (e.message || e)); }
  }

  $('feedList').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const post = b.closest('.post'); const id = post.dataset.id; const act = b.dataset.act;
    try {
      if (act === 'like') {
        const lr = doc(db, 'posts', id, 'likes', user.uid), on = b.dataset.on === '1', lc = post.querySelector('.lc');
        if (on) { await deleteDoc(lr); lc.textContent = Math.max(0, +lc.textContent - 1); }
        else { await setDoc(lr, { uid: user.uid, ts: serverTimestamp() }); lc.textContent = +lc.textContent + 1; }
        setLiked(post, !on);
      } else if (act === 'cm') {
        openComments(post, id);
      } else if (act === 'csend') {
        const inp = post.querySelector('.ci'), t = inp.value.trim();
        if (!t) return;
        inp.value = '';
        const data = { uid: user.uid, name: myName(), text: t.slice(0, 300), ts: serverTimestamp() };
        const r = await addDoc(collection(db, 'posts', id, 'comments'), data);
        post.querySelector('.cl').appendChild(commentEl(r.id, { ...data, ts: null }));
        post.querySelector('.cc').textContent = +post.querySelector('.cc').textContent + 1;
      } else if (act === 'cdel') {
        const cm = b.closest('.cmt');
        await deleteDoc(doc(db, 'posts', id, 'comments', cm.dataset.id));
        cm.remove();
        post.querySelector('.cc').textContent = Math.max(0, +post.querySelector('.cc').textContent - 1);
      } else if (act === 'delpost') {
        if (!confirm('Padam post ini?')) return;
        await deleteDoc(doc(db, 'posts', id));
        if (post.dataset.path) { try { await deleteObject(ref(storage, post.dataset.path)); } catch { /* abaikan */ } }
        post.remove();
      } else if (act === 'dm') {
        openChat(post.dataset.uid, post.dataset.name || 'Pelumba');
      }
    } catch (err) { toast('Ralat: ' + (err.message || err)); }
  });

  /* ---------- Mesej peribadi ---------- */
  async function loadInbox() {
    const box = $('inboxList');
    if (!user) { box.textContent = 'Login Google dahulu'; return; }
    try {
      const snap = await getDocs(query(collection(db, 'chats'), where('members', 'array-contains', user.uid)));
      const rows = [];
      snap.forEach(d => { const c = d.data(); if (c.last) rows.push({ id: d.id, ...c }); });
      rows.sort((a, b) => (b.lastTs?.toMillis?.() || 0) - (a.lastTs?.toMillis?.() || 0));
      box.innerHTML = rows.map(r => {
        const other = r.members.find(m => m !== user.uid);
        const nm = (r.names && r.names[other]) || 'Pelumba';
        return `<div class="inb" data-uid="${esc(other)}" data-name="${esc(nm)}"><b>${esc(nm)}</b><div class="pt">${esc(r.last)}</div></div>`;
      }).join('') || 'Belum ada mesej. Tekan ✉ pada post atau ranking untuk mula berbual.';
    } catch (e) { toast('Gagal muat mesej: ' + (e.message || e)); }
  }
  $('inboxList').addEventListener('click', e => {
    const r = e.target.closest('.inb'); if (r) openChat(r.dataset.uid, r.dataset.name);
  });

  async function openChat(otherUid, otherName) {
    if (!user) return toast('Login Google dahulu');
    if (otherUid === user.uid) return;
    const members = [user.uid, otherUid].sort(), id = members.join('_');
    curChat = { id, members, other: otherUid, otherName };
    $('chatTitle').textContent = otherName; $('chatMsgs').innerHTML = ''; $('chatOverlay').style.display = 'flex';
    try {
      await setDoc(doc(db, 'chats', id), { members, names: { [user.uid]: myName(), [otherUid]: otherName } }, { merge: true });
      if (unsubChat) unsubChat();
      unsubChat = onSnapshot(query(collection(db, 'chats', id, 'messages'), orderBy('ts', 'asc'), limit(200)), snap => {
        const box = $('chatMsgs');
        box.innerHTML = snap.docs.map(d => {
          const m = d.data({ serverTimestamps: 'estimate' });
          return `<div class="bub ${m.from === user.uid ? 'me' : ''}">${esc(m.text)}<span class="pt">${fmt(m.ts)}</span></div>`;
        }).join('');
        box.scrollTop = box.scrollHeight;
      }, err => toast('Mesej gagal: ' + err.message));
    } catch (e) { toast('Gagal buka mesej: ' + (e.message || e)); }
  }

  async function sendMsg() {
    const inp = $('chatInput'), t = inp.value.trim();
    if (!t || !curChat) return;
    inp.value = '';
    try {
      await addDoc(collection(db, 'chats', curChat.id, 'messages'), { from: user.uid, text: t.slice(0, 1000), ts: serverTimestamp() });
      await setDoc(doc(db, 'chats', curChat.id), {
        members: curChat.members, names: { [user.uid]: myName(), [curChat.other]: curChat.otherName },
        last: t.slice(0, 80), lastTs: serverTimestamp()
      }, { merge: true });
    } catch (e) { toast('Gagal hantar mesej: ' + (e.message || e)); }
  }
  $('chatSend').onclick = sendMsg;
  $('chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendMsg(); });
  $('chatBack').onclick = () => {
    if (unsubChat) { unsubChat(); unsubChat = null; }
    curChat = null; $('chatOverlay').style.display = 'none'; loadInbox();
  };

  /* ---------- Sub-tab Feed / Mesej ---------- */
  function subTab(which) {
    $('sv-feed').classList.toggle('on', which === 'feed'); $('sv-inbox').classList.toggle('on', which === 'inbox');
    $('socialFeed').style.display = which === 'feed' ? 'block' : 'none';
    $('socialInbox').style.display = which === 'inbox' ? 'block' : 'none';
    if (which === 'inbox') loadInbox();
  }
  $('sv-feed').onclick = () => subTab('feed');
  $('sv-inbox').onclick = () => subTab('inbox');

  return {
    openChat,
    setUser(u) {
      user = u;
      if (!u && unsubChat) { unsubChat(); unsubChat = null; $('chatOverlay').style.display = 'none'; }
      loadFeed(true);
      if (u) loadInbox(); else $('inboxList').textContent = 'Login Google dahulu';
    }
  };
}
