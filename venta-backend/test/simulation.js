/** Base MongoDB, modèle OpenAI et Express simulés pour les tests hors ligne */
import './env.js';
import { once } from 'node:events';
import crypto from 'node:crypto';
import { User } from '../src/models/User.js';
import { Session } from '../src/models/Session.js';
import { Reinitialisation } from '../src/models/Reinitialisation.js';
import { Passage } from '../src/models/Passage.js';
import { IllusionCandidature } from '../src/models/IllusionCandidature.js';
import { IllusionFichier } from '../src/models/IllusionFichier.js';
import { RedirectLog } from '../src/models/RedirectLog.js';
import { Budget } from '../src/models/Budget.js';
import { Verification } from '../src/models/Verification.js';
import { Defi } from '../src/models/Defi.js';
import { Jeton } from '../src/models/Jeton.js';
import { JournalSecurite } from '../src/models/JournalSecurite.js';
import { AutorisationLogiciel } from '../src/models/AutorisationLogiciel.js';
import { Retour } from '../src/models/Retour.js';
import { zerosEnTete } from '../src/services/defi.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';

const valeur = (doc, chemin) => chemin.split('.').reduce((v, cle) => v?.[cle], doc);
// Copie profonde des objets simples ; dates et tampons restent partagés
const copier = (v) => (Array.isArray(v) ? v.map(copier)
  : v?.constructor === Object ? Object.fromEntries(Object.entries(v).map(([cle, x]) => [cle, copier(x)])) : v);

function ecrire(doc, chemin, v) {
  const cles = chemin.split('.');
  const fin = cles.pop();
  cles.reduce((objet, cle) => (objet[cle] ??= {}), doc)[fin] = v;
}

function effacer(doc, chemin) {
  const cles = chemin.split('.');
  const fin = cles.pop();
  const parent = cles.reduce((objet, cle) => objet?.[cle], doc);
  if (parent) delete parent[fin];
}

function correspond(doc, filtre) {
  return Object.entries(filtre).every(([cle, attendu]) => {
    if (cle === '$or') return attendu.some((f) => correspond(doc, f));
    const v = valeur(doc, cle);
    if (attendu === null) return v == null;
    if (attendu?.constructor === Object) {
      return Object.entries(attendu).every(([op, x]) => {
        if (op === '$gt') return v > x;
        if (op === '$gte') return v >= x;
        if (op === '$lt') return v < x;
        if (op === '$in') return x.includes(v);
        if (op === '$ne') return v !== x;
        if (op === '$exists') return (v !== undefined) === x;
        if (op === '$regex') return typeof v === 'string' && new RegExp(x, attendu.$options).test(v);
        if (op === '$options') return true;
        throw new Error(`Opérateur non simulé : ${op}`);
      });
    }
    return Array.isArray(v) ? v.includes(attendu) : v === attendu;
  });
}

// Expressions d'agrégation des mises à jour en pipeline
function evaluer(expr, doc) {
  if (typeof expr === 'string' && expr.startsWith('$')) return valeur(doc, expr.slice(1));
  if (Array.isArray(expr)) return expr.map((e) => evaluer(e, doc));
  if (expr?.constructor !== Object) return expr;
  const [[op, args]] = Object.entries(expr);
  const a = evaluer(args, doc);
  switch (op) {
    case '$ifNull': return a[0] ?? a[1];
    case '$add': return a[0] + a[1];
    case '$subtract': return a[0] - a[1];
    case '$gt': return a[0] > a[1];
    case '$min': return Math.min(...a);
    case '$cond': return a[0] ? a[1] : a[2];
    case '$setUnion': return [...new Set(a.flat())];
    default: throw new Error(`Expression non simulée : ${op}`);
  }
}

function appliquer(doc, maj) {
  if (Array.isArray(maj)) {
    // Toutes les expressions d'une étape lisent le document d'avant l'étape
    for (const { $set } of maj) Object.assign(doc, Object.fromEntries(Object.entries($set).map(([cle, e]) => [cle, evaluer(e, doc)])));
    return;
  }
  for (const [op, champs] of Object.entries(maj)) {
    for (const [chemin, v] of Object.entries(champs)) {
      if (op === '$set') ecrire(doc, chemin, v);
      else if (op === '$inc') ecrire(doc, chemin, (valeur(doc, chemin) ?? 0) + v);
      else if (op === '$addToSet') ecrire(doc, chemin, [...new Set([...(valeur(doc, chemin) ?? []), v])]);
      else if (op === '$push') ecrire(doc, chemin, [...(valeur(doc, chemin) ?? []), ...v.$each].slice(v.$slice ?? 0));
      else if (op === '$max') { if (valeur(doc, chemin) == null || v > valeur(doc, chemin)) ecrire(doc, chemin, v); }
      else if (op === '$pull') ecrire(doc, chemin, (valeur(doc, chemin) ?? []).filter((x) => x !== v));
      else if (op === '$unset') effacer(doc, chemin);
      else throw new Error(`Mise à jour non simulée : ${op}`);
    }
  }
}

