(() => {
'use strict';

/* ---------- basics ---------- */
const API = String(window.SHIFTLOG_API || '').trim();
const MOCK = !API || new URLSearchParams(location.search).has('mock');
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
const pad = n => String(n).padStart(2, '0');
const dkey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const fmtDate = k => { if (!k) return ''; const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
const fmtShort = k => { if (!k) return ''; const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric', year: '2-digit' }); };
const fmtTime = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); };
const KINDS = { issue: 'תקלה', data: 'נתון', done: 'בוצע', note: 'הערה' };
const DEFAULT_Q = ['באיזה מצב המתקן נשאר בסוף היום?', 'אילו תקלות או בעיות היו היום, ומה מהן עדיין פתוח?', 'מה המפעיל של מחר צריך לעשות קודם?', 'האם צריך להזמין משהו או לעדכן מישהו מההנהלה?'];
const K = { token: 'shiftlog-token', user: 'shiftlog-user', out: 'shiftlog-outbox', cache: 'shiftlog-state' };

let token = ls.get(K.token);
let me = parse(ls.get(K.user), null);
let state = parse(ls.get(K.cache), null);
let kind = 'note';
let loginEmail = '';
let offline = false;
const reportCache = {};

function note(el, msg, err) { el.hidden = !msg; el.textContent = msg || ''; el.classList.toggle('err', !!err); }
function banner(msg) { const b = $('#banner'); b.hidden = !msg; b.textContent = msg || ''; }
function updateBanner() {
  if (MOCK) return banner('מצב הדגמה: הנתונים נשמרים רק בדפדפן הזה. כדי לחבר לגיליון, מדביקים את כתובת השרת בקובץ config.js.');
  banner(offline ? 'אין חיבור לאינטרנט. מוצגים הנתונים האחרונים שנשמרו, ורישומים חדשים יישלחו כשהחיבור יחזור.' : '');
}

/* ---------- API ---------- */
async function call(action, data = {}) {
  let j;
  if (MOCK) j = mock(action, Object.assign({}, data, { token }));
  else {
    let res;
    try {
      res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action, token }, data)) });
    } catch (e) { const err = new Error('net'); err.net = true; throw err; }
    if (!res.ok) { const err = new Error('http ' + res.status); err.net = true; throw err; }
    try { j = await res.json(); } catch { const err = new Error('bad json'); err.net = true; throw err; }
  }
  if (!j.ok && j.error === 'auth') signOut(true);
  return j;
}

/* ---------- login ---------- */
function showLogin(msg) {
  $('#login').hidden = false; $('#app').hidden = true; $('#who').hidden = true;
  $('#emailForm').hidden = false; $('#codeForm').hidden = true;
  note($('#loginNote'), msg || '', !!msg);
}
function showApp() {
  $('#login').hidden = true; $('#app').hidden = false; $('#who').hidden = false;
  $('#whoName').textContent = me ? me.name : '';
}
function signOut(expired) {
  token = null; me = null; state = null;
  [K.token, K.user, K.cache].forEach(ls.del);
  showLogin(expired ? 'החיבור פג. צריך להתחבר מחדש.' : '');
}

$('#emailForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#email').value.trim().toLowerCase();
  if (!email) return;
  const b = $('#emailBtn'); b.disabled = true; note($('#loginNote'), 'שולח קוד…');
  try {
    const j = await call('requestCode', { email });
    if (j.ok || j.error === 'wait') {
      loginEmail = email;
      $('#emailForm').hidden = true; $('#codeForm').hidden = false;
      note($('#loginNote'), j.ok ? (MOCK ? 'במצב הדגמה הקוד הוא 123456.' : 'שלחנו קוד ל-' + email + '. אם הוא לא מגיע תוך דקה, בדקו בתיקיית הספאם.') : j.message);
      $('#code').value = ''; $('#code').focus();
    } else note($('#loginNote'), j.message || 'שגיאה', true);
  } catch { note($('#loginNote'), 'אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.', true); }
  b.disabled = false;
});

$('#codeForm').addEventListener('submit', async e => {
  e.preventDefault();
  const code = $('#code').value.replace(/\D/g, '');
  const b = $('#codeBtn'); b.disabled = true; note($('#loginNote'), 'בודק…');
  try {
    const j = await call('verifyCode', { email: loginEmail, code });
    if (j.ok) {
      token = j.token; me = j.user;
      ls.set(K.token, token); ls.set(K.user, JSON.stringify(me));
      note($('#loginNote'), '');
      showApp(); refresh();
    } else note($('#loginNote'), j.message || 'הקוד שגוי', true);
  } catch { note($('#loginNote'), 'אין חיבור לשרת. נסו שוב.', true); }
  b.disabled = false;
});
$('#backBtn').addEventListener('click', () => { $('#codeForm').hidden = true; $('#emailForm').hidden = false; note($('#loginNote'), ''); });
$('#logoutBtn').addEventListener('click', async () => { try { await call('logout'); } catch {} signOut(false); });

