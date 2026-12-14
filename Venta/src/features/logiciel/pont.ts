import { create } from 'zustand';
import { posterJson } from '@/lib/reseau';
import { effacerBrouillons } from '@/features/illusion/stockage';
import { adminGarde, garderAdmin, lireSessionDuSite, serveurMuet } from '@/features/illusion/api';
import { SANS_SESSION } from './contexte';

// Ce que le logiciel Ovrane dit de lui-même, comme sa fenêtre le lisait
export type EtatLogiciel = {
  etat: 'connexion' | 'pret' | 'marche' | 'attente' | 'erreur';
  envois: number;
  libelle: string;
  lignes: string[];
  besoin_connexion: boolean;
  maj: '' | 'en_cours' | 'finie';
  progression: number;
  relance_dans: number;
  version: string;
  recherche: string;
  suivante: string;
  email?: string;
  erreur?: string;
  reglages: { navigateur: string; navigateurs: [string, string][]; lancement: boolean; file_auto: boolean; alertes: boolean };
  profil: { repris: string; proposer: boolean; navigateur: string; mode: string };
  // L'appel enregistré puis transcrit sur ce PC ; `debut` en secondes epoch
  appel?: {
    numero: number; mode: 'pc' | 'telephone'; etape: 'enregistre' | 'modele' | 'transcrit' | 'range' | 'analyse' | 'fini' | 'erreur';
    debut: number; duree: number; progression: number; analyse: boolean; erreur: string;
  } | null;
};
export type Refus = { ok?: boolean; erreur?: string };
// Réponse de Prompt : un dossier choisi ou laissé, les wildcards liées
export type RenduPrompt = { ok: boolean; erreur?: string; annule?: boolean; nom?: string; groupes?: { id: string; membres: Record<string, string> }[] };

// Les seules fonctions du logiciel ouvertes à la page ; le coffre ne s'y lit pas
export type Pont = {
  etat(): Promise<EtatLogiciel>;
  ondes_finies(): Promise<void>;
  regler(cle: string, valeur: unknown): Promise<void>;
  choisir_profil(mode: string): Promise<Refus>;
  ignorer_profil(): Promise<void>;
  chercher_mise_a_jour(): Promise<EtatLogiciel>;
  ouvrir_coffre(): Promise<void>;
  deconnecter(): Promise<void>;
  passage(): Promise<{ passage?: string; erreur?: string }>;
  // Un appel à la fois : refusé si un autre tourne déjà
  demarrer_appel(numero: number, mode: string): Promise<{ ok: boolean; erreur?: string }>;
  terminer_appel(): Promise<{ ok: boolean; erreur?: string }>;
  // Arrêt sans transcription, l'audio effacé ; un logiciel ancien ne l'a pas
  abandonner_appel?(): Promise<{ ok: boolean; erreur?: string }>;
  // Relance un appel en erreur
  reprendre_appel(): Promise<{ ok: boolean; erreur?: string }>;
  // Coffre du PC en écriture seule, puis lien hors du logiciel ; absents ≤ 1.0.50
  ranger_mot_de_passe?(site: string, mot_de_passe: string): Promise<{ ok: boolean; site?: string; erreur?: string }>;
  retirer_mot_de_passe?(site: string): Promise<{ ok: boolean; erreur?: string }>;
  ouvrir_lien?(adresse: string): Promise<{ ok: boolean; erreur?: string }>;
  // Prompt : dossiers de ce PC et liens entre versions, gardés par le logiciel ; absents ≤ 1.0.55
  prompt_choisir?(sorte: string, version: string): Promise<RenduPrompt>;
  prompt_ecrire?(version: string, fichier: string, texte: string): Promise<RenduPrompt>;
  prompt_liens?(): Promise<RenduPrompt>;
  prompt_lier?(de: { version: string; chemin: string }, vers: { version: string; chemin: string }): Promise<RenduPrompt>;
  prompt_delier?(version: string, chemin: string): Promise<RenduPrompt>;
  // La fenêtre sans barre de titre, menée par la bande ; agrandir rend l'état atteint
  reduire(): Promise<void>;
  agrandir(): Promise<boolean>;
  agrandie(): Promise<boolean>;
  cacher(): Promise<void>;
  deplacer(): Promise<void>;
};

declare global {
  interface Window {
    pywebview?: { api: Pont };
  }
}

export const ABSENT = 'Le logiciel Ovrane ne répond pas.';

// L'état relu, partagé par l'œil de l'en-tête et le groupe Logiciel
export const useLogiciel = create<{ etat: EtatLogiciel | null; absent: boolean }>(() => ({ etat: null, absent: false }));

let attente: Promise<Pont> | null = null;
// Le pont n'arrive qu'après le chargement : attendu 10 s au plus
export function pont(): Promise<Pont> {
  attente ??= new Promise<Pont>((ok, echec) => {
    // L'objet api naît vide : il n'est prêt qu'avec ses fonctions
    if (typeof window.pywebview?.api?.etat === 'function') return ok(window.pywebview.api);
    window.addEventListener('pywebviewready', () => ok(window.pywebview!.api), { once: true });
    setTimeout(() => echec(new Error(ABSENT)), 10_000);
  }).catch((e) => {
    attente = null;
    throw e;
  });
  return attente;
}

let generation = 0;
let gestes = 0;
// Un changement fait ici l'emporte sur les relevés partis avant ou pendant lui
export async function poser(maj: (e: EtatLogiciel) => EtatLogiciel, geste?: Promise<unknown>) {
  generation += 1;
  useLogiciel.setState((s) => (s.etat ? { etat: maj(s.etat) } : s));
  if (!geste) return;
  gestes += 1;
  try {
    await geste;
  } finally {
    gestes -= 1;
    generation += 1;
  }
}

// Les deux sessions se ferment : celle du site, puis celle du logiciel
export async function deconnecterTout() {
  garderAdmin(null);
  await posterJson('/api/auth/logout').catch(() => undefined);
  effacerBrouillons();
  await (await pont()).deconnecter();
}

let suivi = false;
// L'état du logiciel, relu toutes les 700 ms comme le faisait sa fenêtre
export function suivreLogiciel() {
  if (suivi) return;
  suivi = true;
  const relire = async () => {
    const depart = generation;
    try {
      const etat = await (await pont()).etat();
      if (depart === generation && !gestes) useLogiciel.setState({ etat, absent: false });
    } catch {
      useLogiciel.setState({ absent: true });
    }
    setTimeout(relire, 700);
  };
  void relire();
}

let alignement: Promise<void> | null = null;
// La session du site suit celle du logiciel, par un laissez-passer au besoin
export function alignerSession(): Promise<void> {
  alignement ??= (async () => {
    const api = await pont();
    const vu = await api.etat();
    let lu;
    try {
      lu = await lireSessionDuSite();
    } catch (e) {
      // Serveur muet : l'admin gardé sur ce PC tient lieu de session
      const garde = serveurMuet(e) ? adminGarde() : null;
      if (garde && (!vu.email || vu.email.toLowerCase() === garde.email.toLowerCase())) return;
      throw e;
    }
    const email = lu?.compte?.email?.toLowerCase();
    if (email && (!vu.email || vu.email.toLowerCase() === email)) return;
    if (email) {
      garderAdmin(null);
      await posterJson('/api/auth/logout');
    }
    const { passage, erreur } = await api.passage();
    if (!passage) throw new Error(erreur || SANS_SESSION);
    if (!(await posterJson('/api/auth/passage', { passage })).ok) throw new Error(SANS_SESSION);
  })().catch((e) => {
    alignement = null;
    throw e;
  });
  return alignement;
}
