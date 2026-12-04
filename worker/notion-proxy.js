/**
 * Cloudflare Worker：英文口說練習 APP 的 Notion 中繼站
 *
 * 需要在 Cloudflare 設定的變數（Settings → Variables and Secrets）：
 *   NOTION_TOKEN   Notion Integration 的金鑰（Secret）
 *   SESSIONS_DB    「英文練習紀錄」資料庫 ID
 *   NOTES_DB       「英文筆記本」資料庫 ID
 *   APP_SECRET     自訂的 APP 密碼（Secret），APP 設定頁要填一樣的
 *   GEMINI_KEY     Google Gemini API 金鑰（Secret）；設了之後各裝置只要輸入 APP 密碼
 *   ALLOWED_ORIGIN （選填）你的 APP 網址，例如 https://你的帳號.github.io ；不填則允許任何網址（仍需密碼）
 */
const NOTION = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      if (!env.APP_SECRET || request.headers.get('X-App-Secret') !== env.APP_SECRET) {
        return json({ error: 'APP 密碼錯誤' }, 401, cors);
      }
      const url = new URL(request.url);
      const parts = url.pathname.split('/').filter(Boolean);
      const n = notion(env);
      const body = ['POST', 'PATCH'].includes(request.method) ? await request.json() : null;

      if (parts[0] === 'ping') {
        const [a, b] = await Promise.all([n('GET', `/databases/${env.SESSIONS_DB}`), n('GET', `/databases/${env.NOTES_DB}`)]);
        return json({ ok: true, sessionsDb: plain(a.title), notesDb: plain(b.title), gemini: !!env.GEMINI_KEY }, 200, cors);
      }
      if (parts[0] === 'material' && request.method === 'GET') {
        return json(await material(n), 200, cors);
      }
      if (parts[0] === 'gemini' && request.method === 'POST') {
        return gemini(env, parts[1], body, cors);
      }
      if (parts[0] === 'sessions') {
        if (request.method === 'GET' && !parts[1]) return json(await listSessions(n, env), 200, cors);
        if (request.method === 'GET' && parts[1]) return json(await getSession(n, parts[1]), 200, cors);
        if (request.method === 'POST') return json(await createSession(n, env, body), 200, cors);
      }
      if (parts[0] === 'notes') {
        if (request.method === 'GET') return json(await listNotes(n, env), 200, cors);
        if (request.method === 'POST') return json(await createNote(n, env, body), 200, cors);
        if (request.method === 'PATCH' && parts[1]) return json(await updateNote(n, parts[1], body), 200, cors);
      }
      return json({ error: 'Not found' }, 404, cors);
    } catch (err) {
      return json({ error: String(err.message || err) }, 500, cors);
    }
  },
};

