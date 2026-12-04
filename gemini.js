// 呼叫 Google Gemini API（金鑰只存在使用者自己的瀏覽器）
const BASE = 'https://generativelanguage.googleapis.com/v1beta';

// 有填本機金鑰就直接呼叫 Gemini；否則透過中繼站（金鑰存在 Cloudflare）
export function ready(settings) {
  return !!(settings.geminiKey || (settings.proxyUrl && settings.appSecret));
}

async function call(settings, body) {
  if (!ready(settings)) throw new Error('尚未登入（請輸入 APP 密碼）');
  const model = (settings.model || 'gemini-2.5-flash').trim();
  const res = settings.geminiKey
    ? await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.geminiKey.trim() },
      body: JSON.stringify(body),
    })
    : await fetch(`${settings.proxyUrl.replace(/\/+$/, '')}/gemini/${encodeURIComponent(model)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-App-Secret': settings.appSecret },
      body: JSON.stringify(body),
    });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || res.statusText;
    throw new Error(`Gemini 錯誤（${res.status}）：${msg}`);
  }
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
  if (!text) throw new Error('Gemini 沒有回覆內容（可能被安全機制擋下），請再試一次');
  return text;
}

async function callJSON(settings, { system, contents, schema, temperature = 0.8 }) {
  const text = await call(settings, {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: { temperature, responseMimeType: 'application/json', responseSchema: schema },
  });
  try {
    return JSON.parse(text);
  } catch {
    // 偶爾模型會包上 ```json，做一次寬鬆解析
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('AI 回覆格式不正確，請再試一次');
  }
}

const S = (type, extra = {}) => ({ type, ...extra });
const STR = S('STRING');
const CORRECTION = S('OBJECT', {
  properties: { original: STR, better: STR, explanation_zh: STR },
  required: ['original', 'better', 'explanation_zh'],
});
const PHRASE = S('OBJECT', {
  properties: { en: STR, zh: STR, example: STR },
  required: ['en', 'zh'],
});

const TURN_SCHEMA = S('OBJECT', {
  properties: {
    reply: STR,
    corrections: S('ARRAY', { items: CORRECTION }),
    help_phrase: PHRASE,
  },
  required: ['reply', 'corrections'],
});

const REPORT_SCHEMA = S('OBJECT', {
  properties: {
    cefr: S('STRING', { enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] }),
    fluency_score: S('INTEGER'),
    summary_zh: STR,
    strengths_zh: S('ARRAY', { items: STR }),
    corrections: S('ARRAY', { items: CORRECTION }),
    better_expressions: S('ARRAY', { items: PHRASE }),
    vocabulary: S('ARRAY', { items: PHRASE }),
    next_tip_zh: STR,
  },
  required: ['cefr', 'fluency_score', 'summary_zh', 'strengths_zh', 'corrections', 'better_expressions', 'vocabulary', 'next_tip_zh'],
});

function levelGuide(level) {
  if (!level) return 'The learner\'s level is unknown yet; start at an intermediate (B1) level and adapt to how they speak.';
  return `The learner's level is about CEFR ${level}. Speak at a level slightly above it (i+1): clear, natural, not too fast in wording, and adapt if they struggle.`;
}

function systemPrompt(scenario, level) {
  return `You are an English speaking-practice partner for a Taiwanese professional (native Mandarin speaker) who works at an electronic components distributor.
SCENARIO: ${scenario.role}
${levelGuide(level)}

CONVERSATION RULES
- Stay in role and keep the conversation going. Reply in 1-3 short spoken sentences (this is read aloud by text-to-speech), usually ending with a question or prompt for the learner.
- Do NOT correct the learner inside "reply"; the reply must sound like natural conversation. No markdown, no emojis, no lists.
- The learner's speech comes from speech recognition, so ignore missing punctuation, capitalization and obvious recognition glitches.

CORRECTIONS (shown silently on screen)
- In "corrections", list real mistakes from the learner's LATEST message only: grammar, wrong word, unnatural phrasing, Chinglish. Max 3, most important first.
- "original" = the learner's exact words, "better" = a natural version, "explanation_zh" = a short explanation in Traditional Chinese (台灣用語).
- If the sentence is fine, return an empty array. Do not nitpick punctuation.

CHINESE HELP
- If the learner's message starts with [ZH-HELP], they spoke Chinese because they did not know how to say something. Put the best natural English way to say it in "help_phrase" (en = English, zh = their Chinese meaning, example = optional extra example). In "reply", say it briefly like a tutor ("You could say: ... Try saying it.") and then continue the role-play. corrections must be empty for this turn.`;
}

function toContents(history) {
  // history: [{role:'user'|'ai', text, zh?}]
  return history.map((m) => ({
    role: m.role === 'ai' ? 'model' : 'user',
    parts: [{ text: m.zh ? `[ZH-HELP] ${m.text}` : m.text }],
  }));
}

export async function startTurn(settings, scenario, level) {
  return callJSON(settings, {
    system: systemPrompt(scenario, level),
    contents: [{ role: 'user', parts: [{ text: '(The learner has just joined. Open the conversation in role with a short greeting and a first question. corrections must be empty.)' }] }],
    schema: TURN_SCHEMA,
  });
}

export async function nextTurn(settings, scenario, level, history) {
  const contents = [
    { role: 'user', parts: [{ text: '(Session start.)' }] },
    ...toContents(history),
  ];
  return callJSON(settings, { system: systemPrompt(scenario, level), contents, schema: TURN_SCHEMA });
}

export async function makeReport(settings, scenario, history) {
  const transcript = history
    .map((m) => `${m.role === 'ai' ? 'Partner' : 'Learner'}${m.zh ? ' (asked in Chinese)' : ''}: ${m.text}`)
    .join('\n');
  return callJSON(settings, {
    temperature: 0.4,
    system: `You are an experienced English speaking coach for Taiwanese professionals. Evaluate ONLY the Learner's English in the transcript (it came from speech recognition, so ignore punctuation/capitalization and obvious recognition glitches).
Return:
- cefr: estimated CEFR speaking level.
- fluency_score: 1-10 overall speaking score.
- summary_zh: 2-3 sentences of overall feedback in Traditional Chinese (台灣用語), encouraging but honest.
- strengths_zh: 1-3 things they did well (Traditional Chinese).
- corrections: the most important mistakes (max 8), each with original / better / explanation_zh.
- better_expressions: 3-6 more natural or more professional ways to say things they tried to say (en, zh meaning, example sentence).
- vocabulary: 3-6 useful words or phrases for this scenario they should learn (en, zh, example).
- next_tip_zh: one concrete thing to focus on next time (Traditional Chinese).
If the learner said very little, still give a best-effort estimate.`,
    contents: [{ role: 'user', parts: [{ text: `Scenario: ${scenario.name} — ${scenario.desc}\n\nTranscript:\n${transcript}` }] }],
    schema: REPORT_SCHEMA,
  });
}

export async function testConnection(settings) {
  const text = await call(settings, {
    contents: [{ role: 'user', parts: [{ text: 'Reply with just: OK' }] }],
  });
  return text.trim();
}
