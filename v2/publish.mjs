// Two ways to publish the graph: our own server, or with no server at all, a commit to the GitHub Pages repository.
// Both offer: signIn(secret), publish(graph), load(), history(), restore(id).
import { validate } from './graph.mjs';

async function request(url, options = {}) {
  const res = await fetch(url, { cache: 'no-store', ...options });
  const value = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(Error(value.error || value.message || `HTTP ${res.status}`), { status: res.status });
  return { value, res };
}

export function serverPublisher() {
  let token = null, version = null;
  const call = async (path, method = 'GET', body) => (await request(path, { method, body: body && JSON.stringify(body), headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) } })).value;
  const load = async () => {
    const { value, res } = await request('api/graph');
    version = Number(res.headers.get('x-graph-version'));
    return validate(value);
  };
  return {
    load,
    async signIn(password) {
      token = (await call('api/login', 'POST', { password })).token;
      // Publishing is checked against what was live at sign-in, or at the last load.
      if (version === null) await load();
    },
    async publish(graph) { version = (await call('api/graph', 'PUT', { baseVersion: version, graph })).version; },
    async history() { return (await call('api/versions')).map(v => ({ id: v.id, label: `${v.id} (${v.created_at.slice(0, 16).replace('T', ' ')})` })); },
    async restore(id) { version = (await call('api/rollback', 'POST', { version: id })).version; },
  };
}

// https://<owner>.github.io/<repo>/<dir>/edit.html -> the graph.json next to this page, in that repository.
export function pagesTarget(url) {
  const { hostname, pathname } = new URL(url);
  const owner = /^([a-z0-9-]+)\.github\.io$/i.exec(hostname)?.[1];
  const [repo, ...rest] = pathname.split('/').slice(1);
  return owner && repo ? { owner, repo, path: [...rest.slice(0, -1), 'graph.json'].join('/') } : null;
}

export function encode(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
const decode = base64 => new TextDecoder().decode(Uint8Array.from(atob(base64.replace(/\s/g, '')), c => c.charCodeAt(0)));

export function githubPublisher({ owner, repo, path }) {
  let token = null, sha = null; // the token stays in memory only and is gone when the page closes
  const api = async (tail, options = {}) => (await request(`https://api.github.com/repos/${owner}/${repo}/${tail}`, {
    ...options, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
  })).value;
  const file = ref => api(`contents/${path}${ref ? `?ref=${ref}` : ''}`);
  const write = async (text, message) => {
    try {
      sha = (await api(`contents/${path}`, { method: 'PUT', body: JSON.stringify({ message, content: encode(text), sha }) })).content.sha;
    } catch (e) {
      if (e.status === 409 || e.status === 422) throw Error('Someone published since you loaded. Load the published map first.');
      throw e;
    }
  };
  return {
    async load() {
      const current = await file();
      sha = current.sha;
      return validate(JSON.parse(decode(current.content)));
    },
    async signIn(secret) {
      token = secret.trim();
      const current = await file();
      sha ??= current.sha;
    },
    async publish(graph) { await write(JSON.stringify(validate(graph), null, 2) + '\n', 'Publish map from the editor'); },
    async history() { return (await api(`commits?path=${path}&per_page=20`)).map(c => ({ id: c.sha, label: `${c.sha.slice(0, 7)} (${c.commit.author.date.slice(0, 16).replace('T', ' ')})` })); },
    async restore(id) {
      const old = decode((await file(id)).content);
      validate(JSON.parse(old));
      await write(old, `Restore map from ${id.slice(0, 7)}`);
    },
  };
}