/* ---------- tabs ---------- */
$$('.tabs button').forEach(b => b.addEventListener('click', () => {
  $$('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  $$('.tab').forEach(t => t.hidden = t.id !== 'tab-' + b.dataset.tab);
  try { history.replaceState(null, '', '#' + b.dataset.tab); } catch {}
  window.scrollTo(0, 0);
}));
function openTabFromHash() {
  const t = (location.hash || '').slice(1);
  const b = $('.tabs button[data-tab="' + t + '"]');
  if (b) b.click();
}

/* ---------- data ---------- */
let refreshing = false;
async function refresh() {
  if (!token || refreshing) return;
  refreshing = true;
  try {
    const j = await call('state');
    if (j.ok) {
      state = j; offline = false;
      if (j.user) { me = j.user; ls.set(K.user, JSON.stringify(me)); $('#whoName').textContent = me.name; }
      ls.set(K.cache, JSON.stringify(j));
    }
  } catch (e) { if (e.net) offline = true; }
  refreshing = false;
  updateBanner();
  render();
}

function outbox() { return parse(ls.get(K.out), []); }
function setOutbox(a) { ls.set(K.out, JSON.stringify(a)); }

let flushing = false;
async function flush() {
  if (flushing || !token) return;
  flushing = true;
  let sent = 0;
  for (;;) {
    const box = outbox();
    if (!box.length) break;
    const item = box[0];
    try {
      const j = await call('addEntry', item);
      if (!j.ok && j.error !== 'auth') note($('#addNote'), 'רישום לא נשמר: ' + (j.message || 'שגיאה'), true);
      if (j.error === 'auth') break;
      setOutbox(outbox().filter(x => x.id !== item.id));
      sent++;
    } catch (e) { offline = true; updateBanner(); break; }
  }
  flushing = false;
  if (sent) refresh();
}

/* ---------- render ---------- */
function render() {
  if (!state) { $('#handMeta').textContent = offline ? 'אין חיבור לשרת.' : 'טוען…'; return; }
  $('#todayLabel').textContent = fmtDate(state.date);
  renderHandover(); renderIssues(); renderLog(); renderEnd(); renderArchive();
  loadThumbs();
}

function list(title, items, fmt) {
  if (!items || !items.length) return '';
  return '<h3>' + esc(title) + '</h3><ul>' + items.map(x => '<li>' + fmt(x) + '</li>').join('') + '</ul>';
}
const mediaHTML = list => (list && list.length) ? '<div class="thumbs">' + list.map(m =>
  '<button type="button" class="thumb" data-mid="' + esc(m.id) + '" data-mtype="' + esc(m.type) + '" aria-label="' + (m.type === 'video' ? 'סרטון' : 'תמונה') + '">' +
  (m.type === 'video' ? 'סרטון' : 'תמונה') + (m.type === 'video' ? '<span class="vid">וידאו</span>' : '') + '</button>').join('') + '</div>' : '';
const line = x => (x.time ? '<b>' + esc(fmtTime(x.time)) + '</b> ' : '') + esc(x.text) + (x.name ? ' <span class="by">(' + esc(x.name) + ')</span>' : '') + mediaHTML(x.media);

function reportHTML(rep, opts = {}) {
  const qs = (state && state.questions) || DEFAULT_Q;
  const ans = rep.answers || [];
  const by = rep.by ? rep.by.name : '';
  const qa = i => ans[i] ? '<div class="qa"><b>' + esc(qs[i]) + '</b><p>' + esc(ans[i]) + '</p></div>' : '';
  const claude = rep.claude ? '<div class="claude"><h3>ניתוח Claude</h3>' + esc(rep.claude) + '</div>' : '';
  const open = rep.open_issues || [];
  const details =
    (open.length ? '<div class="open"><h3>תקלות שהיו פתוחות בסוף היום (' + open.length + ')</h3><ul>' + open.map(i => '<li><b>' + esc(i.title) + '</b> <span class="by">נפתחה ' + esc(fmtShort(i.opened_date)) + (i.opened_by ? ', ' + esc(i.opened_by) : '') + '</span></li>').join('') + '</ul></div>' : '<p class="ok">לא נשארו תקלות פתוחות בסוף היום</p>') +
    list('טופל היום', rep.closed_today, x => esc(x.title) + (x.note ? ': ' + esc(x.note) : '') + (x.closed_by ? ' <span class="by">(' + esc(x.closed_by) + ')</span>' : '')) +
    list('תקלות חדשות שנרשמו', rep.new_issues, line) +
    list('נתונים', rep.data, line) +
    list('בוצע', rep.done, line) +
    list('הערות', rep.notes, line);
  const rb = rep.readBy || {};
  const readers = Object.keys(rb).map(k => (rb[k].name || k) + ' ' + fmtTime(rb[k].at));
  const reads = opts.reads === false ? '' : '<div class="reads">' + (readers.length ? 'נקרא על ידי: ' + esc(readers.join(', ')) : 'עוד לא סומן כנקרא') + '</div>';
  const meta = '<p class="meta">' + esc(fmtDate(rep.date)) + (by ? ' · מפעיל: ' + esc(by) : '') + ' · ' + (Number(rep.entry_count) || 0) + ' רישומים</p>';
  if (opts.compact) {
    return '<div class="rep">' + meta + claude + qa(0) + qa(2) + qa(3) +
      '<details class="full"><summary>כל הדוח</summary>' + qa(1) + details + '</details>' + reads + '</div>';
  }
  return '<div class="rep">' + meta + claude + qa(0) + qa(1) + qa(2) + qa(3) + details + reads + '</div>';
}

function renderHandover() {
  const h = state.handover, ack = $('#ackBtn');
  if (!h) {
    $('#handMeta').textContent = 'עדיין אין דוח קודם. הדוח הראשון יופיע כאן אחרי שמישהו יפיק דוח בסוף יום.';
    $('#hand').innerHTML = ''; ack.hidden = true; return;
  }
  $('#handMeta').textContent = 'הדוח של ' + fmtShort(h.date) + (h.by ? ', ' + h.by.name : '');
  $('#hand').innerHTML = reportHTML(h, { compact: true });
  ack.hidden = !me || !!(h.readBy || {})[me.email];
  ack.dataset.date = h.date;
}

$('#ackBtn').addEventListener('click', async () => {
  const b = $('#ackBtn'); b.disabled = true;
  try { const j = await call('ackReport', { date: b.dataset.date }); if (j.ok) await refresh(); } catch { note($('#addNote'), 'אין חיבור. נסו שוב.', true); }
  b.disabled = false;
});

function renderIssues() {
  const items = state.openIssues || [];
  $('#issueCount').textContent = items.length ? items.length : '';
  const ul = $('#issues');
  if (!items.length) { ul.innerHTML = '<li class="empty" style="border:0;background:none;padding:4px 0">אין תקלות פתוחות.</li>'; return; }
  ul.innerHTML = items.map(i =>
    '<li data-id="' + esc(i.id) + '"><div class="txt"><b>' + esc(i.title) + '</b></div>' +
    '<div class="meta">נפתחה ' + esc(fmtShort(i.opened_date)) + ' ' + esc(fmtTime(i.opened_at)) + (i.opened_by ? ' · ' + esc(i.opened_by) : '') + '</div>' +
    '<div class="actions"><button class="btn small ghost" data-act="open-close" type="button">טופל</button></div>' +
    '<div class="close-box" hidden><input placeholder="מה נעשה? (לא חובה)" aria-label="מה נעשה"><div class="actions"><button class="btn small" data-act="close" type="button">סמן כטופל</button><button class="link-btn" data-act="cancel" type="button">ביטול</button></div></div></li>'
  ).join('');
}

$('#issues').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const li = b.closest('li'), box = li.querySelector('.close-box');
  if (b.dataset.act === 'open-close') { box.hidden = false; b.hidden = true; box.querySelector('input').focus(); }
  if (b.dataset.act === 'cancel') { box.hidden = true; li.querySelector('[data-act=open-close]').hidden = false; }
  if (b.dataset.act === 'close') {
    b.disabled = true;
    try {
      const j = await call('closeIssue', { id: li.dataset.id, note: box.querySelector('input').value.trim() });
      if (j.ok) await refresh(); else { note($('#addNote'), j.message || 'שגיאה', true); b.disabled = false; }
    } catch { note($('#addNote'), 'אין חיבור. אפשר לסמן תקלה כטופלה רק כשיש אינטרנט.', true); b.disabled = false; }
  }
});

