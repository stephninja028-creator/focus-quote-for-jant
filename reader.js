import { normalizeJantOrigin } from './jant-config.mjs';
import { thoughtParagraphs } from './format.mjs';

const articleElement = document.querySelector('#article');
const quoteAction = document.querySelector('#quote-action');
const settings = document.querySelector('#settings');
const params = new URLSearchParams(location.search);
let article;
let pendingSelection = null;
const selectionNodes = new WeakMap();
const quoteCards = new Map();
let nextSelectionNode = 0;

function selectionKey(range) {
  const nodeId = (node) => {
    if (!selectionNodes.has(node)) selectionNodes.set(node, ++nextSelectionNode);
    return selectionNodes.get(node);
  };
  return `${nodeId(range.startContainer)}:${range.startOffset}-${nodeId(range.endContainer)}:${range.endOffset}`;
}

start().catch((error) => showNotice(error.message || '无法打开阅读视窗'));

async function start() {
  const id = params.get('id');
  if (!id || !/^[\w-]+$/.test(id)) throw new Error('阅读内容不存在。请回到原网页，重新点击扩展图标。');
  article = (await chrome.storage.session.get(`article:${id}`))[`article:${id}`];
  if (!article) throw new Error('阅读内容已过期。请回到原网页，重新点击扩展图标。');
  document.title = `${article.title} · 专注阅读`;
  document.querySelector('#title').textContent = article.title;
  document.querySelector('#byline').textContent = [article.author, article.siteName].filter(Boolean).join(' · ');
  document.querySelector('#eyebrow').textContent = `${article.siteName || '网页文章'} · 专注阅读`;
  document.querySelector('#source-link').href = article.url;
  renderArticle(article.html);
  if (articleElement.textContent.trim().length < 300) throw new Error('正文提取不完整，请回到原文重新打开。');
  setupControls();
}

function renderArticle(html) {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const fragment = document.createDocumentFragment();
  for (const node of [...parsed.body.childNodes]) appendSafe(fragment, node);
  articleElement.replaceChildren(fragment);
}

const allowed = new Set(['P','H1','H2','H3','H4','H5','UL','OL','LI','BLOCKQUOTE','STRONG','B','EM','I','A','BR','HR','IMG','FIGURE','FIGCAPTION','PRE','CODE','SUP','SUB','TABLE','THEAD','TBODY','TFOOT','TR','TH','TD','DL','DT','DD']);
const blocked = new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','FORM','BUTTON','INPUT','SVG','VIDEO','AUDIO','NOSCRIPT']);

function appendSafe(parent, source) {
  if (source.nodeType === Node.TEXT_NODE) {
    parent.append(document.createTextNode(source.textContent));
    return;
  }
  if (source.nodeType !== Node.ELEMENT_NODE || blocked.has(source.tagName)) return;
  let destination = parent;
  if (allowed.has(source.tagName)) {
    destination = document.createElement(source.tagName.toLowerCase());
    if (source.tagName === 'A') {
      const href = safeUrl(source.getAttribute('href'));
      if (href) {
        destination.href = href;
        destination.target = '_blank';
        destination.rel = 'noopener noreferrer';
      }
    }
    if (source.tagName === 'IMG') {
      const src = safeUrl(source.getAttribute('src'));
      if (!src) return;
      destination.src = src;
      destination.alt = source.getAttribute('alt') || '';
      destination.loading = 'lazy';
    }
    parent.append(destination);
  }
  if (source.tagName !== 'IMG') {
    for (const child of [...source.childNodes]) appendSafe(destination, child);
  }
}

function safeUrl(raw) {
  if (!raw) return null;
  try {
    const url = new URL(raw, article.url);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function setupControls() {
  articleElement.addEventListener('mouseup', updateSelection);
  articleElement.addEventListener('keyup', updateSelection);
  quoteAction.addEventListener('mousedown', (event) => event.preventDefault());
  quoteAction.addEventListener('click', openQuoteCard);
  document.addEventListener('scroll', () => { quoteAction.hidden = true; }, { passive: true });
  document.querySelector('#smaller').addEventListener('click', () => changeSize(-1));
  document.querySelector('#larger').addEventListener('click', () => changeSize(1));
  document.querySelector('#fullscreen').addEventListener('click', async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  });
  document.addEventListener('fullscreenchange', () => {
    document.querySelector('#fullscreen').textContent = document.fullscreenElement ? '退出全屏' : '全屏';
  });
  document.querySelector('#settings-button').addEventListener('click', openSettings);
  document.querySelector('#reselect-body').addEventListener('click', async () => {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'START_PICKER', articleId: params.get('id'), tabId: article.sourceTabId });
      if (!response?.ok) throw new Error(response?.error || '无法在原网页选择正文');
    } catch (error) {
      showNotice(error.message || '无法在原网页选择正文');
    }
  });
  document.querySelector('#close-settings').addEventListener('click', () => settings.close());
  document.querySelector('#remove-token').addEventListener('click', async () => {
    const { jantConnection } = await chrome.storage.local.get('jantConnection');
    await chrome.storage.local.remove(['jantToken', 'jantConnection']);
    if (jantConnection?.origin) await chrome.permissions.remove({ origins: [`${jantConnection.origin}/*`] });
    document.querySelector('#jant-origin').value = '';
    document.querySelector('#token').value = '';
    settings.close();
    showNotice('Jant 令牌已从这台 Chrome 移除。');
  });
  document.querySelector('#settings-form').addEventListener('submit', saveSettings);
  document.querySelector('#jant-origin').addEventListener('input', () => { document.querySelector('#token').value = ''; });
  document.querySelector('#token').addEventListener('input', (event) => event.target.setCustomValidity(''));
}

