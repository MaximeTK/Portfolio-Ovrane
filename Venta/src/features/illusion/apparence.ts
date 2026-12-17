import { retenirLocal } from '@/lib/uiStore';
import { useEffect, useLayoutEffect } from 'react';
import { create } from 'zustand';
import { useUIStore } from '@/lib/uiStore';
import { appeler } from './api';

// Trois bascules : la teinte, la matière des fenêtres et leur forme
export type Teinte = 'clair' | 'sombre';
export type Matiere = 'verre' | 'mat';
export type Forme = 'brut' | 'rond';
// Le thème que portent la racine et les styles : une teinte dans une matière
export type Theme = 'verre' | 'givre' | 'clair' | 'sombre';
// Fenêtres collées (mode fixe) ou écartées, déplaçables (mode écart)
export type Disposition = 'fixe' | 'ecart';

export const nomTheme = (teinte: Teinte, matiere: Matiere): Theme => (matiere === 'verre' ? (teinte === 'clair' ? 'givre' : 'verre') : teinte);
// Classes de la racine : le dessin suit la forme (brut : celui du verre,
// arrondis : celui des pleins) ; matière et teinte, pour les fenêtres seules
export const classesTheme = (teinte: Teinte, matiere: Matiere, forme: Forme) =>
  `trame ${forme === 'brut' ? `th-verre${teinte === 'clair' ? ' th-givre' : ''} th-brut` : `th-plein th-${teinte}`} m-${matiere} t-${teinte}`;

// `fondSeul` : en sombre, seul le fond prend la palette ; vrai par défaut
type Reglage = { teinte: Teinte; matiere: Matiere; forme: Forme; fondSeul: boolean };
type EtatApparence = Reglage & {
  // Ce qui est gardé dans les réglages d'Illusion du compte
  enregistre: Reglage;
  disposition: Disposition;
  choisir: (r: Partial<Reglage>) => void;
  // La disposition se garde dès qu'on la change, depuis la barre latérale
  choisirDisposition: (d: Disposition) => void;
  relire: () => void;
  charger: () => Promise<void>;
  enregistrer: (r: Reglage) => Promise<void>;
};

// Dernier réglage du navigateur : sans clignotement, et celui d'un visiteur
const CLE_THEME = 'illusion:theme';
const CLE_MATIERE = 'illusion:matiere';
const CLE_FORME = 'illusion:forme';
const CLE_FOND_SEUL = 'illusion:fond-seul';
const CLE_DISPOSITION = 'illusion:disposition';
function retenir({ teinte, matiere, forme, fondSeul }: Reglage) {
  retenirLocal(CLE_THEME, teinte);
  retenirLocal(CLE_MATIERE, matiere);
  retenirLocal(CLE_FORME, forme);
  retenirLocal(CLE_FOND_SEUL, String(fondSeul));
}

// Avant les bascules, le thème disait tout ; Tron devient sombre, mat et brut
const ANCIENS: Record<string, [Teinte, Matiere, Forme]> = {
  verre: ['sombre', 'verre', 'brut'], givre: ['clair', 'verre', 'brut'], clair: ['clair', 'mat', 'rond'], sombre: ['sombre', 'mat', 'rond'], tron: ['sombre', 'mat', 'brut'],
};
// Réglage du compte ou du navigateur ; sans forme, c'est un ancien thème
function lire(theme: unknown, matiere: unknown, forme: unknown, fondSeul: unknown): Reglage | null {
  const f = fondSeul !== false && fondSeul !== 'false';
  if (forme === 'brut' || forme === 'rond') {
    return theme === 'clair' || theme === 'sombre' ? { teinte: theme, matiere: matiere === 'mat' ? 'mat' : 'verre', forme, fondSeul: f } : null;
  }
  const a = typeof theme === 'string' ? ANCIENS[theme] : undefined;
  return a ? { teinte: a[0], matiere: a[1], forme: a[2], fondSeul: f } : null;
}

// Un choix fait pendant la lecture l'emporte sur ce qu'elle rapporte
let choix = 0;
let enCours: Promise<void> | null = null;
// Envois en file, partis puis rendus : une lecture faite autour est périmée
let file: Promise<unknown> = Promise.resolve();
let envois = 0;
let rendus = 0;
function envoyer(corps: Record<string, unknown>) {
  envois += 1;
  const envoi = file.then(() => appeler('/parametres', { methode: 'PUT', corps }));
  file = envoi.catch(() => undefined).finally(() => {
    envois -= 1;
    rendus += 1;
  });
  return envoi;
}