function renderLog() {
  const pend = outbox().filter(p => dkey(new Date(p.at)) === state.date).map(p => Object.assign({ pending: true, name: me ? me.name : '', email: me ? me.email : '' }, p));
  const all = (state.entries || []).concat(pend).sort((a, b) => a.at < b.at ? 1 : -1);
  const ul = $('#log');
  if (!all.length) { ul.innerHTML = '<li class="empty" style="display:block">עוד אין רישומים היום. הרישום הראשון יופיע כאן.</li>'; return; }
  ul.innerHTML = all.map(e =>
    '<li class="' + (e.pending ? 'pending' : '') + '"><time>' + esc(fmtTime(e.at)) + '</time><div><span class="tag ' + esc(e.kind) + '">' + esc(KINDS[e.kind] || 'הערה') + '</span><span class="txt">' + esc(e.text) + '</span>' + mediaHTML(e.media) + '<div class="by">' + esc(e.name) + '</div></div>' +
    (!e.pending && me && e.email === me.email ? '<button class="del" type="button" data-id="' + esc(e.id) + '">מחק</button>' : '<span></span>') + '</li>'
  ).join('');
}

$('#log').addEventListener('click', async e => {
  const b = e.target.closest('.del'); if (!b) return;
  if (!b.classList.contains('arm')) {
    b.classList.add('arm'); b.textContent = 'בטוח?';
    setTimeout(() => { b.classList.remove('arm'); b.textContent = 'מחק'; }, 4000);
    return;
  }
  b.disabled = true;
  try { const j = await call('deleteEntry', { id: b.dataset.id }); if (j.ok) refresh(); else { note($('#addNote'), j.message, true); b.disabled = false; } }
  catch { note($('#addNote'), 'אין חיבור. נסו שוב.', true); b.disabled = false; }
});