function projeter(doc, projection = {}) {
  if (!doc) return null;
  const copie = copier(doc);
  const inclusion = Object.values(projection).includes(1);
  const resultat = inclusion ? {} : copie;
  for (const [chemin, v] of Object.entries(projection)) {
    if (v === 0) delete resultat[chemin];
    else if (v?.$slice !== undefined) resultat[chemin] = (copie[chemin] ?? []).slice(v.$slice);
    else if (valeur(copie, chemin) !== undefined) ecrire(resultat, chemin, valeur(copie, chemin));
  }
  return resultat;
}

// Remplace les accès d'un modèle par un tableau, requêtes via .lean()
function simuler(Modele) {
  const docs = [];
  const requete = (resultat) => ({ lean: async () => resultat });
  const trouver = (filtre) => docs.find((doc) => correspond(doc, filtre));
  Object.assign(Modele, {
    findOne: (filtre, projection) => requete(projeter(trouver(filtre), projection)),
    // Tri, saut et limite appliqués dans cet ordre, comme MongoDB
    find: (filtre, projection) => {
      let liste = docs.filter((doc) => correspond(doc, filtre));
      const curseur = {
        sort: (tri) => {
          const [[cle, sens]] = Object.entries(tri);
          liste = [...liste].sort((a, b) => ((valeur(a, cle) ?? 0) > (valeur(b, cle) ?? 0) ? sens : (valeur(a, cle) ?? 0) < (valeur(b, cle) ?? 0) ? -sens : 0));
          return curseur;
        },
        skip: (n) => {
          liste = liste.slice(n);
          return curseur;
        },
        limit: (n) => {
          liste = liste.slice(0, n);
          return curseur;
        },
        lean: async () => liste.map((doc) => projeter(doc, projection)),
      };
      return curseur;
    },
    countDocuments: async (filtre) => docs.filter((doc) => correspond(doc, filtre)).length,
    findById: (id, projection) => requete(projeter(docs.find((doc) => String(doc._id) === String(id)), projection)),
    exists: async (filtre) => (trouver(filtre) ? { _id: 1 } : null),
    create: async (doc) => {
      docs.push(copier(doc));
      return doc;
    },
    findOneAndUpdate: (filtre, maj, options = {}) => {
      let doc = trouver(filtre);
      if (!doc && options.upsert) {
        // Comme Mongo : le document naît des égalités du filtre, puis la mise à jour
        doc = {};
        for (const [cle, v] of Object.entries(filtre)) if (cle !== '$or' && v?.constructor !== Object) ecrire(doc, cle, v);
        docs.push(doc);
      }
      if (doc) appliquer(doc, maj);
      return requete(projeter(doc, options.projection));
    },
    updateOne: async (filtre, maj) => {
      const doc = trouver(filtre);
      if (doc) appliquer(doc, maj);
      return { matchedCount: doc ? 1 : 0 };
    },
    findOneAndDelete: (filtre) => {
      const i = docs.findIndex((doc) => correspond(doc, filtre));
      return requete(i >= 0 ? docs.splice(i, 1)[0] : null);
    },
    deleteOne: async (filtre) => {
      const i = docs.findIndex((doc) => correspond(doc, filtre));
      if (i >= 0) docs.splice(i, 1);
      return { deletedCount: i >= 0 ? 1 : 0 };
    },
    updateMany: async (filtre, maj) => {
      const cibles = docs.filter((doc) => correspond(doc, filtre));
      for (const doc of cibles) appliquer(doc, maj);
      return { modifiedCount: cibles.length };
    },
    deleteMany: async (filtre) => {
      const avant = docs.length;
      for (let i = docs.length - 1; i >= 0; i--) if (correspond(docs[i], filtre)) docs.splice(i, 1);
      return { deletedCount: avant - docs.length };
    },
    distinct: async (chemin, filtre = {}) =>
      [...new Set(docs.filter((doc) => correspond(doc, filtre)).map((doc) => valeur(doc, chemin)).filter((v) => v !== undefined))],
  });
  return docs;
}

export const base = {
  users: simuler(User),
  sessions: simuler(Session),
  reinitialisations: simuler(Reinitialisation),
  passages: simuler(Passage),
  candidatures: simuler(IllusionCandidature),
  fichiers: simuler(IllusionFichier),
  logs: simuler(RedirectLog),
  budgets: simuler(Budget),
  verifications: simuler(Verification),
  defis: simuler(Defi),
  jetons: simuler(Jeton),
  journal: simuler(JournalSecurite),
  autorisations: simuler(AutorisationLogiciel),
  retours: simuler(Retour),
};

// Octets d'une clé base32 (RFC 4648), lus comme par l'application
export const octetsBase32 = (texte) => Buffer.from([...texte].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
  .join('').match(/.{8}/g).map((octet) => parseInt(octet, 2)));

