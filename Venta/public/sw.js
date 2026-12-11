// Copie de la page du logiciel et de ses fichiers, servie si le réseau échoue
const PREFIXE = 'logiciel-';
// Toutes les adresses du logiciel rendent la même page : une seule copie
const PAGE = '/';
// Le serveur derrière son relais ne répond pas : la copie sert aussi
const MUET = [502, 503, 504];

// Le numéro de build que Next écrit dans la page, échappé ou non
const versionDe = (html) => /\\?"b\\?":\\?"([\w-]+)\\?"/.exec(html)?.[1] ?? '';

// La page elle-même, naviguée ou redemandée par le logiciel à sa 1re visite
const estPage = (requete) => requete.mode === 'navigate' || !!requete.headers.get('accept')?.includes('text/html');

// Le cache courant ; une autre version efface d'abord toutes les copies
async function cache(version) {
  const noms = (await caches.keys()).filter((n) => n.startsWith(PREFIXE));
  if (!version) return noms[0] && caches.open(noms[0]);
  await Promise.all(noms.filter((n) => n !== PREFIXE + version).map((n) => caches.delete(n)));
  return caches.open(PREFIXE + version);
}

// La version de la page de chaque fenêtre : ses fichiers ne vont qu'à la sienne
const versions = new Map();
// Une écriture à la fois : un changement de version n'en croise aucune
let file = Promise.resolve();
const enFile = (faire) => (file = file.then(faire, faire));

async function garder(evenement, reponse) {
  const requete = evenement.request;
  if (reponse.status !== 200 || reponse.type !== 'basic') return;
  if (estPage(requete)) {
    if (!reponse.headers.get('content-type')?.includes('text/html')) return;
    const version = versionDe(await reponse.clone().text());
    if (!version) return;
    versions.set(requete.mode === 'navigate' ? evenement.resultingClientId : evenement.clientId, version);
    await (await cache(version)).put(PAGE, reponse);
    return;
  }
  const version = versions.get(evenement.clientId);
  const courant = version && (await caches.has(PREFIXE + version)) && (await caches.open(PREFIXE + version));
  if (courant) await courant.put(requete, reponse);
}

async function copie(requete) {
  const courant = await cache('');
  if (!courant) return undefined;
  return estPage(requete) ? courant.match(PAGE, { ignoreSearch: true, ignoreVary: true }) : courant.match(requete);
}

async function repondre(evenement) {
  const requete = evenement.request;
  try {
    const reponse = await fetch(requete);
    if (MUET.includes(reponse.status)) return (await copie(requete)) ?? reponse;
    const double = reponse.clone();
    const garde = enFile(() => garder(evenement, double)).catch(() => {});
    // La page redemandée est gardée avant ses fichiers, qui la suivent
    if (estPage(requete) && requete.mode !== 'navigate') await garde;
    else evenement.waitUntil(garde);
    return reponse;
  } catch (erreur) {
    const gardee = await copie(requete);
    if (gardee) return gardee;
    throw erreur;
  }
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  let chemin;
  try {
    chemin = decodeURIComponent(url.pathname).toLowerCase();
  } catch {
    return;
  }
  // L'API et Prompt restent ceux de la page, que le logiciel intercepte
  if (chemin.startsWith('/api/') || chemin.startsWith('/__ovrane/') || chemin === '/sw.js') return;
  e.respondWith(repondre(e));
});
