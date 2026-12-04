// 動畫人物：每個情境一位角色，說話時嘴巴會動、會眨眼、聆聽時會側頭
// 全部用 SVG 畫，不需要下載圖片

const SKIN = { light: '#f6d3b8', fair: '#eec19f', tan: '#d9a07a', brown: '#a86b48', deep: '#7a4a2e' };
const HAIR = { black: '#1f1b1a', dark: '#3b2a20', brown: '#6b4428', auburn: '#8c3f22', blonde: '#d7b26a', gray: '#9a9a9f' };

// 角色設定：gender 用來挑選男聲／女聲
export const CHARACTERS = {
  'biz-price':        { name: 'Daniel Kim',    title: '原廠業務經理',   gender: 'm', skin: 'fair',  hair: 'side',  hairColor: 'black',  shirt: '#2c3e66', bg: '#dfe8fb', glasses: true,  tie: '#b23a3a' },
  'biz-lead':         { name: 'Emily Chen',    title: '原廠客戶經理',   gender: 'f', skin: 'light', hair: 'long',  hairColor: 'dark',   shirt: '#3b4f7a', bg: '#e4ecfb', blazer: true },
  'biz-meeting':      { name: 'Michael Brown', title: '區域主管',       gender: 'm', skin: 'light', hair: 'short', hairColor: 'gray',   shirt: '#2f3542', bg: '#e6e9f2', tie: '#2f6fed' },
  'biz-customer':     { name: 'Priya Patel',   title: '客戶採購經理',   gender: 'f', skin: 'brown', hair: 'bun',   hairColor: 'black',  shirt: '#6a3d7c', bg: '#efe4f5', blazer: true, earrings: true },
  'biz-call':         { name: 'Tom Wilson',    title: '海外窗口',       gender: 'm', skin: 'light', hair: 'short', hairColor: 'brown',  shirt: '#4a6b8a', bg: '#e1eef6', headset: true },
  'biz-smalltalk':    { name: 'Laura Martin',  title: '來訪合作夥伴',   gender: 'f', skin: 'light', hair: 'bob',   hairColor: 'blonde', shirt: '#c0603f', bg: '#fbe9e1' },
  'daily-free':       { name: 'Emma',          title: '英文家教',       gender: 'f', skin: 'fair',  hair: 'wavy',  hairColor: 'auburn', shirt: '#3f8f78', bg: '#e1f3ec', earrings: true },
  'daily-news':       { name: 'James',         title: '聊天夥伴',       gender: 'm', skin: 'tan',   hair: 'short', hairColor: 'dark',   shirt: '#7a6a55', bg: '#f1ece3', beard: true },
  'daily-hobby':      { name: 'Mia',           title: '新朋友',         gender: 'f', skin: 'light', hair: 'bob',   hairColor: 'dark',   shirt: '#e08a1e', bg: '#fdf0dc', hoodie: true },
  'travel-hotel':     { name: 'Olivia',        title: '飯店櫃檯',       gender: 'f', skin: 'deep',  hair: 'bun',   hairColor: 'black',  shirt: '#1f4d5c', bg: '#dff0f3', nameTag: true, blazer: true },
  'travel-restaurant':{ name: 'Lucas',         title: '餐廳服務生',     gender: 'm', skin: 'fair',  hair: 'side',  hairColor: 'brown',  shirt: '#f4f4f4', bg: '#f6ebe0', apron: '#2b2b2b' },
  'travel-airport':   { name: 'Ryan',          title: '航空櫃檯人員',   gender: 'm', skin: 'brown', hair: 'short', hairColor: 'black',  shirt: '#20376b', bg: '#e2e8f6', nameTag: true, tie: '#c9a227' },
  'pres-customer':    { name: 'Kevin Lee',     title: '新客戶・採購經理', gender: 'm', skin: 'fair',  hair: 'short', hairColor: 'black',  shirt: '#5a6b7c', bg: '', glasses: true },
  'pres-vendor':      { name: 'Sophia Wagner', title: '原廠・業務副總',   gender: 'f', skin: 'light', hair: 'bob',   hairColor: 'brown',  shirt: '#7a3b3b', bg: '', blazer: true, earrings: true },
  'pres-manager':     { name: 'Robert Hayes',  title: '外商主管',         gender: 'm', skin: 'light', hair: 'side',  hairColor: 'gray',   shirt: '#2b2f3a', bg: '', tie: '#8a6d3b' },
  'pres-coach':       { name: 'Grace',         title: '簡報教練・示範',   gender: 'f', skin: 'fair',  hair: 'long',  hairColor: 'dark',   shirt: '#8a5a3c', bg: '', blazer: true, earrings: true },
  'assessment':   { name: 'Emma',          title: '英文家教・程度評估', gender: 'f', skin: 'fair', hair: 'wavy', hairColor: 'auburn', shirt: '#3f8f78', bg: '#e1f3ec', earrings: true },
  'custom':           { name: 'Alex',          title: '角色扮演夥伴',   gender: 'm', skin: 'tan',   hair: 'side',  hairColor: 'dark',   shirt: '#455a64', bg: '#e6edf0', glasses: true },
};

