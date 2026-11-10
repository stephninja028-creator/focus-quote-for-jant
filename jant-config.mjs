export function normalizeJantOrigin(value) {
  let url;
  try { url = new URL(String(value).trim()); } catch { throw new Error('请填写完整的 HTTPS Jant 网址。'); }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)
    || !host.includes('.') || host === 'localhost' || /\.(localhost|local|internal)$/.test(host)
    || host.includes(':') || /^\d+(\.\d+){3}$/.test(host)) throw new Error('请填写公开 Jant 站点的 HTTPS 根网址，不含路径或账号密码。');
  return url.origin;
}
