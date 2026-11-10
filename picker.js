(() => {
  if (document.querySelector('#focus-quote-picker')) return;

  const frame = document.createElement('div');
  const bar = document.createElement('div');
  frame.id = 'focus-quote-picker-frame';
  bar.id = 'focus-quote-picker';
  const style = document.createElement('style');
  style.textContent = `
    #focus-quote-picker-frame{position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #4a8055;background:#70a57a22;border-radius:4px;box-sizing:border-box}
    #focus-quote-picker{position:fixed;z-index:2147483647;bottom:22px;left:50%;transform:translateX(-50%);width:min(94vw,680px);display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px 14px;background:#18231c;color:#fff;border-radius:12px;box-shadow:0 12px 44px #0007;font:14px/1.45 system-ui,sans-serif}
    #focus-quote-picker button{border:1px solid #607866;border-radius:7px;padding:7px 10px;background:#26392b;color:#fff;cursor:pointer;font:inherit}
    #focus-quote-picker button:hover{background:#3d5943}#focus-quote-picker button.primary{background:#a6d4aa;color:#16231a;border-color:#a6d4aa}
    #focus-quote-picker span{flex:1 1 200px}#focus-quote-picker small{font-size:12px;color:#bad0bc}
  `;
  const status = document.createElement('span');
  const up = document.createElement('button'); up.type = 'button'; up.textContent = '扩大范围 ↑';
  const down = document.createElement('button'); down.type = 'button'; down.textContent = '缩小范围 ↓';
  const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '重新选择';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消';
  const confirm = document.createElement('button'); confirm.type = 'button'; confirm.className = 'primary'; confirm.textContent = '用这篇正文阅读';
  bar.append(status, up, down, retry, cancel, confirm);
  document.documentElement.append(style, frame, bar);

  let selected = null;
  const parents = [];
  let frozen = false;

  function usefulAncestor(start) {
    let element = start;
    while (element && element !== document.body) {
      const length = element.innerText?.trim().length || 0;
      if (length >= 300 && element.querySelectorAll('p,li,blockquote').length >= 2) return element;
      element = element.parentElement;
    }
    return start;
  }

  function show(element) {
    if (!element || element === document.body || element === document.documentElement) return;
    selected = element;
    const rect = element.getBoundingClientRect();
    const left = Math.max(0, Math.min(innerWidth, rect.left));
    const top = Math.max(0, Math.min(innerHeight, rect.top));
    Object.assign(frame.style, {
      left: `${left}px`, top: `${top}px`,
      width: `${Math.max(0, Math.min(innerWidth, rect.right) - left)}px`,
      height: `${Math.max(0, Math.min(innerHeight, rect.bottom) - top)}px`
    });
    const length = element.innerText?.trim().length || 0;
    status.textContent = frozen ? `已选区域：约 ${length} 字。确认包含整篇文章。` : `点击正文任意段落选区域 · 约 ${length} 字`;
  }

  function hover(event) {
    if (frozen || bar.contains(event.target)) return;
    show(usefulAncestor(event.target));
  }
  function choose(event) {
    if (bar.contains(event.target)) return;
    event.preventDefault(); event.stopPropagation();
    if (!selected) return;
    frozen = true;
    show(selected);
  }
  function refresh() { if (selected) show(selected); }
  function cleanup() {
    document.removeEventListener('pointerover', hover, true);
    document.removeEventListener('click', choose, true);
    document.removeEventListener('keydown', keydown, true);
    window.removeEventListener('scroll', refresh, true);
    window.removeEventListener('resize', refresh);
    style.remove(); frame.remove(); bar.remove();
  }
  function keydown(event) { if (event.key === 'Escape') cleanup(); }
  document.addEventListener('pointerover', hover, true);
  document.addEventListener('click', choose, true);
  document.addEventListener('keydown', keydown, true);
  window.addEventListener('scroll', refresh, true);
  window.addEventListener('resize', refresh);
  up.addEventListener('click', () => {
    if (selected?.parentElement && selected.parentElement !== document.body) {
      parents.push(selected); frozen = true; show(selected.parentElement);
    }
  });
  down.addEventListener('click', () => { if (parents.length) show(parents.pop()); });
  retry.addEventListener('click', () => { frozen = false; parents.length = 0; status.textContent = '点击正文任意段落选择区域'; });
  cancel.addEventListener('click', cleanup);
  confirm.addEventListener('click', async () => {
    const text = selected?.innerText?.trim() || '';
    if (text.length < 300) { status.textContent = '区域太短，请扩大到整篇正文。'; return; }
    confirm.disabled = true; confirm.textContent = '正在打开…';
    const headings = [...document.querySelectorAll('h1')].map((h) => h.innerText?.trim()).filter(Boolean);
    const title = headings.find((heading) => document.title.includes(heading) && heading.length >= 8)
      || selected.querySelector('h1')?.innerText?.trim()
      || document.querySelector('meta[property="og:title"]')?.content?.trim()
      || document.title.split(/\s+[|｜–—]\s+/)[0]?.trim() || document.title;
    try {
      const response = await chrome.runtime.sendMessage({ type: 'MANUAL_CAPTURE', article: {
        title, author: document.querySelector('meta[name="author"]')?.content?.trim() || '',
        siteName: document.querySelector('meta[property="og:site_name"]')?.content?.trim() || location.hostname,
        html: selected.outerHTML, textLength: text.length
      }});
      if (!response?.ok) throw new Error(response?.error || '无法打开阅读视窗');
      cleanup();
    } catch (error) {
      status.textContent = error.message || '无法打开阅读视窗';
      confirm.disabled = false; confirm.textContent = '用这篇正文阅读';
    }
  });
  status.textContent = '点击正文任意段落选择区域；必要时扩大范围。Esc 取消。';
})();
