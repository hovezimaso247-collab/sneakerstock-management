// Cloudflare Pages "Direct Upload" without wrangler: project, upload token, missing files, upload, deployment.
// fetchFn is injectable so it can be tested without the internet.
'use strict';
const { assetHash, contentType, HEADERS } = require('./catalog');

const API = 'https://api.cloudflare.com/client/v4';

function client(fetchFn = globalThis.fetch) {
  async function call(pathname, { method = 'GET', token, body, form } = {}) {
    const r = await fetchFn(API + pathname, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) });
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok || !j || j.success === false) {
      const msg = (j && j.errors && j.errors.map(e => `${e.message}${e.code ? ` (${e.code})` : ''}`).join(', ')) || `HTTP ${r.status}`;
      const err = new Error(r.status === 401 || r.status === 403 ? `Cloudflare odmítl token: ${msg}. Zkontroluj, že má oprávnění Cloudflare Pages: Edit.` : 'Cloudflare: ' + msg);
      err.status = r.status; throw err;
    }
    return j.result;
  }
  // the project, created on first use; returns its address
  async function ensureProject(accountId, token, project) {
    try { const p = await call(`/accounts/${accountId}/pages/projects/${project}`, { token }); return 'https://' + (p.subdomain || project + '.pages.dev'); }
    catch (e) { if (e.status !== 404 && !/not found|8000007/i.test(e.message)) throw e; }
    const p = await call(`/accounts/${accountId}/pages/projects`, { method: 'POST', token, body: { name: project, production_branch: 'main' } });
    return 'https://' + (p.subdomain || project + '.pages.dev');
  }
  // files: { 'index.html': Buffer, 'img/a.jpg': Buffer, ... }
  async function deploy(accountId, token, project, files) {
    const hashes = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, assetHash(v, k)]));
    const all = [...new Set(Object.values(hashes))];
    const jwt = (await call(`/accounts/${accountId}/pages/projects/${project}/upload-token`, { token })).jwt;
    const missing = new Set(await call('/pages/assets/check-missing', { method: 'POST', token: jwt, body: { hashes: all } }) || []);
    let batch = [], size = 0, uploaded = 0;
    const flush = async () => { if (!batch.length) return; await call('/pages/assets/upload', { method: 'POST', token: jwt, body: batch }); uploaded += batch.length; batch = []; size = 0; };
    for (const [k, v] of Object.entries(files)) {
      const h = hashes[k]; if (!missing.has(h)) continue; missing.delete(h);
      const value = v.toString('base64'); if (batch.length && (size + value.length > 20e6 || batch.length >= 500)) await flush();
      batch.push({ key: h, value, metadata: { contentType: contentType(k) }, base64: true }); size += value.length;
    }
    await flush();
    await call('/pages/assets/upsert-hashes', { method: 'POST', token: jwt, body: { hashes: all } });
    const form = new FormData();
    form.append('manifest', JSON.stringify(Object.fromEntries(Object.entries(hashes).map(([k, h]) => ['/' + k, h]))));
    form.append('branch', 'main');
    form.append('_headers', new Blob([HEADERS], { type: 'text/plain' }), '_headers');
    const dep = await call(`/accounts/${accountId}/pages/projects/${project}/deployments`, { method: 'POST', token, form });
    return { url: dep && dep.url, uploaded, files: Object.keys(files).length };
  }
  return { call, ensureProject, deploy };
}

module.exports = { client };
