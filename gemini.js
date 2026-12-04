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

${scenario.presentation ? `PRESENTATION MODE
- Messages before [END OF PRESENTATION] are parts of the learner's presentation; you will not be asked to reply to them individually.
- For the turn that contains [END OF PRESENTATION], "corrections" must be empty (the presentation is evaluated later).
- The learner presents with the company's slide deck on screen; a [Slide N] tag shows which slide they were on. You may refer to a slide ("On slide 5 you mentioned…") but never say "[Slide N]" literally.
` : ''}${scenario.material ? `BACKGROUND MATERIAL about the learner's company (you have read it before the meeting; use it to ask informed, specific questions and to probe anything the learner states inaccurately or leaves out; never quote it at length or mention that you were given a document):
"""
${scenario.material}
"""
` : ''}
CHINESE HELP
- If the learner's message starts with [ZH-HELP], they spoke Chinese because they did not know how to say something. Put the best natural English way to say it in "help_phrase" (en = English, zh = their Chinese meaning, example = optional extra example). In "reply", say it briefly like a tutor ("You could say: ... Try saying it.") and then continue the role-play. corrections must be empty for this turn.`;
}

function toContents(history) {
  // history: [{role:'user'|'ai', text, zh?}]
  return history.map((m) => ({
    role: m.role === 'ai' ? 'model' : 'user',
    parts: [{ text: m.zh ? `[ZH-HELP] ${m.text}` : m.slide ? `[Slide ${m.slide}] ${m.text}` : m.text }],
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

const PRESENTATION_SCHEMA = S('OBJECT', {
  properties: {
    structure_zh: STR,
    missed_points_zh: S('ARRAY', { items: STR }),
    inaccuracies_zh: S('ARRAY', { items: STR }),
    qa_feedback_zh: STR,
  },
  required: ['structure_zh', 'missed_points_zh', 'inaccuracies_zh', 'qa_feedback_zh'],
});

export async function makeReport(settings, scenario, history) {
  const transcript = history
    .map((m) => (m.hidden ? `--- ${m.text} ---` : `${m.role === 'ai' ? 'Partner' : 'Learner'}${m.zh ? ' (asked in Chinese)' : ''}${m.slide ? ` [on slide ${m.slide}]` : ''}: ${m.text}`))
    .join('\n');
  const pres = !!scenario.presentation;
  const schema = pres
    ? { ...REPORT_SCHEMA, properties: { ...REPORT_SCHEMA.properties, presentation: PRESENTATION_SCHEMA }, required: [...REPORT_SCHEMA.required, 'presentation'] }
    : REPORT_SCHEMA;
  const presInstr = pres ? `
This session was a COMPANY PRESENTATION followed by Q&A (the presentation is everything the Learner said before "--- [END OF PRESENTATION] ---").
Also return "presentation" (all in Traditional Chinese):
- structure_zh: 2-3 sentences on structure and flow (opening, logical order, key messages, closing).
- missed_points_zh: important points about the company the Learner did not mention${scenario.material ? ' (compare with the background material)' : ' (based on what a typical audience would expect)'}; max 5.
- inaccuracies_zh: statements that conflict with the background material (numbers, names, facts); empty array if none or if no material.
- qa_feedback_zh: how well they handled the questions (directness, completeness, confidence).
In better_expressions, prefer professional presentation phrases (signposting, presenting numbers, handling questions).${scenario.material ? `\n\nBACKGROUND MATERIAL:\n"""\n${scenario.material}\n"""` : ''}` : '';
  return callJSON(settings, {
    temperature: 0.4,
    schema,
    system: `You are an experienced English speaking coach for Taiwanese professionals. Evaluate ONLY the Learner's English in the transcript (it came from speech recognition, so ignore punctuation/capitalization and obvious recognition glitches).${presInstr}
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
  });
}

// 公司簡介示範稿：依公司資料與聽眾，寫一份可以朗讀的英文簡報
const DEMO_SCHEMA = S('OBJECT', {
  properties: {
    title: STR,
    paragraphs: S('ARRAY', { items: S('OBJECT', { properties: { section_zh: STR, en: STR, zh: STR }, required: ['section_zh', 'en', 'zh'] }) }),
    key_phrases: S('ARRAY', { items: PHRASE }),
  },
  required: ['title', 'paragraphs', 'key_phrases'],
});

export async function makeDemo(settings, { material, audienceRole, audienceLabel, level }) {
  return callJSON(settings, {
    temperature: 0.6,
    schema: DEMO_SCHEMA,
    system: `You are an expert business presentation coach. Write a MODEL spoken company introduction that a Taiwanese sales professional at an electronic components distributor could deliver in English to this audience: ${audienceRole}
Requirements:
- Use ONLY facts from the background material; never invent numbers, names or claims. If something useful is missing, skip it.
- Length: about 2-3 minutes spoken (roughly 300-400 words), split into 5-7 paragraphs that follow a clear structure: opening & greeting, company overview, product lines / principals, customers & markets, strengths / why us (tailored to this audience), closing & invitation for questions.
- Natural spoken style with clear signposting ("Let me start with...", "Moving on to...", "To sum up..."). Language level: around CEFR ${level || 'B2'}, slightly above the learner's level but easy to follow aloud.
- For each paragraph: section_zh = short Traditional Chinese section name (e.g. 開場、公司概況), en = the English script, zh = a natural Traditional Chinese translation (台灣用語).
- key_phrases: 6-8 reusable presentation phrases from your script (en, zh meaning, example).
- title: short English title of the talk.`,
    contents: [{ role: 'user', parts: [{ text: `Audience: ${audienceLabel}\n\nBACKGROUND MATERIAL:\n"""\n${material}\n"""` }] }],
  });
}

export async function testConnection(settings) {
  const text = await call(settings, {
    contents: [{ role: 'user', parts: [{ text: 'Reply with just: OK' }] }],
  });
  return text.trim();
}
