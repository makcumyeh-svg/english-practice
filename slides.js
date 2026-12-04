// 公司簡介投影片：用 pdf.js 把 slides/company-profile.pdf 畫在畫面上
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
export const PDF_URL = 'slides/company-profile.pdf';

let libPromise, docPromise;

function loadLib() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  libPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDFJS + 'pdf.min.js';
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
      resolve(window.pdfjsLib);
    };
    s.onerror = () => { libPromise = null; reject(new Error('投影片元件載入失敗，請檢查網路')); };
    document.head.appendChild(s);
  });
  return libPromise;
}

function loadDoc() {
  docPromise ??= loadLib()
    .then((lib) => lib.getDocument(PDF_URL).promise)
    .catch((e) => { docPromise = null; throw e; });
  return docPromise;
}

// 掛到容器上，回傳控制物件
export function mount(box, { onChange } = {}) {
  box.innerHTML = `
    <div class="slide-canvas-wrap"><canvas></canvas><div class="slide-msg">投影片載入中…</div></div>
    <div class="slide-bar">
      <button type="button" class="slide-prev" aria-label="上一頁">◀</button>
      <span class="slide-count">– / –</span>
      <button type="button" class="slide-next" aria-label="下一頁">▶</button>
    </div>`;
  const canvas = box.querySelector('canvas');
  const msg = box.querySelector('.slide-msg');
  const count = box.querySelector('.slide-count');
  const prev = box.querySelector('.slide-prev');
  const next = box.querySelector('.slide-next');
  const state = { page: 1, total: 0, doc: null, task: null, alive: true };

  async function render() {
    if (!state.doc || !state.alive) return;
    count.textContent = `${state.page} / ${state.total}`;
    prev.disabled = state.page <= 1;
    next.disabled = state.page >= state.total;
    try {
      const p = await state.doc.getPage(state.page);
      const wrap = canvas.parentElement;
      const base = p.getViewport({ scale: 1 });
      // 依容器大小縮放，保持比例
      const scale = Math.min(wrap.clientWidth / base.width, (wrap.clientHeight || 9999) / base.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = p.getViewport({ scale: scale * dpr });
      state.task?.cancel();
      const off = document.createElement('canvas');
      off.width = vp.width; off.height = vp.height;
      state.task = p.render({ canvasContext: off.getContext('2d'), viewport: vp });
      await state.task.promise;
      if (!state.alive) return;
      canvas.width = off.width; canvas.height = off.height;
      canvas.getContext('2d').drawImage(off, 0, 0);
      canvas.style.width = `${vp.width / dpr}px`;
      canvas.style.height = `${vp.height / dpr}px`;
      msg.classList.add('hidden');
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') { msg.textContent = '這一頁顯示失敗'; msg.classList.remove('hidden'); }
    }
  }

  function go(n) {
    if (!state.total) return;
    const p = Math.max(1, Math.min(state.total, n));
    if (p === state.page) return;
    state.page = p;
    render();
    onChange?.(p);
  }

  prev.onclick = () => go(state.page - 1);
  next.onclick = () => go(state.page + 1);
  const ro = new ResizeObserver(() => render());

  loadDoc()
    .then((doc) => {
      if (!state.alive) return;
      state.doc = doc; state.total = doc.numPages;
      ro.observe(canvas.parentElement);
      render();
    })
    .catch(() => { msg.textContent = '找不到公司簡介投影片（slides/company-profile.pdf）'; });

  return {
    get page() { return state.page; },
    get total() { return state.total; },
    next: () => go(state.page + 1),
    go,
    destroy() { state.alive = false; state.task?.cancel(); ro.disconnect(); box.innerHTML = ''; },
  };
}
