// Client des pages d'Illusion : tout passe par le site, qui vérifie la session
import { INDISPONIBLE } from '@/lib/messages';
import { retenirLocal } from '@/lib/uiStore';
import { cleBrouillon, lireBrouillon } from './stockage';

export type Compte = { email: string; admin: boolean; pseudo?: string };

export class ErreurIllusion extends Error {
  statut: number;
  // Le détail d'un refus qui en dit plus que son message
  donnees?: unknown;
  constructor(message: string, statut: number, donnees?: unknown) {
    super(message);
    this.name = 'ErreurIllusion';
    this.statut = statut;
    this.donnees = donnees;
  }
}

type Methode = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export const RACINE = '/api/illusion/app';

// Les lectures d'une section partent avec elle, sans attendre derrière
let lectures = new AbortController();
const sections = new WeakSet<AbortSignal>([lectures.signal]);
export function quitterSection() {
  lectures.abort();
  lectures = new AbortController();
  sections.add(lectures.signal);
}
// Une lecture annulée ne se termine jamais : ni erreur ni cache
const abandonnee = (signal: AbortSignal | null | undefined, error: unknown) => (error as Error)?.name === 'AbortError' && !!signal && sections.has(signal);

/** L'erreur d'une réponse refusée : `detail` d'Illusion, sinon `error` */
async function lireErreur(reponse: Response): Promise<ErreurIllusion> {
  const corps = await reponse.json().catch(() => null);
  const detail = corps?.detail ?? corps?.error;
  const message = typeof detail === 'string' && detail ? detail
    : Array.isArray(detail) ? detail.map((e) => [(e?.loc ?? []).filter((l: unknown) => l !== 'body').join('.'), e?.msg].filter(Boolean).join(' : ')).join(' ; ')
    : detail?.message || `Erreur ${reponse.status}`;
  return new ErreurIllusion(message, reponse.status, detail && typeof detail === 'object' ? detail : undefined);
}

