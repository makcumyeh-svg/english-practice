// 透過 Cloudflare Worker 中繼站讀寫 Notion；送不出去的資料先放本機佇列，之後自動補送
import * as db from './db.js';

export function configured(settings) {
  return !!(settings.proxyUrl && settings.appSecret);
}

async function api(settings, method, path, body) {
  const base = settings.proxyUrl.replace(/\/+$/, '');
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-App-Secret': settings.appSecret },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `中繼站錯誤 ${res.status}`);
  return data;
}

export const ping = (s) => api(s, 'GET', '/ping');
export const listSessions = (s) => api(s, 'GET', '/sessions');
export const getSession = (s, notionId) => api(s, 'GET', `/sessions/${notionId}`);
export const listNotes = (s) => api(s, 'GET', '/notes');
export const getMaterial = (s) => api(s, 'GET', '/material');

/** 放入佇列並嘗試立即送出 */
export async function enqueue(settings, item) {
  await db.put('queue', { ...item, at: Date.now() });
  return flush(settings);
}

let flushing = null;
/** 依序送出佇列；回傳剩餘筆數 */
export function flush(settings) {
  if (!configured(settings)) return Promise.resolve(-1);
  if (flushing) return flushing;
  flushing = (async () => {
    const items = (await db.getAll('queue')).sort((a, b) => a.qid - b.qid);
    for (const it of items) {
      try {
        await sendOne(settings, it);
        await db.del('queue', it.qid);
      } catch (err) {
        console.warn('Notion 同步失敗，稍後重試', err);
        break; // 保持順序，下次再送
      }
    }
    return (await db.getAll('queue')).length;
  })().finally(() => { flushing = null; });
  return flushing;
}

async function sendOne(settings, it) {
  if (it.type === 'session') {
    const local = await db.get('sessions', it.id);
    if (!local) return;
    const r = await api(settings, 'POST', '/sessions', local);
    await db.put('sessions', { ...local, notionId: r.notionId, notionUrl: r.url });
  } else if (it.type === 'note') {
    const local = await db.get('notes', it.id);
    if (!local) return; // 已刪除
    const r = await api(settings, 'POST', '/notes', local);
    await db.put('notes', { ...local, notionId: r.notionId });
  } else if (it.type === 'noteUpdate') {
    const local = await db.get('notes', it.id);
    const notionId = it.notionId || local?.notionId;
    if (!notionId) {
      // 還沒建立到 Notion：若已刪除就不用送；否則等建立後再更新
      if (it.archived) return;
      if (!local) return;
      throw new Error('筆記尚未建立到 Notion');
    }
    await api(settings, 'PATCH', `/notes/${notionId}`, it.archived ? { archived: true } : { reviewCount: local?.reviewCount || 0 });
  }
}

/** 從 Notion 拉回紀錄與筆記本，合併到本機（以 Notion 為準，保留尚未上傳的本機資料） */
export async function pull(settings) {
  if (!configured(settings)) return false;
  const pending = await db.getAll('queue');
  const pendingIds = new Set(pending.map((q) => q.id));

  const [sessions, notes] = await Promise.all([listSessions(settings), listNotes(settings)]);

  const localSessions = await db.getAll('sessions');
  const localById = new Map(localSessions.map((s) => [s.id, s]));
  for (const r of sessions) {
    const local = localById.get(r.id);
    if (local) {
      if (!local.notionId) await db.put('sessions', { ...local, notionId: r.notionId, notionUrl: r.url });
    } else {
      // 其他裝置的紀錄：先存摘要，打開時再向 Notion 讀完整內容
      await db.put('sessions', {
        id: r.id || r.notionId, notionId: r.notionId, notionUrl: r.url, remoteOnly: true,
        startedAt: r.date, minutes: r.minutes,
        scenario: { name: r.scenario, group: r.group },
        report: { cefr: r.level, fluency_score: r.score },
        mistakes: r.mistakes,
        wordStats: r.words != null ? { total: r.words, unique: r.uniqueWords, newCount: r.newWords } : undefined,
      });
    }
  }

  const remoteNoteIds = new Set(notes.map((n) => n.id));
  for (const n of notes) await db.put('notes', n);
  for (const n of await db.getAll('notes')) {
    // Notion 上已刪除的筆記，本機也移除（尚未上傳的保留）
    if (!remoteNoteIds.has(n.id) && n.notionId && !pendingIds.has(n.id)) await db.del('notes', n.id);
  }
  return true;
}
