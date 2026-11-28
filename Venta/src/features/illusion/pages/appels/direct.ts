'use client';

import { useSyncExternalStore } from 'react';
import { pont, poser, useLogiciel, type EtatLogiciel, type Pont, type Refus } from '@/features/logiciel/pont';
import { appeler } from '../../api';
import { aOublier } from '../../stockage';
import type { Avis } from '../../elements/Avis';

// RUBY : le logiciel Ovrane enregistre l'appel, le transcrit puis le range.

export type Mode = 'pc' | 'telephone';
export type Tour = { piste: 'micro' | 'appel'; ordre: number; texte: string; locuteur: string; debut: number; fin: number };
type AppelOuvert = { id: number; titre: string; mode: Mode; offre: string };
// L'appel du logiciel sans sa durée, avec le titre et l'offre de sa création
export type AppelEnCours = Omit<NonNullable<EtatLogiciel['appel']>, 'duree'> & { titre: string; offre: string };

type EtatDirect = {
  appel: AppelEnCours | null;
  // L'avis de l'appel arrivé au bout, que la page montre puis oublie
  avis: (NonNullable<Avis> & { appel: number }) | null;
};

let etat: EtatDirect = { appel: null, avis: null };
const abonnes = new Set<() => void>();

function changer(part: Partial<EtatDirect>) {
  etat = { ...etat, ...part };
  abonnes.forEach((f) => f());
}

const abonner = (f: () => void) => {
  abonnes.add(f);
  return () => {
    abonnes.delete(f);
  };
};

export const useDirect = () => useSyncExternalStore(abonner, () => etat, () => etat);
export const oublierAvis = () => changer({ avis: null });

// Les appels créés ici ; celui vu en cours, dont la fin se dit une fois
const ouverts = new Map<number, AppelOuvert>();
let suivi: number | null = null;
let vu = '';

// Après un rechargement, le titre et l'offre se relisent au serveur, une fois.
function relireOuvert(numero: number) {
  ouverts.set(numero, { id: numero, titre: '', mode: 'pc', offre: '' });
  void appeler<AppelOuvert>(`/appels/${numero}`).then(({ id, titre, mode, offre }) => {
    ouverts.set(numero, { id, titre, mode, offre });
    if (etat.appel?.numero === numero) changer({ appel: { ...etat.appel, titre, offre } });
  }, () => undefined);
}

// Chaque relevé du logiciel ; la durée seule ne refait pas la page.
useLogiciel.subscribe((s) => {
  const a = s.etat?.appel ?? null;
  const cle = a ? [a.numero, a.etape, a.progression, a.analyse, a.erreur, a.debut].join('|') : '';
  if (cle === vu) return;
  vu = cle;
  if (a && a.etape !== 'fini' && !ouverts.has(a.numero)) relireOuvert(a.numero);
  const ouvert = a && ouverts.get(a.numero);
  // Fini, l'appel n'est plus tenu : son détail se relit au serveur.
  const part: Partial<EtatDirect> = { appel: a && a.etape !== 'fini' ? { ...a, titre: ouvert?.titre ?? '', offre: ouvert?.offre ?? '' } : null };
  if (a && a.etape !== 'fini') suivi = a.numero;
  else if (a && a.numero === suivi) {
    suivi = null;
    part.avis = a.analyse ? { texte: 'Appel analysé.', appel: a.numero }
      : { texte: "Appel transcrit ; l'analyse n'a pas pu se faire.", erreur: true, appel: a.numero };
  }
  changer(part);
});

// Déconnexion : les appels créés et l'avis en attente sont oubliés.
aOublier(() => {
  ouverts.clear();
  suivi = null;
  changer({ avis: null });
});

// Le geste, puis l'état relu aussitôt, qui l'emporte sur les relevés d'avant
async function piloter(geste: (api: Pont) => Promise<Refus>) {
  const api = await pont();
  const rendu = await geste(api);
  if (!rendu.ok) throw new Error(rendu.erreur || 'Refusé par le logiciel Ovrane.');
  await api.etat().then((e) => poser(() => e), () => undefined);
}

export async function demarrer(demande: { mode: Mode; offre_cle: string; titre: string }) {
  const appel = await appeler<AppelOuvert>('/appels', { methode: 'POST', corps: demande });
  ouverts.set(appel.id, appel);
  try {
    await piloter((api) => api.demarrer_appel(appel.id, demande.mode));
  } catch (erreur) {
    ouverts.delete(appel.id);
    // Refusé par le logiciel : l'appel vide ne reste pas au serveur
    await appeler(`/appels/${appel.id}`, { methode: 'DELETE' }).catch(() => undefined);
    throw erreur;
  }
}

export const terminer = () => piloter((api) => api.terminer_appel());
export const reprendre = () => piloter((api) => api.reprendre_appel());

// Il refuse en cours d'appel : l'audio s'efface au PC, puis l'appel au serveur
export async function abandonner(numero: number) {
  await piloter((api) => api.abandonner_appel?.() ?? Promise.resolve({ ok: false, erreur: 'Mettez à jour le logiciel Ovrane.' }));
  ouverts.delete(numero);
  await appeler(`/appels/${numero}`, { methode: 'DELETE' });
}