async function demander(chemin: string, init: RequestInit): Promise<Response> {
  let reponse: Response;
  try {
    reponse = await fetch(`${RACINE}${chemin.startsWith('/') ? '' : '/'}${chemin}`, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch (error) {
    if (abandonnee(init.signal, error)) return new Promise<never>(() => {});
    if ((error as Error).name === 'AbortError') throw error;
    throw new ErreurIllusion(INDISPONIBLE, 0);
  }
  // Un refus du serveur efface aussi le compte admin gardé par le logiciel
  if (reponse.status === 401) garderAdmin(null);
  if (!reponse.ok) throw await lireErreur(reponse);
  return reponse;
}

// Réglages gardés ici, envoyés ensemble au plus toutes les 10 minutes
const REGLAGES = '/parametres';
const ATTENTE_MS = 600_000;
const BROUILLON = 'reglages-en-attente';
// Masqués à la lecture : jamais gardés sur le poste, ils partent aussitôt
const AUSSITOT = new Set(['brave_api_key', 'serper_api_key', 'veille_ft_id', 'veille_ft_secret',
  'veille_adzuna_id', 'veille_adzuna_key', 'veille_jooble_key', 'mongodb_uri', 'mail_secret',
  'modeles', 'identifiants']);
type Reglages = Record<string, unknown>;
// La file du compte posé ; `enVol` est parti, sa réponse pas encore rendue
let cle = '';
let attente: Reglages = {};
let enVol: Reglages = {};
let serveur: Reglages | null = null;
// Envois rendus : une lecture partie avant l'un d'eux est dépassée
let ecrits = 0;
// La dernière valeur partie de chaque réglage masqué ne repart pas
const masques = new Map<string, string>();
let minuteur = 0;
let file: Promise<void> = Promise.resolve();

const sansRejeu = ({ rejeu_bannis: _b, rejeu_mails: _m, ...r }: Reglages) => r;
const vue = (r: Reglages) => ({ ...r, ...enVol, ...attente });
const garder = () => retenirLocal(cle, JSON.stringify({ ...enVol, ...attente }));
function armer(delai: number) {
  minuteur ||= window.setTimeout(() => {
    minuteur = 0;
    void envoyerReglages();
  }, delai);
}

// Un compte, sa file ; restée au dernier arrêt, elle part au lancement
function charger() {
  const c = cleBrouillon(BROUILLON);
  if (c === cle) return;
  cle = c;
  attente = lireBrouillon<Reglages>(BROUILLON);
  enVol = {};
  serveur = null;
  masques.clear();
  window.clearTimeout(minuteur);
  minuteur = 0;
  if (Object.keys(attente).length) armer(0);
}

async function envoyerPut(corps: Reglages): Promise<Reglages> {
  const reponse = await demander(REGLAGES, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
  });
  ecrits += 1;
  return reponse.json();
}

// Un envoi en fond refusé se dit dans l'avis de la dernière page montée
const ecoutes: ((texte: string) => void)[] = [];
let refus = '';
export function ecouterRefus(dire: (texte: string) => void) {
  ecoutes.push(dire);
  if (refus) dire(refus);
  refus = '';
  return () => {
    const i = ecoutes.indexOf(dire);
    if (i >= 0) ecoutes.splice(i, 1);
  };
}
function signaler(texte: string) {
  if (ecoutes.length) ecoutes[ecoutes.length - 1](texte);
  else refus = texte;
}

// Réseau coupé, session tombée, serveur muet : la file attend son tour
const passager = (e: unknown) => !(e instanceof ErreurIllusion) || serveurMuet(e)
  || [401, 408, 429].includes(e.statut);
// Les champs qu'un refus de FastAPI nomme dans `loc`
const champsRefuses = (e: unknown): string[] =>
  (e instanceof ErreurIllusion && Array.isArray(e.donnees) ? e.donnees : [])
    .map((d: { loc?: unknown[] }) => d?.loc?.find((l) => l !== 'body'))
    .filter((l): l is string => typeof l === 'string');

async function envoyerLot() {
  charger();
  const c = cle;
  while (c === cle && Object.keys(attente).length) {
    const lot = attente;
    enVol = lot;
    attente = {};
    try {
      const r = await envoyerPut(lot);
      if (c !== cle) return;
      serveur = sansRejeu(r);
      enVol = {};
      garder();
      return;
    } catch (e) {
      if (c !== cle) return;
      enVol = {};
      if (passager(e)) {
        attente = { ...lot, ...attente };
        garder();
        armer(ATTENTE_MS);
        return;
      }
      // Refusé : les champs nommés tombent, le reste repart aussitôt sans eux
      const refuses = champsRefuses(e).filter((k) => k in lot);
      const reste = Object.entries(lot).filter(([k]) => refuses.length && !refuses.includes(k));
      attente = { ...Object.fromEntries(reste), ...attente };
      garder();
      signaler(`Réglages refusés : ${(e as Error).message}`);
      if (!refuses.length) return;
    }
  }
}

// Les réglages en attente partent maintenant, après ceux déjà partis
export function envoyerReglages(): Promise<void> {
  charger();
  window.clearTimeout(minuteur);
  minuteur = 0;
  file = file.then(envoyerLot).catch(() => undefined);
  return file;
}

// Un changement réel s'applique ici ; un réglage masqué part seul, aussitôt
async function poserReglages(corps: Reglages): Promise<Reglages> {
  charger();
  const actuel = vue(serveur ?? {});
  const reste = Object.entries(corps).filter(([k, v]) => !AUSSITOT.has(k)
    && (!serveur || JSON.stringify(v) !== JSON.stringify(actuel[k])));
  if (reste.length) {
    attente = { ...attente, ...Object.fromEntries(reste) };
    garder();
    armer(ATTENTE_MS);
  }
  const masque = Object.entries(corps)
    .filter(([k, v]) => AUSSITOT.has(k) && masques.get(k) !== JSON.stringify(v));
  if (masque.length) {
    const r = await envoyerPut(Object.fromEntries(masque));
    masque.forEach(([k, v]) => masques.set(k, JSON.stringify(v)));
    serveur = sansRejeu(r);
    return { ...r, ...enVol, ...attente };
  }
  // Rien de lu encore : l'état complet se lit une fois
  if (!serveur) await appeler(REGLAGES, { signal: null });
  return vue(serveur ?? {});
}

// Le serveur recouvert de l'attente ; un envoi rendu entre-temps fait foi
function recouvrir(lu: Reglages, avant: number) {
  charger();
  if (avant === ecrits || !serveur) serveur = lu;
  return vue(serveur);
}

// Sans `signal`, une lecture part avec sa section ; `null` : jamais annulée
export async function appeler<T = unknown>(chemin: string, init: { methode?: Methode; corps?: unknown; signal?: AbortSignal | null } = {}): Promise<T> {
  const methode = init.methode ?? 'GET';
  const reglages = chemin === REGLAGES;
  if (reglages && methode === 'PUT') return poserReglages(init.corps as Reglages) as Promise<T>;
  // Une action peut dépendre des réglages : ceux en attente partent avant elle
  if (methode !== 'GET') await envoyerReglages();
  const avant = ecrits;
  const signal = init.signal === undefined ? (methode === 'GET' ? lectures.signal : undefined) : init.signal ?? undefined;
  const reponse = await demander(chemin, {
    method: methode,
    signal,
    ...(init.corps === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.corps) }),
  });
  try {
    const json = reponse.headers.get('content-type')?.includes('json');
    const lu = await (json ? reponse.json() : reponse.text());
    return (reglages && methode === 'GET' ? recouvrir(lu, avant) : lu) as T;
  } catch (error) {
    if (abandonnee(signal, error)) return new Promise<never>(() => {});
    throw error;
  }
}

