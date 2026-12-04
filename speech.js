// 瀏覽器內建語音辨識（說話 → 文字）與朗讀（文字 → 語音）
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = !!Recognition;
export const canSpeak = 'speechSynthesis' in window;

let rec = null;

/**
 * 開始聆聽。lang: 'en-US' 或 'zh-TW'
 * onInterim(text) 即時顯示；回傳 Promise<string>（最終文字，可能為空字串）
 */
export function listen(lang, onInterim) {
  return new Promise((resolve, reject) => {
    if (!Recognition) return reject(new Error('這個瀏覽器不支援語音辨識，請改用 Chrome 或 Safari，或用打字'));
    stopListening();
    rec = new Recognition();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = true; // 由使用者再按一次結束，或靜默一段時間後自動結束
    rec.maxAlternatives = 1;
    let finalText = '';
    let silenceTimer = null;
    const armSilence = () => {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => rec && rec.stop(), 2500);
    };
    rec.onresult = (e) => {
      let interim = '';
      finalText = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      onInterim && onInterim((finalText + interim).trim());
      armSilence();
    };
    rec.onerror = (e) => {
      clearTimeout(silenceTimer);
      if (e.error === 'no-speech' || e.error === 'aborted') return; // 交給 onend 處理
      const msg = e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? '麥克風權限被拒絕，請在瀏覽器設定允許麥克風'
        : `語音辨識錯誤：${e.error}`;
      rec = null;
      reject(new Error(msg));
    };
    rec.onend = () => {
      clearTimeout(silenceTimer);
      rec = null;
      resolve(finalText.trim());
    };
    rec.start();
    armSilence();
  });
}

export function stopListening() {
  if (rec) { try { rec.stop(); } catch { /* 已停止 */ } }
}

export function isListening() { return !!rec; }

// ---------- 朗讀 ----------
export function englishVoices() {
  if (!canSpeak) return [];
  return speechSynthesis.getVoices().filter((v) => /^en(-|_|$)/i.test(v.lang));
}

export function onVoicesReady(cb) {
  if (!canSpeak) return cb();
  if (speechSynthesis.getVoices().length) cb();
  speechSynthesis.addEventListener?.('voiceschanged', cb);
}

// 依聲音名稱猜性別（各平台內建聲音名稱不同，盡量涵蓋常見的）
const FEMALE = /female|woman|aria|jenny|samantha|ava|emma|michelle|sonia|libby|natasha|zira|susan|karen|moira|tessa|serena|victoria|allison|ana|joanna|kendra|salli|catherine|google us english|google uk english female|hazel|heera|clara|aaliyah|nora|sara/i;
const MALE = /\bmale\b|\bman\b|guy|davis|andrew|brian|christopher|eric|roger|steffan|daniel|alex|fred|tom\b|aaron|arthur|oliver|george|ryan|james|thomas|mark|david|matthew|justin|joey|liam|google uk english male|rishi|william/i;
export function voiceGender(v) {
  if (FEMALE.test(v.name) && !/\bmale\b/i.test(v.name.replace(/female/ig, ''))) return 'f';
  if (MALE.test(v.name)) return 'm';
  return '';
}

function pickVoice(voiceURI, gender) {
  const voices = englishVoices();
  const chosen = voices.find((v) => v.voiceURI === voiceURI);
  if (chosen) return chosen;
  const pool = gender ? voices.filter((v) => voiceGender(v) === gender) : voices;
  const good = (list) => list.find((v) => /en-US/i.test(v.lang) && /natural|neural|online|premium|enhanced|google/i.test(v.name))
    || list.find((v) => /en-US/i.test(v.lang))
    || list.find((v) => /en-GB/i.test(v.lang))
    || list[0];
  return good(pool) || good(voices);
}

/** 朗讀；voiceURI 有指定就用指定聲音，否則依 gender（'m'/'f'）自動挑 */
export function speak(text, { voiceURI, rate = 0.95, gender = '' } = {}) {
  return new Promise((resolve) => {
    if (!canSpeak || !text) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice(voiceURI, gender);
    if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = 'en-US'; }
    u.rate = rate;
    let done = false;
    const finish = () => { if (!done) { done = true; clearInterval(poll); resolve(); } };
    u.onend = finish;
    u.onerror = finish;
    speechSynthesis.speak(u);
    // 少數瀏覽器不觸發 onend：改成定時檢查是否還在說
    let seenSpeaking = false;
    const startedAt = Date.now();
    const poll = setInterval(() => {
      if (speechSynthesis.speaking) seenSpeaking = true;
      else if (seenSpeaking || Date.now() - startedAt > 3000) finish();
    }, 300);
  });
}

export function stopSpeaking() { if (canSpeak) speechSynthesis.cancel(); }

// iOS 需要在使用者點擊時先「解鎖」語音
let unlocked = false;
export function unlockSpeech() {
  if (unlocked || !canSpeak) return;
  unlocked = true;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  speechSynthesis.speak(u);
}