$('#kinds').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  kind = b.dataset.k;
  $$('#kinds button').forEach(x => x.setAttribute('aria-pressed', x === b));
});

$('#addForm').addEventListener('submit', e => {
  e.preventDefault();
  stopRec();
  const t = $('#entry'), text = t.value.trim();
  if (atts.some(a => a.status === 'uploading')) { note($('#addNote'), 'מחכים שהקבצים יסיימו לעלות…'); return; }
  if (atts.some(a => a.status === 'error')) { note($('#addNote'), 'יש קובץ שלא עלה. לחצו עליו כדי לנסות שוב, או הסירו אותו.', true); return; }
  const media = atts.filter(a => a.status === 'done').map(a => a.media);
  if (!text && !media.length) { t.focus(); return; }
  setOutbox(outbox().concat([{ id: uid(), at: new Date().toISOString(), kind, text, media }]));
  atts.forEach(a => { if (a.kind === 'video' && a.url) URL.revokeObjectURL(a.url); });
  atts = []; renderAtts();
  t.value = ''; note($('#addNote'), '');
  kind = 'note';
  $$('#kinds button').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === 'note'));
  if (state) { renderLog(); loadThumbs(); }
  flush();
});

/* ---------- end of day ---------- */
let qsBuiltFor = '';
function renderEnd() {
  const qs = state.questions || DEFAULT_Q;
  if (qsBuiltFor !== state.date) {
    qsBuiltFor = state.date;
    $('#qs').innerHTML = qs.map((q, i) => '<div class="q"><label for="q' + i + '">' + (i + 1) + '. ' + esc(q) + '</label><textarea id="q' + i + '" rows="3"></textarea><div class="row"><button type="button" class="mic" data-for="q' + i + '">הקלטה</button></div></div>').join('');
    qs.forEach((_, i) => {
      const t = $('#q' + i), key = 'shiftlog-q' + i + '-' + state.date;
      t.value = (state.todayReport && state.todayReport.answers && state.todayReport.answers[i]) || ls.get(key) || '';
      t.addEventListener('input', () => ls.set(key, t.value));
    });
    setupMics();
  }
  const tr = state.todayReport;
  $('#todayRepBox').hidden = !tr;
  if (tr) $('#todayRepBox').textContent = 'הדוח של היום הופק בשעה ' + fmtTime(tr.created_at) + (tr.by ? ' על ידי ' + tr.by.name : '') + '. אפשר לעדכן תשובות ולהפיק מחדש.';
  $('#genBtn').textContent = tr ? 'הפק דוח מחדש' : 'הפק דוח יומי';
  $('#todayRepCard').hidden = !tr;
  if (tr) $('#todayRep').innerHTML = reportHTML(tr, { reads: false });
}

$('#genBtn').addEventListener('click', async () => {
  stopRec();
  const n = $('#genNote'), qs = (state && state.questions) || DEFAULT_Q;
  const answers = qs.map((_, i) => $('#q' + i).value.trim());
  const miss = answers.findIndex(a => !a);
  if (miss >= 0) { note(n, 'חסרה תשובה לשאלה ' + (miss + 1) + '.', true); $('#q' + miss).focus(); return; }
  if (outbox().length) await flush();
  if (outbox().length) { note(n, 'יש רישומים שעוד לא נשלחו. צריך חיבור לאינטרנט כדי להפיק דוח.', true); return; }
  const b = $('#genBtn'); b.disabled = true; note(n, 'מפיק דוח…');
  try {
    const j = await call('submitReport', { answers });
    if (j.ok) { note(n, 'הדוח נשמר. המפעיל של מחר יראה אותו בראש המסך.'); await refresh(); $('#todayRepCard').scrollIntoView({ behavior: 'smooth' }); }
    else note(n, j.message || 'שגיאה', true);
  } catch { note(n, 'אין חיבור לאינטרנט. נסו שוב כשיש קליטה.', true); }
  b.disabled = false;
});