/** Fichier lu en base64 ; Illusion en vérifie le nom, l'encodage, le poids */
export function televerser(fichier: File): Promise<{ nom: string; contenu: string }> {
  return new Promise((resoudre, rejeter) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resoudre({ nom: fichier.name, contenu: String(lecteur.result).split(',')[1] ?? '' });
    lecteur.onerror = () => rejeter(lecteur.error);
    lecteur.readAsDataURL(fichier);
  });
}

/** Télécharge le chemin sous le nom d'Illusion ; un refus devient une erreur */
export async function telecharger(chemin: string): Promise<void> {
  const reponse = await demander(chemin, { method: 'GET' });
  const disposition = reponse.headers.get('content-disposition') ?? '';
  const encode = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(disposition)?.[1];
  const nom = encode ? decodeURIComponent(encode.trim())
    : /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1] ?? chemin.split('?')[0].split('/').pop() ?? 'fichier';
  const adresse = URL.createObjectURL(await reponse.blob());
  const lien = document.createElement('a');
  lien.href = adresse;
  lien.download = nom;
  document.body.append(lien);
  lien.click();
  lien.remove();
  // Le navigateur a pris le fichier au clic : l'adresse provisoire se libère
  setTimeout(() => URL.revokeObjectURL(adresse), 10_000);
}

export async function lireCompte(): Promise<Compte | null> {
  try {
    const { email, serveur, pseudo } = await appeler<{ email: string; serveur: boolean; pseudo: string }>('/session', { signal: null });
    return { email, admin: serveur, ...(pseudo ? { pseudo } : {}) };
  } catch (error) {
    if (error instanceof ErreurIllusion && error.statut === 401) return null;
    throw error;
  }
}

// Logiciel seul : le dernier compte admin lu, qui sert 30 jours si le serveur se tait
const CLE_ADMIN = 'ovrane:admin-garde';
const GARDE_MS = 30 * 24 * 3600 * 1000;
const MUETS = [502, 503, 504];

// Erreur réseau, délai dépassé, ou relais sans serveur derrière lui
export const serveurMuet = (e: unknown) => e instanceof TypeError || (e as Error)?.name === 'TimeoutError'
  || (e instanceof ErreurIllusion && (e.statut === 0 || MUETS.includes(e.statut)));

export function garderAdmin(compte: Compte | null) {
  try {
    if (compte?.admin) localStorage.setItem(CLE_ADMIN, JSON.stringify({ email: compte.email, admin: true, le: Date.now() }));
    else localStorage.removeItem(CLE_ADMIN);
  } catch {
    // Stockage refusé : rien de gardé, rien à servir
  }
}

export function adminGarde(): Compte | null {
  try {
    const garde = JSON.parse(localStorage.getItem(CLE_ADMIN) ?? 'null');
    const age = Date.now() - Number(garde?.le);
    return garde?.admin === true && typeof garde.email === 'string' && age >= 0 && age < GARDE_MS ? { email: garde.email, admin: true } : null;
  } catch {
    return null;
  }
}

// La session du site ; un serveur muet est une erreur, jamais « non connecté »
export async function lireSessionDuSite(): Promise<{ compte?: { email?: string } | null } | null> {
  const reponse = await fetch('/api/auth/compte');
  if (MUETS.includes(reponse.status)) throw new ErreurIllusion(INDISPONIBLE, reponse.status);
  if (reponse.status === 401) garderAdmin(null);
  if (!reponse.ok) return null;
  const lu = await reponse.json();
  // Sans session du site : un refus, le compte gardé s'efface
  if (!lu?.compte) garderAdmin(null);
  return lu;
}

// Le compte lu dans le logiciel, gardé s'il est admin ; serveur muet : celui gardé
export async function lireCompteDuLogiciel(): Promise<Compte | null> {
  let lu;
  try {
    lu = await lireSessionDuSite();
  } catch (error) {
    const garde = serveurMuet(error) ? adminGarde() : null;
    if (garde) return garde;
    // Relais sans serveur et rien de gardé : comme avant, aucun compte
    if (error instanceof ErreurIllusion && MUETS.includes(error.statut)) return null;
    throw error;
  }
  if (!lu?.compte) return null;
  try {
    const compte = await lireCompte();
    garderAdmin(compte);
    return compte;
  } catch (error) {
    // Le compte gardé ne sert qu'à celui que le site dit connecté
    const garde = serveurMuet(error) ? adminGarde() : null;
    if (garde && garde.email.toLowerCase() === lu.compte.email?.toLowerCase()) return garde;
    throw error;
  }
}