export function characterFor(scenarioId) {
  return CHARACTERS[scenarioId] || CHARACTERS.custom;
}

// ---------- 繪圖 ----------
function hairBack(c, color) {
  if (c.hair === 'long') return `<path d="M54 92 Q50 40 100 34 Q150 40 146 92 L150 168 Q100 178 50 168 Z" fill="${color}"/>`;
  if (c.hair === 'wavy') return `<path d="M52 96 Q46 40 100 32 Q154 40 148 96 Q156 130 146 156 Q100 170 54 156 Q44 130 52 96 Z" fill="${color}"/>`;
  if (c.hair === 'bob') return `<path d="M56 96 Q52 42 100 36 Q148 42 144 96 L146 128 Q100 138 54 128 Z" fill="${color}"/>`;
  if (c.hair === 'bun') return `<circle cx="100" cy="34" r="17" fill="${color}"/>`;
  return '';
}

function hairFront(c, color) {
  switch (c.hair) {
    case 'side': return `<path d="M62 82 Q60 44 100 42 Q140 42 140 80 Q132 62 112 60 Q92 70 64 84 Z" fill="${color}"/>`;
    case 'short': return `<path d="M62 84 Q58 44 100 42 Q142 44 138 84 Q134 64 120 60 Q100 56 80 60 Q66 64 62 84 Z" fill="${color}"/>`;
    case 'long':
    case 'wavy': return `<path d="M62 92 Q58 46 100 44 Q142 46 138 92 Q130 66 100 62 Q78 66 70 82 Q66 88 62 92 Z" fill="${color}"/>`;
    case 'bob': return `<path d="M62 90 Q58 46 100 44 Q142 46 138 90 Q118 70 100 66 Q86 74 62 90 Z" fill="${color}"/>`;
    case 'bun': return `<path d="M63 84 Q60 48 100 46 Q140 48 137 84 Q128 64 100 60 Q72 64 63 84 Z" fill="${color}"/>`;
    default: return '';
  }
}

function body(c) {
  const parts = [];
  // 衣服
  if (c.hoodie) {
    parts.push(`<path d="M30 200 Q32 150 70 142 L130 142 Q168 150 170 200 Z" fill="${c.shirt}"/>`);
    parts.push(`<path d="M76 142 Q100 160 124 142" stroke="#00000022" stroke-width="5" fill="none"/>`);
  } else {
    parts.push(`<path d="M30 200 Q32 152 72 144 L128 144 Q168 152 170 200 Z" fill="${c.blazer ? c.shirt : c.shirt}"/>`);
  }
  // 領口（白襯衫）
  if (c.tie || c.blazer || c.nameTag) {
    parts.push(`<path d="M84 144 L100 170 L116 144 Z" fill="#ffffff"/>`);
  }
  if (c.blazer) {
    parts.push(`<path d="M72 144 L96 196 L84 200 L64 150 Z" fill="#00000022"/><path d="M128 144 L104 196 L116 200 L136 150 Z" fill="#00000022"/>`);
  }
  if (c.tie) parts.push(`<path d="M96 150 L104 150 L107 184 L100 194 L93 184 Z" fill="${c.tie}"/>`);
  if (c.apron) parts.push(`<path d="M70 168 L130 168 L136 200 L64 200 Z" fill="${c.apron}"/><path d="M78 168 L86 146 M122 168 L114 146" stroke="${c.apron}" stroke-width="4"/>`);
  if (c.nameTag) parts.push(`<rect x="124" y="164" width="26" height="12" rx="2" fill="#f5f5f5"/><rect x="128" y="168" width="18" height="3" rx="1.5" fill="#9aa3b5"/>`);
  return parts.join('');
}

// 米色溫暖風的頭像底色，依名字固定挑一個
const WARM_BG = ['#f3e3cf', '#f6dccb', '#efe2c4', '#ecdcd0', '#f4e6d4', '#e9dfc9', '#f2d9c4'];
function warmBg(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return WARM_BG[h % WARM_BG.length];
}