function changeSize(delta) {
  const root = document.documentElement;
  const current = Number.parseInt(getComputedStyle(root).getPropertyValue('--size'), 10) || 20;
  root.style.setProperty('--size', `${Math.max(16, Math.min(28, current + delta))}px`);
}

function updateSelection() {
  const selection = window.getSelection();
  const quoteText = selection?.toString().trim();
  if (!quoteText || !selection.rangeCount || !articleElement.contains(selection.anchorNode) || !articleElement.contains(selection.focusNode)) {
    pendingSelection = null;
    quoteAction.hidden = true;
    return;
  }
  const range = selection.getRangeAt(0);
  const endNode = range.endContainer.nodeType === Node.ELEMENT_NODE ? range.endContainer : range.endContainer.parentElement;
  if (endNode?.closest('.quote-card')) { quoteAction.hidden = true; return; }
  let anchor = endNode?.closest('p,li,h1,h2,h3,h4,h5,blockquote,figcaption,td,th,dt,dd,pre') || endNode?.closest('div');
  if (!anchor || anchor === articleElement) {
    anchor = endNode;
    while (anchor?.parentElement && anchor.parentElement !== articleElement) anchor = anchor.parentElement;
  }
  if (!anchor || anchor === articleElement || !articleElement.contains(anchor)) { quoteAction.hidden = true; return; }
  pendingSelection = { quoteText, anchor, key: selectionKey(range) };
  const rect = range.getBoundingClientRect();
  quoteAction.style.left = `${Math.max(12, Math.min(innerWidth - 170, rect.left))}px`;
  quoteAction.style.top = `${Math.max(12, Math.min(innerHeight - 48, rect.bottom + 8))}px`;
  quoteAction.hidden = false;
}

function openQuoteCard() {
  quoteAction.hidden = true;
  if (!pendingSelection) return;
  const { quoteText, anchor, key } = pendingSelection;
  pendingSelection = null;
  const existing = quoteCards.get(key);
  if (existing?.isConnected) {
    window.getSelection()?.removeAllRanges();
    existing.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    existing.querySelector('textarea').focus({ preventScroll: true });
    return;
  }
  const card = document.createElement('section');
  card.className = 'quote-card';
  const label = document.createElement('div'); label.className = 'quote-label'; label.textContent = 'Quote';
  const quoted = document.createElement('div'); quoted.className = 'quote-text'; quoted.textContent = quoteText;
  const inputLabel = document.createElement('label'); inputLabel.textContent = '我的感悟';
  const thoughts = document.createElement('textarea'); thoughts.placeholder = '这句话让我想到……'; inputLabel.append(thoughts);
  const preview = document.createElement('details'); preview.className = 'publish-preview'; preview.open = true;
  const previewTitle = document.createElement('summary'); previewTitle.textContent = '发布预览';
  const previewQuote = document.createElement('blockquote'); previewQuote.textContent = quoteText;
  const previewSource = document.createElement('a');
  previewSource.href = article.url; previewSource.target = '_blank'; previewSource.rel = 'noopener noreferrer';
  previewSource.textContent = article.author || article.title;
  const previewBody = document.createElement('div'); previewBody.className = 'preview-body';
  preview.append(previewTitle, previewQuote, previewSource, previewBody);
  thoughts.addEventListener('input', () => renderThoughtPreview(thoughts.value, previewBody));
  renderThoughtPreview('', previewBody);
  const actions = document.createElement('div'); actions.className = 'quote-actions';
  const cancel = document.createElement('button'); cancel.className = 'quiet'; cancel.textContent = '取消';
  const publish = document.createElement('button'); publish.className = 'primary'; publish.textContent = '发布到 Jant';
  const result = document.createElement('p'); result.className = 'result'; result.setAttribute('role', 'status');
  cancel.addEventListener('click', () => card.remove());
  publish.addEventListener('click', () => submitQuote(quoteText, thoughts, publish, result));
  actions.append(cancel, publish);
  card.append(label, quoted, inputLabel, preview, actions, result);
  let placement = anchor.closest('table') || anchor;
  if (placement.tagName === 'LI') {
    placement.append(card);
  } else {
    while (placement.nextElementSibling?.classList.contains('quote-card')) placement = placement.nextElementSibling;
    placement.after(card);
  }
  quoteCards.set(key, card);
  window.getSelection()?.removeAllRanges();
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  thoughts.focus({ preventScroll: true });
}