/* ---------- archive ---------- */
function renderArchive() {
  const reps = state.reports || [];
  const arc = $('#arc');
  if (!reps.length) { arc.innerHTML = '<p class="empty">עדיין אין דוחות.</p>'; return; }
  const open = new Set($$('#arc details[open]').map(d => d.dataset.date));
  arc.innerHTML = reps.map(r =>
    '<details class="arc" data-date="' + esc(r.date) + '"' + (open.has(r.date) ? ' open' : '') + '><summary><b>' + esc(fmtDate(r.date)) + '</b><span>' + esc(r.name || '') + '</span><span>' + (r.openCount ? r.openCount + ' תקלות פתוחות' : 'אין תקלות פתוחות') + '</span>' + (r.hasClaude ? '<span>ניתוח Claude</span>' : '') + '</summary><div class="body">' + (reportCache[r.date] ? reportHTML(reportCache[r.date]) : 'טוען…') + '</div></details>'
  ).join('');
}

$('#arc').addEventListener('toggle', async e => {
  const d = e.target; if (!d.open || reportCache[d.dataset.date]) return;
  try {
    const j = await call('report', { date: d.dataset.date });
    if (j.ok) { reportCache[d.dataset.date] = j.report; d.querySelector('.body').innerHTML = reportHTML(j.report); loadThumbs(); }
    else d.querySelector('.body').textContent = j.message || 'שגיאה';
  } catch { d.querySelector('.body').textContent = 'אין חיבור לאינטרנט.'; }
}, true);

/* ---------- photos and videos ---------- */
let atts = [];
const thumbCache = {};      // file id -> data URL or null
const localPreview = {};    // file id -> object URL of a photo taken on this phone
const thumbLoading = new Set();

['camPhoto', 'camVideo', 'gallery'].forEach(id => $('#' + id).addEventListener('change', e => {
  Array.from(e.target.files || []).forEach(addAttachment);
  e.target.value = '';
}));

function addAttachment(file) {
  const type = file.type || '';
  const kind = type.startsWith('video/') ? 'video' : type.startsWith('image/') ? 'image' : null;
  if (!kind) { note($('#addNote'), 'אפשר לצרף רק תמונות וסרטונים.', true); return; }
  if (file.size > 300 * 1024 * 1024) { note($('#addNote'), 'הקובץ גדול מ-300 MB. צלמו סרטון קצר יותר.', true); return; }
  const a = { key: uid(), file, kind, url: URL.createObjectURL(file), progress: 0, status: 'uploading' };
  atts.push(a); renderAtts(); uploadAtt(a);
}

function renderAtts() {
  $('#atts').innerHTML = atts.map(a =>
    '<div class="att" data-key="' + a.key + '">' +
    (a.kind === 'image' ? '<img src="' + a.url + '" alt="">' : '<video src="' + a.url + '#t=0.1" muted playsinline preload="metadata"></video><span class="vid">וידאו</span>') +
    '<div class="st">' + (a.status === 'uploading' ? 'מעלה ' + Math.round(a.progress * 100) + '%' : a.status === 'error' ? 'נכשל. לחצו לנסות שוב' : '') + '</div>' +
    (a.status === 'uploading' ? '<div class="bar"><i style="width:' + Math.round(a.progress * 100) + '%"></i></div>' : '') +
    '<button type="button" class="x" aria-label="הסרה">×</button></div>').join('');
  $('#addBtn').textContent = atts.some(a => a.status === 'uploading') ? 'מעלה קבצים…' : 'הוסף ליומן';
}

$('#atts').addEventListener('click', e => {
  const box = e.target.closest('.att'); if (!box) return;
  const a = atts.find(x => x.key === box.dataset.key); if (!a) return;
  if (e.target.closest('.x')) { a.removed = true; atts = atts.filter(x => x !== a); renderAtts(); return; }
  if (a.status === 'error') uploadAtt(a);
});

async function uploadAtt(a) {
  a.status = 'uploading'; a.progress = 0; renderAtts();
  try {
    const blob = a.kind === 'image' ? await shrinkImage(a.file) : a.file;
    const mime = blob.type || (a.kind === 'video' ? 'video/mp4' : 'image/jpeg');
    const s = await call('startUpload', { name: a.file.name || (a.kind === 'video' ? 'video.mp4' : 'photo.jpg'), mime, size: blob.size });
    if (!s.ok) throw new Error(s.message || 'שגיאה');
    const CH = s.chunk || 4 * 1024 * 1024;
    let off = 0, res = null;
    while (off < blob.size) {
      if (a.removed) return;
      const part = blob.slice(off, off + CH);
      res = await call('uploadChunk', { uploadId: s.uploadId, offset: off, data: await toB64(part) });
      if (!res.ok) throw new Error(res.message || 'שגיאה');
      off += part.size; a.progress = off / blob.size;
      const box = $('#atts .att[data-key="' + a.key + '"]');
      if (box) {
        const i = box.querySelector('.bar i'), st = box.querySelector('.st');
        if (i) i.style.width = Math.round(a.progress * 100) + '%';
        if (st) st.textContent = 'מעלה ' + Math.round(a.progress * 100) + '%';
      }
      if (res.done) break;
    }
    if (!res || !res.done) throw new Error('ההעלאה לא הושלמה');
    a.media = res.file; a.status = 'done';
    if (a.kind === 'image') localPreview[res.file.id] = a.url;
  } catch (e) {
    a.status = 'error';
    note($('#addNote'), e.net ? 'אין חיבור לאינטרנט. הקובץ לא עלה, אפשר לנסות שוב כשתהיה קליטה.' : 'הקובץ לא עלה: ' + e.message, true);
  }
  if (!a.removed) renderAtts();
}

