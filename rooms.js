/* rooms.js — 기록방 이름 목록 (plan · mplan · year 공용)
   - 이 기기에서 연 이름은 바로 목록에 쌓임 (localStorage)
   - '목록 이름'을 한 번 넣어 두면 그 이름으로 서버에도 목록을 저장해서
     회사 노트북·폰·개인 노트북 어디서든 같은 목록이 보임 (기기마다 처음 한 번만 입력)
   사용: <div id="recent-rooms" data-site="year" data-form="room-form" data-input="room-name"></div>
         기록방을 연 뒤 MyRooms.remember(이름) 호출 */
(() => {
  const KEY = 'myplan-recent-rooms';          // 이 기기 목록
  const GONE = 'myplan-recent-removed';       // 목록에서 뺀 이름 (다른 기기에 다시 생기지 않게)
  const SYNC = 'myplan-roomlist-name';        // 목록 이름 (동기화)
  const MODE = 'myplan-roomlist-mode';
  const ORDER = 'myplan-recent-order';         // 내가 끌어서 정한 순서 {names:[...], at:시각}
  const MAX = 30;
  const box = document.getElementById('recent-rooms');
  const site = box?.dataset.site || (location.pathname.split('/').filter(Boolean)[0] || '').toLowerCase();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SITE_LABEL = { plan: 'plan', mplan: 'plan', year: 'year' };
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const del = (k) => { try { localStorage.removeItem(k); } catch {} };

  /* ---------- 이 기기 목록 ---------- */
  function clean(list) {
    return (Array.isArray(list) ? list : []).filter((r) => r && typeof r.name === 'string' && r.name.trim())
      .map((r) => ({ name: r.name.slice(0, 80), last: Number(r.last) || 0, sites: Array.isArray(r.sites) ? r.sites.filter((s) => typeof s === 'string').slice(0, 5) : [] }));
  }
  function load() {
    let list = [];
    try { list = clean(JSON.parse(get(KEY) || '[]')); } catch {}
    if (!list.length) {
      for (const [k, s] of [['myplan-room-name', 'plan'], ['myyear-room-name', 'year']]) {
        const n = get(k); if (!n) continue;
        const hit = list.find((r) => r.name === n);
        if (hit) { if (!hit.sites.includes(s)) hit.sites.push(s); } else list.push({ name: n, last: 0, sites: [s] });
      }
    }
    return list;
  }
  // 순서 + 폴더: {names:[이름 순서], at, folders:[{id,name}], map:{이름: 폴더id}}
  function cleanOrder(o) {
    if (!o || !Array.isArray(o.names)) return null;
    const folders = (Array.isArray(o.folders) ? o.folders : []).filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string').slice(0, 30).map((f) => ({ id: f.id, name: f.name.slice(0, 40) }));
    const ids = new Set(folders.map((f) => f.id)), map = {};
    if (o.map && typeof o.map === 'object') for (const [n, id] of Object.entries(o.map)) if (ids.has(id)) map[n] = id;
    return { names: o.names.filter((n) => typeof n === 'string'), at: Number(o.at) || 0, folders, map };
  }
  function loadOrder() { try { return cleanOrder(JSON.parse(get(ORDER) || 'null')); } catch { return null; } }
  const layout = () => loadOrder() || { names: [], at: 0, folders: [], map: {} };
  function saveLayout(l) { l.at = Date.now(); set(ORDER, JSON.stringify(l)); }
  const FOLD = 'myplan-recent-folded';   // 접은 폴더 (이 기기만)
  const folded = () => { try { return new Set(JSON.parse(get(FOLD) || '[]')); } catch { return new Set(); } };
  // 정한 순서가 있으면 그 순서대로, 순서에 없는(새로 연) 이름은 맨 위에 최근 순으로
  function ordered(list) {
    const o = loadOrder();
    const byLast = (a, b) => (b.last || 0) - (a.last || 0);
    if (!o || !o.names.length) return list.slice().sort(byLast);
    const idx = new Map(o.names.map((n, i) => [n, i]));
    const fresh = list.filter((r) => !idx.has(r.name)).sort(byLast);
    const known = list.filter((r) => idx.has(r.name)).sort((a, b) => idx.get(a.name) - idx.get(b.name));
    return [...fresh, ...known];
  }
  function setOrder(names, map) { const l = layout(); l.names = names.slice(0, 60); if (map) l.map = map; saveLayout(l); }
  function loadGone() { try { const g = JSON.parse(get(GONE) || '{}'); return g && typeof g === 'object' ? g : {}; } catch { return {}; } }
  function save(list, gone) {
    list.sort((a, b) => (b.last || 0) - (a.last || 0));
    set(KEY, JSON.stringify(list.slice(0, MAX)));
    if (gone) set(GONE, JSON.stringify(gone));
  }
  function remember(name) {
    name = String(name || '').normalize('NFC').trim();
    if (!name) return;
    const list = load(), gone = loadGone();
    const s = SITE_LABEL[site] || site || 'plan';
    const i = list.findIndex((r) => r.name === name);
    const item = i >= 0 ? list.splice(i, 1)[0] : { name, sites: [] };
    item.last = Date.now();
    if (!item.sites.includes(s)) item.sites.push(s);
    list.unshift(item);
    delete gone[name];
    save(list, gone);
    render();
    sync();
  }
  function forget(name) {
    const gone = loadGone(); gone[name] = Date.now();
    save(load().filter((r) => r.name !== name), gone);
    render();
    sync();
  }
  // 기록방을 완전 삭제했을 때: 목록에서 바로 빼고, 동기화 중이면 다른 기기 목록에서도 빠지게 표시
  // (같은 이름을 plan·year 둘 다에서 썼어도 목록에서는 뺌 — 남은 쪽 기록은 이름을 다시 입력하면 열 수 있음)
  function dropSite(name) {
    name = String(name || '').normalize('NFC').trim();
    if (name) forget(name);
  }

  /* ---------- 서버 동기화 ---------- */
  const cfg = () => window.MYPLAN_CONFIG || {};
  async function rpc(fn, args) {
    const c = cfg(); if (!c.url || !c.key) throw Error('설정 없음');
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(c.url.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: ctl.signal });
      const text = await r.text(); let d = null;
      try { d = text ? JSON.parse(text) : null; } catch { throw Error('서버 응답 오류'); }
      if (!r.ok) throw Error((d?.code || r.status) + ': ' + (d?.message || text));
      return d;
    } catch (e) {
      if (e.name === 'AbortError') throw Error('서버 응답이 늦어요');
      if (/Failed to fetch|Load failed/.test(e.message)) throw Error('인터넷 연결을 확인하세요');
      throw e;
    } finally { clearTimeout(to); }
  }
  async function hashOf(name) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('myplan-roomlist-v1:' + name));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // 기록방과 같은 저장 함수를 쓰되 다른 칸(목록 이름으로 만든 열쇠)에 저장. 서버가 새 칸 이름을 받지 않으면 기존 칸 이름으로 저장
  function pack(doc) {
    const json = JSON.stringify({ kind: 'myroomlist', ...doc, order: loadOrder() });
    const base = { 'myplan-data-v2': null, 'myplan-meals-v1': null, 'myplan-habits-v1': null };
    return get(MODE) === 'alt' ? { ...base, 'myplan-data-v2': json } : { ...base, 'myplan-roomlist-v1': json };
  }
  function unpack(payload) {
    if (!payload) return null;
    for (const k of ['myplan-roomlist-v1', 'myplan-data-v2']) {
      if (typeof payload[k] !== 'string') continue;
      try { const d = JSON.parse(payload[k]); if (d?.kind === 'myroomlist') return { rooms: clean(d.rooms), gone: d.gone && typeof d.gone === 'object' ? d.gone : {}, order: cleanOrder(d.order) }; } catch {}
    }
    return null;
  }
  function merge(a, b) {
    const gone = { ...(a.gone || {}) };
    for (const [n, t] of Object.entries(b.gone || {})) gone[n] = Math.max(gone[n] || 0, t);
    const map = new Map();
    for (const r of [...a.rooms, ...b.rooms]) {
      const m = map.get(r.name);
      if (!m) map.set(r.name, { ...r, sites: [...r.sites] });
      else { m.last = Math.max(m.last, r.last); for (const s of r.sites) if (!m.sites.includes(s)) m.sites.push(s); }
    }
    // 뺀 뒤에 다시 연 이름만 살림
    const rooms = [...map.values()].filter((r) => !(gone[r.name] && gone[r.name] >= (r.last || 0)));
    for (const r of rooms) if (gone[r.name]) delete gone[r.name];
    rooms.sort((x, y) => (y.last || 0) - (x.last || 0));
    return { rooms: rooms.slice(0, MAX), gone };
  }
  let syncing = null, again = false, syncMsg = '';
  async function sync() {
    const name = get(SYNC);
    if (!name) return;
    if (syncing) { again = true; return syncing; }
    syncing = (async () => {
      try {
        const key = await hashOf(name);
        for (let tries = 0; tries < 3; tries++) {
          const row = await rpc('read_shared_planner', { p_key: key });
          const remote = (row && unpack(row.payload)) || { rooms: [], gone: {} };
          const merged = merge({ rooms: load(), gone: loadGone() }, remote);
          save(merged.rooms, merged.gone);
          // 순서: 더 나중에 바꾼 쪽을 따름
          const lo = loadOrder(), ro = remote.order || null;
          if (ro && (!lo || ro.at > lo.at)) set(ORDER, JSON.stringify(ro));
          const curO = loadOrder();
          const same = JSON.stringify(merged) === JSON.stringify(merge(remote, { rooms: [], gone: {} })) && (curO?.at || 0) === (ro?.at || 0);
          if ((same && row) || (!row && !merged.rooms.length && !Object.keys(merged.gone).length)) break;
          const expected = row ? row.revision : 0;
          try { await rpc('save_shared_planner', { p_key: key, p_payload: pack(merged), p_expected: expected }); break; }
          catch (e) {
            if (e.message.includes('CONFLICT')) continue;           // 다른 기기가 먼저 저장 → 다시 합치기
            if (get(MODE) !== 'alt') { set(MODE, 'alt'); continue; } // 새 칸 이름을 서버가 안 받으면 예전 칸으로
            throw e;
          }
        }
        syncMsg = '';
      } catch (e) { syncMsg = '목록 동기화 실패: ' + e.message; }
      finally { syncing = null; render(); if (again) { again = false; sync(); } }
    })();
    return syncing;
  }

  /* ---------- 화면 ---------- */
  function when(t) {
    if (!t) return '';
    const d = new Date(t), now = new Date();
    if (d.toDateString() === now.toDateString()) return '오늘';
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return '어제';
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  }
  let showSetup = false;
  function render() {
    if (!box) return;
    const list = ordered(load());
    const syncName = get(SYNC);
    box.hidden = false;
    const head = `<div class="recent-head"><span>${syncName ? '내 기록방 목록' : '최근 연 기록방'}</span>
      <small>${syncName ? `☁ 모든 기기에서 같은 목록${syncing ? ' · 맞추는 중…' : ''}` : '지금은 이 기기에서 연 이름만 보여요'}${list.length > 1 ? ' · 끌어서 순서 바꾸기·폴더에 넣기' : ''}</small>${loadOrder()?.names.length && list.length > 1 ? '<button type="button" class="recent-link" data-act="resetorder">최근 순으로</button>' : ''}<button type="button" class="recent-link rf-new" data-act="fnew">＋ 폴더</button></div>`;
    const lay = layout(), fids = new Set(lay.folders.map((f) => f.id)), shut = folded();
    const fOf = (n) => (fids.has(lay.map[n]) ? lay.map[n] : '');
    const li = (r) => { const i = list.indexOf(r); return `
        <li data-name="${esc(r.name)}"><span class="recent-grip" aria-hidden="true" title="끌어서 순서 바꾸기·폴더로 옮기기">⋮⋮</span><button type="button" class="recent-open" data-i="${i}" aria-label="${esc(r.name)} 기록방 열기">
              <b>${esc(r.name)}</b>
              <small>${r.sites.map((s) => `<span class="recent-tag">${esc(s)}</span>`).join('')}${when(r.last) ? `<span>${when(r.last)}</span>` : ''}</small>
            </button>
            <button type="button" class="recent-del" data-i="${i}" aria-label="${esc(r.name)} 목록에서 빼기" title="목록에서 빼기 (기록은 그대로)">×</button></li>`; };
    const loose = list.filter((r) => !fOf(r.name));
    const folderHtml = lay.folders.map((f) => {
      const rs = list.filter((r) => fOf(r.name) === f.id), closed = shut.has(f.id);
      return `<div class="recent-folder${closed ? ' closed' : ''}" data-fid="${esc(f.id)}">
        <div class="rf-head" data-fdrop="${esc(f.id)}">
          <button type="button" class="rf-toggle" data-act="fold" data-fid="${esc(f.id)}" aria-expanded="${!closed}"><span class="rf-arrow" aria-hidden="true">${closed ? '▸' : '▾'}</span><span class="rf-icon" aria-hidden="true">📁</span><b>${esc(f.name)}</b><small>${rs.length}</small></button>
          <button type="button" class="rf-btn" data-act="frename" data-fid="${esc(f.id)}" aria-label="${esc(f.name)} 폴더 이름 바꾸기" title="이름 바꾸기">✎</button>
          <button type="button" class="rf-btn" data-act="fdel" data-fid="${esc(f.id)}" aria-label="${esc(f.name)} 폴더 지우기" title="폴더 지우기 (안의 기록방은 밖으로)">×</button>
        </div>
        ${closed ? '' : `<ul class="recent-list" data-folder="${esc(f.id)}">${rs.map(li).join('')}</ul>${rs.length ? '' : '<p class="rf-empty">기록방을 여기로 끌어다 놓으세요</p>'}`}
      </div>`;
    }).join('');
    const items = list.length || lay.folders.length
      ? `${folderHtml}<ul class="recent-list${loose.length ? '' : ' empty'}" data-folder="">${loose.map(li).join('')}</ul>${lay.folders.length && !loose.length && list.length ? '<p class="rf-empty root">폴더 밖으로 빼려면 여기로 끌어다 놓으세요</p>' : ''}`
      : `<p class="recent-none">${syncName ? '아직 목록이 비어 있어요. 기록방을 열면 여기에 모여요.' : '아직 연 기록방이 없어요.'}</p>`;
    const syncPart = syncName
      ? `<div class="recent-sync on"><span>목록 이름: <b>${esc(syncName)}</b></span>
          <button type="button" class="recent-link" data-act="resync">지금 맞추기</button><button type="button" class="recent-link" data-act="off">이 기기에서 끄기</button></div>`
      : showSetup
        ? `<form class="recent-sync setup" data-act="form">
            <p><b>모든 기기에서 같은 목록 보기</b><br>회사 노트북·폰·개인 노트북에 <b>똑같은 목록 이름</b>을 한 번씩 넣으면 어디서 연 기록방이든 여기 모여요. 아이디처럼 쓰는 이름이라 남이 짐작하기 어려운 이름이 좋아요.</p>
            <div class="recent-sync-row"><input type="text" name="n" required maxlength="80" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="목록 이름" aria-label="목록 이름"><button type="submit" class="btn primary">연결</button><button type="button" class="btn" data-act="cancel">취소</button></div>
          </form>`
        : `<button type="button" class="recent-sync-btn" data-act="setup">☁ 다른 기기에서도 이 목록 보기</button>`;
    box.innerHTML = head + items + syncPart + (syncMsg ? `<p class="recent-err" role="alert">${esc(syncMsg)}</p>` : '');
    box._list = list;
  }

  /* ---------- 끌어서 순서 바꾸기 (마우스: 칸 아무 데나 / 터치: ⋮⋮ 손잡이) ---------- */
  let drag = null, dragJustEnded = false;
  box?.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('.recent-list li'); if (!li || e.button > 0) return;
    if (e.target.closest('.recent-del')) return;
    const grip = e.target.closest('.recent-grip');
    if (e.pointerType !== 'mouse' && !grip) return;          // 터치는 손잡이로만 (화면 스크롤 방해 안 하게)
    drag = { li, x: e.clientX, y: e.clientY, id: e.pointerId, on: false };
    if (grip) { e.preventDefault(); start(); }
  });
  function start() {
    drag.on = true; drag.li.classList.add('dragging'); box.classList.add('sorting');
    try { drag.li.setPointerCapture(drag.id); } catch {}
  }
  const clearHot = () => box.querySelectorAll('.rf-head.hot').forEach((h) => h.classList.remove('hot'));
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return; start(); }
    e.preventDefault();
    // 화면 끝으로 끌면 자동으로 스크롤
    if (e.clientY < 60) window.scrollBy(0, -14); else if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 14);
    clearHot(); drag.toFolder = null;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    // 폴더 제목 위: 그 폴더로 (접혀 있으면 놓을 때 넣음)
    const head = under?.closest?.('.rf-head');
    if (head && box.contains(head)) {
      head.classList.add('hot');
      const sec = head.parentElement, ul = sec.querySelector('ul.recent-list');
      if (ul) { if (drag.li.parentElement !== ul) ul.insertBefore(drag.li, ul.firstChild); }
      else drag.toFolder = head.dataset.fdrop;
      return;
    }
    // 빈 폴더/폴더 밖 안내 칸 위
    const empty = under?.closest?.('.rf-empty');
    if (empty && box.contains(empty)) { const ul = empty.previousElementSibling?.matches('ul') ? empty.previousElementSibling : box.querySelector('ul[data-folder=""]'); if (ul) ul.appendChild(drag.li); return; }
    // 가장 가까운 칸 앞/뒤로 — 손가락/마우스가 있는 폴더(또는 폴더 밖) 안에서만
    const sec = under?.closest?.('.recent-folder');
    const scope = sec && box.contains(sec) ? sec.querySelector('ul.recent-list') : box.querySelector('ul.recent-list[data-folder=""]');
    if (!scope) return;
    let best = null, bd = Infinity;
    for (const o of scope.querySelectorAll('li')) {
      if (o === drag.li) continue;
      const r = o.getBoundingClientRect(), d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      if (d < bd) { bd = d; best = o; }
    }
    if (!best) { if (drag.li.parentElement !== scope) scope.appendChild(drag.li); return; }
    const ul = best.parentElement, r = best.getBoundingClientRect();
    const kids = [...ul.children].filter((o) => o !== drag.li);
    const multiCol = kids.length > 1 && Math.abs(kids[0].getBoundingClientRect().top - kids[1].getBoundingClientRect().top) < 5;
    const sameRow = multiCol && e.clientY >= r.top && e.clientY <= r.bottom;
    const after = sameRow ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
    const ref = after ? best.nextSibling : best;
    if (ref !== drag.li) ul.insertBefore(drag.li, ref);
  }, { passive: false });
  function end(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag; drag = null;
    if (!d.on) return;
    d.li.classList.remove('dragging'); box.classList.remove('sorting'); clearHot();
    dragJustEnded = true; setTimeout(() => { dragJustEnded = false; }, 50);
    const lay = layout(), map = { ...lay.map };
    // 화면에 보이는 순서 + 접힌 폴더 안(화면에 없는) 이름은 원래 순서대로 뒤에
    const shown = [...box.querySelectorAll('.recent-list li')];
    for (const li of shown) { const f = li.parentElement.dataset.folder; if (f) map[li.dataset.name] = f; else delete map[li.dataset.name]; }
    if (d.toFolder) map[d.li.dataset.name] = d.toFolder;
    const names = shown.map((li) => li.dataset.name);
    for (const r of box._list || []) if (!names.includes(r.name)) names.push(r.name);
    setOrder(names, map); render(); sync();
  }
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  // 끌기용 모양 (plan·year 공용이라 여기서 넣음)
  if (box && !document.getElementById('recent-drag-css')) {
    const st = document.createElement('style'); st.id = 'recent-drag-css';
    st.textContent = `.recent-list li{position:relative}
.recent-grip{flex:0 0 22px;display:flex;align-items:center;justify-content:center;color:#B7BDCE;font-size:13px;letter-spacing:-3px;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
.recent-list li:hover .recent-grip{color:#6A6F8E}
#recent-rooms.sorting,#recent-rooms.sorting *{cursor:grabbing!important;user-select:none;-webkit-user-select:none}
.recent-list li.dragging{z-index:2;border-color:#2340E8!important;box-shadow:0 8px 24px rgba(35,64,232,.22);background:#F5F7FF!important;transform:scale(1.02)}
#recent-rooms .recent-list li.dragging{pointer-events:none}
.recent-folder{margin:0 0 10px;border:1px solid #DCE1EE;border-radius:14px;background:#F7F8FC;padding:4px 8px 8px}
.recent-folder.closed{padding-bottom:4px}
.rf-head{display:flex;align-items:center;gap:4px;min-height:40px;border-radius:10px}
.rf-head.hot{background:#E3E8FF;box-shadow:inset 0 0 0 2px #2340E8}
.rf-toggle{flex:1;min-width:0;display:flex;align-items:center;gap:7px;border:0;background:none;padding:6px 4px;font:inherit;text-align:left;cursor:pointer;color:inherit}
.rf-toggle b{font-size:14.5px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rf-toggle small{font-size:12px;color:#8B91A6;font-weight:700}
.rf-arrow{width:12px;color:#8B91A6;font-size:12px}
.rf-btn{flex:0 0 30px;height:30px;border:0;border-radius:8px;background:none;color:#9AA0B4;font-size:15px;cursor:pointer}
.rf-btn:hover{background:#E6E9F2;color:#111433}
.rf-input{flex:1;min-width:0;margin:4px 0;padding:6px 10px;border:1px solid #2340E8;border-radius:8px;font:inherit;font-size:16px;font-weight:700}
.rf-empty{margin:4px 0 2px;padding:12px;border:1.5px dashed #C9D0EA;border-radius:10px;text-align:center;font-size:12.5px;color:#8B91A6}
.rf-empty.root{margin-top:6px}
.recent-list.empty{min-height:0}
.recent-folder .recent-list{margin-top:2px}
.rf-new{margin-left:auto;text-decoration:none!important}
@media(max-width:640px){.recent-grip{flex-basis:34px;font-size:15px}.rf-btn{flex-basis:36px;height:36px}}`;
    document.head.appendChild(st);
  }

  box?.addEventListener('click', (e) => {
    if (dragJustEnded) { e.preventDefault(); e.stopPropagation(); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'setup') { showSetup = true; render(); box.querySelector('input[name=n]')?.focus(); return; }
    if (act === 'cancel') { showSetup = false; render(); return; }
    if (act === 'resync') { sync(); render(); return; }
    if (act === 'resetorder') { const l = layout(); l.names = []; saveLayout(l); render(); sync(); return; }
    if (act === 'fnew' || act === 'frename') {
      const l = layout();
      let f = act === 'fnew' ? null : l.folders.find((x) => x.id === e.target.closest('[data-fid]').dataset.fid);
      if (act === 'fnew') { if (l.folders.length >= 30) return; f = { id: Math.random().toString(36).slice(2, 10), name: '새 폴더' }; l.folders.push(f); saveLayout(l); render(); }
      const head = box.querySelector(`.recent-folder[data-fid="${f.id}"] .rf-toggle`); if (!head) return;
      const inp = document.createElement('input'); inp.className = 'rf-input'; inp.maxLength = 40; inp.value = f.name; inp.setAttribute('aria-label', '폴더 이름');
      head.replaceWith(inp); inp.focus(); inp.select();
      let done = false;
      const fin = (ok) => { if (done) return; done = true; const v = inp.value.trim(); const l2 = layout(), g = l2.folders.find((x) => x.id === f.id); if (ok && g && v) { g.name = v.slice(0, 40); saveLayout(l2); sync(); } render(); };
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); fin(true); } if (ev.key === 'Escape') fin(false); });
      inp.addEventListener('blur', () => fin(true));
      return;
    }
    if (act === 'fdel') {
      const l = layout(), id = e.target.closest('[data-fid]').dataset.fid, f = l.folders.find((x) => x.id === id); if (!f) return;
      const n = Object.values(l.map).filter((v) => v === id).length;
      if (n && !confirm(`"${f.name}" 폴더를 지울까요?\n안에 있던 기록방 ${n}개는 폴더 밖으로 나와요. (기록은 그대로)`)) return;
      l.folders = l.folders.filter((x) => x.id !== id); for (const k of Object.keys(l.map)) if (l.map[k] === id) delete l.map[k];
      saveLayout(l); render(); sync(); return;
    }
    if (act === 'fold') {
      const id = e.target.closest('[data-fid]').dataset.fid, sh = folded();
      if (sh.has(id)) sh.delete(id); else sh.add(id);
      set(FOLD, JSON.stringify([...sh])); render(); return;
    }
    if (act === 'off') {
      if (!confirm('이 기기에서 목록 동기화를 끌까요?\n목록은 이 기기에 그대로 남고, 서버의 목록도 지워지지 않아요.')) return;
      del(SYNC); syncMsg = ''; render(); return;
    }
    const list = box._list || [];
    const d = e.target.closest('.recent-del');
    if (d) {
      const r = list[Number(d.dataset.i)];
      if (r && confirm(`"${r.name}"을(를) 목록에서 뺄까요?\n기록방과 기록은 지워지지 않아요.${get(SYNC) ? '\n다른 기기 목록에서도 빠져요.' : ''}`)) forget(r.name);
      return;
    }
    const open = e.target.closest('.recent-open');
    if (!open) return;
    const r = list[Number(open.dataset.i)];
    const form = document.getElementById(box.dataset.form || 'room-form');
    const input = document.getElementById(box.dataset.input || 'room-name');
    if (!r || !form || !input) return;
    input.value = r.name;
    if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  });
  box?.addEventListener('submit', async (e) => {
    if (!e.target.closest('[data-act=form]')) return;
    e.preventDefault();
    const n = (e.target.elements.n.value || '').normalize('NFC').trim();
    if (!n) { e.target.elements.n.focus(); return; }
    set(SYNC, n); showSetup = false; syncMsg = '';
    render();
    await sync();
  });

  /* ---------- 지워진 기록방 정리 ----------
     목록의 이름마다 서버에 실제로 기록이 있는지 확인해서, plan·year 어디에도 기록이 없으면 목록에서 뺌
     (다른 기기에서 지웠거나, 예전에 지운 기록방도 여기서 정리됨) */
  const SALTS = { plan: 'myplan-room-v1:', mplan: 'myplan-room-v1:', year: 'myplan-year-v1:' };
  const CHECKED = 'myplan-recent-checked';
  async function roomKey(salt, name) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + name));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function exists(salt, name) {
    const row = await rpc('read_shared_planner', { p_key: await roomKey(salt, name) });
    return !!(row && !row.cleared && row.payload && Object.values(row.payload).some((v) => v != null));
  }
  let verifying = false;
  async function verify() {
    if (verifying || !cfg().url) return;
    verifying = true;
    try {
      let checked = {}; try { checked = JSON.parse(sessionStorage.getItem(CHECKED) || '{}') || {}; } catch {}
      const open = new Set([get('myplan-room-name'), get('myyear-room-name')].filter(Boolean));
      const todo = load().filter((r) => !checked[r.name] && !open.has(r.name) && Date.now() - (r.last || 0) > 120000);
      let changed = false;
      const work = todo.map((r) => async () => {
        const sites = [...new Set(r.sites.map((x) => SITE_LABEL[x] || x))].filter((x) => SALTS[x]);
        if (!sites.length) sites.push('plan', 'year');
        const found = [];
        for (const x of sites) if (await exists(SALTS[x], r.name)) found.push(x);   // 실패하면 throw → 그대로 둠
        checked[r.name] = 1;
        if (!found.length) { const gone = loadGone(); gone[r.name] = Date.now(); save(load().filter((v) => v.name !== r.name), gone); changed = true; }
        else if (found.length < r.sites.length) {
          const list = load(), it = list.find((v) => v.name === r.name);
          if (it) { it.sites = found; save(list); changed = true; }
        }
      });
      // 4개씩 나눠서 확인
      for (let i = 0; i < work.length; i += 4) await Promise.all(work.slice(i, i + 4).map((f) => f().catch(() => {})));
      try { sessionStorage.setItem(CHECKED, JSON.stringify(checked)); } catch {}
      if (changed) { render(); sync(); }
    } finally { verifying = false; }
  }

  /* ---------- 기록방 이름 바꾸기 ----------
     서버: 옛 이름 칸의 내용을 새 이름 칸으로 그대로 옮기고(확인 후) 옛 칸은 비움
     목록: 이름·순서·폴더 자리를 그대로 새 이름으로 */
  const hasData = (row) => !!(row && !row.cleared && row.payload && Object.values(row.payload).some((v) => v != null));
  async function nameFree(site, name) { return !hasData(await rpc('read_shared_planner', { p_key: await roomKey(SALTS[site], name) })); }
  async function roomExists(site, name) { return exists(SALTS[site], name); }
  async function moveRoom(site, oldN, newN) {
    const ko = await roomKey(SALTS[site], oldN), kn = await roomKey(SALTS[site], newN);
    const ro = await rpc('read_shared_planner', { p_key: ko });
    if (!hasData(ro)) return false;
    const rn = await rpc('read_shared_planner', { p_key: kn });
    if (hasData(rn)) throw Error(`"${newN}"은(는) 이미 있는 기록방 이름이에요.`);
    await rpc('save_shared_planner', { p_key: kn, p_payload: ro.payload, p_expected: rn ? rn.revision : 0 });
    const chk = await rpc('read_shared_planner', { p_key: kn });
    if (JSON.stringify(chk?.payload) !== JSON.stringify(ro.payload)) throw Error('새 이름으로 옮긴 내용을 확인하지 못했어요. 옛 기록방은 그대로 두었어요.');
    const blank = Object.fromEntries(Object.keys(ro.payload).map((k) => [k, null]));
    try { await rpc('save_shared_planner', { p_key: ko, p_payload: blank, p_expected: ro.revision }); }
    catch (e) { throw Error('새 이름으로 복사는 됐지만, 그사이 다른 기기에서 옛 기록방을 고쳐서 옛 기록방은 지우지 못했어요. 새 이름에서 내용을 확인하세요.'); }
    try { localStorage.removeItem('room-cache-' + ko); localStorage.removeItem('myyear-cache-' + ko); } catch {}
    return true;
  }
  function rename(oldN, newN) {
    const list = load(), gone = loadGone();
    const a = list.find((r) => r.name === oldN), b = list.find((r) => r.name === newN);
    if (a && b) { for (const s2 of a.sites) if (!b.sites.includes(s2)) b.sites.push(s2); b.last = Math.max(a.last, b.last); list.splice(list.indexOf(a), 1); }
    else if (a) a.name = newN;
    else list.unshift({ name: newN, last: Date.now(), sites: [SITE_LABEL[site] || 'plan'] });
    gone[oldN] = Date.now(); delete gone[newN];
    save(list, gone);
    const l = loadOrder();
    if (l) { l.names = l.names.map((n) => (n === oldN ? newN : n)).filter((n, i, arr) => arr.indexOf(n) === i); if (l.map[oldN]) { l.map[newN] = l.map[oldN]; delete l.map[oldN]; } saveLayout(l); }
    render(); sync();
  }

  // 다른 사이트(plan↔year)의 같은 이름 기록방 지우기 — 삭제 비밀번호 필요
  async function deleteRoom(site2, name, password) {
    const k = await roomKey(SALTS[site2], name);
    const row = await rpc('read_shared_planner', { p_key: k });
    if (!hasData(row)) return false;
    await rpc('delete_shared_planner', { p_key: k, p_password: password, p_expected: row.revision });
    try { localStorage.removeItem('room-cache-' + k); localStorage.removeItem('myyear-cache-' + k); } catch {}
    // 이 기기에서 그 기록방이 열려 있던 흔적도 정리 (다시 열 때 옛 내용이 올라가지 않게)
    try {
      if (site2 === 'year') {
        if (get('myyear-room-name') === name) { del('myyear-room-name'); del('myyear-data-v1'); }
        const t = JSON.parse(get('myyear-open-tabs') || '[]'); if (Array.isArray(t)) set('myyear-open-tabs', JSON.stringify(t.filter((x) => x !== name)));
      } else {
        if (get('myplan-room-name') === name) { del('myplan-room-name'); for (const x of ['myplan-data-v2', 'myplan-data-v1', 'myplan-meals-v1', 'myplan-habits-v1', 'myplan-routine-v1', 'myplan-ledger-v1']) del(x); }
        const t = JSON.parse(get('myplan-open-tabs') || '[]'); if (Array.isArray(t)) set('myplan-open-tabs', JSON.stringify(t.filter((x) => x !== name)));
      }
    } catch {}
    return true;
  }

  window.MyRooms = { remember, forget, dropSite, render, sync, verify, rename, moveRoom, nameFree, roomExists, deleteRoom };
  render();
  sync().then(verify, verify);
})();