async function submitQuote(quoteText, thoughts, button, result) {
  if (!thoughtParagraphs(thoughts.value).length) {
    result.textContent = '请先写下感悟。'; result.classList.add('error'); thoughts.focus(); return;
  }
  const { jantConnection } = await chrome.storage.local.get('jantConnection');
  if (!jantConnection) { result.textContent = '请先设置你的 Jant 网址和令牌。'; return; }
  const destinationOrigin = normalizeJantOrigin(jantConnection.origin);
  if (!window.confirm(`将这条 Quote 和感悟公开发布到 ${destinationOrigin}？`)) return;
  button.disabled = true;
  button.textContent = '正在发布…';
  result.textContent = '';
  result.classList.remove('error');
  try {
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: 'PUBLISH_QUOTE', payload: {
        quoteText, destinationOrigin, thoughts: thoughts.value, author: article.author, sourceUrl: article.url
      }});
    } catch {
      throw new Error('Jant 没有回应。请先去站内核对，避免重复发布。');
    }
    if (!response?.ok) throw new Error(response?.error || 'Jant 没有回应。请先去站内核对，避免重复发布。');
    const link = document.createElement('a');
    link.href = response.result.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
    link.textContent = '打开已发布的 Quote ↗';
    result.replaceChildren('发布成功：', link);
    thoughts.readOnly = true;
    button.textContent = '已发布';
  } catch (error) {
    result.textContent = error.message || '发布失败';
    result.classList.add('error');
    if (/可能已发布|状态不明|没有回应|没有返回文章地址/.test(result.textContent)) {
      button.textContent = '请先到 Jant 核对';
    } else {
      button.disabled = false;
      button.textContent = '重试发布';
    }
  }
}

function renderThoughtPreview(text, container) {
  const paragraphs = thoughtParagraphs(text);
  if (!paragraphs.length) {
    const placeholder = document.createElement('p');
    placeholder.className = 'preview-placeholder';
    placeholder.textContent = '写下感悟后，这里会按 Jant 的换行方式预览。';
    container.replaceChildren(placeholder);
    return;
  }
  const nodes = paragraphs.map((lines) => {
    const paragraph = document.createElement('p');
    lines.forEach((line, index) => {
      if (index) paragraph.append(document.createElement('br'));
      paragraph.append(document.createTextNode(line));
    });
    return paragraph;
  });
  container.replaceChildren(...nodes);
}

async function openSettings() {
  const { jantConnection } = await chrome.storage.local.get('jantConnection');
  document.querySelector('#jant-origin').value = jantConnection?.origin || '';
  document.querySelector('#token').value = jantConnection?.token || '';
  settings.showModal();
}

async function saveSettings(event) {
  event.preventDefault();
  const token = document.querySelector('#token').value.trim();
  if (!/^jnt_\S+$/.test(token)) {
    document.querySelector('#token').setCustomValidity('令牌应以 jnt_ 开头');
    document.querySelector('#token').reportValidity();
    return;
  }
  document.querySelector('#token').setCustomValidity('');
  let origin;
  try { origin = normalizeJantOrigin(document.querySelector('#jant-origin').value); }
  catch (error) { showNotice(error.message); return; }
  try {
    const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
    if (!granted) { showNotice('未授予站点访问权限，设置尚未保存。'); return; }
    const previous = await chrome.storage.local.get('jantConnection');
    await chrome.storage.local.set({ jantConnection: { origin, token } });
    if (previous.jantConnection?.origin && previous.jantConnection.origin !== origin) {
      await chrome.permissions.remove({ origins: [`${previous.jantConnection.origin}/*`] });
    }
    await chrome.storage.local.remove('jantToken');
  } catch { showNotice('无法保存设置，请重新允许站点权限后再试。'); return; }
  settings.close();
  showNotice('Jant 令牌已保存。现在可以发布 Quote。');
}

function showNotice(message) {
  const notice = document.querySelector('#notice');
  notice.textContent = message;
  notice.hidden = false;
}