// ---------- Gemini 轉送（金鑰只放在 Cloudflare，各裝置不用再填） ----------
async function gemini(env, model, body, cors) {
  if (!env.GEMINI_KEY) return json({ error: { message: '中繼站尚未設定 GEMINI_KEY' } }, 400, cors);
  if (!/^[\w.-]{1,80}$/.test(model || '')) return json({ error: { message: '模型名稱不正確' } }, 400, cors);
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
    body: JSON.stringify(body),
  });
  return new Response(await res.text(), { status: res.status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
}

// ---------- 公司簡介資料（Notion 頁面「公司簡介（練習用）」） ----------
const MATERIAL_TITLE = '公司簡介（練習用）';
const TEXT_BLOCKS = ['paragraph', 'heading_1', 'heading_2', 'heading_3', 'bulleted_list_item', 'numbered_list_item',
  'quote', 'callout', 'toggle', 'to_do'];

async function pageText(n, blockId, depth = 0) {
  const lines = [];
  for (const b of await childrenAll(n, blockId)) {
    let line = '';
    if (TEXT_BLOCKS.includes(b.type)) {
      const t = plain(b[b.type].rich_text);
      const prefix = b.type.startsWith('heading') ? '## ' : b.type.endsWith('list_item') ? '- ' : '';
      line = t ? prefix + t : '';
    } else if (b.type === 'table_row') {
      line = b.table_row.cells.map((c) => plain(c)).join(' | ');
    }
    if (line) lines.push('  '.repeat(depth) + line);
    if (b.has_children && depth < 3 && b.type !== 'child_page' && b.type !== 'child_database') {
      lines.push(...await pageText(n, b.id, depth + 1));
    }
  }
  return lines;
}

async function material(n) {
  const r = await n('POST', '/search', { query: MATERIAL_TITLE, filter: { property: 'object', value: 'page' }, page_size: 10 });
  const page = r.results.find((p) => {
    const t = Object.values(p.properties || {}).find((x) => x.type === 'title');
    return plain(t?.title) === MATERIAL_TITLE;
  });
  if (!page) return { found: false, text: '' };
  const text = (await pageText(n, page.id)).join('\n');
  return { found: true, text: text.slice(0, 20000) };
}

// ---------- 共用 ----------
function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*';
  const allowed = env.ALLOWED_ORIGIN ? env.ALLOWED_ORIGIN.split(',').map((s) => s.trim()) : null;
  return {
    'Access-Control-Allow-Origin': !allowed || allowed.includes(origin) ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-App-Secret',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}

function notion(env) {
  return async (method, path, body) => {
    const res = await fetch(NOTION + path, {
      method,
      headers: {
        Authorization: `Bearer ${env.NOTION_TOKEN}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Notion ${res.status}: ${data.message || res.statusText}`);
    return data;
  };
}

// Notion 每段文字上限 2000 字
function rt(text, opts = {}) {
  const s = String(text ?? '');
  const out = [];
  for (let i = 0; i < s.length || i === 0; i += 1900) {
    out.push({ type: 'text', text: { content: s.slice(i, i + 1900) }, annotations: opts.bold ? { bold: true } : undefined });
    if (!s.length) break;
  }
  return out.slice(0, 100);
}
const plain = (arr) => (arr || []).map((t) => t.plain_text || t.text?.content || '').join('');
const para = (text) => ({ object: 'block', type: 'paragraph', paragraph: { rich_text: rt(text) } });
const h2 = (text) => ({ object: 'block', type: 'heading_2', heading_2: { rich_text: rt(text) } });
const bullet = (text) => ({ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: rt(text) } });
const richPara = (segments) => ({
  object: 'block', type: 'paragraph',
  paragraph: { rich_text: segments.map(([t, bold]) => ({ type: 'text', text: { content: String(t).slice(0, 1900) }, annotations: { bold: !!bold } })) },
});

async function queryAll(n, dbId, body = {}) {
  const results = [];
  let cursor;
  do {
    const page = await n('POST', `/databases/${dbId}/query`, { ...body, page_size: 100, start_cursor: cursor });
    results.push(...page.results);
    cursor = page.has_more ? page.next_cursor : undefined;
  } while (cursor && results.length < 1000);
  return results;
}

async function childrenAll(n, blockId) {
  const out = [];
  let cursor;
  do {
    const q = cursor ? `?page_size=100&start_cursor=${cursor}` : '?page_size=100';
    const page = await n('GET', `/blocks/${blockId}/children${q}`);
    out.push(...page.results);
    cursor = page.has_more ? page.next_cursor : undefined;
  } while (cursor);
  return out;
}

async function appendChunks(n, blockId, blocks) {
  for (let i = 0; i < blocks.length; i += 100) {
    await n('PATCH', `/blocks/${blockId}/children`, { children: blocks.slice(i, i + 100) });
  }
}

async function findByLocalId(n, dbId, localId) {
  const r = await n('POST', `/databases/${dbId}/query`, {
    filter: { property: '本機ID', rich_text: { equals: localId } }, page_size: 1,
  });
  return r.results[0];
}

// ---------- 練習紀錄 ----------
function sessionSummary(p) {
  const pr = p.properties;
  return {
    notionId: p.id,
    id: plain(pr['本機ID']?.rich_text),
    title: plain(pr['標題']?.title),
    date: pr['日期']?.date?.start || p.created_time,
    scenario: pr['情境']?.select?.name || '',
    group: pr['分類']?.select?.name || '',
    minutes: pr['分鐘數']?.number || 0,
    level: pr['程度']?.select?.name || '',
    score: pr['分數']?.number ?? null,
    mistakes: pr['錯誤數']?.number ?? null,
    words: pr['總字數']?.number ?? null,
    uniqueWords: pr['不同單字']?.number ?? null,
    newWords: pr['新單字數']?.number ?? null,
    url: p.url,
  };
}

async function listSessions(n, env) {
  const pages = await queryAll(n, env.SESSIONS_DB, { sorts: [{ property: '日期', direction: 'descending' }] });
  return pages.map(sessionSummary);
}

async function getSession(n, notionId) {
  const blocks = await childrenAll(n, notionId);
  const toggle = blocks.find((b) => b.type === 'toggle' && plain(b.toggle.rich_text).startsWith('原始資料'));
  if (!toggle) return { error: '這筆紀錄沒有原始資料' };
  const inner = await childrenAll(n, toggle.id);
  const code = inner.find((b) => b.type === 'code');
  return JSON.parse(plain(code.code.rich_text));
}

function sessionBlocks(s) {
  const r = s.report || {};
  const blocks = [];
  blocks.push(h2('結束報告'));
  blocks.push(richPara([['程度：', true], [r.cefr || '-'], ['　分數：', true], [`${r.fluency_score ?? '-'}/10`], ['　時間：', true], [`${s.minutes} 分鐘`]]));
  if (s.wordStats) {
    const w = s.wordStats;
    blocks.push(richPara([['單字：', true], [`總共說了 ${w.total} 個字，用了 ${w.unique} 個不同單字，新單字 ${w.newCount} 個`]]));
    if (w.newCount) blocks.push(para(`🆕 新單字：${w.newWords.join(', ')}`));
  }
  if (r.summary_zh) blocks.push(para(r.summary_zh));
  const pr = r.presentation;
  if (pr) {
    blocks.push(para('🎤 簡報回饋'));
    if (pr.structure_zh) blocks.push(bullet(`結構：${pr.structure_zh}`));
    (pr.missed_points_zh || []).forEach((t) => blocks.push(bullet(`漏講：${t}`)));
    (pr.inaccuracies_zh || []).forEach((t) => blocks.push(bullet(`待確認：${t}`)));
    if (pr.qa_feedback_zh) blocks.push(bullet(`問答：${pr.qa_feedback_zh}`));
  }
  if (r.strengths_zh?.length) { blocks.push(para('👍 做得好')); r.strengths_zh.forEach((t) => blocks.push(bullet(t))); }
  if (r.corrections?.length) {
    blocks.push(para('✏️ 需要修正'));
    r.corrections.forEach((c) => blocks.push(bullet(`${c.original} → ${c.better}（${c.explanation_zh}）`)));
  }
  if (r.better_expressions?.length) {
    blocks.push(para('💬 更道地的說法'));
    r.better_expressions.forEach((p) => blocks.push(bullet(`${p.en} — ${p.zh}${p.example ? `｜例：${p.example}` : ''}`)));
  }
  if (r.vocabulary?.length) {
    blocks.push(para('📚 建議單字／片語'));
    r.vocabulary.forEach((p) => blocks.push(bullet(`${p.en} — ${p.zh}${p.example ? `｜例：${p.example}` : ''}`)));
  }
  if (r.next_tip_zh) blocks.push(richPara([['下次重點：', true], [r.next_tip_zh]]));
  blocks.push(h2('逐字稿'));
  (s.history || []).filter((m) => !m.hidden).forEach((m) => {
    const who = m.role === 'ai' ? 'AI' : (m.zh ? '我（中文求助）' : '我');
    blocks.push(richPara([[`${who}：`, true], [m.text]]));
    (m.corrections || []).forEach((c) => blocks.push(bullet(`✏️ ${c.original} → ${c.better}（${c.explanation_zh}）`)));
    if (m.help) blocks.push(bullet(`💡 ${m.help.en} — ${m.help.zh}`));
  });
  return blocks;
}

async function createSession(n, env, s) {
  const existing = await findByLocalId(n, env.SESSIONS_DB, s.id);
  if (existing) return sessionSummary(existing);
  const r = s.report || {};
  const mistakes = (s.history || []).reduce((a, m) => a + (m.corrections?.length || 0), 0);
  const props = {
    '標題': { title: rt(`${s.scenario.name}｜${s.startedAt.slice(0, 10)}`) },
    '日期': { date: { start: s.startedAt } },
    // select 選項名稱不能有逗號
    '情境': { select: { name: s.scenario.name.replace(/,/g, ' ').slice(0, 90) } },
    '分類': { select: { name: s.scenario.group.replace(/,/g, ' ') } },
    '分鐘數': { number: s.minutes },
    '錯誤數': { number: mistakes },
    '本機ID': { rich_text: rt(s.id) },
  };
  const w = s.wordStats;
  if (w) {
    props['總字數'] = { number: w.total };
    props['不同單字'] = { number: w.unique };
    props['新單字數'] = { number: w.newCount };
    props['新單字'] = { rich_text: rt((w.newWords || []).join(', ')) };
  }
  if (r.cefr) props['程度'] = { select: { name: r.cefr } };
  if (typeof r.fluency_score === 'number') props['分數'] = { number: r.fluency_score };

  const page = await n('POST', '/pages', { parent: { database_id: env.SESSIONS_DB }, properties: props });
  await appendChunks(n, page.id, sessionBlocks(s));
  // 原始資料（給 APP 讀回用）放在收合區塊內
  const raw = JSON.stringify(s);
  await n('PATCH', `/blocks/${page.id}/children`, {
    children: [{
      object: 'block', type: 'toggle',
      toggle: {
        rich_text: rt('原始資料（APP 使用，請勿修改）'),
        children: [{ object: 'block', type: 'code', code: { language: 'json', rich_text: rt(raw) } }],
      },
    }],
  });
  return sessionSummary(page);
}

// ---------- 筆記本 ----------
function noteFromPage(p) {
  const pr = p.properties;
  return {
    notionId: p.id,
    id: plain(pr['本機ID']?.rich_text) || p.id,
    en: plain(pr['英文']?.title),
    zh: plain(pr['中文']?.rich_text),
    example: plain(pr['例句']?.rich_text),
    type: pr['類型']?.select?.name || '',
    source: plain(pr['來源']?.rich_text),
    reviewCount: pr['複習次數']?.number || 0,
    createdAt: pr['加入日期']?.date?.start || p.created_time,
  };
}

async function listNotes(n, env) {
  const pages = await queryAll(n, env.NOTES_DB, { sorts: [{ timestamp: 'created_time', direction: 'descending' }] });
  return pages.map(noteFromPage);
}

async function createNote(n, env, note) {
  const existing = await findByLocalId(n, env.NOTES_DB, note.id);
  if (existing) return noteFromPage(existing);
  const page = await n('POST', '/pages', {
    parent: { database_id: env.NOTES_DB },
    properties: {
      '英文': { title: rt(note.en) },
      '中文': { rich_text: rt(note.zh) },
      '例句': { rich_text: rt(note.example || '') },
      '類型': { select: { name: note.type || '句型' } },
      '來源': { rich_text: rt(note.source || '') },
      '複習次數': { number: note.reviewCount || 0 },
      '本機ID': { rich_text: rt(note.id) },
      '加入日期': { date: { start: note.createdAt } },
    },
  });
  return noteFromPage(page);
}

async function updateNote(n, notionId, patch) {
  if (patch.archived) {
    await n('PATCH', `/pages/${notionId}`, { archived: true });
    return { ok: true };
  }
  const page = await n('PATCH', `/pages/${notionId}`, {
    properties: { '複習次數': { number: patch.reviewCount || 0 } },
  });
  return noteFromPage(page);
}
