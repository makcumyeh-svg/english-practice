import { SCENARIOS, ASSESSMENT, PRESENTATION, AUDIENCES, presentationScenario, customScenario } from './scenarios.js';
import * as gemini from './gemini.js';
import * as speech from './speech.js';
import * as db from './db.js';
import * as notion from './notion.js';
import * as avatar from './avatar.js';
import * as slides from './slides.js';

// ---------- 小工具 ----------
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

// ---------- 設定（存在本機瀏覽器） ----------
const SETTINGS_KEY = 'ep-settings';
const DEFAULT_PROXY = 'https://english-notion.makcum-yeh.workers.dev';
const defaults = { geminiKey: '', model: 'gemini-2.5-flash', voiceURI: '', rate: 0.95, autoSend: true, proxyUrl: DEFAULT_PROXY, appSecret: '', level: '' };
function loadSettings() {
  let s;
  try { s = { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch { s = { ...defaults }; }
  if (!s.proxyUrl) s.proxyUrl = DEFAULT_PROXY;
  return s;
}
let settings = loadSettings();
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { toast('無法儲存設定（瀏覽器封鎖儲存空間）'); }
}

// ---------- 分頁 ----------
const TITLES = { practice: '練習', chat: '對話中', report: '練習報告', history: '紀錄', session: '紀錄內容', notes: '筆記本', stats: '統計', settings: '設定' };
let current = 'practice';
function show(view) {
  if (current === 'chat' && view !== 'chat' && chat) {
    exitChat(view); // 先問要看報告還是直接離開
    return;
  }
  current = view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  const tab = { chat: 'practice', report: 'practice', session: 'history' }[view] || view;
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === tab));
  $('#page-title').textContent = TITLES[view];
  $('main').scrollTop = 0;
  if (view === 'practice') renderPractice();
  if (view === 'history') renderHistory();
  if (view === 'notes') renderNotes();
  if (view === 'stats') renderStats();
  if (view === 'settings') renderSettings();
}
document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

// ---------- 同步狀態 ----------
async function updateSyncStatus(text) {
  const el = $('#sync-status');
  if (!notion.configured(settings)) { el.textContent = '未連 Notion'; return; }
  if (text) { el.textContent = text; return; }
  const q = (await db.getAll('queue')).length;
  el.textContent = q ? `待同步 ${q} 筆` : 'Notion 已同步';
}
async function syncNow() {
  if (!notion.configured(settings)) return updateSyncStatus();
  try {
    updateSyncStatus('同步中…');
    await notion.flush(settings);
    await notion.pull(settings);
    await updateSyncStatus();
    if (['history', 'notes', 'stats'].includes(current)) show(current);
  } catch (err) {
    console.warn(err);
    updateSyncStatus('同步失敗，稍後重試');
  }
}
window.addEventListener('online', syncNow);

// ---------- 練習首頁 ----------
function renderPractice() {
  $('#login-card').classList.toggle('hidden', gemini.ready(settings));
  const lv = settings.level;
  $('#level-card').innerHTML = lv
    ? `<div class="row gap"><span>目前程度</span><span class="level-badge">${esc(lv)}</span>
       <span class="muted small">每次練習後 AI 會重新評估</span></div>`
    : `<h2>先做程度評估</h2><p class="muted small">第一次使用，先跟 AI 聊 5 輪，讓它判斷你的程度並調整用字難度。</p>
       <button class="primary" id="btn-assess">開始評估（約 3 分鐘）</button>`;
  $('#btn-assess')?.addEventListener('click', () => startChat(ASSESSMENT));

  const groups = {};
  [PRESENTATION, ...SCENARIOS].forEach((s) => (groups[s.group] ||= []).push(s));
  $('#scenario-list').innerHTML = Object.entries(groups).map(([g, list]) => `
    <div class="scn-group"><h3>${esc(g)}</h3><div class="scn-grid">
      ${list.map((s) => {
        const ch = avatar.characterFor(s.presentation ? 'pres-customer' : s.id);
        const who = s.presentation ? '開始前選擇聽眾：新客戶／原廠／外商主管' : `對象：${ch.name}（${ch.title}）`;
        return `<button class="scn" data-id="${s.id}">
          <div class="scn-av">${avatar.svgFor(ch)}</div>
          <div><b>${esc(s.name)}</b><span>${esc(s.desc)}</span><span class="scn-who">${esc(who)}</span></div>
        </button>`;
      }).join('')}
    </div></div>`).join('');
  $('#scenario-list').querySelectorAll('.scn').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.id === PRESENTATION.id) {
      const mode = await choose('公司簡介報告', '要自己報告，還是先聽 AI 示範一次？', [
        { value: 'present', label: '🎤 我來報告', sub: '聽眾聽完後提問' },
        { value: 'demo', label: '👂 聽 AI 示範', sub: '用公司資料示範一次英文簡介' },
      ]);
      if (!mode) return;
      const key = await choose(mode === 'demo' ? 'AI 示範：對誰簡報？' : '選擇聽眾',
        mode === 'demo' ? '示範稿會依聽眾調整重點。' : 'AI 會從這個角度提問。',
        Object.entries(AUDIENCES).map(([k, a]) => ({ value: k, label: `${a.label}`, sub: a.desc })));
      if (!key) return;
      if (mode === 'demo') startDemo(key);
      else startChat(presentationScenario(key));
      return;
    }
    startChat(SCENARIOS.find((s) => s.id === b.dataset.id));
  }));
}
$('#login-card').addEventListener('submit', async (e) => {
  e.preventDefault();
  const secret = $('#login-secret').value.trim();
  const st = $('#login-status');
  st.textContent = '確認中…';
  try {
    const r = await notion.ping({ ...settings, appSecret: secret });
    if (!r.gemini && !settings.geminiKey) {
      st.textContent = '密碼正確，但中繼站還沒設定 GEMINI_KEY';
      return;
    }
    settings.appSecret = secret;
    saveSettings();
    st.textContent = '';
    toast('登入成功');
    renderPractice();
    syncNow();
  } catch (err) {
    st.textContent = `❌ ${err.message}`;
  }
});