async function shrinkImage(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const sc = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
    if (sc === 1 && file.type === 'image/jpeg' && file.size < 1.5e6) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    return out && out.size < file.size ? new File([out], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

function toB64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}

function applyThumb(el) {
  const id = el.dataset.mid, src = localPreview[id] || thumbCache[id];
  if (src && !el.querySelector('img')) {
    el.innerHTML = '<img src="' + esc(src) + '" alt="">' + (el.dataset.mtype === 'video' ? '<span class="vid">וידאו</span>' : '');
  }
}

async function loadThumbs() {
  const els = $$('.thumb[data-mid]');
  els.forEach(applyThumb);
  const need = [...new Set(els.map(el => el.dataset.mid))].filter(id => !localPreview[id] && !(id in thumbCache) && !thumbLoading.has(id));
  for (let i = 0; i < need.length; i += 12) {
    const ids = need.slice(i, i + 12);
    ids.forEach(id => thumbLoading.add(id));
    try {
      const j = await call('thumbs', { ids });
      if (j.ok) ids.forEach(id => { thumbCache[id] = j.thumbs[id] || null; });
    } catch {}
    ids.forEach(id => thumbLoading.delete(id));
    $$('.thumb[data-mid]').forEach(applyThumb);
  }
}

document.addEventListener('click', async e => {
  const t = e.target.closest('.thumb[data-mid]'); if (!t) return;
  const id = t.dataset.mid, body = $('#viewerBody');
  $('#viewer').hidden = false;
  body.textContent = 'טוען…';
  if (localPreview[id]) { body.innerHTML = '<img src="' + esc(localPreview[id]) + '" alt="">'; return; }
  try {
    const j = await call('media', { id });
    if (!j.ok) { body.textContent = j.message || 'שגיאה'; return; }
    if (j.data) {
      const bin = atob(j.data), arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: j.mime }));
      body.innerHTML = j.mime.startsWith('video/') ? '<video src="' + url + '" controls autoplay playsinline></video>' : '<img src="' + url + '" alt="">';
    } else if (j.url) {
      body.innerHTML = '<div><p>הסרטון גדול מדי להצגה כאן.</p><p><a href="' + esc(j.url) + '" target="_blank" rel="noopener">פתיחה ב-Google Drive</a></p></div>';
    }
  } catch { body.textContent = 'אין חיבור לאינטרנט.'; }
});
function closeViewer() { $('#viewer').hidden = true; $('#viewerBody').innerHTML = ''; }
$('#viewerClose').addEventListener('click', closeViewer);
$('#viewer').addEventListener('click', e => { if (e.target.id === 'viewer' || e.target.id === 'viewerBody') closeViewer(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#viewer').hidden) closeViewer(); });

/* ---------- dictation (Chrome speech recognition, Hebrew) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recTarget = null, recBtn = null, recOn = false;

function setupMics() {
  $$('.mic').forEach(b => {
    if (b.dataset.ready) return;
    b.dataset.ready = '1';
    if (!SR) { b.hidden = true; return; }
    const t = document.getElementById(b.dataset.for);
    if (t && !t.nextElementSibling?.classList.contains('interim')) {
      const d = document.createElement('div'); d.className = 'interim'; t.after(d);
    }
    b.addEventListener('click', () => {
      if (recOn && recBtn === b) { stopRec(); return; }
      stopRec();
      startRec(document.getElementById(b.dataset.for), b);
    });
  });
}

function startRec(target, btn) {
  recTarget = target; recBtn = btn; recOn = true;
  btn.classList.add('on'); btn.textContent = 'עצור הקלטה';
  const interim = target.nextElementSibling;
  const begin = () => {
    rec = new SR();
    rec.lang = 'he-IL'; rec.continuous = false; rec.interimResults = true;
    rec.onresult = ev => {
      let fin = '', mid = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) fin += r[0].transcript; else mid += r[0].transcript;
      }
      if (fin) {
        const v = target.value;
        target.value = (v && !/\s$/.test(v) ? v + ' ' : v) + fin.trim();
        target.dispatchEvent(new Event('input'));
      }
      if (interim) interim.textContent = mid;
    };
    rec.onerror = ev => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        recOn = false;
        note($('#addNote'), 'אין הרשאה למיקרופון. אפשר לאשר בהגדרות האתר בדפדפן, או להקליד.', true);
      }
    };
    rec.onend = () => { if (interim) interim.textContent = ''; if (recOn && recTarget === target) { try { begin(); } catch { stopRec(); } } else resetBtn(btn); };
    try { rec.start(); } catch { stopRec(); }
  };
  begin();
}
function resetBtn(b) { if (b) { b.classList.remove('on'); b.textContent = 'הקלטה'; } }
function stopRec() {
  recOn = false;
  if (rec) { try { rec.stop(); } catch {} }
  resetBtn(recBtn);
  rec = null; recTarget = null; recBtn = null;
}

/* ---------- mock backend (demo mode, data in this browser only) ---------- */
function mock(action, req) {
  const KEY = 'shiftlog-mock-db';
  const db = parse(ls.get(KEY), null) || seed();
  const save = () => ls.set(KEY, JSON.stringify(db));
  const today = dkey(new Date());
  const user = db.sessions[req.token];
  const ok = o => Object.assign({ ok: true }, o);
  if (action === 'requestCode') { db.pending = String(req.email || '').toLowerCase(); save(); return ok({}); }
  if (action === 'verifyCode') {
    if (req.code !== '123456') return { ok: false, error: 'code', message: 'הקוד שגוי' };
    const t = uid() + uid(); const email = req.email || db.pending || 'demo@example.com';
    db.sessions[t] = { email, name: email.split('@')[0] }; save();
    return ok({ token: t, user: db.sessions[t] });
  }
  if (!user) return { ok: false, error: 'auth', message: 'צריך להתחבר מחדש' };
  const MU = window.__mockUploads || (window.__mockUploads = { up: {}, files: {} });
  const full = r => Object.assign({}, r.report, { date: r.date, readBy: r.readBy, claude: r.claude || '' });
  const live = () => db.entries.filter(e => e.date === today && !e.deleted).sort((a, b) => a.at < b.at ? -1 : 1);
  switch (action) {
    case 'logout': delete db.sessions[req.token]; save(); return ok({});
    case 'state': {
      const reps = db.reports.slice().sort((a, b) => a.date < b.date ? 1 : -1);
      const prev = reps.find(r => r.date < today), tr = reps.find(r => r.date === today);
      return ok({ user, date: today, questions: DEFAULT_Q, entries: live(), openIssues: db.issues.filter(i => i.status === 'פתוח'), handover: prev ? full(prev) : null, todayReport: tr ? full(tr) : null, reports: reps.map(r => ({ date: r.date, name: r.report.by.name, openCount: r.report.open_issues.length, entryCount: r.report.entry_count, hasClaude: !!r.claude })) });
    }
    case 'report': { const r = db.reports.find(x => x.date === req.date); return r ? ok({ report: full(r) }) : { ok: false, message: 'לא נמצא' }; }
    case 'addEntry': {
      if (db.entries.some(e => e.id === req.id)) return ok({ duplicate: true });
      const media = (req.media || []).filter(m => m && m.id);
      const e = { id: req.id, date: dkey(new Date(req.at)), at: req.at, email: user.email, name: user.name, kind: req.kind, text: req.text || (media.length ? (media[0].type === 'video' ? 'סרטון' : 'תמונה') : ''), media };
      db.entries.push(e);
      if (e.kind === 'issue') db.issues.push({ id: 'i-' + e.id, opened_date: e.date, opened_at: e.at, opened_by: user.name, title: e.text, status: 'פתוח' });
      save(); return ok({ id: e.id });
    }
    case 'deleteEntry': {
      const e = db.entries.find(x => x.id === req.id);
      if (!e || e.email !== user.email) return { ok: false, message: 'אפשר למחוק רק רישום שלך' };
      e.deleted = true; db.issues.forEach(i => { if (i.id === 'i-' + e.id && i.status === 'פתוח') i.status = 'נמחק'; }); save(); return ok({});
    }
    case 'closeIssue': {
      const i = db.issues.find(x => x.id === req.id); if (!i) return { ok: false, message: 'לא נמצא' };
      Object.assign(i, { status: 'טופל', closed_at: new Date().toISOString(), closed_by: user.name, note: req.note || '' });
      db.entries.push({ id: uid(), date: today, at: i.closed_at, email: user.email, name: user.name, kind: 'done', text: 'טופל: ' + i.title + (req.note ? ' | ' + req.note : '') });
      save(); return ok({});
    }
    case 'submitReport': {
      const en = live(), pick = k => en.filter(e => e.kind === k).map(e => ({ time: e.at, name: e.name, text: e.text, media: e.media }));
      const rep = { date: today, by: user, created_at: new Date().toISOString(), answers: req.answers, entry_count: en.length,
        open_issues: db.issues.filter(i => i.status === 'פתוח').map(i => ({ id: i.id, title: i.title, opened_date: i.opened_date, opened_by: i.opened_by })),
        closed_today: db.issues.filter(i => i.status === 'טופל' && i.closed_at && dkey(new Date(i.closed_at)) === today).map(i => ({ title: i.title, closed_by: i.closed_by, note: i.note })),
        new_issues: pick('issue'), data: pick('data'), done: pick('done'), notes: pick('note') };
      const ex = db.reports.find(r => r.date === today);
      if (ex) ex.report = rep; else db.reports.push({ date: today, report: rep, readBy: {} });
      save(); return ok({ report: rep });
    }
    case 'startUpload': { const id = uid(); MU.up[id] = { mime: req.mime, size: req.size, name: req.name, parts: [] }; return ok({ uploadId: id, chunk: 4 * 1024 * 1024 }); }
    case 'uploadChunk': {
      const u = MU.up[req.uploadId]; if (!u) return { ok: false, message: 'ההעלאה פגה' };
      u.parts.push(req.data);
      const got = u.parts.reduce((n, d) => n + Math.floor(d.length * 3 / 4) - (d.endsWith('==') ? 2 : d.endsWith('=') ? 1 : 0), 0);
      if (got < u.size) return ok({ done: false });
      const fid = 'm' + uid().replace(/-/g, '').slice(0, 20);
      MU.files[fid] = { mime: u.mime, data: u.parts.length === 1 ? u.parts[0] : null, size: u.size };
      return ok({ done: true, file: { id: fid, name: u.name, type: u.mime.startsWith('video/') ? 'video' : 'image', mime: u.mime, size: u.size } });
    }
    case 'thumbs': { const t = {}; (req.ids || []).forEach(id => { const f = MU.files[id]; t[id] = f && f.data && f.mime.startsWith('image/') ? 'data:' + f.mime + ';base64,' + f.data : null; }); return ok({ thumbs: t }); }
    case 'media': { const f = MU.files[req.id]; return f && f.data ? ok({ mime: f.mime, data: f.data }) : { ok: false, message: 'במצב הדגמה הקובץ לא נשמר' }; }
    case 'ackReport': { const r = db.reports.find(x => x.date === req.date); if (!r) return { ok: false }; r.readBy[user.email] = { name: user.name, at: new Date().toISOString() }; save(); return ok({}); }
  }
  return { ok: false, message: 'פעולה לא מוכרת' };

  function seed() {
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yd = dkey(y), at = h => { const d = new Date(y); d.setHours(h, 10, 0, 0); return d.toISOString(); };
    const issues = [
      { id: 'i-demo1', opened_date: yd, opened_at: at(10), opened_by: 'דוגמה: יוסי', title: 'דליפה קטנה בחיבור של משאבה P-2, מטפטף כשהיא עובדת', status: 'פתוח' },
      { id: 'i-demo2', opened_date: yd, opened_at: at(13), opened_by: 'דוגמה: יוסי', title: 'חיישן מפלס של T102 לא מתעדכן', status: 'פתוח' }
    ];
    const rep = { date: yd, by: { email: 'demo@example.com', name: 'דוגמה: יוסי' }, created_at: at(16), entry_count: 6,
      answers: ['המתקן כבוי ונקי. מכלי ההפקה ריקים, מכל הליטוש מלא עד חצי.', 'דליפה קטנה ב-P-2 וחיישן המפלס של T102. שתיהן עדיין פתוחות.', 'לבדוק את החיבור של P-2 לפני ההפעלה, ולהתקשר לטכנאי לגבי החיישן.', 'להזמין אטמים למשאבה P-2.'],
      open_issues: issues.map(i => ({ id: i.id, title: i.title, opened_date: i.opened_date, opened_by: i.opened_by })), closed_today: [],
      new_issues: issues.map(i => ({ time: i.opened_at, name: i.opened_by, text: i.title })),
      data: [{ time: at(9), name: 'דוגמה: יוסי', text: 'לחץ במשאבה P-1: 3.4 בר' }, { time: at(12), name: 'דוגמה: יוסי', text: 'טמפרטורה במאייד: 62 מעלות' }],
      done: [{ time: at(11), name: 'דוגמה: יוסי', text: 'ניקוי מסנן לפני P-1' }], notes: [{ time: at(15), name: 'דוגמה: יוסי', text: 'נשארו 2 שקים של חומר גלם' }] };
    return { sessions: {}, entries: [], issues, reports: [{ date: yd, report: rep, readBy: {} }], pending: '' };
  }
}

/* ---------- start ---------- */
$('#todayLabel').textContent = fmtDate(dkey(new Date()));
updateBanner();
if (token && me) { showApp(); render(); refresh(); flush(); openTabFromHash(); }
else showLogin();

setInterval(() => { if (token && document.visibilityState === 'visible') { flush(); refresh(); } }, 60000);
document.addEventListener('visibilitychange', () => { if (token && document.visibilityState === 'visible') { flush(); refresh(); } });
window.addEventListener('online', () => { offline = false; updateBanner(); flush(); refresh(); });
window.addEventListener('offline', () => { offline = true; updateBanner(); });
setupMics();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
})();
