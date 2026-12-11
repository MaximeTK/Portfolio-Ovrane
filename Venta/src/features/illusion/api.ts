// Client des pages d'Illusion : tout passe par le site, qui vérifie la session
import { INDISPONIBLE } from '@/lib/messages';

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

// Sans `signal`, une lecture part avec sa section ; `null` : jamais annulée
export async function appeler<T = unknown>(chemin: string, init: { methode?: Methode; corps?: unknown; signal?: AbortSignal | null } = {}): Promise<T> {
  const methode = init.methode ?? 'GET';
  const signal = init.signal === undefined ? (methode === 'GET' ? lectures.signal : undefined) : init.signal ?? undefined;
  const reponse = await demander(chemin, {
    method: methode,
    signal,
    ...(init.corps === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.corps) }),
  });
  try {
    return (await (reponse.headers.get('content-type')?.includes('json') ? reponse.json() : reponse.text())) as T;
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