// Le modèle simulé répond par modele.repondre, que chaque test peut remplacer
export const appelsOpenAI = [];
export const REPONSE = 'Bonjour, bienvenue sur le portfolio.';
export const modele = { repondre: async () => ({ output: [], output_text: REPONSE }) };
// En flux, la réponse simulée arrive comme chez OpenAI : deux morceaux
async function* enFlux(reponse) {
  const texte = String(reponse.output_text ?? '');
  const milieu = Math.ceil(texte.length / 2);
  for (const delta of [texte.slice(0, milieu), texte.slice(milieu)].filter(Boolean)) yield { type: 'response.output_text.delta', delta };
  yield { type: 'response.completed', response: reponse };
}
const openai = {
  responses: {
    create: async (params) => {
      appelsOpenAI.push(params);
      const reponse = await modele.repondre(params);
      return params.stream ? enFlux(reponse) : reponse;
    },
  },
  audio: { speech: { create: async ({ input }) => ({ arrayBuffer: async () => Buffer.from(`audio:${input}`) }) } },
};

const serveur = createApp({ openai }).listen(0, '127.0.0.1');
await once(serveur, 'listening');
const url = `http://127.0.0.1:${serveur.address().port}`;

export const fermer = () => serveur.close();
// Événements d'une réponse SSE, dans l'ordre
export const evenements = (texte) => texte.split('\n\n').filter(Boolean).map((bloc) => ({
  type: bloc.match(/^event: (.+)$/m)?.[1],
  donnees: JSON.parse(bloc.match(/^data: (.+)$/m)?.[1] ?? 'null'),
}));
export const SECRET = process.env.SERVICE_SECRET;

let adresses = 0;
// Requête relayée comme par Next, une IP valide chacune ; `brut` : corps non lu
export async function appeler(chemin, { method = 'GET', body, session, secret = SECRET, ip = `10.0.${++adresses >> 8}.${adresses & 255}`, headers = {}, brut = false } = {}) {
  const res = await fetch(`${url}${chemin}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(secret ? { 'X-Ovrane-Service': secret, 'X-Ovrane-Client-Ip': ip } : {}),
      ...(session ? { 'X-Ovrane-Session': session } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  if (brut) return res;
  const bytes = Buffer.from(await res.arrayBuffer());
  let json = null;
  try {
    // Une réponse en flux vaut son dernier événement
    const flux = res.headers.get('content-type')?.startsWith('text/event-stream');
    json = flux ? evenements(bytes.toString()).at(-1).donnees : JSON.parse(bytes.toString('utf8'));
  } catch {
    json = null;
  }
  return { status: res.status, json, bytes, headers: res.headers };
}

// Plus petit nombre dont l'empreinte avec le défi commence par assez de zéros
export function resoudre({ defi, difficulte }) {
  for (let n = 0; ; n += 1) {
    if (zerosEnTete(crypto.createHash('sha256').update(`${defi}:${n}`).digest()) >= difficulte) return String(n);
  }
}

// Nouveau visiteur : le refus porte le défi, la seconde demande la solution
export async function creerVisiteur(options = {}) {
  const refus = await appeler('/api/auth/visitor', { method: 'POST', body: {}, ...options });
  if (refus.status !== 403 || !refus.json?.defi) return refus;
  return appeler('/api/auth/visitor', { method: 'POST', ...options, body: { ...options.body, defi: refus.json.defi, solution: resoudre(refus.json) } });
}

// Nouveau compte : comme un visiteur, la seconde demande paie le défi
export async function inscrire(body, options = {}) {
  const corps = { conditions: true, ...body };
  const refus = await appeler('/api/auth/register', { method: 'POST', ...options, body: corps });
  if (refus.status !== 403 || !refus.json?.defi) return refus;
  return appeler('/api/auth/register', { method: 'POST', ...options, body: { ...corps, defi: refus.json.defi, solution: resoudre(refus.json) } });
}

// Nouveau visiteur et sa session
export async function visiteur() {
  const { json } = await creerVisiteur();
  return { id: json.activeUserId, session: json.session.jeton };
}

// Brevo simulé ; l'envoi suit la réponse, d'où l'attente des e-mails
export async function avecBrevo(corps) {
  const fetchReel = globalThis.fetch;
  const envois = [];
  Object.assign(config.mails, { brevoKey: 'cle-brevo-de-test', expediteur: 'Ovrane <compte@exemple.fr>' });
  globalThis.fetch = (url, init) => {
    if (!String(url).startsWith('https://api.brevo.com/')) return fetchReel(url, init);
    envois.push({ cle: init.headers['api-key'], ...JSON.parse(init.body) });
    return Promise.resolve(new Response('{"messageId":"<mail-de-test>"}', { status: 201 }));
  };
  const mails = async (n) => {
    for (let i = 0; i < 500 && envois.length < n; i += 1) await new Promise((resolve) => setImmediate(resolve));
    return envois;
  };
  try {
    await corps(mails);
  } finally {
    globalThis.fetch = fetchReel;
    Object.assign(config.mails, { brevoKey: undefined, expediteur: undefined });
  }
}