$('#btn-custom').addEventListener('click', () => {
  const text = $('#custom-scenario').value.trim();
  if (!text) return toast('請先描述情境');
  startChat(customScenario(text));
});

// ---------- 對話 ----------
let chat = null; // { scenario, history, startedAt, timer, busy, zhMode }

// 通用選擇視窗：回傳選到的 value，取消回傳 null
function choose(title, desc, options) {
  const dlg = $('#choice-dialog');
  $('#choice-title').textContent = title;
  $('#choice-desc').textContent = desc;
  $('#choice-options').innerHTML = options.map((o) =>
    `<button class="wide choice-opt" data-v="${esc(o.value)}"><b>${esc(o.label)}</b>${o.sub ? `<span class="muted small">　${esc(o.sub)}</span>` : ''}</button>`).join('');
  dlg.classList.remove('hidden');
  return new Promise((resolve) => {
    const done = (v) => { dlg.classList.add('hidden'); dlg.onclick = null; resolve(v); };
    $('#choice-options').querySelectorAll('.choice-opt').forEach((b) => { b.onclick = () => done(b.dataset.v); });
    $('#choice-cancel').onclick = () => done(null);
    dlg.onclick = (e) => { if (e.target === dlg) done(null); };
  });
}

async function startChat(scenario) {
  if (!gemini.ready(settings)) { toast('請先輸入 APP 密碼'); $('#login-secret').focus(); return; }
  speech.unlockSpeech();
  const character = avatar.characterFor(scenario.characterId || scenario.id);
  // 告訴 AI 角色的名字，讓自我介紹和畫面上的人物一致
  const aiScenario = { ...scenario, role: `${scenario.role} Your name is ${character.name} (${character.gender === 'f' ? 'female' : 'male'}).` };
  // 公司簡介報告：先從 Notion 讀公司資料（讀不到也可以練）
  if (scenario.presentation && notion.configured(settings)) {
    toast('讀取公司資料中…', 1500);
    try {
      const m = await notion.getMaterial(settings);
      if (m.text) aiScenario.material = m.text;
      else toast('Notion 上還沒有「公司簡介（練習用）」頁面，AI 只會根據你的報告提問', 4000);
    } catch { toast('公司資料讀取失敗，AI 只會根據你的報告提問', 4000); }
  }
  chat = {
    scenario, aiScenario, character, history: [], startedAt: new Date(), busy: false, zhMode: false,
    phase: scenario.presentation ? 'presenting' : 'chat',
  };
  current = 'practice'; // 避免 show() 跳出離開確認
  show('chat');
  chat.avatar = avatar.mount($('#avatar-stage'), character);
  setSlides(!!scenario.presentation);
  $('#btn-present-done').classList.toggle('hidden', chat.phase !== 'presenting');
  $('#btn-present-done').disabled = true;
  $('#chat-scenario').textContent = scenario.id === 'custom' ? `自訂：${scenario.desc}` : scenario.name;
  $('#chat-log').innerHTML = '';
  $('#interim').textContent = '';
  setZhMode(false);
  setDemoUI(false);
  $('#type-form').classList.toggle('hidden', speech.canListen);
  $('#btn-mic').classList.toggle('hidden', !speech.canListen);
  if (!speech.canListen) toast('這個瀏覽器不支援語音辨識，已切換成打字模式', 4000);
  chat.timer = setInterval(() => {
    const sec = Math.floor((Date.now() - chat.startedAt) / 1000);
    $('#chat-timer').textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }, 1000);
  aiTurn(true);
}

function abandonChat() {
  if (!chat) return;
  clearInterval(chat.timer);
  if (chat.demo) chat.demo.token++; // 停止示範播放
  speech.stopListening();
  speech.stopSpeaking();
  setSlides(false);
  chat = null;
}

// 報告時顯示公司簡介投影片
let slideView = null;
function setSlides(on) {
  slideView?.destroy();
  slideView = null;
  if (chat) chat.slides = null;
  $('#slide-panel').classList.toggle('hidden', !on);
  $('#view-chat').classList.toggle('with-slides', on);
  if (on && chat) chat.slides = slideView = slides.mount($('#slide-panel'));
}

// ---------- AI 示範公司簡介 ----------
function setDemoUI(on) {
  $('#demo-controls').classList.toggle('hidden', !on);
  $('.chat-controls').classList.toggle('hidden', on);
  if (on) { $('#type-form').classList.add('hidden'); $('#btn-present-done').classList.add('hidden'); }
  $('#chat-log').classList.remove('show-zh');
}