export function svgFor(c) {
  c = { ...c, bg: warmBg(c.name) };
  const skin = SKIN[c.skin] || SKIN.fair;
  const hair = HAIR[c.hairColor] || HAIR.dark;
  const shade = '#00000018';
  return `
<svg class="avatar-svg" viewBox="0 0 200 200" role="img" aria-label="${c.name}">
  <circle cx="100" cy="100" r="100" fill="${c.bg}"/>
  <g class="av-body">${body(c)}</g>
  <g class="av-head">
    ${hairBack(c, hair)}
    <rect x="88" y="122" width="24" height="26" rx="8" fill="${skin}"/>
    <rect x="88" y="130" width="24" height="8" fill="${shade}"/>
    <ellipse cx="62" cy="98" rx="8" ry="11" fill="${skin}"/>
    <ellipse cx="138" cy="98" rx="8" ry="11" fill="${skin}"/>
    ${c.earrings ? '<circle cx="61" cy="112" r="3" fill="#e5c158"/><circle cx="139" cy="112" r="3" fill="#e5c158"/>' : ''}
    <ellipse cx="100" cy="92" rx="38" ry="44" fill="${skin}"/>
    ${c.beard ? `<path d="M66 100 Q70 136 100 138 Q130 136 134 100 Q128 122 100 124 Q72 122 66 100 Z" fill="${hair}" opacity=".85"/>` : ''}
    ${hairFront(c, hair)}
    <g class="av-brows" stroke="${hair}" stroke-width="3.5" stroke-linecap="round" fill="none">
      <path d="M76 76 Q84 71 92 75"/><path d="M108 75 Q116 71 124 76"/>
    </g>
    <g class="av-eyes">
      <g class="av-eye"><ellipse cx="84" cy="90" rx="5" ry="6" fill="#2a2320"/><circle class="av-glint" cx="86" cy="88" r="1.6" fill="#fff"/></g>
      <g class="av-eye"><ellipse cx="116" cy="90" rx="5" ry="6" fill="#2a2320"/><circle class="av-glint" cx="118" cy="88" r="1.6" fill="#fff"/></g>
    </g>
    ${c.glasses ? '<g stroke="#2d2d2d" stroke-width="2.5" fill="none"><rect x="72" y="80" width="24" height="20" rx="6"/><rect x="104" y="80" width="24" height="20" rx="6"/><path d="M96 89 L104 89"/></g>' : ''}
    <path d="M100 96 Q97 106 100 108 Q103 109 105 107" stroke="${shade}" stroke-width="2.5" fill="none" stroke-linecap="round"/>
    <ellipse cx="74" cy="108" rx="7" ry="4" fill="#f08a8a" opacity=".25"/>
    <ellipse cx="126" cy="108" rx="7" ry="4" fill="#f08a8a" opacity=".25"/>
    <g class="av-mouth">
      <path class="av-smile" d="M88 116 Q100 125 112 116" stroke="#8a3b34" stroke-width="3" fill="none" stroke-linecap="round"/>
      <ellipse class="av-open" cx="100" cy="119" rx="8" ry="1" fill="#6e2a25"/>
    </g>
    ${c.headset ? '<path d="M58 92 Q58 40 100 38 Q142 40 142 92" stroke="#333" stroke-width="5" fill="none"/><rect x="52" y="86" width="12" height="20" rx="5" fill="#333"/><rect x="136" y="86" width="12" height="20" rx="5" fill="#333"/><path d="M58 104 Q66 124 86 122" stroke="#333" stroke-width="3" fill="none"/><circle cx="87" cy="122" r="3.5" fill="#333"/>' : ''}
  </g>
</svg>`;
}

// ---------- 狀態與動畫 ----------
export function mount(container, c) {
  container.innerHTML = `
    <div class="avatar-wrap idle">
      ${svgFor(c)}
      <div class="avatar-waves" aria-hidden="true"><span></span><span></span><span></span></div>
    </div>
    <div class="avatar-info">
      <div class="avatar-name">${c.name}</div>
      <div class="avatar-title">${c.title}</div>
      <div class="avatar-status">準備中…</div>
    </div>`;
  const wrap = container.querySelector('.avatar-wrap');
  const mouth = container.querySelector('.av-open');
  const smile = container.querySelector('.av-smile');
  const status = container.querySelector('.avatar-status');
  let talkTimer = null;

  const STATUS = { idle: '', speaking: '說話中…', listening: '正在聽你說', thinking: '想一想…' };

  function setState(state) {
    wrap.className = `avatar-wrap ${state}`;
    status.textContent = STATUS[state] ?? '';
    clearInterval(talkTimer);
    if (state === 'speaking') {
      smile.style.opacity = '0';
      talkTimer = setInterval(() => {
        // 隨機開合，看起來像在說話
        const ry = Math.random() < 0.18 ? 1 : 2 + Math.random() * 6;
        mouth.setAttribute('ry', ry.toFixed(1));
      }, 95);
    } else {
      smile.style.opacity = '1';
      mouth.setAttribute('ry', '1');
    }
  }
  return { setState };
}
