// Brouillons d'Illusion de ce navigateur, par compte, effacés à la déconnexion
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { retenirLocal } from '@/lib/uiStore';

const PREFIXE = 'illusion:';
// Les clés d'avant, communes à tous les comptes du navigateur
const ANCIENNES = ['illusion:atelier:', 'illusion:documents:'];

let compte = '';
// Mémoire de session des pages : oubliée au changement de compte
const oublis = new Set<() => void>();
export const aOublier = (f: () => void) => {
  oublis.add(f);
};

// Ce qu'une section a lu ou choisi, gardé pour la session
const gardes = new Map<string, unknown>();
aOublier(() => gardes.clear());
// La valeur gardée sous « section:nom », sinon celle de départ d'un useState
export const repris = <T,>(cle: string, depart: T): T => (gardes.has(cle) ? (gardes.get(cle) as T) : depart);
// Garde à chaque rendu les valeurs de la section, chacune sous « section:nom »
// Durables : dans le logiciel, elles survivent aussi à son arrêt
export function useGarder(section: string, valeurs: Record<string, unknown>, durable = false) {
  useLayoutEffect(() => {
    for (const [nom, valeur] of Object.entries(valeurs)) {
      const cle = `${section}:${nom}`;
      if (durable && gardes.get(cle) !== valeur) retenirSurDisque(cle, valeur);
      gardes.set(cle, valeur);
    }
  });
}

// Empreinte courte de l'adresse : sépare les comptes sans e-mail en clair
function empreinte(texte: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i += 1) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// Logiciel Ovrane : ses lectures durables restent sur le disque, par compte
const LOGICIEL = typeof navigator !== 'undefined'
  && navigator.userAgent.includes('Ovrane-Logiciel/');
const MAGASIN = 'gardes';
// Une mémoire du disque plus vieille ne sert plus
const AGE_MAX = 7 * 86_400_000;
// Le dernier compte du logiciel : sa mémoire se lit dès le lancement
const DERNIER = `${PREFIXE}dernier-compte`;

let base: Promise<IDBDatabase | null> | null = null;
function ouvrirBase() {
  base ??= new Promise((ok) => {
    try {
      const demande = indexedDB.open('illusion-memoire', 1);
      demande.onupgradeneeded = () => demande.result.createObjectStore(MAGASIN);
      demande.onsuccess = () => ok(demande.result);
      demande.onerror = () => ok(null);
    } catch {
      ok(null);
    }
  });
  return base;
}

// Clés [compte, clé] : toutes celles d'un compte vont de [compte] à [compte, []]
const duCompte = (qui: string) => IDBKeyRange.bound([qui], [qui, []]);

const memoire = creerAbonnes();
// Compte dont la mémoire du disque est lue, ou en cours de lecture
let lue = '';
let lecture = '';
function lireDisque(qui: string) {
  if (!LOGICIEL || lue === qui || lecture === qui) return;
  lecture = qui;
  const finir = () => {
    if (lecture !== qui) return;
    lecture = '';
    lue = qui;
    memoire.prevenir();
  };
  // Disque lent ou muet : les pages partent sans lui
  window.setTimeout(finir, 1500);
  void ouvrirBase().then((b) => {
    if (!b) return finir();
    const t = b.transaction(MAGASIN, 'readwrite');
    const curseur = t.objectStore(MAGASIN).openCursor(duCompte(qui));
    curseur.onsuccess = () => {
      const c = curseur.result;
      if (!c || lecture !== qui) return;
      const { le, valeur } = c.value as { le: number; valeur: unknown };
      const cle = (c.key as string[])[1];
      if (Date.now() - le > AGE_MAX) c.delete();
      else if (!gardes.has(cle)) gardes.set(cle, valeur);
      c.continue();
    };
    t.oncomplete = t.onerror = t.onabort = finir;
  });
}

const aEcrire = new Map<string, unknown>();
let minuterie = 0;
function retenirSurDisque(cle: string, valeur: unknown) {
  if (!LOGICIEL || !compte) return;
  aEcrire.set(cle, valeur);
  minuterie ||= window.setTimeout(ecrireDisque, 3000);
}
function ecrireDisque() {
  minuterie = 0;
  const qui = compte, lot = [...aEcrire];
  aEcrire.clear();
  void ouvrirBase().then((b) => {
    if (!b || !qui) return;
    const magasin = b.transaction(MAGASIN, 'readwrite').objectStore(MAGASIN), le = Date.now();
    for (const [cle, valeur] of lot) {
      try {
        magasin.put({ le, valeur }, [qui, cle]);
      } catch {
        // Valeur que le disque ne sait pas copier : gardée en mémoire seulement
      }
    }
  });
}

/** Vrai dès que la mémoire du disque du compte est lue, ou hors du logiciel */
export const useMemoireLue = () =>
  useSyncExternalStore(memoire.abonner, () => !LOGICIEL || !compte || lue === compte,
    () => true);

function cles() {
  try {
    return Object.keys(localStorage);
  } catch {
    // Navigation privée ou stockage bloqué : aucun brouillon
    return [];
  }
}

/** Le compte dont les brouillons se lisent et s'écrivent, posé par la racine */
export function poserCompte(email: string) {
  const neuf = empreinte(email.trim().toLowerCase());
  if (neuf === compte) return;
  if (minuterie) {
    clearTimeout(minuterie);
    ecrireDisque();
  }
  // La mémoire lue d'avance pour un autre compte s'oublie aussi
  const davance = lue || lecture;
  if (compte || (davance && davance !== neuf)) {
    oublis.forEach((f) => f());
    lue = lecture = '';
  }
  compte = neuf;
  for (const cle of cles()) if (ANCIENNES.some((a) => cle.startsWith(a))) localStorage.removeItem(cle);
  if (!LOGICIEL) return;
  retenirLocal(DERNIER, neuf);
  lireDisque(neuf);
}

/** La clé d'un brouillon pour le compte en cours. */
export const cleBrouillon = (nom: string) => `${PREFIXE}${compte}:${nom}`;

/** Le brouillon `nom` du compte en cours, vide s'il est absent ou illisible. */
export function lireBrouillon<T extends object>(nom: string): Partial<T> {
  try {
    return JSON.parse(localStorage.getItem(cleBrouillon(nom)) ?? '{}');
  } catch {
    return {};
  }
}

export const ecrireBrouillon = (nom: string, valeur: unknown) => retenirLocal(cleBrouillon(nom), JSON.stringify(valeur));

// Abonnés d'un petit magasin lu par useSyncExternalStore
export function creerAbonnes() {
  const abonnes = new Set<() => void>();
  return {
    abonner: (f: () => void) => {
      abonnes.add(f);
      return () => {
        abonnes.delete(f);
      };
    },
    prevenir: () => abonnes.forEach((f) => f()),
  };
}

/** Efface tous les brouillons d'Illusion de ce navigateur. */
export function effacerBrouillons() {
  compte = '';
  lue = lecture = '';
  clearTimeout(minuterie);
  minuterie = 0;
  aEcrire.clear();
  oublis.forEach((f) => f());
  for (const cle of cles()) if (cle.startsWith(PREFIXE)) localStorage.removeItem(cle);
  // La mémoire du disque part avec les brouillons
  if (!LOGICIEL) return;
  void ouvrirBase().then((b) => b?.transaction(MAGASIN, 'readwrite').objectStore(MAGASIN).clear());
}

// Dès le lancement du logiciel, la mémoire du dernier compte se lit
if (LOGICIEL) {
  const dernier = cles().includes(DERNIER) ? localStorage.getItem(DERNIER) : null;
  if (dernier) lireDisque(dernier);
}
