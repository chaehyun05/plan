// ===== 기본 설정 =====
const DAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
const SHORT = ['일', '월', '화', '수', '목', '금', '토'];
const STORAGE_KEY = 'myplan-data-v2';
const OLD_STORAGE_KEY = 'myplan-data-v1'; // 예전 버전(월요일 시작) 데이터
const DAY_MIN = 1440;                      // 하루 = 1440분
const WEEK_MIN = DAY_MIN * 7;
const COLORS = [                           // 할 일마다 자동으로 정해지는 블록 색 [배경, 글자] (32가지)
  ['#2340E8', '#ffffff'], // 코발트
  ['#FF6B1A', '#ffffff'], // 주황
  ['#F0458A', '#ffffff'], // 핑크
  ['#0E9F82', '#ffffff'], // 초록
  ['#F5B800', '#111433'], // 노랑
  ['#7B4DFF', '#ffffff'], // 보라
  ['#111433', '#ffffff'], // 남색
  ['#00A3D9', '#ffffff'], // 하늘
  ['#C62828', '#ffffff'], // 빨강
  ['#8BC34A', '#111433'], // 연두
  ['#3F51B5', '#ffffff'], // 인디고
  ['#FF9800', '#111433'], // 귤색
  ['#AD1457', '#ffffff'], // 라즈베리
  ['#26A69A', '#111433'], // 민트
  ['#6D4C41', '#ffffff'], // 갈색
  ['#FFD54F', '#111433'], // 레몬
  ['#1565C0', '#ffffff'], // 파랑
  ['#E57373', '#111433'], // 연어
  ['#2E7D32', '#ffffff'], // 숲
  ['#BA68C8', '#111433'], // 라벤더
  ['#37474F', '#ffffff'], // 회청
  ['#4DD0E1', '#111433'], // 청록
  ['#BF360C', '#ffffff'], // 벽돌
  ['#9FA8DA', '#111433'], // 연보라
  ['#00695C', '#ffffff'], // 진청록
  ['#F48FB1', '#111433'], // 연분홍
  ['#5E35B1', '#ffffff'], // 진보라
  ['#AED581', '#111433'], // 연초록
  ['#880E4F', '#ffffff'], // 와인
  ['#FFAB91', '#111433'], // 살구
  ['#0277BD', '#ffffff'], // 바다
  ['#C0CA33', '#111433'], // 올리브
];

const $ = (id) => document.getElementById(id);
const form = $('plan-form');
const slotsBox = $('slots');
const taskIn = $('task');
const preview = $('preview');
const monthIn = $('month');

// 일정 하나: { id, groupId, day(0=일~6=토), start(분), end(분), task }
// 자정을 넘기는 일정은 end가 1440보다 커요. (예: 23:00~01:00 → start 1380, end 1500)
// 한 번에 같이 추가한 일정들은 같은 groupId를 가져요.

