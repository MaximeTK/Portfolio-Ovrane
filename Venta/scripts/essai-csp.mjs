// CSP à nonce : `npm run build`, `next start -p 3123`, puis node scripts/essai-csp.mjs
import assert from 'node:assert/strict';
const base = `http://127.0.0.1:${process.env.PORT || 3123}`;
const cas = [['/', {}], ['/connexion', {}], ['/', { 'user-agent': 'Mozilla/5.0 Ovrane-Logiciel/1.0' }],
  ['/apiculture', {}], ['/assetsx', {}], ['/_nextx', {}]];
const vus = new Set();
let pages = 0;
for (const [chemin, entetes] of cas) {
  for (let i = 0; i < 2; i++) {
    const res = await fetch(base + chemin, { headers: entetes, redirect: 'manual' });
    assert.equal(res.status, 200, chemin);
    const csp = res.headers.get('content-security-policy');
    const script = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src'));
    assert.ok(!script.includes("'unsafe-inline'"), script);
    const nonce = /'nonce-([^']+)'/.exec(script)?.[1];
    assert.ok(nonce && script.includes("'strict-dynamic'"), script);
    assert.ok(!vus.has(nonce), 'nonce neuf à chaque requête');
    vus.add(nonce);
    const html = await res.text();
    const scripts = html.match(/<script\b[^>]*>/g) || [];
    assert.ok(scripts.length > 0, 'des scripts dans la page');
    for (const s of scripts) assert.ok(s.includes(`nonce="${nonce}"`), `${chemin} : ${s.slice(0, 120)}`);
    pages++;
    console.log(`ok ${chemin}${entetes['user-agent'] ? ' (logiciel)' : ''} : ${scripts.length} scripts, nonce ${nonce}`);
  }
}
// API et relais : pas de nonce ; le relais n'a pas la CSP du site
const api = await fetch(`${base}/api/illusion/app/x`, { redirect: 'manual' });
assert.ok(!(api.headers.get('content-security-policy') || '').includes("default-src 'self'"), 'relais sans CSP du site');
console.log(`relais : ${api.status}, CSP ${api.headers.get('content-security-policy')}`);
const fichier = await fetch(`${base}/favicon.ico`);
console.log(`favicon : CSP ${fichier.headers.get('content-security-policy')}`);
console.log(`${pages} pages vérifiées`);
