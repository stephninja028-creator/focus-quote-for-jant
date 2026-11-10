import { toJantMarkdown } from './format.mjs';

import { normalizeJantOrigin } from './jant-config.mjs';

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || !/^https?:\/\//i.test(tab.url || '')) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('help.html') });
    return;
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['vendor/Readability.js'] });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractArticle
    });
    if (!result || result.textLength < 300) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['picker.js'] });
      return;
    }
    const id = crypto.randomUUID();
    await chrome.storage.session.set({ [`article:${id}`]: { ...result, sourceTabId: tab.id } });
    await chrome.tabs.create({ url: chrome.runtime.getURL(`reader.html?id=${id}`) });
  } catch (error) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['picker.js'] });
    } catch {
      const message = encodeURIComponent(error.message || '无法读取这篇文章');
      await chrome.tabs.create({ url: chrome.runtime.getURL(`help.html?error=${message}`) });
    }
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'START_PICKER') {
    startPicker(message, _sender).then(
      () => sendResponse({ ok: true }),
      (error) => sendResponse({ ok: false, error: error.message || '无法启动正文选择' })
    );
    return true;
  }
  if (message?.type === 'MANUAL_CAPTURE') {
    saveManualCapture(message, _sender).then(
      (result) => sendResponse({ ok: true, result }),
      (error) => sendResponse({ ok: false, error: error.message || '无法打开阅读视窗' })
    );
    return true;
  }
  if (message?.type !== 'PUBLISH_QUOTE') return;
  publishQuote(message.payload).then(
    (result) => sendResponse({ ok: true, result }),
    (error) => sendResponse({ ok: false, error: error.message || '发布失败' })
  );
  return true;
});