// ===== 유틸 =====
const pad = (n) => String(n).padStart(2, '0');
const toHM = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const timeValue = (min) => (min === DAY_MIN ? '24:00' : toHM(min % DAY_MIN));
const endLabel = (end) => (end > DAY_MIN ? '다음날 ' + toHM(end - DAY_MIN) : timeValue(end));
const rangeText = (p) => `${toHM(p.start)}–${endLabel(p.end)}`;
const shortRange = (p) => `${toHM(p.start)}–${timeValue(p.end > DAY_MIN ? p.end - DAY_MIN : p.end)}`;
const durText = (min) => {
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h}시간` : '', m ? `${m}분` : ''].filter(Boolean).join(' ') || '0분';
};
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const getMode = () => form.querySelector('input[name="mode"]:checked').value;
const mod = (n, m) => ((n % m) + m) % m;

// 일주일을 한 줄로 펼쳐서(일요일 00:00 = 0분) 겹치는 시간을 계산. 토요일 밤 → 일요일 새벽도 이어서 계산됨
const absRange = (p) => [p.day * DAY_MIN + p.start, p.day * DAY_MIN + p.end];
function overlapMin(a, b) {
  const [as, ae] = absRange(a);
  const [bs, be] = absRange(b);
  let best = 0;
  for (const k of [-WEEK_MIN, 0, WEEK_MIN]) {
    best = Math.max(best, Math.min(ae, be + k) - Math.max(as, bs + k));
  }
  return best;
}

function daysText(days) {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  const key = sorted.join(',');
  if (key === '0,1,2,3,4,5,6') return '매일';
  if (key === '1,2,3,4,5') return '평일(월~금)';
  if (key === '0,6') return '주말(토·일)';
  if (sorted.length === 1) return DAYS[sorted[0]];
  return sorted.map((d) => SHORT[d]).join('·');
}

// 일정 여러 개를 "월·수 10:00–11:30, 금 13:00–14:00" 처럼 시간별로 묶어서 설명
function describeTimes(items) {
  const byTime = new Map();
  items.forEach((p) => {
    const key = `${p.start}-${p.end}`;
    if (!byTime.has(key)) byTime.set(key, { p, days: [] });
    byTime.get(key).days.push(p.day);
  });
  return [...byTime.values()].map(({ p, days }) => `${daysText(days)} ${rangeText(p)}`).join(', ');
}
const describe = (items) => `${describeTimes(items)} · <b>${escapeHtml(items[0].task)}</b>`;

const isValidPlan = (p) =>
  p && typeof p.id === 'string' && typeof p.task === 'string' &&
  (p.groupId == null || typeof p.groupId === 'string') &&
  Number.isInteger(p.day) && p.day >= 0 && p.day < 7 &&
  Number.isInteger(p.start) && Number.isInteger(p.end) &&
  p.start >= 0 && p.start < DAY_MIN && p.end > p.start && p.end - p.start <= DAY_MIN;

// 예전 버전은 0 = 월요일이었으므로 0 = 일요일 기준으로 바꿔줌
const migrateV1 = (arr) =>
  arr.map((p) => ({ ...p, day: Number.isInteger(p.day) ? (p.day + 1) % 7 : p.day, groupId: null })).filter(isValidPlan);

const isValidTodo = (t) => t && typeof t.id === 'string' && typeof t.text === 'string' && typeof t.done === 'boolean' &&
  (t.due == null || (typeof t.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.due)));
const isValidMandal = (m) =>
  m && typeof m.id === 'string' && Array.isArray(m.cells) && m.cells.length === 9 &&
  m.cells.every((r) => Array.isArray(r) && r.length === 9 && r.every((x) => typeof x === 'string'));

// ===== 저장 (브라우저 localStorage) =====
function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      return {
        plans: (Array.isArray(d.plans) ? d.plans : []).filter(isValidPlan),
        month: typeof d.month === 'string' ? d.month.replace(/\D/g, '').slice(0, 2) : '',
        colorMap: d.colors && typeof d.colors === 'object' ? d.colors : {},
        colorPinned: d.pinned && typeof d.pinned === 'object' ? d.pinned : {},
        todos: (Array.isArray(d.todos) ? d.todos : []).filter(isValidTodo),
        mandals: (Array.isArray(d.mandals) ? d.mandals : []).filter(isValidMandal),
        weeks: cleanWeeks(d.weeks),
      };
    }
    const old = JSON.parse(localStorage.getItem(OLD_STORAGE_KEY));
    if (Array.isArray(old)) return { plans: migrateV1(old), month: '', colorMap: {}, colorPinned: {}, todos: [], mandals: [], weeks: {} };
  } catch { /* 저장된 값이 없거나 읽을 수 없음 */ }
  return { plans: [], month: '', colorMap: {}, colorPinned: {}, todos: [], mandals: [], weeks: {} };
}
// ===== 여러 주: 주마다 따로 저장 (키 = 그 주 일요일 날짜 'YYYY-MM-DD') =====
const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;
function cleanWeeks(w) {
  const out = {};
  if (!w || typeof w !== 'object' || Array.isArray(w)) return out;
  for (const [k, list] of Object.entries(w)) {
    if (!WEEK_RE.test(k) || !Array.isArray(list)) continue;
    const ok = list.filter(isValidPlan);
    if (ok.length) out[k] = ok;
  }
  return out;
}
const pad2 = (n) => String(n).padStart(2, '0');
const keyOfDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dateOfKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const weekKeyOf = (date) => { const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); d.setDate(d.getDate() - d.getDay()); return keyOfDate(d); };
const addWeeks = (k, n) => { const d = dateOfKey(k); d.setDate(d.getDate() + 7 * n); return keyOfDate(d); };
const THIS_WEEK = weekKeyOf(new Date());
// "11월 2주차" — 그 주 수요일이 속한 달 기준
function weekInfo(k) {
  const sun = dateOfKey(k), wed = new Date(sun), sat = new Date(sun);
  wed.setDate(sun.getDate() + 3); sat.setDate(sun.getDate() + 6);
  const dates = Array.from({ length: 7 }, (_, i) => { const d = new Date(sun); d.setDate(sun.getDate() + i); return d; });
  return {
    month: wed.getMonth() + 1, nth: Math.ceil(wed.getDate() / 7), year: wed.getFullYear(), dates,
    range: `${sun.getMonth() + 1}.${sun.getDate()} ~ ${sat.getMonth() + 1}.${sat.getDate()}`,
  };
}
function saveData() {
  stashWeek();
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, month, plans, weeks, colors: colorMap, pinned: colorPinned, todos, mandals })); }
  catch { toast('브라우저에 저장하지 못했어요. 백업 파일 저장을 이용해주세요.'); }
}

let { plans, month, colorMap, colorPinned, todos, mandals, weeks } = loadData();
// 예전처럼 주 구분 없이 저장된 일정은 이번 주 계획으로 옮김
if (!Object.keys(weeks).length && plans.length) weeks[THIS_WEEK] = plans;
let weekKey = THIS_WEEK;
plans = weeks[weekKey] || [];
// 보고 있는 주의 일정을 weeks에 반영 (빈 주는 지움)
function stashWeek() { if (plans.length) weeks[weekKey] = plans; else delete weeks[weekKey]; }
// Restore prior generated commute expansion without changing manually entered work.
function cleanGeneratedCommutes(){
 let changed=false;
 const old=plans;plans=plans.filter(p=>!(String(p.id).startsWith('preset-')&&/^근로 이동/.test(p.task)));
 changed=plans.length!==old.length;
 const ranges={3:[[650,770],[960,1140]],4:[[540,840],[1020,1140]],5:[[540,1080]]};
 for(const p of plans){if(!String(p.id).startsWith('preset-')||p.groupId!=='preset-근로'||p.task!=='근로')continue;
 for(const [start,end]of ranges[p.day]||[]){if(p.start===start&&p.end===end)break;
 if(p.start>=start-30&&p.start<=start&&p.end>=end&&p.end<=end+30){p.start=start;p.end=end;changed=true;break;}}}
 if(changed)saveData();return changed;
}
window.myPlanScheduleCleaned=cleanGeneratedCommutes();

// todos: [{ id, text, done }], mandals: [{ id, cells: 9칸 × 9칸 글자 }]
let editing = null; // 수정 중인 일정 정보 { ids, groupId, old }

// 새로운 할 일이 나올 때마다 다음 색을 순서대로 배정하고 기억해둠 (같은 할 일은 항상 같은 색)
function isClassTask(task){return /C\+\+프로그래밍|정역학|기계제도|프로그래밍언어론|캡스톤디자인/.test(task);}
function colorFor(task) {
  if (colorPinned[task] && colorMap[task] >= 0 && colorMap[task] < COLORS.length) return COLORS[colorMap[task]];
  if(isClassTask(task))return COLORS[0];
  if (!(task in colorMap)) {
    const used = new Set(plans.map((p) => colorMap[p.task]).filter((i) => i != null));
    const count = Object.keys(colorMap).length;
    let idx = count % COLORS.length;
    for (let i = 0; i < COLORS.length; i++) { // 지금 계획표에 안 쓰인 색을 우선 사용
      const c = (count + i) % COLORS.length;
      if (!used.has(c)) { idx = c; break; }
    }
    colorMap[task] = idx;
    saveData();
  }
  return COLORS[colorMap[task]];
}

// 계획표에 있는 할 일끼리 색이 겹치면 안 쓰인 색으로 바꿔줌 (색이 32개를 넘기 전까지는 모두 다른 색)
function dedupeColors() {
  const tasks = [...new Set(plans.map((p) => p.task))].filter((t) => t in colorMap && !isClassTask(t) && !colorPinned[t]);
  const used = new Set(Object.keys(colorPinned).filter((t) => colorPinned[t] && plans.some((p) => p.task === t)).map((t) => colorMap[t]));
  let changed = false;
  for (const t of tasks) {
    let idx = colorMap[t];
    if (!(idx >= 0 && idx < COLORS.length) || used.has(idx)) {
      const free = COLORS.findIndex((_, i) => !used.has(i));
      if (free === -1) continue;
      colorMap[t] = idx = free;
      changed = true;
    }
    used.add(idx);
  }
  if (changed) saveData();
}
dedupeColors();

// ===== 되돌리기 / 다시 실행 (⌘Z, Ctrl+Z) =====
const undoStack = [];
const redoStack = [];
// 모든 주를 함께 기억 (주를 넘긴 뒤 되돌려도 맞는 주가 복원됨). k = 복원했을 때 보여줄 주
const snapshot = (k) => { stashWeek(); return JSON.stringify({ weeks, weekKey: k || weekKey, colorMap, colorPinned, todos, mandals }); };

// 일정을 바꾸기 직전에 부름
function remember() {
  undoStack.push(snapshot());
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}
function restoreSnapshot(json) {
  const d = JSON.parse(json);
  if (d.weekKey && d.weekKey !== weekKey) picked.clear();
  if (d.weeks) { weeks = d.weeks; weekKey = d.weekKey || weekKey; plans = weeks[weekKey] || []; }
  else plans = d.plans || [];
  colorMap = d.colorMap || {};
  colorPinned = d.colorPinned || {};
  todos = d.todos || [];
  mandals = d.mandals || [];
  if (editing && !editing.ids.every((id) => plans.some((p) => p.id === id))) resetForm();
  saveData();
  render();
  updateWeekUI();
  renderTodos();
  renderMandals();
}
function undo() {
  if (!undoStack.length) return toast('되돌릴 작업이 없어요.');
  const target = undoStack.pop();
  redoStack.push(snapshot(JSON.parse(target).weekKey));
  restoreSnapshot(target);
  toast('되돌렸어요.');
}
function redo() {
  if (!redoStack.length) return toast('다시 실행할 작업이 없어요.');
  const target = redoStack.pop();
  undoStack.push(snapshot(JSON.parse(target).weekKey));
  restoreSnapshot(target);
  toast('다시 실행했어요.');
}
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  if (!$('modal').classList.contains('hidden')) return;
  // 글자를 쓰고 있는 칸에서는 그 칸의 되돌리기를 그대로 사용
  const t = e.target;
  if (t.isContentEditable) return;
  if (t.matches?.('input[type="text"], input[type="number"], textarea') && t.value) return;
  e.preventDefault();
  if (key === 'y' || e.shiftKey) redo();
  else undo();
});

// ===== 시간 입력칸 (오전/오후 + 숫자만 치면 자동으로 HH:MM) =====
// 4 → 4 / 409 → 4:09 / 0409 → 04:09 / 1930 → 오후 07:30
function maskDigits(digits) {
  if (digits.length <= 2) return digits;
  if (digits.length === 3) return digits[0] + ':' + digits.slice(1);
  return digits.slice(0, 2) + ':' + digits.slice(2, 4);
}
function splitDigits(digits) {
  if (digits.length <= 2) return { h: +digits, m: 0 };
  if (digits.length === 3) return { h: +digits[0], m: +digits.slice(1) };
  return { h: +digits.slice(0, 2), m: +digits.slice(2, 4) };
}

const timeFieldHTML = (label) =>
  `<div class="tfield">` +
    `<span class="tlabel">${label}</span>` +
    `<div class="tbox">` +
      `<div class="ap" role="group" aria-label="${label} 오전/오후">` +
        `<button type="button" data-ap="am">오전</button><button type="button" data-ap="pm">오후</button>` +
      `</div>` +
      `<input type="text" class="time-input" placeholder="--:--" maxlength="5" inputmode="numeric" aria-label="${label}">` +
    `</div>` +
  `</div>`;

class TimeField {
  constructor(root, { next, onChange = () => {}, onNormalize = () => {} } = {}) {
    this.root = root;
    this.box = root.querySelector('.tbox');
    this.input = root.querySelector('input');
    this.onChange = onChange;
    this.onNormalize = onNormalize;
    this.apTouched = false; // 사용자가 오전/오후를 직접 눌렀는지
    this.setAp('am');

    root.querySelectorAll('[data-ap]').forEach((b) =>
      b.addEventListener('click', () => { this.setAp(b.dataset.ap); this.apTouched = true; this.onChange(); })
    );

    let justFocused = false;
    const el = this.input;
    el.addEventListener('focus', () => { el.select(); justFocused = true; });
    el.addEventListener('mouseup', (e) => { if (justFocused) { e.preventDefault(); justFocused = false; } });
    el.addEventListener('input', (e) => {
      this.box.classList.remove('invalid');
      if (!e.inputType?.startsWith('delete')) {          // 지울 때는 그대로 두기
        const digits = el.value.replace(/\D/g, '').slice(0, 4);
        el.value = maskDigits(digits);
        // 숫자 4개를 다 치거나, 3개로 이미 시간이 확실하면(예: 730 → 7:30) 다음 칸으로 자동 이동
        const sure = digits.length === 3 && +digits.slice(0, 2) > 24;
        if (digits.length === 4 || sure) {
          this.normalize();
          if (!this.box.classList.contains('invalid')) next?.()?.focus();
        }
      }
      this.onChange();
    });
    el.addEventListener('blur', () => { this.normalize(); this.onChange(); });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();                                 // 시간 칸에서 엔터 → 다음 칸으로
      this.normalize();
      this.onChange();
      next?.()?.focus();
    });
  }

  setAp(ap) {
    this.ap = ap;
    this.root.querySelectorAll('[data-ap]').forEach((b) => {
      b.classList.toggle('on', b.dataset.ap === ap);
      b.setAttribute('aria-pressed', b.dataset.ap === ap);
    });
  }

  // null(비어 있음) / { error } / { min }
  value() {
    const digits = this.input.value.replace(/\D/g, '');
    if (!digits) return null;
    let { h, m } = splitDigits(digits);
    if (m > 59 || h > 24 || (h === 24 && m > 0)) return { error: true };
    if (h === 24) return { min: 0 };                    // 24:00 = 자정
    if (h === 0 || h >= 13) return { min: h * 60 + m }; // 0시, 13~23시는 오전/오후와 상관없이 그대로
    if (this.ap === 'pm' && h < 12) h += 12;            // 오후 1~11시
    if (this.ap === 'am' && h === 12) h = 0;            // 오전 12시 = 자정
    return { min: h * 60 + m };
  }

  set(min) {
    min = mod(min, DAY_MIN);
    const h = Math.floor(min / 60);
    this.setAp(h >= 12 ? 'pm' : 'am');
    this.input.value = `${pad(h % 12 === 0 ? 12 : h % 12)}:${pad(min % 60)}`;
    this.box.classList.remove('invalid');
  }

  // "오후 07:30" 모양으로 정리
  normalize() {
    const r = this.value();
    this.box.classList.toggle('invalid', !!(r && r.error));
    if (r && !r.error) { this.set(r.min); this.onNormalize(); }
  }

  focus() { this.input.focus(); }
}

// 시작/종료 칸 한 쌍을 연결: 종료가 비어 있으면 시작과 같은 오전/오후로 맞추고,
// 오전 10시 → 1시처럼 쓰면 오후 1시로 알아서 바꿔줌
function linkFields(startF, endF) {
  startF.onNormalize = () => {
    if (!endF.input.value && !endF.apTouched) endF.setAp(startF.ap);
  };
  endF.onNormalize = () => {
    const s = startF.value(), e = endF.value();
    if (!s || s.error || !e || e.error || endF.apTouched) return;
    if (e.min < s.min && e.min >= 60 && e.min < 720 && e.min + 720 > s.min) endF.set(e.min + 720);
  };
}

// 시작/종료 값으로 일정 시간 계산. 종료가 시작보다 이르면 다음날로 넘어간 것으로 처리
function computeRange(startF, endF) {
  const s = startF.value();
  if (!s) return { error: '시작 시간을 입력해주세요.' };
  if (s.error) return { error: '시작 시간이 올바르지 않아요.' };
  const e = endF.value();
  if (!e) return { error: '종료 시간을 입력해주세요.' };
  if (e.error) return { error: '종료 시간이 올바르지 않아요.' };
  let end = e.min;
  if (end === s.min) return { error: '시작 시간과 종료 시간이 같아요.' };
  if (end < s.min) end += DAY_MIN; // 예: 오후 11시 → 오전 1시 는 다음날 01:00
  return { start: s.min, end };
}

// ===== 입력 폼: 시간 줄(요일 + 시작 + 종료)을 여러 개 넣을 수 있음 =====
const PRESETS = { weekdays: [1, 2, 3, 4, 5], weekend: [0, 6], all: [0, 1, 2, 3, 4, 5, 6] };
let slots = [];

function addSlot({ days = [], start = null, end = null } = {}) {
  const el = document.createElement('div');
  el.className = 'slot';
  el.innerHTML =
    `<div class="slot-days">` +
      `<div class="day-chips">` +
        SHORT.map((s, d) => `<label class="chip"><input type="checkbox" value="${d}" aria-label="${DAYS[d]}"><span>${s}</span></label>`).join('') +
      `</div>` +
      `<div class="presets">` +
        `<button type="button" class="chip-btn" data-preset="weekdays">평일</button>` +
        `<button type="button" class="chip-btn" data-preset="weekend">주말</button>` +
        `<button type="button" class="chip-btn" data-preset="all">매일</button>` +
      `</div>` +
    `</div>` +
    `<div class="slot-times">` +
      `<div class="s-start">${timeFieldHTML('시작')}</div>` +
      `<span class="dash">–</span>` +
      `<div class="s-end">${timeFieldHTML('종료')}</div>` +
      `<div class="s-dur tfield hidden"><span class="tlabel">유지 시간</span>` +
        `<div class="duration">` +
          `<input type="number" class="dur-h" min="0" max="24" value="1" aria-label="시간"><span>시간</span>` +
          `<input type="number" class="dur-m" min="0" max="59" value="0" aria-label="분"><span>분</span>` +
        `</div>` +
      `</div>` +
      `<button type="button" class="slot-del" aria-label="이 시간 지우기" title="이 시간 지우기">×</button>` +
    `</div>`;
  slotsBox.appendChild(el);

  const slot = { el };
  slot.checks = [...el.querySelectorAll('.day-chips input')];
  slot.getDays = () => slot.checks.filter((c) => c.checked).map((c) => +c.value);
  slot.setDays = (ds) => slot.checks.forEach((c) => { c.checked = ds.includes(+c.value); });
  slot.durH = el.querySelector('.dur-h');
  slot.durM = el.querySelector('.dur-m');

  const nextAfterEnd = () => {
    const i = slots.indexOf(slot);
    return slots[i + 1] ? slots[i + 1].startF.input : $('submit-btn');
  };
  slot.startF = new TimeField(el.querySelector('.s-start .tfield'), {
    next: () => (getMode() === 'end' ? slot.endF.input : slot.durH),
    onChange: updatePreview,
  });
  slot.endF = new TimeField(el.querySelector('.s-end .tfield'), { next: nextAfterEnd, onChange: updatePreview });
  linkFields(slot.startF, slot.endF);

  slot.checks.forEach((c) => c.addEventListener('change', updatePreview));
  el.querySelectorAll('[data-preset]').forEach((b) =>
    b.addEventListener('click', () => { slot.setDays(PRESETS[b.dataset.preset]); updatePreview(); })
  );
  [slot.durH, slot.durM].forEach((x) => x.addEventListener('input', updatePreview));
  el.querySelector('.slot-del').addEventListener('click', () => {
    slots = slots.filter((s) => s !== slot);
    el.remove();
    if (!slots.length) addSlot();
    refreshSlots();
    updatePreview();
  });

  slot.setDays(days);
  if (start != null) slot.startF.set(start);
  if (end != null) slot.endF.set(end);

  slots.push(slot);
  applyMode();
  refreshSlots();
  return slot;
}

function refreshSlots() {
  // 시간 줄이 하나뿐이면 지우기 버튼은 숨김
  slots.forEach((s) => s.el.querySelector('.slot-del').classList.toggle('hidden', slots.length === 1));
}

function clearSlots() {
  slots = [];
  slotsBox.innerHTML = '';
}

$('add-slot').addEventListener('click', () => {
  const s = addSlot();
  s.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  s.startF.focus();
});

// 시간 줄 하나 → { days, start, end } 또는 { error }
function readSlot(slot) {
  const days = slot.getDays();
  let t;
  if (getMode() === 'end') {
    t = computeRange(slot.startF, slot.endF);
  } else {
    const s = slot.startF.value();
    const d = Math.max(0, parseInt(slot.durH.value) || 0) * 60 + Math.max(0, parseInt(slot.durM.value) || 0);
    if (!s) t = { error: '시작 시간을 입력해주세요.' };
    else if (s.error) t = { error: '시작 시간이 올바르지 않아요.' };
    else if (d <= 0) t = { error: '유지 시간을 1분 이상 입력해주세요.' };
    else if (d > DAY_MIN) t = { error: '유지 시간은 24시간까지 입력할 수 있어요.' };
    else t = { start: s.min, end: s.min + d };
  }
  if (t.error) return t;
  if (!days.length) return { error: '요일을 선택해주세요.' };
  return { days, ...t };
}

function updatePreview() {
  const lines = slots.map((slot, i) => {
    const r = readSlot(slot);
    const label = slots.length > 1 ? `${i + 1}. ` : '';
    const started = slot.startF.input.value || slot.getDays().length;
    if (r.error) return started ? `<div class="err">${label}⚠ ${r.error}</div>` : '';
    return `<div>${label}${daysText(r.days)} · ${rangeText(r)} (${durText(r.end - r.start)})</div>`;
  });
  preview.innerHTML = lines.join('');
}

function applyMode() {
  const mode = getMode();
  slots.forEach((s) => {
    s.el.querySelector('.s-end').classList.toggle('hidden', mode !== 'end');
    s.el.querySelector('.dash').classList.toggle('hidden', mode !== 'end');
    s.el.querySelector('.s-dur').classList.toggle('hidden', mode !== 'duration');
  });
}

// 입력 방식을 바꾸면 이미 입력한 시간을 자동으로 옮겨줌
form.querySelectorAll('input[name="mode"]').forEach((r) =>
  r.addEventListener('change', () => {
    const toEnd = getMode() === 'end';
    slots.forEach((s) => {
      const st = s.startF.value();
      if (!st || st.error) return;
      if (toEnd) {
        const d = (parseInt(s.durH.value) || 0) * 60 + (parseInt(s.durM.value) || 0);
        if (d > 0) s.endF.set(st.min + d);
      } else {
        const t = computeRange(s.startF, s.endF);
        if (!t.error) { s.durH.value = Math.floor((t.end - t.start) / 60); s.durM.value = (t.end - t.start) % 60; }
      }
    });
    applyMode();
    updatePreview();
  })
);

// ===== 팝업 =====
function showModal({ title, body, buttons, stacked = false, onOpen }) {
  return new Promise((resolve) => {
    const modal = $('modal');
    const box = $('modal-buttons');
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = body;
    box.innerHTML = '';
    box.classList.toggle('stacked', stacked);

    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    const close = (v) => {
      modal.classList.add('hidden');
      document.removeEventListener('keydown', onKey);
      modal.onclick = null;
      resolve(v);
    };

    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn ' + (b.style || '');
      el.textContent = b.label;
      el.onclick = () => close(b.value);
      box.appendChild(el);
    });
    modal.onclick = (e) => { if (e.target === modal) close(null); };
    document.addEventListener('keydown', onKey);
    modal.classList.remove('hidden');
    (box.querySelector('.primary') || box.querySelector('.btn'))?.focus();
    onOpen?.($('modal-body'), box);
  });
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

// ===== 겹치는 일정 처리 =====
// base: 기존 일정들, entries: 새로 넣을 일정들
// 결과로 바뀐 전체 일정 배열을 돌려주고, 취소하면 null
async function resolveConflicts(base, entries, forced) {
  const hits = entries.map((e) => ({ e, others: base.filter((p) => overlapMin(p, e) > 0) }));
  const conflicted = hits.filter((h) => h.others.length);
  if (!conflicted.length) return base.concat(entries);

  const multi = entries.length > 1;
  const freeCount = entries.length - conflicted.length;
  const same = (p, e) => p.day === e.day && p.start === e.start && p.end === e.end;
  const allSame = conflicted.every((h) => h.others.every((p) => same(p, h.e)));

  const list = conflicted.map((h) =>
    `<li><b>${DAYS[h.e.day]}</b> ` +
    h.others.map((p) =>
      `${p.day !== h.e.day ? DAYS[p.day] + ' ' : ''}${rangeText(p)} ${escapeHtml(p.task)}` +
      (same(p, h.e) ? '' : `<span class="tag">${durText(overlapMin(p, h.e))} 겹침</span>`)
    ).join(', ') + '</li>'
  ).join('');

  const skip = multi && freeCount > 0
    ? { label: `겹치는 것은 빼고 나머지만 추가 (${freeCount}개)`, value: 'skip' }
    : null;

  let choice;
  if (forced) choice = forced;
  else if (allSame) {
    // 시간이 완전히 같을 때 → 교체 여부 확인
    choice = await showModal({
      title: '같은 시간에 이미 일정이 있어요',
      body: `<ul class="conflicts">${list}</ul><p><b>${escapeHtml(entries[0].task)}</b>(으)로 교체할까요?</p>`,
      buttons: [
        { label: '교체하기', value: 'replace', style: 'primary' },
        ...(skip ? [skip] : []),
        { label: '취소', value: null },
      ],
      stacked: !!skip,
    });
  } else {
    // 일부만 겹칠 때 → 어떻게 할지 선택
    choice = await showModal({
      title: '시간이 겹치는 일정이 있어요',
      body:
        `<p>새 일정: ${describe(entries)}</p>` +
        `<p>겹치는 일정:</p><ul class="conflicts">${list}</ul><p>어떻게 할까요?</p>`,
      buttons: [
        { label: '새 일정 우선 (기존 일정에서 겹치는 시간만 빼기)', value: 'trim', style: 'primary' },
        { label: '새 일정으로 교체 (겹치는 기존 일정 삭제)', value: 'replace' },
        { label: '둘 다 그대로 두기', value: 'both' },
        ...(skip ? [skip] : []),
        { label: multi ? '모두 취소' : '기존 일정 유지 (새 일정 취소)', value: null },
      ],
      stacked: true,
    });
  }

  if (!choice) return null;
  if (choice === 'skip') return base.concat(hits.filter((h) => !h.others.length).map((h) => h.e));
  if (choice === 'both') return base.concat(entries);

  const touched = new Set(conflicted.flatMap((h) => h.others));
  let result = base.filter((p) => !touched.has(p));
  if (choice === 'trim') {
    // 기존 일정에서 새 일정과 겹치는 부분만 잘라냄 (여러 새 일정과 겹쳐도 차례로 잘라냄)
    let pieces = [...touched];
    for (const e of entries) {
      pieces = pieces.flatMap((p) => (overlapMin(p, e) > 0 ? cutOut(p, e) : [p]));
    }
    result = result.concat(pieces);
  }
  return result.concat(entries);
}

// p에서 e와 겹치는 시간을 빼고 남은 조각들을 돌려줌
function cutOut(p, e) {
  const [ps, pe] = absRange(p);
  let [es, ee] = absRange(e);
  for (const k of [-WEEK_MIN, WEEK_MIN]) {                // 주 경계를 넘는 경우 맞춰줌
    if (Math.min(pe, ee + k) - Math.max(ps, es + k) > 0) { es += k; ee += k; break; }
  }
  const make = (s, en) => {
    const day = mod(Math.floor(s / DAY_MIN), 7);
    const start = mod(s, DAY_MIN);
    return { ...p, id: newId(), day, start, end: start + (en - s) };
  };
  const out = [];
  if (ps < es) out.push(make(ps, es));
  if (pe > ee) out.push(make(ee, pe));
  if (out.length === 2) out.forEach((x) => { x.groupId = null; }); // 둘로 쪼개지면 묶음에서 분리
  return out;
}

// ===== 같은 일정 흡수: 같은 요일·같은 이름이 겹치거나 바로 이어지면 하나로 합침 =====
// 예) 복싱 10:30–11:30 이 있을 때 복싱 11:00–12:00 을 넣으면 → 복싱 10:30–12:00
let lastAbsorbed = [];
function absorbSame(base, entries) {
  let rest = base.slice();
  const merged = [];
  const out = entries.map((e0) => {
    let e = { ...e0 };
    for (;;) {
      const i = rest.findIndex((p) => p.task === e.task && p.day === e.day && p.start <= e.end && e.start <= p.end);
      if (i < 0) break;
      const p = rest[i];
      const ns = Math.min(p.start, e.start), ne = Math.max(p.end, e.end);
      if (ne - ns > DAY_MIN) break;
      // 기존 일정의 id·묶음을 이어받아서, 요일별 묶음(예: 월~금 복싱)이 그대로 유지됨
      e = { ...e, start: ns, end: ne, id: p.id, groupId: p.groupId ?? e.groupId };
      merged.push({ before: p, after: e });
      rest.splice(i, 1);
    }
    return e;
  });
  // 합쳐진 결과만 남기기 (같은 기존 일정에 여러 번 합쳐진 경우 마지막 것)
  for (const m of merged) m.after = out.find((x) => x.id === m.after.id) || m.after;
  return { base: rest, entries: out, merged };
}
function absorbedText() {
  if (!lastAbsorbed.length) return '';
  const a = lastAbsorbed[lastAbsorbed.length - 1].after;
  return `같은 일정과 합쳤어요 · ${a.task} ${rangeText(a)}${lastAbsorbed.length > 1 ? ` 외 ${lastAbsorbed.length - 1}곳` : ''}`;
}

// 새 일정 추가(또는 수정) 공통 처리. items: [{ days, start, end }], 실제로 추가된 개수를 돌려줌
async function commitEntries(items, task) {
  const count = items.reduce((n, it) => n + it.days.length, 0);
  // 한 번에 여러 개를 넣으면 같은 묶음(groupId)으로 저장 → 나중에 한꺼번에 수정/삭제 가능
  const groupId = count > 1 ? (editing?.groupId || newId()) : null;
  let entries = items.flatMap((it) =>
    it.days.map((day) => ({ id: newId(), groupId, day, start: it.start, end: it.end, task }))
  );

  // 새로 넣는 것끼리 겹치는지 확인
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      if (overlapMin(entries[i], entries[j]) > 0) {
        toast(`${DAYS[entries[i].day]} 시간이 서로 겹쳐요. 시간을 확인해주세요.`);
        return 0;
      }
    }
  }

  const ab = absorbSame(editing ? plans.filter((p) => !editing.ids.includes(p.id)) : plans, entries);
  const base = ab.base; entries = ab.entries; lastAbsorbed = ab.merged;
  const result = await resolveConflicts(base, entries);
  if (!result) return 0;
  remember();
  plans = result;
  saveData();
  render();
  return entries.filter((x) => result.includes(x)).length;
}

// ===== 블록 색 직접 고르기 (고르지 않으면 자동) =====
let pickedColor = null, pickAuto = true;
const COLOR_NAMES = ['코발트','주황','핑크','초록','노랑','보라','남색','하늘','빨강','연두','인디고','귤색','라즈베리','민트','갈색','레몬','파랑','연어','숲','라벤더','회청','청록','벽돌','연보라','진청록','연분홍','진보라','연초록','와인','살구','바다','올리브'];
// 팔레트는 색 계열별로 한 줄씩: 빨강·분홍 / 주황·노랑·초록 / 청록·파랑 / 보라·무채색
const COLOR_ORDER = [8,22,17,12,28,2,25,29, 1,11,4,15,31,9,27,18, 3,13,24,21,7,30,16,0, 10,23,5,26,19,14,20,6];
const cpBox = $('color-pick');
if (cpBox) {
  cpBox.innerHTML =
    `<button type="button" class="cp-trigger" id="cp-trigger" aria-haspopup="true" aria-expanded="false" aria-controls="cp-pop">` +
      `<span class="cp-chip" id="cp-chip"></span><span class="cp-name" id="cp-name"></span>` +
      `<svg class="cp-caret" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>` +
    `</button>` +
    `<div class="cp-pop" id="cp-pop" hidden>` +
      `<button type="button" class="cp-auto" data-cp="auto" role="radio"><span class="cp-auto-dot"></span><span><b>자동</b><small>새 할 일마다 겹치지 않는 색을 골라 줘요</small></span></button>` +
      `<div class="cp-grid" role="radiogroup" aria-label="블록 색">` +
        COLOR_ORDER.map((i) => `<button type="button" class="cp-sw" data-cp="${i}" role="radio" title="${COLOR_NAMES[i]}" aria-label="${COLOR_NAMES[i]}" style="--bg:${COLORS[i][0]};--fg:${COLORS[i][1]}"></button>`).join('') +
      `</div>` +
    `</div>`;
}
function renderColorPick() {
  if (!cpBox) return;
  const cur = taskIn.value.trim();
  const autoIdx = cur && cur in colorMap && !colorPinned[cur] ? colorMap[cur] : null;
  const shown = pickedColor != null ? pickedColor : autoIdx;
  const chip = $('cp-chip');
  chip.textContent = cur || '할 일';
  if (shown != null) { chip.style.background = COLORS[shown][0]; chip.style.color = COLORS[shown][1]; chip.classList.remove('cp-chip-auto'); }
  else { chip.style.background = ''; chip.style.color = ''; chip.classList.add('cp-chip-auto'); }
  $('cp-name').textContent = pickedColor != null ? COLOR_NAMES[pickedColor] : shown != null ? `자동 · ${COLOR_NAMES[shown]}` : '자동';
  cpBox.querySelectorAll('[data-cp]').forEach((b) => {
    const on = b.dataset.cp === 'auto' ? pickedColor == null : +b.dataset.cp === pickedColor;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
  });
}
function setPicked(i) { pickedColor = i == null || !(i >= 0 && i < COLORS.length) ? null : i; pickAuto = pickedColor == null; renderColorPick(); }
function openColorPop(open) {
  const pop = $('cp-pop'), trig = $('cp-trigger'); if (!pop) return;
  pop.hidden = !open; trig.setAttribute('aria-expanded', String(open));
  if (open) (pop.querySelector('.on') || pop.querySelector('[data-cp]')).focus();
}
cpBox?.addEventListener('click', (e) => {
  if (e.target.closest('#cp-trigger')) { openColorPop($('cp-pop').hidden); return; }
  const b = e.target.closest('[data-cp]'); if (!b) return;
  setPicked(b.dataset.cp === 'auto' ? null : +b.dataset.cp);
  openColorPop(false); $('cp-trigger').focus();
});
cpBox?.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('cp-pop').hidden) { e.preventDefault(); openColorPop(false); $('cp-trigger').focus(); return; }
  const sw = e.target.closest('.cp-sw'); if (!sw) return;
  const list = [...cpBox.querySelectorAll('.cp-sw')], i = list.indexOf(sw);
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 8, ArrowUp: -8 }[e.key];
  if (step) { e.preventDefault(); const n = list[i + step]; if (n) n.focus(); }
});
document.addEventListener('click', (e) => { if (cpBox && !cpBox.contains(e.target) && !$('cp-pop').hidden) openColorPop(false); });
taskIn.addEventListener('input', renderColorPick);
renderColorPick();

// ===== 폼으로 추가 / 수정 =====
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  slots.forEach((s) => { s.startF.normalize(); s.endF.normalize(); });
  updatePreview();

  const task = taskIn.value.trim();
  if (!task) { taskIn.focus(); return toast('할 일을 입력해주세요.'); }
  const items = [];
  for (const [i, slot] of slots.entries()) {
    const r = readSlot(slot);
    if (r.error) return toast((slots.length > 1 ? `${i + 1}번째 시간: ` : '') + r.error);
    items.push(r);
  }

  if (editing) {
    const planned = items.flatMap((it) => it.days.map((day) => ({ day, start: it.start, end: it.end, task })));
    const ok = await showModal({
      title: '일정을 수정할까요?',
      body:
        `<div class="compare">` +
        `<div><b>기존</b>${describe(editing.old)}</div>` +
        `<div><b>변경</b>${describe(planned)}</div>` +
        `</div>`,
      buttons: [
        { label: '취소', value: false },
        { label: '수정하기', value: true, style: 'primary' },
      ],
    });
    if (!ok) return;
  }

  const prevColor = [colorMap[task], colorPinned[task]];
  if (pickedColor != null) { colorMap[task] = pickedColor; colorPinned[task] = true; }
  else if (editing && colorPinned[task] && pickedColor === null && pickAuto) { delete colorPinned[task]; delete colorMap[task]; }
  const rng = !editing && readRange();
  if (rng && rng.error) { restoreColor(); $('range-start').focus(); return toast(rng.error); }
  const added = rng ? await commitRange(items, task, rng) : await commitEntries(items, task);
  function restoreColor() { if (prevColor[0] === undefined) delete colorMap[task]; else colorMap[task] = prevColor[0]; if (prevColor[1]) colorPinned[task] = true; else delete colorPinned[task]; }
  if (!added) { if (prevColor[0] === undefined) delete colorMap[task]; else colorMap[task] = prevColor[0]; if (prevColor[1]) colorPinned[task] = true; else delete colorPinned[task]; return; }
  saveData(); render();

  const wasEdit = !!editing;
  resetForm();
  if (lastAbsorbed.length && !wasEdit) { const t = absorbedText(); lastAbsorbed = []; toast(rng ? `${rng.weeks.length}주에 추가 · ${t}` : t); taskIn.focus(); return; }
  lastAbsorbed = [];
  toast(wasEdit ? '수정했어요.' : rng ? `${rng.weeks.length}주(${fmtD(rng.start)} ~ ${fmtD(rng.end)})에 일정 ${added}개를 추가했어요.` : added > 1 ? `${added}개 일정을 추가했어요.` : '추가했어요.');
  taskIn.focus();
});

function startEdit(members, groupId) {
  editing = { ids: members.map((m) => m.id), groupId, old: members };
  taskIn.value = members[0].task;
  setPicked(colorPinned[members[0].task] ? colorMap[members[0].task] : null);
  form.querySelector('input[name="mode"][value="end"]').checked = true;

  // 같은 시간끼리 한 줄로 묶어서 보여줌 (예: 월·수 10:00–11:30 / 금 13:00–14:00)
  const byTime = new Map();
  members.forEach((m) => {
    const key = `${m.start}-${m.end}`;
    if (!byTime.has(key)) byTime.set(key, { start: m.start, end: m.end, days: [] });
    byTime.get(key).days.push(m.day);
  });
  clearSlots();
  byTime.forEach((t) => addSlot(t));

  $('range-field').hidden = true;
  $('form-title').textContent = '할 일 수정';
  $('submit-btn').textContent = '수정 저장';
  $('cancel-edit').classList.remove('hidden');
  updatePreview();
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  taskIn.focus({ preventScroll: true });
}

function resetForm() {
  editing = null;
  taskIn.value = '';
  setPicked(null);
  clearSlots();
  addSlot();
  $('form-title').textContent = '할 일 추가';
  $('range-field').hidden = false;
  $('submit-btn').textContent = '추가하기';
  if (typeof updateRangeHint === 'function') updateRangeHint();
  $('cancel-edit').classList.add('hidden');
  updatePreview();
}
$('cancel-edit').addEventListener('click', resetForm);

// ===== 큰 월 숫자 =====
// 숫자 길이에 맞게 입력칸 너비를 맞춤 (그래야 '월' 글자가 숫자 바로 옆에 붙음)
const monthMeasure = document.createElement('span');
monthMeasure.className = 'month-measure';
monthMeasure.setAttribute('aria-hidden', 'true');
monthIn.parentNode.appendChild(monthMeasure);
function fitMonth() {
  monthMeasure.textContent = monthIn.value || monthIn.placeholder;
  monthIn.style.width = monthMeasure.offsetWidth + 4 + 'px';
  // 2번째 장부터는 같은 월 숫자를 그대로 보여줌
  document.querySelectorAll('.js-month').forEach((el) => { el.textContent = monthIn.value || monthIn.placeholder; });
}
monthIn.placeholder = String(new Date().getMonth() + 1);
monthIn.value = month;
fitMonth();
document.fonts?.ready.then(fitMonth);
window.addEventListener('resize', fitMonth);
monthIn.addEventListener('input', () => {
  monthIn.value = monthIn.value.replace(/\D/g, '').slice(0, 2);
  const n = +monthIn.value;
  if (monthIn.value && (n < 1 || n > 12)) monthIn.value = monthIn.value.slice(0, -1);
  month = monthIn.value;
  fitMonth();
  saveData();
});

// ===== 계획표 그리기 (00:00 ~ 24:00 전체) =====
// 일정을 요일별 조각으로 나눔. 자정을 넘으면 다음날 00:00부터 이어서 그림
function segmentsOf(p) {
  if (p.end <= DAY_MIN) return [{ p, day: p.day, s: p.start, e: p.end }];
  return [
    { p, day: p.day, s: p.start, e: DAY_MIN },
    { p, day: (p.day + 1) % 7, s: 0, e: p.end - DAY_MIN },
  ];
}

// 같은 요일에 시간이 겹치는 일정은 옆으로 나란히 배치
function layoutDay(segs) {
  const sorted = [...segs].sort((a, b) => a.s - b.s || b.e - a.e);
  const out = [];
  let cluster = [], laneEnds = [], clusterEnd = -1;
  const flush = () => {
    cluster.forEach((c) => { c.cols = laneEnds.length; });
    out.push(...cluster);
    cluster = []; laneEnds = []; clusterEnd = -1;
  };
  for (const seg of sorted) {
    if (cluster.length && seg.s >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= seg.s);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(seg.e); }
    else laneEnds[lane] = seg.e;
    cluster.push({ ...seg, lane });
    clusterEnd = Math.max(clusterEnd, seg.e);
  }
  flush();
  return out;
}

// Display-only gap filling: true start/end labels and saved data remain unchanged.
function displaySegments(items){
 const segs=items.map(x=>({...x}));
 for(let day=0;day<7;day++){
 const arr=segs.filter(x=>x.day===day).sort((a,b)=>a.s-b.s||a.e-b.e);
 for(let i=0;i<arr.length-1;i++){const a=arr[i],b=arr[i+1];
 const pair=(isClassTask(a.p.task)&&b.p.task==='근로')||(a.p.task==='근로'&&isClassTask(b.p.task));
 if(pair&&a.e<b.s){const midpoint=(a.e+b.s)/2;a.e=midpoint;b.s=midpoint;}}
 }return segs;
}
function render() {
  const grid = $('grid');
  const wi = weekInfo(weekKey), today = keyOfDate(new Date());
  let html = `<div class="g-head g-corner"></div>` + SHORT.map((d, i) => {
    const dt = wi.dates[i], isToday = keyOfDate(dt) === today;
    return `<div class="g-head${isToday ? ' today' : ''}">${d}<span class="g-date">${dt.getDate()}</span></div>`;
  }).join('');

  html += '<div class="g-time">';
  for (let h = 0; h < 24; h++) html += `<div class="g-hour">${pad(h)}:00</div>`;
  html += '</div>';

  const segs = displaySegments(plans.flatMap(segmentsOf));
  for (let d = 0; d < 7; d++) {
    html += `<div class="g-day" data-day="${d}">`;
    for (let h = 0; h < 24; h++) html += '<div class="g-slot"></div>';

    layoutDay(segs.filter((x) => x.day === d)).forEach(({ p, s, e, lane, cols }) => {
      const top = (s / DAY_MIN) * 100;
      const height = ((e - s) / DAY_MIN) * 100;
      const w = 100 / cols;
      const [bg, fg] = colorFor(p.task);
      const cls = 'block' + (e - s < 75 ? ' tiny' : '') + (cols > 1 ? ' overlap' : '') + (picked.has(p.id) ? ' selected' : '');
      html +=
        `<div class="block-pos" style="top:${top}%;height:${height}%;left:${lane * w}%;width:${w}%">` +
          `<div class="${cls}" data-id="${p.id}" role="button" tabindex="0" ` +
            `title="${escapeHtml(`${p.task} ${rangeText(p)}`)}" style="background:${bg};color:${fg}">` +
            `<b>${escapeHtml(p.task)}</b><small>${shortRange(p)}</small>` +
          `</div>` +
        `</div>`;
    });
    html += '</div>';
  }
  grid.innerHTML = html;
  if ($('week-title')) updateWeekUI();
}

// ===== 일정 블록 클릭 → 수정 / 삭제 =====
async function onBlock(id) {
  const p = plans.find((x) => x.id === id);
  if (!p) return;
  const group = p.groupId ? plans.filter((x) => x.groupId === p.groupId) : [p];

  const action = await showModal({
    title: p.task,
    body:
      `<p>${DAYS[p.day]} ${rangeText(p)} (${durText(p.end - p.start)})</p>` +
      (group.length > 1 ? `<p class="muted-text">같이 추가한 일정: ${describeTimes(group)}</p>` : ''),
    buttons: [
      { label: '닫기', value: null },
      { label: '삭제', value: 'del', style: 'danger' },
      { label: '수정', value: 'edit', style: 'primary' },
    ],
  });
  if (!action) return;

  let scope = [p];
  if (group.length > 1) {
    const s = await showModal({
      title: action === 'edit' ? '어떤 일정을 수정할까요?' : '어떤 일정을 삭제할까요?',
      body: `<p><b>${escapeHtml(p.task)}</b>은(는) ${describeTimes(group)}에 같이 추가한 일정이에요.</p>`,
      buttons: [
        { label: `${DAYS[p.day]}만`, value: 'one' },
        { label: `같이 추가한 일정 전체 (${group.length}개)`, value: 'all', style: action === 'del' ? 'danger' : 'primary' },
        { label: '취소', value: null },
      ],
      stacked: true,
    });
    if (!s) return;
    if (s === 'all') scope = group;
  }

  if (action === 'edit') return startEdit(scope, scope.length > 1 ? p.groupId : null);
  deletePlans(scope.map((x) => x.id));
}

// 일정 지우기 (⌘Z로 되돌릴 수 있으니 한 번 더 묻지 않음)
function deletePlans(ids) {
  const gone = new Set(ids);
  remember();
  plans = plans.filter((x) => !gone.has(x.id));
  ids.forEach((id) => picked.delete(id));
  if (editing && editing.ids.some((eid) => gone.has(eid))) resetForm();
  saveData();
  render();
  toast((ids.length > 1 ? `${ids.length}개 일정을 삭제했어요.` : '삭제했어요.') + ' ⌘Z로 되돌릴 수 있어요.');
}

// ===== 일정 선택 (클릭: 하나 선택, Shift+클릭: 여러 개 선택) =====
let picked = new Set();
function showPicked() {
  [...picked].forEach((id) => { if (!plans.some((p) => p.id === id)) picked.delete(id); });
  $('grid').querySelectorAll('.block').forEach((b) => b.classList.toggle('selected', picked.has(b.dataset.id)));
}
function clearPicked() {
  if (!picked.size) return;
  picked.clear();
  showPicked();
}

// 여러 개 선택한 상태에서 우클릭했을 때
async function onPicked() {
  const items = plans.filter((p) => picked.has(p.id)).sort((a, b) => a.day - b.day || a.start - b.start);
  const sameTask = items.every((p) => p.task === items[0].task);
  const action = await showModal({
    title: `선택한 일정 ${items.length}개`,
    body: `<ul class="conflicts">${items.map((p) => `<li>${DAYS[p.day]} ${rangeText(p)} <b>${escapeHtml(p.task)}</b></li>`).join('')}</ul>` +
      (sameTask ? '' : '<p class="muted-text">할 일이 서로 달라서 한꺼번에 수정할 수는 없어요.</p>'),
    buttons: [
      { label: '닫기', value: null },
      { label: '모두 삭제', value: 'del', style: 'danger' },
      ...(sameTask ? [{ label: '같이 수정', value: 'edit', style: 'primary' }] : []),
    ],
  });
  if (action === 'del') deletePlans(items.map((p) => p.id));
  if (action === 'edit') {
    const gid = items.every((p) => p.groupId && p.groupId === items[0].groupId) ? items[0].groupId : null;
    startEdit(items, gid);
  }
}

// ===== 빈 칸 클릭·드래그 → 그 시간에 바로 추가 =====
// days: 고른 요일들, start/end: 분 단위 시간
async function quickAdd(days, start, end) {
  let saved = null; // 입력이 잘못돼서 다시 열 때 쓰던 값 유지

  for (;;) {
    let qs, qe;
    const ok = await showModal({
      title: `${daysText(days)}에 일정 추가`,
      body:
        `<div class="qa-row"><div class="qa-start">${timeFieldHTML('시작')}</div><div class="qa-end">${timeFieldHTML('종료')}</div></div>` +
        `<label class="field"><span class="label">할 일</span>` +
          `<input type="text" id="qa-task" maxlength="40" value="${escapeHtml(saved?.task || '')}"></label>`,
      buttons: [
        { label: '취소', value: false },
        { label: '추가하기', value: true, style: 'primary' },
      ],
      onOpen: (body, box) => {
        const qt = body.querySelector('#qa-task');
        qs = new TimeField(body.querySelector('.qa-start .tfield'), { next: () => qe.input });
        qe = new TimeField(body.querySelector('.qa-end .tfield'), { next: () => qt });
        linkFields(qs, qe);
        qs.set(start);
        qe.set(end);
        if (saved) {
          qs.input.value = saved.s; qs.setAp(saved.sAp);
          qe.input.value = saved.e; qe.setAp(saved.eAp);
        }
        qt.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); box.querySelector('.primary').click(); }
        });
        qt.focus();
      },
    });
    if (!ok) return;

    qs.normalize(); qe.normalize();
    const t = computeRange(qs, qe);
    const task = $('qa-task').value.trim();
    saved = { task: $('qa-task').value, s: qs.input.value, sAp: qs.ap, e: qe.input.value, eAp: qe.ap };
    if (t.error) { toast(t.error); continue; }
    if (!task) { toast('할 일을 입력해주세요.'); continue; }

    const prevEditing = editing;
    editing = null; // 폼에서 수정 중이던 것과 섞이지 않게
    const added = await commitEntries([{ days, start: t.start, end: t.end }], task);
    editing = prevEditing;
    if (added) toast(lastAbsorbed.length ? absorbedText() : added > 1 ? `${added}개 일정을 추가했어요.` : '추가했어요.');
    lastAbsorbed = [];
    return;
  }
}

// 좌우로 드래그하면 여러 요일, 위아래로 드래그하면 그만큼의 시간이 선택됨 (30분 단위)
const SLOT = 30;
const SLOTS = DAY_MIN / SLOT;
let drag = null;

// 마우스 위치 → { day, slot }
function cellAt(e, rects) {
  let day = rects.findIndex((r) => e.clientX < r.right);
  if (day === -1) day = 6;
  const r = rects[0];
  const ratio = Math.min(Math.max((e.clientY - r.top) / r.height, 0), 0.9999);
  return { day, slot: Math.floor(ratio * SLOTS) };
}

function dragRange({ a, b }) {
  const d1 = Math.min(a.day, b.day), d2 = Math.max(a.day, b.day);
  return {
    days: Array.from({ length: d2 - d1 + 1 }, (_, i) => d1 + i),
    start: Math.min(a.slot, b.slot) * SLOT,
    end: (Math.max(a.slot, b.slot) + 1) * SLOT,
  };
}

function clearSelection() {
  $('grid').querySelectorAll('.drag-sel').forEach((el) => el.remove());
}
function drawSelection() {
  clearSelection();
  const { days, start, end } = dragRange(drag);
  const cols = $('grid').querySelectorAll('.g-day');
  days.forEach((d, i) => {
    const el = document.createElement('div');
    el.className = 'drag-sel';
    el.style.top = (start / DAY_MIN) * 100 + '%';
    el.style.height = ((end - start) / DAY_MIN) * 100 + '%';
    if (i === 0) el.textContent = `${toHM(start)}–${timeValue(end)}`;
    cols[d].appendChild(el);
  });
}

const gridEl = $('grid');
// 휴대폰(터치): 손가락으로 끌면 화면이 스크롤되고, 빈 칸을 톡 누르면 1시간 추가
let touchTap = null, lastPointerType = 'mouse';
gridEl.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType || 'mouse'; }, true);
gridEl.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || e.target.closest('.block') || !e.target.closest('.g-day')) return;
  touchTap = { x: e.clientX, y: e.clientY, t: Date.now() };
});
gridEl.addEventListener('pointerup', (e) => {
  if (e.pointerType !== 'touch' || !touchTap) return;
  const t = touchTap; touchTap = null;
  if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10 || Date.now() - t.t > 600) return;
  if (!e.target.closest('.g-day') || e.target.closest('.block')) return;
  const rects = [...gridEl.querySelectorAll('.g-day')].map((c) => c.getBoundingClientRect());
  const cell = cellAt(e, rects);
  drag = { rects, a: cell, b: cell, moved: false };
  drawSelection();
  drag = null;
  const start = cell.slot * SLOT;
  quickAdd([cell.day], start, Math.min(DAY_MIN, start + 60)).finally(clearSelection);
});
gridEl.addEventListener('pointercancel', () => { touchTap = null; });
gridEl.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  if (e.button !== 0 || e.target.closest('.block') || !e.target.closest('.g-day')) return;
  e.preventDefault();
  if (!e.shiftKey) clearPicked();
  const rects = [...gridEl.querySelectorAll('.g-day')].map((c) => c.getBoundingClientRect());
  const cell = cellAt(e, rects);
  drag = { rects, a: cell, b: cell, moved: false };
  gridEl.setPointerCapture(e.pointerId);
  drawSelection();
});
gridEl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const cell = cellAt(e, drag.rects);
  if (cell.day === drag.b.day && cell.slot === drag.b.slot) return;
  drag.b = cell;
  drag.moved = true;
  drawSelection();
});
gridEl.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'touch' || !drag) return;
  const d = drag;
  drag = null;
  const range = dragRange(d);
  const single = !d.moved || (d.a.day === d.b.day && d.a.slot === d.b.slot);
  // 그냥 클릭하면 1시간, 드래그하면 드래그한 만큼
  const end = single ? range.start + 60 : range.end;
  quickAdd(range.days, range.start, end).finally(clearSelection);
});
gridEl.addEventListener('pointercancel', () => { drag = null; clearSelection(); });

// 일정 좌클릭 → 선택 (Shift를 누르고 클릭하면 여러 개 선택/해제)
gridEl.addEventListener('click', (e) => {
  const block = e.target.closest('.block');
  if (!block) return;
  const id = block.dataset.id;
  if (lastPointerType === 'touch') { picked = new Set([id]); showPicked(); onBlock(id); return; }
  if (e.shiftKey) {
    if (picked.has(id)) picked.delete(id);
    else picked.add(id);
  } else {
    picked = new Set([id]);
  }
  showPicked();
});

// ===== 일정을 마우스로 끌어서 다른 요일·시간으로 옮기기 (30분 단위) =====
// 여러 개를 골라 둔 상태(Shift+클릭·우클릭 상자)에서 그중 하나를 끌면 같이 옮겨져요
let mdrag = null, mdragClick = false;
gridEl.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' || e.button !== 0) return;
  const block = e.target.closest('.block'); if (!block) return;
  const id = block.dataset.id;
  const ids = picked.has(id) && picked.size > 1 ? [...picked] : [id];
  const items = ids.map((i) => plans.find((x) => x.id === i)).filter(Boolean);
  if (!items.length) return;
  e.preventDefault();
  const rects = [...gridEl.querySelectorAll('.g-day')].map((c) => c.getBoundingClientRect());
  mdrag = { rects, a: cellAt(e, rects), x0: e.clientX, y0: e.clientY, moved: false, orig: items.map((p) => ({ p, day: p.day, start: p.start, end: p.end })) };
});
function mdragApply(dd, ds) {
  for (const o of mdrag.orig) {
    const dur = o.end - o.start;
    const start = Math.min(Math.max(0, o.start + ds * SLOT), DAY_MIN - SLOT);
    o.p.day = Math.min(6, Math.max(0, o.day + dd));
    o.p.start = start; o.p.end = start + dur;
  }
}
document.addEventListener('pointermove', (e) => {
  if (!mdrag) return;
  if (!mdrag.moved && Math.hypot(e.clientX - mdrag.x0, e.clientY - mdrag.y0) < 6) return;
  mdrag.moved = true;
  const c = cellAt(e, mdrag.rects);
  const dd = c.day - mdrag.a.day, ds = c.slot - mdrag.a.slot;
  if (dd === mdrag.dd && ds === mdrag.ds) return;
  mdrag.dd = dd; mdrag.ds = ds;
  mdragApply(dd, ds);
  render();
  gridEl.classList.add('moving');
  mdrag.orig.forEach((o) => gridEl.querySelector(`.block[data-id="${o.p.id}"]`)?.classList.add('dragging'));
});
document.addEventListener('pointerup', () => {
  if (!mdrag) return;
  const d = mdrag; mdrag = null; gridEl.classList.remove('moving');
  if (!d.moved) return;                         // 그냥 누른 것 → 원래대로 선택
  mdragClick = true; setTimeout(() => { mdragClick = false; }, 300);
  if (!d.dd && !d.ds) { render(); return; }
  // 되돌리기용으로 원래 자리를 먼저 기억
  const now = d.orig.map((o) => ({ day: o.p.day, start: o.p.start, end: o.p.end }));
  d.orig.forEach((o) => { o.p.day = o.day; o.p.start = o.start; o.p.end = o.end; });
  remember();
  d.orig.forEach((o, i) => Object.assign(o.p, now[i]));
  saveData(); render();
  const p = d.orig[0].p;
  toast(d.orig.length > 1 ? `${d.orig.length}개 일정을 옮겼어요.` : `${SHORT[p.day]} ${shortRange(p)}로 옮겼어요.`);
});
gridEl.addEventListener('click', (e) => { if (mdragClick && e.target.closest('.block')) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);

// ===== 우클릭한 채 끌기 → 상자에 닿은 일정 모두 선택 =====
let rsel = null, suppressCtx = false;
function lassoRect(r) {
  return { left: Math.min(r.x0, r.x1), right: Math.max(r.x0, r.x1), top: Math.min(r.y0, r.y1), bottom: Math.max(r.y0, r.y1) };
}
function lassoHits(r) {
  const L = lassoRect(r);
  return [...gridEl.querySelectorAll('.block')].filter((b) => {
    const q = b.getBoundingClientRect();
    return q.left < L.right && q.right > L.left && q.top < L.bottom && q.bottom > L.top;
  }).map((b) => b.dataset.id);
}
function drawLasso(r) {
  let el = $('lasso');
  if (!el) { el = document.createElement('div'); el.id = 'lasso'; el.className = 'lasso'; document.body.appendChild(el); }
  const L = lassoRect(r);
  Object.assign(el.style, { left: L.left + 'px', top: L.top + 'px', width: L.right - L.left + 'px', height: L.bottom - L.top + 'px' });
  const hits = new Set(lassoHits(r));
  gridEl.querySelectorAll('.block').forEach((b) => b.classList.toggle('selected', hits.has(b.dataset.id) || (r.add && picked.has(b.dataset.id))));
}
gridEl.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' || e.button !== 2 || !e.target.closest('.g-day')) return;
  // 누른 순간 아래 있던 일정을 기억 (끌기 중에는 이벤트가 계획표 전체로 와서 일정을 알 수 없음)
  rsel = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, moved: false, ctx: false, block: e.target.closest('.block')?.dataset.id || null, add: e.shiftKey };
  gridEl.setPointerCapture(e.pointerId);
});
gridEl.addEventListener('pointermove', (e) => {
  if (!rsel) return;
  rsel.x1 = e.clientX; rsel.y1 = e.clientY;
  if (!rsel.moved && Math.hypot(rsel.x1 - rsel.x0, rsel.y1 - rsel.y0) < 6) return;
  rsel.moved = true;
  drawLasso(rsel);
});
gridEl.addEventListener('pointerup', (e) => {
  if (!rsel || e.button !== 2) return;
  const r = rsel; rsel = null;
  $('lasso')?.remove();
  if (r.moved) {
    // 윈도우 등에서는 손을 뗀 뒤에 메뉴 이벤트가 오므로 잠깐 막음
    suppressCtx = true; setTimeout(() => { suppressCtx = false; }, 400);
    const hits = lassoHits(r);
    picked = r.add ? new Set([...picked, ...hits]) : new Set(hits);
    showPicked();
    if (!picked.size) return toast('상자 안에 일정이 없어요.');
    if (picked.size === 1) onBlock([...picked][0]); else onPicked();
  } else if (r.ctx && r.block) {
    // 맥처럼 누르는 순간 메뉴 이벤트가 오는 경우: 끌지 않았으면 원래대로 그 일정 메뉴
    openBlockMenu(r.block);
  }
});
gridEl.addEventListener('pointercancel', () => { if (rsel) { rsel = null; $('lasso')?.remove(); showPicked(); } });
function openBlockMenu(id) {
  if (!picked.has(id)) { picked = new Set([id]); showPicked(); }
  if (picked.size > 1) onPicked();
  else onBlock(id);
}

// 일정 우클릭 → 수정/삭제 메뉴
gridEl.addEventListener('contextmenu', (e) => {
  if (rsel) { e.preventDefault(); rsel.ctx = true; return; }
  if (suppressCtx) { e.preventDefault(); return; }
  const block = e.target.closest('.block');
  if (!block) return;
  e.preventDefault();
  openBlockMenu(block.dataset.id);
});

gridEl.addEventListener('keydown', (e) => {
  const el = e.target.closest('.block');
  if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onBlock(el.dataset.id); }
});

// 선택한 일정: Delete/Backspace로 삭제, Esc로 선택 해제
document.addEventListener('keydown', (e) => {
  if (!picked.size || !$('modal').classList.contains('hidden')) return;
  if (e.target.matches?.('input, textarea') || e.target.isContentEditable) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deletePlans([...picked]); }
  if (e.key === 'Escape') clearPicked();
});

// 계획표 바깥을 누르면 선택 해제
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#grid') && !e.target.closest('#modal')) clearPicked();
});

$('clear-all').addEventListener('click', async () => {
  if (!plans.length) return toast('삭제할 일정이 없어요.');
  const ok = await showModal({
    title: '이 주의 일정을 모두 삭제할까요?',
    body: `<p>${weekInfo(weekKey).range} 일정 ${plans.length}개가 지워져요. 다른 주는 그대로예요. 지운 뒤에도 ⌘Z로 되돌릴 수 있어요.</p>`,
    buttons: [
      { label: '취소', value: false },
      { label: '전체 삭제', value: true, style: 'danger' },
    ],
  });
  if (!ok) return;
  remember();
  plans = [];
  resetForm();
  saveData();
  render();
  toast('모두 삭제했어요.');
});

// ===== 이미지 / PDF 저장 (A4 가로) =====
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const EXPORT_W = 1684; // A4 가로 비율(297:210) 기준 크기
const EXPORT_H = 1191;

// 저장할 페이지: 1) 주간 계획 2) 할 일 3~) 만다라트
function exportPages() {
  return [
    { el: $('sheet'), name: '주간계획' },
    { el: $('todo-sheet'), name: '할일' },
    ...mandals.map((m, i) => ({ el: $('mandal-' + m.id), name: '만다라트' + (mandals.length > 1 ? i + 1 : '') })),
  ];
}
function updatePageCount() {
  const n = 2 + mandals.length;
  $('save-png').textContent = `이미지 저장 (${n}장)`;
  $('save-pdf').textContent = `PDF 저장 (${n}쪽)`;
}

async function captureSheet(el) {
  if (!window.html2canvas) throw new Error('html2canvas 없음');
  if (document.fonts?.ready) await document.fonts.ready; // 글꼴이 다 불러와진 뒤에 캡처
  return html2canvas(el, {
    scale: 2,
    backgroundColor: '#ffffff',
    width: EXPORT_W,
    height: EXPORT_H,
    windowWidth: EXPORT_W + 200,
    windowHeight: EXPORT_H + 200,
    onclone: (doc) => {
      doc.querySelectorAll('[role=tabpanel]').forEach(p => p.hidden = false);
      doc.querySelectorAll('.block.selected').forEach((b) => b.classList.remove('selected')); // 선택 표시는 빼고 저장
      const sheet = doc.getElementById(el.id);
      sheet.classList.add('exporting');
      Object.assign(sheet.style, { width: EXPORT_W + 'px', height: EXPORT_H + 'px', border: '0', borderRadius: '0' });
      const wrap = sheet.closest('.sheet-wrap');
      if (wrap) wrap.style.overflow = 'visible';
      const input = doc.getElementById('month'); // 입력칸은 글자로 바꿔서 깔끔하게 저장
      if (input && sheet.contains(input)) {
        const span = doc.createElement('span');
        span.className = 'month-value';
        span.textContent = monthIn.value || monthIn.placeholder;
        span.style.width = 'auto';
        input.replaceWith(span);
      }
    },
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const toBlob = (canvas) => new Promise((r) => canvas.toBlob(r));

$('save-png').addEventListener('click', async () => {
  try {
    const pages = exportPages();
    for (const [i, pg] of pages.entries()) {
      const canvas = await captureSheet(pg.el);
      download(await toBlob(canvas), `myplan-${i + 1}-${pg.name}.png`);
      await wait(300); // 여러 파일을 연달아 받을 때 브라우저가 놓치지 않게
    }
    toast(`이미지 ${pages.length}장을 저장했어요.`);
  } catch {
    toast('이미지 저장에 실패했어요. 인터넷 연결을 확인해주세요.');
  }
});

$('save-pdf').addEventListener('click', async () => {
  try {
    if (!window.jspdf) throw new Error('jsPDF 없음');
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pages = exportPages();
    for (const [i, pg] of pages.entries()) {
      const canvas = await captureSheet(pg.el);
      if (i > 0) pdf.addPage('a4', 'landscape');
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 297, 210); // A4 가로 한 장에 꽉 차게
    }
    pdf.save('myplan.pdf');
    toast(`PDF ${pages.length}쪽을 저장했어요.`);
  } catch {
    toast('PDF 저장에 실패했어요. 인터넷 연결을 확인해주세요.');
  }
});

// ===== 백업 / 불러오기 =====
$('backup').addEventListener('click', () => {
  stashWeek();
  const data = JSON.stringify({ version: 2, month, plans, weeks, colors: colorMap, pinned: colorPinned, todos, mandals, meals: window.myPlanMeals?.getData() }, null, 2);
  download(new Blob([data], { type: 'application/json' }), 'myplan-backup.json');
  toast('백업 파일을 저장했어요.');
});

$('restore').addEventListener('click', () => $('restore-file').click());

$('restore-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  importBackupText(await file.text());
});

// 백업 파일과 링크(cloud.js) 모두 이 함수로 불러와요.
async function importBackupText(text) {
  try {
    const raw = JSON.parse(text);
    let data, m = '', colors = {}, pins = {}, tds = [], mds = [], wks = null;
    if (Array.isArray(raw)) {                 // 예전 버전 백업
      if (!raw.every((p) => isValidPlan({ ...p, day: (p.day + 1) % 7, groupId: null }))) throw new Error();
      data = migrateV1(raw);
    } else if (raw && Array.isArray(raw.plans) && raw.plans.every(isValidPlan)) {
      data = raw.plans;
      m = typeof raw.month === 'string' ? raw.month.replace(/\D/g, '').slice(0, 2) : '';
      if (raw.colors && typeof raw.colors === 'object') colors = raw.colors;
      if (raw.pinned && typeof raw.pinned === 'object') pins = raw.pinned;
      if (Array.isArray(raw.todos)) tds = raw.todos.filter(isValidTodo);
      if (Array.isArray(raw.mandals)) mds = raw.mandals.filter(isValidMandal);
      if (raw.weeks) wks = cleanWeeks(raw.weeks);
    } else {
      throw new Error('형식 오류');
    }

    const ok = await showModal({
      title: '백업 파일을 불러올까요?',
      body: `<p>${wks && Object.keys(wks).length ? `${Object.keys(wks).length}주 분량의 일정` : `일정 ${data.length}개(이번 주로)`}, 할 일 ${tds.length}개, 만다라트 ${mds.length}개를 불러와요. 지금 있는 내용은 모두 바뀌어요.</p>`,
      buttons: [
        { label: '취소', value: false },
        { label: '불러오기', value: true, style: 'primary' },
      ],
    });
    if (!ok) return;
    remember();
    if (raw.meals && window.myPlanMeals) window.myPlanMeals.importData(raw.meals);
    if (wks && Object.keys(wks).length) { weeks = wks; plans = weeks[weekKey] || []; }
    else { weeks = {}; plans = data; }
    month = m;
    colorMap = colors;
    colorPinned = pins;
    todos = tds;
    mandals = mds;
    monthIn.value = m;
    fitMonth();
    resetForm();
    saveData();
    render();
    renderTodos();
    renderMandals();
    toast('불러왔어요.');
  } catch {
    toast('올바른 백업 파일이 아니에요.');
  }
}
window.myPlanImportText = importBackupText;

// ===== 할 일 목록 (저장할 때 2번째 장) =====
const TODO_ROWS = 16; // 기본: 2줄 × 16칸 (빈 칸은 손으로 적을 수 있게 줄만 그려둠)

function renderTodos() {
  const list = $('todo-list');
  const dense = todos.length > TODO_ROWS * 2;   // 많아지면 3줄로
  const cols = dense ? 3 : 2;
  const rows = dense ? Math.max(20, Math.ceil(todos.length / 3)) : TODO_ROWS;
  list.classList.toggle('dense', dense);
  list.style.setProperty('--cols', cols);
  list.style.setProperty('--rows', rows);

  // 급한 순서: 안 끝난 일 중 기한 빠른 것 → 기한 없는 것 → 끝낸 일
  const order = todos.map((t, i) => ({ t, i, d: t.done ? null : daysLeft(t.due) }))
    .sort((a, b) => (a.t.done - b.t.done) || ((a.d ?? 1e9) - (b.d ?? 1e9)) || (a.i - b.i));
  let html = order.map(({ t, d }) => {
    const lv = t.done || d == null ? '' : urgency(d);
    const due = t.due ? dueParts(t.due, d, t.done) : null;
    return `<div class="todo-item${t.done ? ' done' : ''}${lv ? ' u-' + lv : ''}${t.due ? ' has-due' : ''}" data-id="${t.id}">` +
      `<button type="button" class="todo-check" aria-label="${t.done ? '완료 취소' : '완료'}" aria-pressed="${t.done}"></button>` +
      `<span class="todo-text" title="눌러서 고치기">${escapeHtml(t.text)}</span>` +
      `<span class="todo-due-wrap">` +
        `<span class="todo-due${due ? '' : ' empty'}" title="${due ? escapeHtml(due.title) + ' · 눌러서 바꾸기' : '기한 정하기'}">${due ? escapeHtml(due.label) : '＋기한'}</span>` +
        `<input type="date" class="todo-due-input" value="${t.due || ''}" aria-label="${escapeHtml(t.text)} 기한">` +
      `</span>` +
      `<button type="button" class="todo-del" aria-label="삭제" title="삭제">×</button>` +
    `</div>`;
  }).join('');
  for (let i = todos.length; i < cols * rows; i++) {
    html += '<div class="todo-item blank"><span class="todo-check"></span><span class="todo-text"></span></div>';
  }
  list.innerHTML = html;

  const done = todos.filter((t) => t.done).length;
  const open = todos.filter((t) => !t.done && t.due).map((t) => daysLeft(t.due));
  const over = open.filter((d) => d < 0).length, soon = open.filter((d) => d >= 0 && d <= 1).length;
  $('todo-progress').innerHTML = todos.length
    ? `<b>${done}</b> / ${todos.length} 완료` + (over ? `<br><span class="todo-alert over">기한 지남 ${over}</span>` : '') + (soon ? `${over ? ' ' : '<br>'}<span class="todo-alert soon">오늘·내일 ${soon}</span>` : '')
    : '';
}

// ===== 할 일 기한 =====
const todayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
function daysLeft(due) {
  if (!due) return null;
  const [y, m, d] = due.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d) - todayStart()) / 86400000);
}
// 남은 날짜에 따라 단계: 지남 > 오늘 > 내일 > 3일 안 > 일주일 안 > 여유
const urgency = (d) => (d < 0 ? 'over' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : d <= 3 ? 'soon' : d <= 7 ? 'week' : 'later');
function dueParts(due, d, done) {
  const [y, m, dd] = due.split('-').map(Number);
  const dt = new Date(y, m - 1, dd), md = `${m}.${dd}(${'일월화수목금토'[dt.getDay()]})`;
  const rel = done ? '' : d < 0 ? `${-d}일 지남` : d === 0 ? '오늘까지' : d === 1 ? '내일까지' : `D-${d}`;
  return { label: rel ? `${rel} · ${md}` : md, title: `${y}년 ${md}까지` };
}

$('todo-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('todo-input');
  const text = input.value.trim();
  if (!text) return;
  remember();
  const due = $('todo-due-new').value;
  todos.push({ id: newId(), text, done: false, ...(due ? { due } : {}) });
  input.value = '';
  $('todo-due-new').value = ''; syncNewDue();
  saveData();
  renderTodos();
});

function editTodo(item) {
  const t = todos.find((x) => x.id === item.dataset.id);
  const span = item.querySelector('.todo-text');
  const input = document.createElement('input');
  input.className = 'todo-edit';
  input.value = t.text;
  input.maxLength = 60;
  span.replaceWith(input);
  input.focus();
  input.select();
  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    const text = input.value.trim();
    if (save && text !== t.text) {
      remember();
      if (text) t.text = text;
      else todos = todos.filter((x) => x !== t); // 다 지우면 삭제
      saveData();
    }
    renderTodos();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

$('todo-list').addEventListener('click', (e) => {
  const item = e.target.closest('.todo-item');
  if (!item) return;
  if (item.classList.contains('blank')) return $('todo-input').focus();
  const t = todos.find((x) => x.id === item.dataset.id);
  if (!t) return;
  if (e.target.closest('.todo-check')) {
    remember();
    t.done = !t.done;
    saveData();
    renderTodos();
  } else if (e.target.closest('.todo-del')) {
    remember();
    todos = todos.filter((x) => x !== t);
    saveData();
    renderTodos();
    toast('삭제했어요. ⌘Z로 되돌릴 수 있어요.');
  } else if (e.target.closest('.todo-text')) {
    editTodo(item);
  }
});
// 기한 고르기: 칩 위에 투명한 날짜 칸이 덮여 있어서 누르면 달력이 열림
$('todo-list').addEventListener('click', (e) => {
  const inp = e.target.closest('.todo-due-input');
  if (inp) { try { inp.showPicker?.(); } catch { /* 일부 브라우저는 직접 열림 */ } }
});
$('todo-list').addEventListener('change', (e) => {
  const inp = e.target.closest('.todo-due-input'); if (!inp) return;
  const t = todos.find((x) => x.id === inp.closest('.todo-item').dataset.id); if (!t) return;
  const v = inp.value;
  if ((t.due || '') === v) return;
  remember();
  if (v) t.due = v; else delete t.due;
  saveData(); renderTodos();
  toast(v ? `기한: ${dueParts(v, daysLeft(v), false).label}` : '기한을 지웠어요.');
});
// 새 할 일의 기한 칸
function syncNewDue() {
  const v = $('todo-due-new').value, lab = $('todo-due-new-label');
  lab.textContent = v ? dueParts(v, daysLeft(v), false).label : '기한 (선택)';
  lab.closest('.todo-due-new').classList.toggle('set', !!v);
  $('todo-due-clear').hidden = !v;
}
$('todo-due-new').addEventListener('change', syncNewDue);
$('todo-due-new').addEventListener('click', (e) => { try { e.target.showPicker?.(); } catch {} });
$('todo-due-clear').addEventListener('click', () => { $('todo-due-new').value = ''; syncNewDue(); });
// 자정이 지나면 D-day 다시 계산
setInterval(() => { if (!$('panel-todo').hidden) renderTodos(); }, 10 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') renderTodos(); });

// ===== 만다라트 (저장할 때 3번째 장부터) =====
// 9칸짜리 블록 9개. 가운데 블록(4번)의 가운데 칸이 핵심 목표, 그 주변 8칸이 세부 목표.
// 세부 목표는 바깥 블록의 가운데 칸에도 똑같이 나타나요(둘 중 어디서 고쳐도 같이 바뀜).
const SUB_COLORS = [0, 1, 2, 3, 4, 5, 7, 8].map((i) => COLORS[i]); // 세부 목표 8개 색

function cellKey(b, c) {
  // 바깥 블록의 가운데 칸은 가운데 블록의 세부 목표 칸과 같은 값
  return b !== 4 && c === 4 ? [4, b] : [b, c];
}
function cellHTML(m, b, c) {
  const [kb, kc] = cellKey(b, c);
  const text = m.cells[kb][kc];
  const isMain = b === 4 && c === 4;
  const isSub = !isMain && (b === 4 || c === 4);
  const k = b === 4 ? c : b;                       // 몇 번째 세부 목표인지
  const color = isSub ? SUB_COLORS[k < 4 ? k : k - 1] : null;
  const size = text.length > 26 ? ' tiny' : text.length > 14 ? ' small' : '';
  const cls = 'm-cell' + (isMain ? ' main' : isSub ? ' sub' : '') + size;
  const style = color ? ` style="background:${color[0]};color:${color[1]}"` : '';
  const ph = isMain ? '핵심 목표' : isSub ? '세부 목표' : '';
  return `<div class="${cls}"${style} contenteditable="true" spellcheck="false" data-b="${b}" data-c="${c}" data-ph="${ph}">${escapeHtml(text)}</div>`;
}

function renderMandals() {
  const box = $('mandal-list');
  box.innerHTML = mandals.map((m, i) => {
    let grid = '';
    for (let b = 0; b < 9; b++) {
      grid += '<div class="m-block">';
      for (let c = 0; c < 9; c++) grid += cellHTML(m, b, c);
      grid += '</div>';
    }
    return (
      `<div class="mandal-wrap" data-id="${m.id}">` +
        (mandals.length > 1 ? `<div class="mandal-bar"><button type="button" class="btn danger js-del-mandal">만다라트 ${i + 1} 삭제</button></div>` : '') +
        `<div class="sheet-wrap"><div class="sheet" id="mandal-${m.id}"><div class="sheet-inner">` +
          `<aside class="side">` +
            `<div class="month-big"><span class="month-value js-month"></span><span class="month-unit">월</span></div>` +
            `<h3 class="sheet-title">만다라트${mandals.length > 1 ? ' ' + (i + 1) : ''}</h3>` +
            `<p class="side-goal js-goal">${escapeHtml(m.cells[4][4])}</p>` +
          `</aside>` +
          `<div class="mandal">${grid}</div>` +
        `</div></div></div>` +
      `</div>`
    );
  }).join('');
  $('mandal-empty').classList.toggle('hidden', mandals.length > 0);
  const topDel = $('del-mandal-top');
  if (topDel) { topDel.hidden = mandals.length !== 1; topDel.dataset.id = mandals.length === 1 ? mandals[0].id : ''; }
  fitMonth();
  updatePageCount();
}

$('add-mandal').addEventListener('click', () => {
  remember();
  mandals.push({ id: newId(), cells: Array.from({ length: 9 }, () => Array(9).fill('')) });
  saveData();
  renderMandals();
  const last = $('mandal-list').lastElementChild;
  last.scrollIntoView({ behavior: 'smooth', block: 'start' });
  last.querySelector('.m-cell.main').focus({ preventScroll: true });
  toast(`만다라트를 추가했어요. 이제 ${2 + mandals.length}장으로 저장돼요.`);
});

let mandalSaveTimer;
$('mandal-list').addEventListener('input', (e) => {
  const cell = e.target.closest('.m-cell');
  if (!cell) return;
  const wrap = cell.closest('.mandal-wrap');
  const m = mandals.find((x) => x.id === wrap.dataset.id);
  if (!m) return;
  if (!cell.textContent) cell.innerHTML = '';           // 다 지우면 안내 문구가 다시 보이게
  const text = cell.textContent.replace(/\s+/g, ' ');
  const b = +cell.dataset.b, c = +cell.dataset.c;
  const [kb, kc] = cellKey(b, c);
  m.cells[kb][kc] = text;

  // 세부 목표는 짝이 되는 칸도 같이 바꿈
  const twin = b === 4 && c !== 4 ? [c, 4] : b !== 4 && c === 4 ? [4, b] : null;
  if (twin) {
    const other = wrap.querySelector(`.m-cell[data-b="${twin[0]}"][data-c="${twin[1]}"]`);
    if (other) other.textContent = text;
  }
  if (b === 4 && c === 4) wrap.querySelector('.js-goal').textContent = text;
  [cell, twin && wrap.querySelector(`.m-cell[data-b="${twin[0]}"][data-c="${twin[1]}"]`)].forEach((el) => {
    if (!el) return;
    el.classList.toggle('small', text.length > 14 && text.length <= 26);
    el.classList.toggle('tiny', text.length > 26);
  });

  clearTimeout(mandalSaveTimer);
  mandalSaveTimer = setTimeout(saveData, 300);
});

// 칸 안에서 Enter → 다음 칸으로, 붙여넣기는 글자만
$('mandal-list').addEventListener('keydown', (e) => {
  const cell = e.target.closest('.m-cell');
  if (!cell || e.key !== 'Enter') return;
  e.preventDefault();
  const cells = [...cell.closest('.mandal').querySelectorAll('.m-cell')];
  const next = cells[cells.indexOf(cell) + (e.shiftKey ? -1 : 1)];
  next?.focus();
});
$('mandal-list').addEventListener('paste', (e) => {
  if (!e.target.closest('.m-cell')) return;
  e.preventDefault();
  const text = (e.clipboardData?.getData('text/plain') || '').replace(/\s+/g, ' ');
  document.execCommand('insertText', false, text);
});

function deleteMandal(id) {
  remember();
  mandals = mandals.filter((m) => m.id !== id);
  saveData();
  renderMandals();
  toast('만다라트를 삭제했어요. ⌘Z로 되돌릴 수 있어요.');
}
$('mandal-list').addEventListener('click', (e) => {
  const del = e.target.closest('.js-del-mandal');
  if (del) deleteMandal(del.closest('.mandal-wrap').dataset.id);
});
$('del-mandal-top')?.addEventListener('click', (e) => { if (e.currentTarget.dataset.id) deleteMandal(e.currentTarget.dataset.id); });

// ===== 시작 =====
resetForm();
render();
renderTodos();
renderMandals();

// ===== 기간: 며칠부터 며칠까지 (선택) =====
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const fmtD = (d) => `${d.getMonth() + 1}.${d.getDate()}(${DOW[d.getDay()]})`;
const parseDateIn = (v) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return null; const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); };
// 빈칸이면 null(= 보고 있는 주만), 값이 있으면 {start, end, weeks} 또는 {error}
function readRange() {
  const a = $('range-start').value, b = $('range-end').value;
  if (!a && !b) return null;
  if (!a || !b) return { error: a ? '끝나는 날짜도 골라주세요.' : '시작 날짜도 골라주세요.' };
  let start = parseDateIn(a), end = parseDateIn(b);
  if (!start || !end) return { error: '날짜를 다시 골라주세요.' };
  if (end < start) [start, end] = [end, start];
  const weeksList = [];
  for (let k = weekKeyOf(start); k <= weekKeyOf(end); k = addWeeks(k, 1)) weeksList.push(k);
  if (weeksList.length > 60) return { error: '기간은 60주(약 1년)까지 정할 수 있어요.' };
  return { start, end, weeks: weeksList };
}
function updateRangeHint() {
  const r = readRange(), hint = $('range-hint');
  $('range-clear').hidden = !$('range-start').value && !$('range-end').value;
  $('range-field').classList.toggle('on', !!(r && !r.error));
  if (!r) { hint.textContent = ''; if (!editing) $('submit-btn').textContent = '추가하기'; return; }
  if (r.error) { hint.textContent = r.error; hint.classList.add('warn'); return; }
  hint.classList.remove('warn');
  hint.textContent = `${fmtD(r.start)} ~ ${fmtD(r.end)} · ${r.weeks.length}주에 걸쳐 고른 요일마다 추가돼요.`;
  if (!editing) $('submit-btn').textContent = `${r.weeks.length}주에 추가하기`;
}
const toInput = (d) => keyOfDate(d);
['range-start', 'range-end'].forEach((id) => $(id).addEventListener('input', updateRangeHint));
$('range-start').addEventListener('change', () => {
  // 시작만 고르면 끝 날짜 고르기 쉽게 같은 날로 맞춰 둠
  if ($('range-start').value && !$('range-end').value) $('range-end').min = $('range-start').value;
  updateRangeHint();
});
$('range-clear').addEventListener('click', () => { $('range-start').value = ''; $('range-end').value = ''; updateRangeHint(); });
$('range-quick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-range]'); if (!b) return;
  // 시작: 보고 있는 주가 이번 주면 오늘, 아니면 그 주 일요일
  const start = weekKey === THIS_WEEK ? new Date(new Date().setHours(0, 0, 0, 0)) : dateOfKey(weekKey);
  let end;
  if (b.dataset.range === 'month') end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  else { end = dateOfKey(addWeeks(weekKeyOf(start), Number(b.dataset.range) - 1)); end.setDate(end.getDate() + 6); }
  $('range-start').value = toInput(start); $('range-end').value = toInput(end);
  updateRangeHint();
});
// 기간 안의 모든 주에 넣기. 겹치는 일정이 있으면 한 번만 물어봄
async function commitRange(items, task, r) {
  const startK = keyOfDate(r.start), endK = keyOfDate(r.end);
  stashWeek();
  const perWeek = [];
  for (const k of r.weeks) {
    const sun = dateOfKey(k);
    const inRange = (day) => { const d = new Date(sun); d.setDate(sun.getDate() + day); const dk = keyOfDate(d); return dk >= startK && dk <= endK; };
    const list = items.flatMap((it) => it.days.filter(inRange).map((day) => ({ day, start: it.start, end: it.end, task })));
    if (!list.length) continue;
    const groupId = list.length > 1 ? newId() : null;
    perWeek.push({ k, entries: list.map((x) => ({ ...x, id: newId(), groupId })) });
  }
  if (!perWeek.length) { toast('고른 요일이 기간 안에 없어요. 날짜나 요일을 확인해주세요.'); return 0; }
  for (const w of perWeek) for (let i = 0; i < w.entries.length; i++) for (let j = i + 1; j < w.entries.length; j++) {
    if (overlapMin(w.entries[i], w.entries[j]) > 0) { toast(`${DAYS[w.entries[i].day]} 시간이 서로 겹쳐요. 시간을 확인해주세요.`); return 0; }
  }
  const rawBase = (k) => (k === weekKey ? plans : weeks[k] || []);
  lastAbsorbed = [];
  for (const w of perWeek) { const ab = absorbSame(rawBase(w.k), w.entries); w.base = ab.base; w.entries = ab.entries; lastAbsorbed.push(...ab.merged); }
  const clashWeeks = perWeek.filter((w) => w.entries.some((e) => w.base.some((p) => overlapMin(p, e) > 0)));
  let forced = 'both';
  if (clashWeeks.length) {
    forced = await showModal({
      title: '시간이 겹치는 일정이 있어요',
      body: `<p>${perWeek.length}주 중 <b>${clashWeeks.length}주</b>에 같은 시간대 일정이 이미 있어요 (예: ${weekInfo(clashWeeks[0].k).range}). 어떻게 할까요?</p>`,
      buttons: [
        { label: '새 일정 우선 (기존 일정에서 겹치는 시간만 빼기)', value: 'trim', style: 'primary' },
        { label: '새 일정으로 교체 (겹치는 기존 일정 삭제)', value: 'replace' },
        { label: '겹치는 것은 빼고 나머지만 추가', value: 'skip' },
        { label: '둘 다 그대로 두기', value: 'both' },
        { label: '취소', value: null },
      ],
      stacked: true,
    });
    if (!forced) return 0;
  }
  remember();
  let added = 0;
  for (const w of perWeek) {
    const result = await resolveConflicts(w.base, w.entries, forced);
    if (!result) continue;
    added += w.entries.filter((x) => result.includes(x)).length;
    if (w.k === weekKey) plans = result; else if (result.length) weeks[w.k] = result; else delete weeks[w.k];
  }
  saveData(); render();
  return added;
}

// ===== 주 넘기기 ‹ › =====
function updateWeekUI() {
  const wi = weekInfo(weekKey);
  const title = `${wi.year !== new Date().getFullYear() ? wi.year + '년 ' : ''}${wi.month}월 ${wi.nth}주차`;
  $('week-title').textContent = title;
  $('week-range').textContent = wi.range;
  document.querySelectorAll('.js-week-range').forEach((el) => { el.textContent = `${wi.month}월 ${wi.nth}주차 · ${wi.range}`; });
  const isNow = weekKey === THIS_WEEK;
  $('week-today').hidden = isNow;
  $('week-badge').hidden = !isNow;
  const empty = !plans.length;
  $('week-empty').hidden = !empty;
  const src = prevWeekWithPlans();
  $('week-copy').disabled = !src;
  $('week-copy').textContent = src && src !== addWeeks(weekKey, -1) ? `가장 최근 주(${weekInfo(src).range}) 복사` : '지난주 그대로 복사';
  // 다른 주에 계획이 있는지 점으로 표시
  $('week-prev').classList.toggle('has-plans', Object.keys(weeks).some((k) => k < weekKey));
  $('week-next').classList.toggle('has-plans', Object.keys(weeks).some((k) => k > weekKey));
}
function prevWeekWithPlans() {
  const ks = Object.keys(weeks).filter((k) => k < weekKey && weeks[k].length).sort();
  return ks[ks.length - 1] || null;
}
function goWeek(k) {
  if (k === weekKey) return;
  if (editing) resetForm();
  stashWeek();
  weekKey = k;
  plans = weeks[k] || [];
  picked.clear();
  const wi = weekInfo(k);
  month = String(wi.month); monthIn.value = month; fitMonth();
  saveData(); render(); updateWeekUI();
}
$('week-prev').addEventListener('click', () => goWeek(addWeeks(weekKey, -1)));
$('week-next').addEventListener('click', () => goWeek(addWeeks(weekKey, 1)));
$('week-today').addEventListener('click', () => goWeek(THIS_WEEK));
$('week-copy').addEventListener('click', () => {
  const src = prevWeekWithPlans(); if (!src) return;
  remember();
  plans = weeks[src].map((p) => ({ ...p, id: (String(p.id).startsWith('preset-') ? 'preset-' : '') + newId() }));
  saveData(); render(); updateWeekUI();
  toast(`${weekInfo(src).range} 일정 ${plans.length}개를 복사했어요.`);
});
$('week-preset').addEventListener('click', () => $('preset-open').click());
// 키보드: 계획표 탭에서 Alt+← / Alt+→ 로 주 넘기기
document.addEventListener('keydown', (e) => {
  if (!e.altKey || $('panel-week').hidden || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); goWeek(addWeeks(weekKey, -1)); }
  if (e.key === 'ArrowRight') { e.preventDefault(); goWeek(addWeeks(weekKey, 1)); }
});
// 처음 열 때: 이번 주, 월은 이번 주 기준으로
if (!month || month !== String(weekInfo(weekKey).month)) { month = String(weekInfo(weekKey).month); monthIn.value = month; fitMonth(); }
updateWeekUI();
render();

// 개인 시간표 추가: 기존 계획 유지 + 중복 방지
window.myPlanSchedule = {add(rows,replaceManaged=false){
 const valid=rows.filter(isValidPlan);if(valid.length!==rows.length)throw Error('잘못된 시간표입니다.');
 if(replaceManaged)plans=plans.filter(p=>!(String(p.id).startsWith('preset-')&&String(p.groupId).startsWith('preset-')));
 const added=[],skipped=[];let conflicts=0;
 for(const r of valid){if(plans.some(p=>p.day===r.day&&p.start===r.start&&p.end===r.end&&p.task===r.task)||added.some(p=>p.day===r.day&&p.start===r.start&&p.end===r.end&&p.task===r.task)){skipped.push(r);continue;}if([...plans,...added].some(p=>overlapMin(p,r)>0))conflicts++;added.push(r);}
 if(added.length){plans.push(...added);saveData();render();updateWeekUI();}
 return {added:added.length,skipped:skipped.length,conflicts};
}};

window.myPlanPageData={clear(kind){
 remember();
 if(kind==='week'){plans=[];stashWeek();if(!Object.keys(weeks).length){colorMap={};colorPinned={};}render();updateWeekUI();}
 else if(kind==='todo'){todos=[];renderTodos();}
 else if(kind==='mandal'){mandals=[];renderMandals();}
 saveData();
}};