function hashText(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

async function startDemo(key, regenerate = false) {
  if (!gemini.ready(settings)) { toast('請先輸入 APP 密碼'); $('#login-secret').focus(); return; }
  if (!notion.configured(settings)) { toast('需要連上中繼站才能讀取公司資料'); return; }
  speech.unlockSpeech();
  const audience = AUDIENCES[key];
  const character = avatar.characterFor('pres-coach');
  chat = {
    demo: { key, token: 0, index: 0, paused: false, data: null },
    scenario: { name: `公司簡介示範（對${audience.label}）` }, character, history: [], busy: true, startedAt: new Date(),
  };
  current = 'practice';
  show('chat');
  chat.avatar = avatar.mount($('#avatar-stage'), character);
  setSlides(false);
  chat.avatar.setState('thinking');
  $('#chat-scenario').textContent = chat.scenario.name;
  $('#chat-timer').textContent = '示範模式';
  $('#chat-log').innerHTML = '<div class="typing">Grace 正在讀公司資料、準備示範稿…（約 10–20 秒）</div>';
  $('#interim').textContent = '';
  setDemoUI(true);
  $('#demo-after').classList.add('hidden');
  const c = chat;
  try {
    const m = await notion.getMaterial(settings);
    if (!m.text) throw new Error('Notion 上還沒有「公司簡介（練習用）」頁面，請先建立公司資料');
    const cacheKey = `ep-demo-${key}`;
    const sig = hashText(m.text + (settings.level || ''));
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch { /* 無快取 */ }
    let data = !regenerate && cached?.sig === sig ? cached.data : null;
    if (!data) {
      data = await gemini.makeDemo(settings, { material: m.text, audienceRole: audience.role, audienceLabel: audience.label, level: settings.level });
      try { localStorage.setItem(cacheKey, JSON.stringify({ sig, data })); } catch { /* 存不了就算了 */ }
    }
    if (chat !== c) return;
    c.demo.data = data;
    c.busy = false;
    renderDemo(data);
    playDemo(0);
  } catch (err) {
    if (chat !== c) return;
    c.busy = false;
    c.avatar.setState('idle');
    $('#chat-log').innerHTML = `<p class="muted">${esc(err.message)}</p>`;
  }
}

function renderDemo(data) {
  const log = $('#chat-log');
  log.innerHTML = `<div class="phase-sep">— ${esc(data.title || 'Company Introduction')} —</div>` +
    data.paragraphs.map((p, i) => `
      <div class="demo-para" data-i="${i}">
        <div class="sec">${i + 1}. ${esc(p.section_zh)}</div>
        <div class="bubble">${esc(p.en)}<div class="zh">${esc(p.zh)}</div></div>
      </div>`).join('') +
    (data.key_phrases?.length ? `<div class="card" style="margin-top:12px"><h2>💬 可以學的簡報句型</h2><ul class="report-list">${data.key_phrases.map((p, i) => `
      <li><button class="add-note" data-i="${i}">＋ 筆記本</button><div class="en">${esc(p.en)}</div><div>${esc(p.zh)}</div>
      ${p.example ? `<div class="muted small"><i>${esc(p.example)}</i></div>` : ''}</li>`).join('')}</ul></div>` : '');
  // 點段落：從那一段開始播
  log.querySelectorAll('.demo-para').forEach((el) => el.addEventListener('click', () => playDemo(+el.dataset.i)));
  log.querySelectorAll('.add-note').forEach((b) => b.addEventListener('click', () => {
    addNote({ ...data.key_phrases[+b.dataset.i], type: '句型', source: chat?.scenario.name || '公司簡介示範' }, b);
  }));
}

async function playDemo(from) {
  const c = chat;
  if (!c?.demo?.data) return;
  const d = c.demo;
  const token = ++d.token;
  d.paused = false;
  $('#demo-pause').textContent = '⏸ 暫停';
  $('#demo-after').classList.add('hidden');
  speech.stopSpeaking();
  for (let i = from; i < d.data.paragraphs.length; i++) {
    if (chat !== c || d.token !== token) return;
    d.index = i;
    document.querySelectorAll('.demo-para').forEach((el) => el.classList.toggle('now', +el.dataset.i === i));
    document.querySelector(`.demo-para[data-i="${i}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sayAI(d.data.paragraphs[i].en);
    if (d.token !== token) return;
    await new Promise((r) => setTimeout(r, 500)); // 段落間停頓
  }
  if (chat !== c || d.token !== token) return;
  document.querySelectorAll('.demo-para').forEach((el) => el.classList.remove('now'));
  c.avatar.setState('idle');
  $('#demo-after').classList.remove('hidden');
}

$('#demo-pause').addEventListener('click', () => {
  const d = chat?.demo;
  if (!d?.data) return;
  if (d.paused) { playDemo(d.index); return; }
  d.paused = true;
  d.token++;
  speech.stopSpeaking();
  chat.avatar.setState('idle');
  $('#demo-pause').textContent = '▶ 繼續';
});
$('#demo-zh').addEventListener('click', () => {
  const on = $('#chat-log').classList.toggle('show-zh');
  $('#demo-zh').textContent = on ? '隱藏中文' : '顯示中文';
});
$('#demo-regen').addEventListener('click', () => {
  const key = chat?.demo?.key;
  if (!key || chat.busy) return;
  abandonChat();
  startDemo(key, true);
});
$('#demo-replay').addEventListener('click', () => playDemo(0));
$('#demo-try').addEventListener('click', () => {
  const key = chat?.demo?.key;
  if (!key) return;
  abandonChat();
  startChat(presentationScenario(key));
});

// AI 角色開口說話（人物嘴巴同步動）
async function sayAI(text, rate = settings.rate) {
  const c = chat;
  if (!c) return speech.speak(text, { voiceURI: settings.voiceURI, rate });
  c.avatar?.setState('speaking');
  await speech.speak(text, { voiceURI: settings.voiceURI, rate, gender: c.character.gender });
  if (chat === c && !speech.isListening()) c.avatar?.setState(c.busy ? 'thinking' : 'idle');
}

function setBusy(b) {
  chat && (chat.busy = b);
  $('#btn-mic').classList.toggle('busy', b);
  $('#btn-end').disabled = b;
}

function addMessage(m) {
  const log = $('#chat-log');
  const el = document.createElement('div');
  el.className = `msg ${m.role === 'ai' ? 'ai' : 'me'}${m.zh ? ' zh' : ''}`;
  el.innerHTML = `${m.slide ? `<div class="slide-tag">第 ${m.slide} 頁</div>` : ''}<div class="bubble">${esc(m.text)}</div>`;
  if (m.role === 'ai') {
    const tools = document.createElement('div');
    tools.className = 'tools';
    tools.innerHTML = '<button data-a="play">🔊 再聽一次</button><button data-a="slow">🐢 慢速</button>';
    tools.querySelector('[data-a=play]').onclick = () => sayAI(m.text);
    tools.querySelector('[data-a=slow]').onclick = () => sayAI(m.text, Math.max(0.6, settings.rate - 0.25));
    el.appendChild(tools);
  }
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}

function attachCorrections(el, corrections) {
  (corrections || []).forEach((c) => {
    const f = document.createElement('div');
    f.className = 'fix';
    f.innerHTML = `✏️ <del>${esc(c.original)}</del> → <ins>${esc(c.better)}</ins>
      <div class="detail">${esc(c.explanation_zh)}<br><button class="add-note" style="float:none;margin:4px 0 0">＋ 筆記本</button></div>`;
    f.addEventListener('click', (e) => { if (e.target.tagName !== 'BUTTON') f.classList.toggle('open'); });
    f.querySelector('.add-note').addEventListener('click', (e) => {
      addNote({ en: c.better, zh: c.explanation_zh, example: `✗ ${c.original}`, type: '糾正' }, e.target);
    });
    el.appendChild(f);
  });
  $('#chat-log').scrollTop = $('#chat-log').scrollHeight;
}

function attachHelp(el, help) {
  if (!help?.en) return;
  const h = document.createElement('div');
  h.className = 'help-card';
  h.innerHTML = `💡 <b>${esc(help.en)}</b><br><span class="muted small">${esc(help.zh)}</span>
    <button class="add-note">＋ 筆記本</button>`;
  h.querySelector('.add-note').addEventListener('click', (e) => addNote({ ...help, type: '句型' }, e.target));
  el.appendChild(h);
}

async function aiTurn(first = false) {
  if (!chat) return;
  setBusy(true);
  chat.avatar?.setState('thinking');
  const typing = document.createElement('div');
  typing.className = 'typing';
  typing.textContent = `${chat.character.name} 正在想…`;
  $('#chat-log').appendChild(typing);
  try {
    const myChat = chat;
    const r = first
      ? await gemini.startTurn(settings, chat.aiScenario, settings.level)
      : await gemini.nextTurn(settings, chat.aiScenario, settings.level, chat.history);
    typing.remove();
    if (chat !== myChat) return; // 使用者已離開
    // 把糾正和中文求助結果掛到使用者最後一句
    const lastUser = [...chat.history].reverse().find((m) => m.role === 'user' && !m.hidden);
    if (!first && lastUser) {
      lastUser.corrections = r.corrections || [];
      if (r.help_phrase?.en) lastUser.help = r.help_phrase;
      if (lastUser.el) {
        attachCorrections(lastUser.el, lastUser.corrections);
        attachHelp(lastUser.el, lastUser.help);
      }
    }
    const msg = { role: 'ai', text: r.reply };
    chat.history.push(msg);
    addMessage(msg);
    setBusy(false);
    await sayAI(r.reply);
  } catch (err) {
    typing.remove();
    setBusy(false);
    chat?.avatar?.setState('idle');
    toast(err.message, 5000);
    if (first) {
      const retry = document.createElement('button');
      retry.textContent = '重試';
      retry.onclick = () => { retry.remove(); aiTurn(true); };
      $('#chat-log').appendChild(retry);
    }
  }
}

async function sendUser(text, zh = false) {
  text = text.trim();
  if (!chat || !text) return;
  const m = { role: 'user', text, zh };
  // 報告階段記下這段是講哪一頁
  if (chat.phase === 'presenting' && !zh && chat.slides?.total) m.slide = chat.slides.page;
  chat.history.push(m);
  const el = addMessage(m);
  Object.defineProperty(m, 'el', { value: el, enumerable: false }); // 不存進資料庫
  if (zh) setZhMode(false);
  // 報告階段：AI 只聽不回（中文求助除外）
  if (chat.phase === 'presenting' && !zh) {
    $('#btn-present-done').disabled = false;
    const s = chat.slides;
    if (s?.total && s.page < s.total) {
      s.next(); // 講完一段 → 自動換下一頁
      $('#interim').textContent = `已換到第 ${s.page} 頁，按麥克風繼續；講錯頁可按 ◀ ▶`;
    } else {
      $('#interim').textContent = s?.total ? '最後一頁了，講完請按「報告完畢」' : '繼續按麥克風說下一段，講完按「報告完畢」';
    }
    chat.avatar?.setState('idle');
    return;
  }
  await aiTurn();
}

// 報告完畢 → 進入提問
$('#btn-present-done').addEventListener('click', () => {
  if (!chat || chat.phase !== 'presenting' || chat.busy) return;
  speech.stopListening();
  chat.phase = 'qa';
  $('#btn-present-done').classList.add('hidden');
  $('#interim').textContent = '';
  chat.history.push({ role: 'user', text: '[END OF PRESENTATION]', hidden: true });
  const sep = document.createElement('div');
  sep.className = 'phase-sep';
  sep.textContent = '— 報告結束，進入提問 —';
  $('#chat-log').appendChild(sep);
  aiTurn();
});

function setZhMode(on) {
  if (chat) chat.zhMode = on;
  $('#btn-help').classList.toggle('on', on);
  $('#btn-mic').classList.toggle('zh', on);
  $('#type-input').placeholder = on ? '用中文輸入你想說的意思…' : 'Type in English…';
}

$('#btn-help').addEventListener('click', () => {
  if (!chat) return;
  setZhMode(!chat.zhMode);
  if (chat.zhMode) toast('請用中文說出你想表達的意思', 2500);
});

let pendingText = '';
$('#btn-mic').addEventListener('click', async () => {
  if (!chat || chat.busy) return;
  speech.unlockSpeech();
  if (speech.isListening()) { speech.stopListening(); return; }
  speech.stopSpeaking();
  const zh = chat.zhMode;
  const mic = $('#btn-mic');
  mic.classList.add('listening');
  chat.avatar?.setState('listening');
  $('#interim').textContent = zh ? '（請說中文）' : 'Listening…';
  try {
    pendingText = await speech.listen(zh ? 'zh-TW' : 'en-US', (t) => { $('#interim').textContent = t; });
  } catch (err) {
    toast(err.message, 5000);
    pendingText = '';
  }
  mic.classList.remove('listening');
  chat?.avatar?.setState('idle');
  if (!pendingText) { $('#interim').textContent = '沒聽到聲音，再按一次麥克風試試'; return; }
  $('#interim').textContent = '';
  if (settings.autoSend) {
    sendUser(pendingText, zh);
  } else {
    $('#type-form').classList.remove('hidden');
    $('#type-input').value = pendingText;
    $('#type-input').focus();
  }
});

$('#btn-keyboard').addEventListener('click', () => {
  $('#type-form').classList.toggle('hidden');
  if (!$('#type-form').classList.contains('hidden')) $('#type-input').focus();
});
$('#type-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (chat?.busy) return;
  const v = $('#type-input').value;
  $('#type-input').value = '';
  sendUser(v, chat?.zhMode);
});

// 離開對話：讓使用者選「看報告並儲存」「直接離開」「繼續練習」
function askExit() {
  const userTurns = chat ? chat.history.filter((m) => m.role === 'user' && !m.hidden).length : 0;
  const dlg = $('#exit-dialog');
  $('#exit-report').classList.toggle('hidden', userTurns === 0);
  $('#exit-desc').textContent = userTurns === 0
    ? '你還沒有說話，沒有內容可以產生報告。'
    : `已對話 ${userTurns} 輪。看報告會產生 AI 回饋並存到紀錄${notion.configured(settings) ? '與 Notion' : ''}；直接離開則不保存這次對話。`;
  dlg.classList.remove('hidden');
  return new Promise((resolve) => {
    const done = (choice) => {
      dlg.classList.add('hidden');
      dlg.onclick = null;
      resolve(choice);
    };
    $('#exit-report').onclick = () => done('report');
    $('#exit-leave').onclick = () => done('leave');
    $('#exit-cancel').onclick = () => done('cancel');
    dlg.onclick = (e) => { if (e.target === dlg) done('cancel'); };
  });
}

// 從對話畫面要去別的分頁（或按結束）時
async function exitChat(nextView = 'practice') {
  if (!chat) return;
  // 示範模式沒有要存的內容，直接離開
  if (chat.demo) { abandonChat(); current = 'practice'; show(nextView); return; }
  if (chat.busy) { toast('AI 回覆中，請稍等一下再離開'); return; }
  const choice = await askExit();
  if (choice === 'report') return endWithReport();
  if (choice === 'leave') {
    abandonChat();
    current = 'practice';
    show(nextView);
  }
}

$('#btn-end').addEventListener('click', () => exitChat('practice'));

async function endWithReport() {
  if (!chat) return;
  speech.stopListening();
  speech.stopSpeaking();
  chat.avatar?.setState('thinking');
  setBusy(true);
  $('#btn-end').textContent = '產生報告中…';
  const c = chat;
  try {
    const report = await gemini.makeReport(settings, c.aiScenario, c.history);
    const wordStats = await computeWordStats(c.history);
    const endedAt = new Date();
    const session = {
      id: db.uid(),
      scenario: { id: c.scenario.id, name: c.scenario.name, group: c.scenario.group, desc: c.scenario.desc },
      startedAt: c.startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      minutes: Math.max(1, Math.round((endedAt - c.startedAt) / 60000)),
      levelBefore: settings.level,
      history: c.history.map(({ role, text, zh, corrections, help, hidden, slide }) => ({ role, text, zh, corrections, help, hidden, slide })),
      report,
      wordStats,
    };
    await db.put('sessions', session);
    clearInterval(c.timer);
    if (report.cefr) { settings.level = report.cefr; saveSettings(); }
    chat = null;
    current = 'practice';
    renderReport(session, $('#report-body'));
    show('report');
    if (notion.configured(settings)) {
      updateSyncStatus('同步中…');
      notion.enqueue(settings, { type: 'session', id: session.id })
        .then((left) => { updateSyncStatus(); if (left === 0) toast('已存到 Notion'); })
        .catch(() => updateSyncStatus());
    }
  } catch (err) {
    toast(`${err.message}（對話仍保留，可再按一次結束）`, 5000);
    setBusy(false);
    c.avatar?.setState('idle');
  } finally {
    $('#btn-end').textContent = '結束';
  }
}

$('#btn-report-done').addEventListener('click', () => show('practice'));

// ---------- 報告 ----------
function phraseList(list, type, source) {
  if (!list?.length) return '';
  return `<ul class="report-list">${list.map((p, i) => `
    <li><button class="add-note" data-type="${type}" data-i="${i}">＋ 筆記本</button>
      <div class="en">${esc(p.en)}</div><div>${esc(p.zh)}</div>
      ${p.example ? `<div class="muted small"><i>${esc(p.example)}</i></div>` : ''}</li>`).join('')}</ul>`;
}

// ---------- 單字統計 ----------
// 只算使用者自己說的英文（中文求助不算）
function wordsOf(history) {
  const out = [];
  for (const m of history || []) {
    if (m.role !== 'user' || m.zh || m.hidden) continue;
    const found = m.text.toLowerCase().replace(/’/g, "'").match(/[a-z]+(?:'[a-z]+)*/g) || [];
    out.push(...found);
  }
  return out;
}

// total：總字數；unique：不同單字數；newWords：以前練習從沒說過的單字
async function computeWordStats(history) {
  const words = wordsOf(history);
  const unique = [...new Set(words)];
  const known = new Set();
  for (const s of await db.getAll('sessions')) {
    (s.wordStats?.words || wordsOf(s.history)).forEach((w) => known.add(w));
  }
  const newWords = unique.filter((w) => !known.has(w));
  return { total: words.length, unique: unique.length, newCount: newWords.length, newWords, words: unique, firstTime: known.size === 0 };
}

function presentationCard(p) {
  if (!p) return '';
  const list = (title, arr) => (arr?.length ? `<h3>${title}</h3><ul>${arr.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
  return `<div class="card"><h2>🎤 簡報回饋</h2>
    ${p.structure_zh ? `<h3>結構與流程</h3><p>${esc(p.structure_zh)}</p>` : ''}
    ${list('漏講的重點', p.missed_points_zh)}
    ${list('需要確認的內容（和公司資料不一致）', p.inaccuracies_zh)}
    ${p.qa_feedback_zh ? `<h3>問答表現</h3><p>${esc(p.qa_feedback_zh)}</p>` : ''}
  </div>`;
}

function wordStatsCard(w) {
  if (!w) return '';
  const label = w.firstTime ? '第一次練習，全部都算新單字' : '以前的練習從沒說過的單字';
  return `<div class="card"><h2>🔤 單字統計</h2>
    <div class="tiles tiles-3">
      <div class="tile"><div class="v">${w.total}</div><div class="k">總共說了幾個字</div></div>
      <div class="tile"><div class="v">${w.unique}</div><div class="k">用了幾個不同單字</div></div>
      <div class="tile"><div class="v new">${w.newCount}</div><div class="k">新單字</div></div>
    </div>
    ${w.newCount ? `<div class="muted small" style="margin-bottom:6px">新單字（${label}）：</div>
      <div class="chips">${w.newWords.slice(0, 60).map((x) => `<span class="chip">${esc(x)}</span>`).join('')}${w.newCount > 60 ? `<span class="muted small">…等 ${w.newCount} 個</span>` : ''}</div>` : '<div class="muted small">這次沒有用到新單字，下次試著換個說法吧！</div>'}
  </div>`;
}

function renderReport(s, container) {
  const r = s.report || {};
  const source = `${s.scenario.name}｜${fmtDate(s.startedAt)}`;
  container.innerHTML = `
    <div class="card">
      <div class="row gap" style="justify-content:space-between">
        <div><div class="muted small">程度</div><span class="level-badge" style="font-size:20px">${esc(r.cefr || '-')}</span></div>
        <div style="text-align:right"><div class="muted small">口說分數</div><div class="score">${esc(r.fluency_score ?? '-')}<span class="muted small">/10</span></div></div>
      </div>
      <p>${esc(r.summary_zh || '')}</p>
      <div class="muted small">${esc(s.scenario.name)} · ${s.minutes} 分鐘 · ${fmtDate(s.startedAt)}</div>
    </div>
    ${presentationCard(r.presentation)}
    ${wordStatsCard(s.wordStats)}
    ${r.strengths_zh?.length ? `<div class="card"><h2>👍 做得好</h2><ul>${r.strengths_zh.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    ${r.corrections?.length ? `<div class="card"><h2>✏️ 需要修正</h2><ul class="report-list">${r.corrections.map((c, i) => `
      <li><button class="add-note" data-type="fix" data-i="${i}">＋ 筆記本</button>
        <div><del style="color:var(--danger)">${esc(c.original)}</del></div>
        <div class="en" style="color:var(--ok)">${esc(c.better)}</div>
        <div class="muted small">${esc(c.explanation_zh)}</div></li>`).join('')}</ul></div>` : ''}
    ${r.better_expressions?.length ? `<div class="card"><h2>💬 更道地的說法</h2>${phraseList(r.better_expressions, 'expr')}</div>` : ''}
    ${r.vocabulary?.length ? `<div class="card"><h2>📚 建議單字／片語</h2>${phraseList(r.vocabulary, 'vocab')}</div>` : ''}
    ${r.next_tip_zh ? `<div class="card"><h2>🎯 下次重點</h2><p>${esc(r.next_tip_zh)}</p></div>` : ''}`;
  container.querySelectorAll('.add-note').forEach((b) => b.addEventListener('click', () => {
    const i = +b.dataset.i;
    if (b.dataset.type === 'fix') {
      const c = r.corrections[i];
      addNote({ en: c.better, zh: c.explanation_zh, example: `✗ ${c.original}`, type: '糾正', source }, b);
    } else {
      const p = (b.dataset.type === 'expr' ? r.better_expressions : r.vocabulary)[i];
      addNote({ ...p, type: b.dataset.type === 'expr' ? '句型' : '單字', source }, b);
    }
  }));
}

// ---------- 筆記本 ----------
async function addNote(p, btn) {
  const note = {
    id: db.uid(), en: p.en, zh: p.zh || '', example: p.example || '', type: p.type || '句型',
    source: p.source || (chat ? chat.scenario.name : ''), reviewCount: 0, createdAt: new Date().toISOString(),
  };
  const existing = (await db.getAll('notes')).find((n) => n.en.trim().toLowerCase() === note.en.trim().toLowerCase());
  if (existing) { toast('筆記本裡已經有這一句'); btn && btn.classList.add('done'); return; }
  await db.put('notes', note);
  if (btn) { btn.textContent = '✓ 已加入'; btn.classList.add('done'); btn.disabled = true; }
  toast('已加入筆記本');
  if (notion.configured(settings)) notion.enqueue(settings, { type: 'note', id: note.id }).then(() => updateSyncStatus());
}

async function renderNotes() {
  const q = $('#note-filter').value.trim().toLowerCase();
  const notes = (await db.getAll('notes'))
    .filter((n) => !q || `${n.en} ${n.zh} ${n.example}`.toLowerCase().includes(q))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  $('#notes-list').innerHTML = notes.length ? notes.map((n) => `
    <div class="card note" data-id="${esc(n.id)}">
      <div class="body">
        <div class="en">${esc(n.en)}</div>
        <div>${esc(n.zh)}</div>
        ${n.example ? `<div class="ex">${esc(n.example)}</div>` : ''}
        <div class="muted small">${esc(n.type)}${n.source ? ` · ${esc(n.source)}` : ''} · 複習 ${n.reviewCount || 0} 次</div>
      </div>
      <div class="acts"><button data-a="play">🔊</button><button data-a="del">刪除</button></div>
    </div>`).join('') : '<p class="muted">還沒有筆記。在對話中或報告裡按「＋ 筆記本」加入。</p>';
  $('#notes-list').querySelectorAll('.note').forEach((card) => {
    const n = notes.find((x) => x.id === card.dataset.id);
    card.querySelector('[data-a=play]').onclick = () => speech.speak(n.en, { voiceURI: settings.voiceURI, rate: settings.rate });
    card.querySelector('[data-a=del]').onclick = async () => {
      if (!confirm(`刪除「${n.en}」？`)) return;
      await db.del('notes', n.id);
      if (notion.configured(settings)) notion.enqueue(settings, { type: 'noteUpdate', id: n.id, notionId: n.notionId, archived: true }).then(() => updateSyncStatus());
      renderNotes();
    };
  });
}
$('#note-filter').addEventListener('input', renderNotes);

// 複習：看中文想英文，優先複習次數少的
let reviewQueue = [];
$('#btn-review').addEventListener('click', async () => {
  const notes = await db.getAll('notes');
  if (!notes.length) return toast('筆記本是空的');
  reviewQueue = notes.sort((a, b) => (a.reviewCount || 0) - (b.reviewCount || 0) || Math.random() - 0.5).slice(0, 10);
  $('#review-box').classList.remove('hidden');
  nextReview();
});
function nextReview() {
  const box = $('#review-box');
  const n = reviewQueue.shift();
  if (!n) { box.innerHTML = '<p>這輪複習完成！👏</p><button id="rv-close">關閉</button>'; $('#rv-close').onclick = () => { box.classList.add('hidden'); renderNotes(); }; return; }
  box.innerHTML = `<div class="muted small">用英文怎麼說？（剩 ${reviewQueue.length} 題）</div>
    <div class="review-q">${esc(n.zh || n.example)}</div>
    <div class="review-a hidden">${esc(n.en)}</div>
    <div class="row gap"><button class="primary" id="rv-show">看答案</button><button id="rv-next" class="hidden">下一題</button><button id="rv-stop">結束</button></div>`;
  $('#rv-show').onclick = async () => {
    box.querySelector('.review-a').classList.remove('hidden');
    $('#rv-show').classList.add('hidden');
    $('#rv-next').classList.remove('hidden');
    speech.speak(n.en, { voiceURI: settings.voiceURI, rate: settings.rate });
    n.reviewCount = (n.reviewCount || 0) + 1;
    await db.put('notes', n);
    if (notion.configured(settings)) notion.enqueue(settings, { type: 'noteUpdate', id: n.id });
  };
  $('#rv-next').onclick = nextReview;
  $('#rv-stop').onclick = () => { box.classList.add('hidden'); renderNotes(); };
}

// ---------- 紀錄 ----------
async function sortedSessions() {
  return (await db.getAll('sessions')).sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
}

async function renderHistory() {
  const list = await sortedSessions();
  $('#history-list').innerHTML = list.length ? list.map((s) => `
    <div class="card list-item" data-id="${esc(s.id)}">
      <div class="row gap" style="justify-content:space-between">
        <b>${esc(s.scenario?.name || '練習')}</b>
        ${s.report?.cefr ? `<span class="level-badge">${esc(s.report.cefr)}</span>` : ''}
      </div>
      <div class="meta">${fmtDate(s.startedAt)} · ${s.minutes || 0} 分鐘${s.report?.fluency_score != null ? ` · ${s.report.fluency_score}/10` : ''}${s.notionId ? ' · 已存 Notion' : ''}</div>
    </div>`).join('') : '<p class="muted">還沒有練習紀錄。</p>';
  $('#history-list').querySelectorAll('.list-item').forEach((el) => el.addEventListener('click', () => openSession(el.dataset.id)));
}

async function openSession(id) {
  let s = await db.get('sessions', id);
  show('session');
  const body = $('#session-body');
  if (s.remoteOnly) {
    body.innerHTML = '<p class="muted">從 Notion 讀取中…</p>';
    try {
      const full = await notion.getSession(settings, s.notionId);
      if (full.error) throw new Error(full.error);
      s = { ...full, notionId: s.notionId, notionUrl: s.notionUrl };
      await db.put('sessions', s);
    } catch (err) {
      body.innerHTML = `<p class="muted">讀取失敗：${esc(err.message)}</p>`;
      return;
    }
  }
  const report = document.createElement('div');
  renderReport(s, report);
  body.innerHTML = '';
  if (s.notionUrl) body.insertAdjacentHTML('beforeend', `<p><a href="${esc(s.notionUrl)}" target="_blank" rel="noopener">在 Notion 開啟 ↗</a></p>`);
  body.appendChild(report);
  body.insertAdjacentHTML('beforeend', `<div class="card transcript"><h2>逐字稿</h2>${(s.history || []).filter((m) => !m.hidden).map((m) => `
    <div class="line"><span class="who">${m.role === 'ai' ? 'AI' : m.zh ? '我（中文）' : '我'}</span>${esc(m.text)}
      ${(m.corrections || []).map((c) => `<div class="fix open">✏️ <del>${esc(c.original)}</del> → <ins>${esc(c.better)}</ins><div class="detail">${esc(c.explanation_zh)}</div></div>`).join('')}
      ${m.help ? `<div class="help-card">💡 <b>${esc(m.help.en)}</b> — ${esc(m.help.zh)}</div>` : ''}
    </div>`).join('')}</div>`);
}
$('#btn-back-history').addEventListener('click', () => show('history'));

// ---------- 統計 ----------
const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
async function renderStats() {
  const list = (await sortedSessions()).reverse(); // 舊→新
  const totalMin = list.reduce((a, s) => a + (s.minutes || 0), 0);
  const days = new Set(list.map((s) => dayKey(new Date(s.startedAt))));
  let streak = 0;
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // 今天還沒練不算斷
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }

  // 近 14 天分鐘數
  const bars = [];
  for (let i = 13; i >= 0; i--) {
    const day = new Date(); day.setDate(day.getDate() - i);
    const k = dayKey(day);
    bars.push({ label: `${day.getMonth() + 1}/${day.getDate()}`, v: list.filter((s) => dayKey(new Date(s.startedAt)) === k).reduce((a, s) => a + (s.minutes || 0), 0) });
  }
  const maxV = Math.max(10, ...bars.map((b) => b.v));
  const W = 560, H = 160, pad = 24, bw = (W - pad * 2) / bars.length;
  const barSvg = `<svg viewBox="0 0 ${W} ${H + 20}" role="img" aria-label="近14天練習分鐘數">
    ${bars.map((b, i) => {
      const h = (b.v / maxV) * (H - 20);
      return `<rect x="${pad + i * bw + 3}" y="${H - h}" width="${bw - 6}" height="${h}" rx="3" fill="var(--primary)"><title>${b.label}：${b.v} 分鐘</title></rect>
        ${b.v ? `<text x="${pad + i * bw + bw / 2}" y="${H - h - 4}" text-anchor="middle">${b.v}</text>` : ''}
        ${i % 2 === 0 ? `<text x="${pad + i * bw + bw / 2}" y="${H + 14}" text-anchor="middle">${b.label}</text>` : ''}`;
    }).join('')}
    <line x1="${pad}" y1="${H}" x2="${W - pad}" y2="${H}" stroke="var(--line)"/></svg>`;

  // 程度變化
  const lv = list.filter((s) => CEFR.includes(s.report?.cefr)).slice(-20);
  let lvSvg = '<p class="muted small">練習幾次後會出現程度變化圖。</p>';
  if (lv.length >= 2) {
    const step = (W - pad * 2 - 20) / (lv.length - 1);
    const y = (c) => H - 10 - (CEFR.indexOf(c) / 5) * (H - 30);
    const pts = lv.map((s, i) => [pad + 20 + i * step, y(s.report.cefr)]);
    lvSvg = `<svg viewBox="0 0 ${W} ${H + 10}" role="img" aria-label="程度變化">
      ${CEFR.map((c) => `<text x="${pad}" y="${y(c) + 4}" text-anchor="middle">${c}</text><line x1="${pad + 14}" x2="${W - pad}" y1="${y(c)}" y2="${y(c)}" stroke="var(--line)" stroke-dasharray="3 4"/>`).join('')}
      <polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="var(--primary)" stroke-width="2.5"/>
      ${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="var(--primary)"><title>${fmtDate(lv[i].startedAt)}：${lv[i].report.cefr}</title></circle>`).join('')}
    </svg>`;
  }
  const scores = list.filter((s) => typeof s.report?.fluency_score === 'number').slice(-5);
  const avg = scores.length ? (scores.reduce((a, s) => a + s.report.fluency_score, 0) / scores.length).toFixed(1) : '-';
  // 單字量：所有練習說過的不同單字、平均每次說的字數
  const vocab = new Set();
  const withWords = list.filter((s) => s.wordStats || s.history);
  withWords.forEach((s) => (s.wordStats?.words || wordsOf(s.history)).forEach((w) => vocab.add(w)));
  const avgWords = withWords.length
    ? Math.round(withWords.reduce((a, s) => a + (s.wordStats?.total ?? wordsOf(s.history).length), 0) / withWords.length) : '-';
  $('#stats-body').innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="v">${list.length}</div><div class="k">練習次數</div></div>
      <div class="tile"><div class="v">${totalMin}</div><div class="k">總分鐘數</div></div>
      <div class="tile"><div class="v">${streak}</div><div class="k">連續天數</div></div>
      <div class="tile"><div class="v">${avg}</div><div class="k">近 5 次平均分</div></div>
      <div class="tile"><div class="v">${vocab.size}</div><div class="k">累積用過的單字</div></div>
      <div class="tile"><div class="v">${avgWords}</div><div class="k">平均每次說的字數</div></div>
    </div>
    <div class="card chart"><h2>近 14 天練習分鐘</h2>${barSvg}</div>
    <div class="card chart"><h2>程度變化</h2>${lvSvg}</div>`;
}

// ---------- 設定頁 ----------
function renderSettings() {
  $('#set-key').value = settings.geminiKey;
  $('#set-model').value = settings.model;
  $('#set-rate').value = settings.rate;
  $('#rate-val').textContent = `${Number(settings.rate).toFixed(2)}x`;
  $('#set-autosend').checked = settings.autoSend;
  $('#set-proxy').value = settings.proxyUrl;
  $('#set-secret').value = settings.appSecret;
  $('#set-level').value = settings.level;
  fillVoices();
}
function fillVoices() {
  const sel = $('#set-voice');
  const voices = speech.englishVoices();
  sel.innerHTML = '<option value="">自動（依角色配男聲／女聲）</option>' +
    voices.map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name)}（${esc(v.lang)}）</option>`).join('');
  sel.value = settings.voiceURI;
}
speech.onVoicesReady(() => { if (current === 'settings') fillVoices(); });

function readSettingsForm() {
  settings.geminiKey = $('#set-key').value.trim();
  settings.model = $('#set-model').value.trim() || defaults.model;
  settings.voiceURI = $('#set-voice').value;
  settings.rate = Number($('#set-rate').value);
  settings.autoSend = $('#set-autosend').checked;
  settings.proxyUrl = $('#set-proxy').value.trim();
  settings.appSecret = $('#set-secret').value.trim();
  settings.level = $('#set-level').value;
}
$('#set-rate').addEventListener('input', () => { $('#rate-val').textContent = `${Number($('#set-rate').value).toFixed(2)}x`; });
$('#btn-save-settings').addEventListener('click', () => {
  readSettingsForm();
  saveSettings();
  toast('設定已儲存');
  syncNow();
});
$('#btn-test-voice').addEventListener('click', () => {
  readSettingsForm();
  speech.speak("Hi! Let's practice English together. How was your day?", { voiceURI: settings.voiceURI, rate: settings.rate });
});
$('#btn-test-gemini').addEventListener('click', async () => {
  readSettingsForm();
  const st = $('#gemini-status');
  st.textContent = '測試中…';
  try { await gemini.testConnection(settings); st.textContent = '✅ 連線成功'; saveSettings(); } catch (err) { st.textContent = `❌ ${err.message}`; }
});
$('#btn-test-notion').addEventListener('click', async () => {
  readSettingsForm();
  const st = $('#notion-status');
  if (!notion.configured(settings)) { st.textContent = '請填寫網址與密碼'; return; }
  st.textContent = '測試中…';
  try {
    const r = await notion.ping(settings);
    st.textContent = `✅ 已連到「${r.sessionsDb}」與「${r.notesDb}」`;
    saveSettings();
    syncNow();
  } catch (err) { st.textContent = `❌ ${err.message}`; }
});

// 備份
$('#btn-export').addEventListener('click', async () => {
  const data = { version: 1, exportedAt: new Date().toISOString(), sessions: await db.getAll('sessions'), notes: await db.getAll('notes'), level: settings.level };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `英文練習備份-${dayKey(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#file-import').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    for (const s of data.sessions || []) await db.put('sessions', s);
    for (const n of data.notes || []) await db.put('notes', n);
    if (data.level && !settings.level) { settings.level = data.level; saveSettings(); }
    toast(`已匯入 ${data.sessions?.length || 0} 筆紀錄、${data.notes?.length || 0} 則筆記`);
  } catch { toast('檔案格式不正確'); }
  e.target.value = '';
});

// ---------- 啟動 ----------
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
show('practice');
updateSyncStatus();
syncNow();