async function startPicker(message, sender) {
  const tabId = Number(message?.tabId);
  if (!Number.isInteger(tabId) || tabId < 1) throw new Error('原网页已关闭，请重新打开。');
  const tab = await chrome.tabs.get(tabId);
  if (!/^https?:\/\//i.test(tab.url || '')) throw new Error('请在普通网页中选择正文。');
  // A reader can only request selection in the tab from which it was opened.
  const id = String(message?.articleId || '');
  const stored = (await chrome.storage.session.get(`article:${id}`))[`article:${id}`];
  if (!stored || stored.sourceTabId !== tabId) throw new Error('原网页关联已过期，请重新点击扩展图标。');
  const currentUrl = new URL(tab.url);
  if (`${currentUrl.origin}${currentUrl.pathname}` !== stored.url) throw new Error('原网页已切换，请在当前文章重新点击扩展图标。');
  await chrome.scripting.executeScript({ target: { tabId }, files: ['picker.js'] });
  await chrome.tabs.update(tabId, { active: true });
}

async function saveManualCapture(message, sender) {
  if (!sender.tab?.id || !/^https?:\/\//i.test(sender.tab.url || '')) throw new Error('只能从当前网页读取正文。');
  const data = message.article;
  if (!data || typeof data !== 'object' || typeof data.html !== 'string' || data.html.length > 2_000_000) throw new Error('正文数据无效。');
  if (String(data.textLength || '').length > 8 || Number(data.textLength) < 300) throw new Error('选中的区域太短，请扩大到整篇正文。');
  const id = crypto.randomUUID();
  const sourceUrl = new URL(sender.tab.url);
  const article = {
    title: String(data.title || '').trim().slice(0, 500) || sender.tab.title || '网页文章',
    author: String(data.author || '').trim().slice(0, 300),
    siteName: String(data.siteName || '').trim().slice(0, 120) || sourceUrl.hostname,
    url: `${sourceUrl.origin}${sourceUrl.pathname}`,
    html: data.html,
    textLength: Number(data.textLength),
    capturedAt: Date.now(),
    sourceTabId: sender.tab.id
  };
  await chrome.storage.session.set({ [`article:${id}`]: article });
  await chrome.tabs.create({ url: chrome.runtime.getURL(`reader.html?id=${id}`) });
  return { id };
}

async function publishQuote(payload) {
  const { jantConnection } = await chrome.storage.local.get('jantConnection');
  if (!jantConnection) throw new Error('请先设置你的 Jant 网址和令牌。');
  const origin = normalizeJantOrigin(jantConnection.origin);
  const jantToken = jantConnection.token;
  if (payload?.destinationOrigin !== origin) throw new Error('发布目标已改变，请重新确认目标站点。');
  if (!await chrome.permissions.contains({ origins: [`${origin}/*`] })) throw new Error('请在设置中重新允许访问你的 Jant 站点。');
  if (!/^jnt_\S+$/.test(jantToken || '')) throw new Error('请先在右上角设置中填写 Jant API Token。');
  const quoteText = String(payload?.quoteText || '').trim();
  const bodyMarkdown = toJantMarkdown(payload?.thoughts);
  if (!quoteText) throw new Error('请先划选要引用的句子。');
  if (!bodyMarkdown) throw new Error('请先写下感悟。');
  let sourceUrl;
  try { sourceUrl = new URL(payload.sourceUrl); } catch { throw new Error('来源链接无效。'); }
  if (!['https:', 'http:'].includes(sourceUrl.protocol) || sourceUrl.username || sourceUrl.password || !isPublicHost(sourceUrl.hostname)) {
    throw new Error('来源链接必须是公开网页。');
  }
  const body = {
    format: 'quote', quoteText, bodyMarkdown,
    sourceName: String(payload.author || '').slice(0, 300),
    sourceUrl: sourceUrl.href,
    status: 'published', visibility: 'public'
  };
  let response;
  try {
    response = await fetch(`${origin}/api/posts`, {
      method: 'POST', redirect: 'error',
      headers: { Authorization: `Bearer ${jantToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error('请求状态不明。Jant 可能已发布，请先去站内核对，避免重复发布。');
  }
  const post = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Jant 返回 ${response.status}，请核对站点和令牌。`);
  if (!post.id || !post.slug) throw new Error('Jant 已响应，但没有返回文章地址。请先去站内核对，避免重复发布。');
  let check;
  try {
    check = await fetch(`${origin}/api/posts/${encodeURIComponent(post.id)}`, {
      redirect: 'error',
      headers: { Authorization: `Bearer ${jantToken}` }
    });
  } catch {
    throw new Error('Jant 可能已发布，但核对失败。请先去站内查看，避免重复发布。');
  }
  const verified = await check.json().catch(() => ({}));
  if (!check.ok || verified.status !== 'published' || verified.id !== post.id) {
    throw new Error('Jant 可能已发布，但核对失败。请先去站内查看，避免重复发布。');
  }
  return { url: `${origin}/${encodeURIComponent(verified.slug)}`, id: post.id };
}

function isPublicHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (host.includes(':') || /^\d+(\.\d+){3}$/.test(host)) return false;
  return true;
}

function extractArticle() {
  const host = location.hostname.toLowerCase();
  const isX = host === 'x.com' || host === 'twitter.com';
  let copy, title, author, siteName;

  if (isX) {
    const view = document.querySelector('[data-testid="twitterArticleReadView"]');
    const contents = view?.querySelector('[data-testid="longformRichTextComponent"] [data-contents="true"]');
    if (!contents) return null;
    const appendInline = (target, node) => {
      if (node.nodeType === 3) { target.append(document.createTextNode(node.textContent)); return; }
      if (node.nodeType !== 1 || node.matches('script,style,button,[aria-hidden="true"]')) return;
      let wrapper = null;
      if (node.tagName === 'A') {
        const href = node.getAttribute('href');
        if (href) {
          const url = new URL(href, location.href);
          if (['https:', 'http:'].includes(url.protocol)) {
            wrapper = document.createElement('a');
            wrapper.href = url.href;
          }
        }
      } else if (node.tagName === 'BR') {
        target.append(document.createElement('br'));
        return;
      } else if (/font-weight:\s*(bold|[6-9]00)/i.test(node.getAttribute('style') || '') || node.tagName === 'STRONG') {
        wrapper = document.createElement('strong');
      } else if (/font-style:\s*italic/i.test(node.getAttribute('style') || '') || node.tagName === 'EM') {
        wrapper = document.createElement('em');
      }
      const destination = wrapper || target;
      for (const child of node.childNodes) appendInline(destination, child);
      if (wrapper) target.append(wrapper);
    };
    copy = document.createElement('div');
    for (const child of contents.children) {
      if (child.matches('ul,ol')) {
        const list = document.createElement(child.tagName.toLowerCase());
        for (const sourceItem of child.querySelectorAll('li')) {
          const item = document.createElement('li');
          appendInline(item, sourceItem);
          list.append(item);
        }
        copy.append(list);
      } else if (child.matches('section')) {
        const img = child.querySelector('img');
        if (img) {
          const figure = document.createElement('figure');
          figure.append(img.cloneNode(true));
          copy.append(figure);
        }
      } else {
        const block = child.matches('[data-block]') ? child : child.querySelector('[data-block]');
        if (!block) continue;
        const tag = ['H2', 'H3', 'H4'].includes(block.tagName) ? block.tagName.toLowerCase()
          : block.classList.contains('longform-blockquote') ? 'blockquote' : 'p';
        const paragraph = document.createElement(tag);
        appendInline(paragraph, block);
        copy.append(paragraph);
      }
    }
    title = view.querySelector('[data-testid="twitter-article-title"]')?.innerText?.trim();
    const username = location.pathname.split('/')[1];
    const profileName = [...view.querySelectorAll('a[href^="/"]')]
      .find((link) => link.getAttribute('href') === `/${username}` && link.innerText?.trim() && !link.innerText.trim().startsWith('@'));
    author = document.querySelector('[data-testid="tweet"] [data-testid="User-Name"]')?.innerText?.split('\n')[0]?.trim()
      || profileName?.innerText?.trim() || username || '';
    siteName = 'X';
  } else {
    const selectors = host === 'zhuanlan.zhihu.com'
      ? ['.Post-RichText', '.Post-RichTextContainer .RichText', '.RichText.ztext', '[itemprop="articleBody"]', 'article', 'main']
      : ['[itemprop="articleBody"]', '#post-body', '.post-body', '.article-body', '.post-content', '.entry-content', '.article-content', '.ProseMirror', '[role="article"]', 'main article', 'article', 'main'];
    const candidates = new Map();
    for (const [priority, selector] of selectors.entries()) {
      for (const element of document.querySelectorAll(selector)) {
        if (candidates.has(element)) continue;
        const text = element.innerText?.trim() || '';
        const paragraphs = element.querySelectorAll('p,li,blockquote');
        if (text.length < 300 || paragraphs.length < 2) continue;
        const parentSignals = String(element.closest('[id*="comment"], [class*="comment"], [id*="reply"], [class*="reply"]')?.className || '');
        const commentSignals = element.querySelectorAll('[id*="comment"], [class*="comment"], [id*="reply"], [class*="reply"]');
        const articleCount = element.querySelectorAll('article').length;
        const replyControls = [...element.querySelectorAll('button')]
          .filter((button) => /^(reply|回复|评论)$/i.test(button.innerText?.trim() || '')).length;
        const linkLength = [...element.querySelectorAll('a')].reduce((sum, link) => sum + (link.innerText?.length || 0), 0);
        const meaningfulLength = [...paragraphs].reduce((sum, p) => sum + (p.innerText?.trim().length || 0), 0);
        const density = Math.min(1, meaningfulLength / Math.max(text.length, 1));
        const score = Math.min(text.length, 12000) / 100
          + Math.min(paragraphs.length, 60) * 1.4
          + Math.min(element.querySelectorAll('h2,h3').length, 12) * 2
          + density * 35
          - (linkLength / text.length) * 110
          - Math.min(element.querySelectorAll('button').length, 30) * 2
          - Math.min(replyControls, 3) * 35
          - Math.min(commentSignals.length, 20) * 9
          - (parentSignals ? 100 : 0)
          - (articleCount > 1 ? 100 + articleCount * 8 : 0)
          - priority * 0.2;
        candidates.set(element, { element, score, textLength: text.length });
      }
    }
    const match = [...candidates.values()].sort((a, b) => b.score - a.score)[0];
    const body = match?.score >= 55 ? match.element : null;
    let readable = null;
    if (!body && typeof Readability === 'function') {
      try { readable = new Readability(document.cloneNode(true), { charThreshold: 300 }).parse(); } catch { /* manual picker remains available */ }
    }
    if (!body && (!readable?.content || readable.textContent?.trim().length < 300)) return null;
    if (body) copy = body.cloneNode(true);
    else {
      copy = document.createElement('div');
      copy.innerHTML = readable.content;
    }
    const pageTitle = document.title.trim();
    const headings = [...document.querySelectorAll('h1')].map((h) => h.innerText?.trim()).filter(Boolean);
    title = headings.find((heading) => pageTitle.includes(heading) && heading.length >= 8)
      || body.querySelector('h1')?.innerText?.trim()
      || document.querySelector('meta[property="og:title"]')?.content?.trim()
      || readable?.title?.trim()
      || pageTitle.split(/\s+[|｜–—]\s+/)[0]?.trim()
      || pageTitle;
    author = document.querySelector('.AuthorInfo-name')?.innerText?.trim()
      || document.querySelector('meta[name="author"]')?.content?.trim()
      || document.querySelector('[rel="author"], [itemprop="author"], .author-name, .byline .name')?.innerText?.trim()
      || readable?.byline?.trim()
      || '';
    siteName = host === 'zhuanlan.zhihu.com' ? '知乎专栏'
      : document.querySelector('meta[property="og:site_name"]')?.content?.trim() || readable?.siteName?.trim() || host.replace(/^www\./, '');
  }

  if (!title || !copy.textContent?.trim()) return null;
  copy.querySelectorAll('script,style,iframe,button,nav,aside,form,footer,[role="navigation"],.RichContent-actions,.ContentItem-actions,.comments,.related,[aria-hidden="true"]').forEach((node) => node.remove());
  const firstHeading = copy.querySelector('h1');
  if (firstHeading?.textContent?.trim() === title) firstHeading.remove();
  copy.querySelectorAll('img').forEach((img) => {
    const source = img.getAttribute('data-original') || img.getAttribute('data-actualsrc') || img.getAttribute('src');
    if (source) img.setAttribute('src', new URL(source, location.href).href);
  });
  return {
    title, author: author.slice(0, 300), siteName,
    url: `${location.origin}${location.pathname}`,
    html: copy.innerHTML, textLength: copy.textContent.trim().length,
    capturedAt: Date.now()
  };
}