// Teinte, matière ou forme changée : un instant, tout glisse vers la suite
let finPassage = 0;
function passer() {
  document.documentElement.classList.add('th-passe');
  clearTimeout(finPassage);
  finPassage = window.setTimeout(() => document.documentElement.classList.remove('th-passe'), 800);
}

export const DEPART: Reglage = { teinte: 'sombre', matiere: 'verre', forme: 'brut', fondSeul: true };

const magasin = create<EtatApparence>((set, get) => ({
  ...DEPART,
  enregistre: DEPART,
  disposition: 'fixe',
  choisir: (r) => {
    choix += 1;
    const a = get();
    if ((r.teinte && r.teinte !== a.teinte) || (r.matiere && r.matiere !== a.matiere) || (r.forme && r.forme !== a.forme)) passer();
    set(r);
  },
  choisirDisposition: (disposition) => {
    if (disposition === get().disposition) return;
    set({ disposition });
    retenirLocal(CLE_DISPOSITION, disposition);
    if (useUIStore.getState().compteIllusion) envoyer({ disposition }).catch(() => {});
  },
  relire: () => {
    try {
      const r = lire(localStorage.getItem(CLE_THEME), localStorage.getItem(CLE_MATIERE), localStorage.getItem(CLE_FORME), localStorage.getItem(CLE_FOND_SEUL));
      const disposition = localStorage.getItem(CLE_DISPOSITION);
      if (!choix && r) set({ ...r, enregistre: r });
      if (disposition === 'fixe' || disposition === 'ecart') set({ disposition });
    } catch {
      // Stockage bloqué : l'apparence par défaut reste
    }
  },
  charger: () => {
    // Un visiteur n'a que ce navigateur
    if (!useUIStore.getState().compteIllusion) return Promise.resolve();
    enCours ??= (async () => {
      const avant = choix;
      const rendusAvant = rendus;
      try {
        const lu = await appeler<{ theme?: string; matiere?: string; forme?: string | null; fond_seul?: boolean; disposition?: Disposition }>('/parametres', { signal: null });
        if (envois || rendus !== rendusAvant) return;
        const r = lire(lu.theme ?? 'verre', lu.matiere, lu.forme, lu.fond_seul);
        if (!r) return;
        retenir(r);
        if (lu.disposition === 'fixe' || lu.disposition === 'ecart') {
          retenirLocal(CLE_DISPOSITION, lu.disposition);
          set({ disposition: lu.disposition });
        }
        // Un choix pas encore envoyé reste : la lecture ne dit que l'enregistré
        const { teinte, matiere, forme, fondSeul, enregistre: e } = get();
        const pose = teinte === e.teinte && matiere === e.matiere
          && forme === e.forme && fondSeul === e.fondSeul;
        set(avant === choix && pose ? { ...r, enregistre: r } : { enregistre: r });
      } catch {
        // Sans session ni Illusion, l'apparence par défaut reste
      } finally {
        enCours = null;
      }
    })();
    return enCours;
  },
  // L'envoi sert de base aux choix faits pendant lui ; la réponse n'y touche pas
  enregistrer: async (r) => {
    const avant = get().enregistre;
    set({ enregistre: r });
    try {
      if (useUIStore.getState().compteIllusion) {
        await envoyer({
          theme: r.teinte, matiere: r.matiere, forme: r.forme, fond_seul: r.fondSeul,
        });
      }
    } catch (e) {
      // Refusé : le choix repartira au prochain enregistrement
      if (get().enregistre === r) set({ enregistre: avant });
      throw e;
    }
    retenir(r);
  },
}));

// Apparence gardée avec le compte, relue à chaque montage de l'ossature
function useApparenceDuCompte<T>(lireEtat: (s: EtatApparence) => T): T {
  useLayoutEffect(() => magasin.getState().relire(), []);
  useEffect(() => {
    void magasin.getState().charger();
  }, []);
  return magasin(lireEtat);
}

export const useApparence = Object.assign(useApparenceDuCompte, { getState: magasin.getState });
// Lecture seule, sans relire ni recharger le compte à chaque montage
export const lireApparence = magasin;
