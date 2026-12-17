'use client';

import '../styles/illusion.css';
import '../styles/themes.css';
import '../styles/barre-laterale.css';
import '../styles/neons.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useBackgroundStore } from '@/features/fond/backgroundStore';
import { BandeLogiciel, useBandeActive } from '@/features/logiciel/BandeLogiciel';
import { useHub } from '@/features/logiciel/contexte';
import { classesTheme, useApparence } from '../apparence';
import { DUREE_FLOTTANTE, LENTEUR_FLOTTANTE } from '../dock/moteur';
import type { Compte } from '../api';
import { CompteurSaisie } from '../elements/Champ';
import { AttenteBoite } from '../partage/AttenteBoite';
import { DemandeCode } from '../partage/DemandeCode';
import { DUREES, ecrire, mouvementReduit, type Controle } from '../partage/glyphes';
import { poserCompte, useMemoireLue } from '../stockage';
import { BarreLaterale } from './BarreLaterale';

type ProprietesRacine = {
  // Absent pour un visiteur d'Ovrane
  compte?: Compte;
  // Page affichée : l'accueil a son allure
  page: string;
  // Palette imposée (banc d'essai), sinon celle choisie dans Ovrane
  palette?: string;
  children: React.ReactNode;
};

// Racine des écrans d'Illusion : bande du logiciel, barre latérale, thème, dock
export function RacineIllusion({ compte, page, palette, children }: ProprietesRacine) {
  const teinte = useApparence((s) => s.teinte);
  const matiere = useApparence((s) => s.matiere);
  const forme = useApparence((s) => s.forme);
  // Les thèmes sombres ont des néons qui luisent ; les clairs, aucun
  const lueur = teinte === 'sombre';
  // Dans le logiciel, sa bande sur toute la largeur, sous la barre latérale
  const bande = useBandeActive();
  // Au rendu, avant les pages : leurs brouillons se lisent sous ce compte
  if (compte) poserCompte(compte.email);
  // Dans le logiciel, les pages partent de leur mémoire du disque, une fois lue
  const lue = useMemoireLue();

  useEffect(() => {
    if (palette) useBackgroundStore.getState().setBackground(palette);
    else useBackgroundStore.getState().loadPreference();
  }, [palette]);

  // Entrée par le hub du logiciel : les fenêtres s'ouvrent, la barre arrivée
  const entree = useHub((s) => s.phase === 'fenetres');
  // Retour au hub : elles se referment sur leur ligne, puis la barre repart
  const fermee = useHub((s) => s.phase === 'ferme' || s.phase === 'depart');
  // Arrivée dans Illusion, une seule fois : chaque fenêtre naît d'une ligne
  const racine = useRef<HTMLDivElement>(null);
  const [ouverture, setOuverture] = useState<string | null>(page);
  if (ouverture !== null && ouverture !== page) setOuverture(null);
  const ouvre = lue && (ouverture === page || entree);
  // Écritures de l'arrivée : le contenu lu ensuite s'y écrit encore
  const ecrits = useRef<Controle[]>([]);
  useLayoutEffect(() => () => ecrits.current.forEach((c) => c.annuler()), []);
  useLayoutEffect(() => {
    if (!ouvre) return;
    if (mouvementReduit()) {
      setOuverture(null);
      return;
    }
    const fenetres = Array.from(racine.current?.querySelectorAll<HTMLElement>('.dock [data-fen]:not([hidden])') ?? []);
    const lenteur = (f: HTMLElement) => (f.dataset.flot === undefined ? 1 : LENTEUR_FLOTTANTE);
    ecrits.current = fenetres.map((f) => ecrire(f, { duree: (DUREES.ouvrir - DUREES.voile) * lenteur(f), delai: DUREES.voile * lenteur(f) }));
    const fin = window.setTimeout(() => setOuverture(null), (fenetres.some((f) => f.dataset.flot !== undefined) ? DUREE_FLOTTANTE : DUREES.ouvrir) + 100);
    return () => clearTimeout(fin);
  }, [ouvre]);

  return (
    <div ref={racine} className={`ov ${classesTheme(teinte, matiere, forme)}${compte?.admin ? ' admin' : ''}${ouvre ? ' ouverture' : ''}${fermee ? ' fermeture' : ''}${lueur ? '' : ' sans-lueur'}${compte ? '' : ' visiteur'}${bande ? ' avec-bande' : ''}`}>
      <BandeLogiciel illusion />
      {compte && <BarreLaterale compte={compte} />}
      <div key={page} className="scene">
        {lue && children}
      </div>
      {compte && <DemandeCode />}
      {compte && <AttenteBoite />}
      <CompteurSaisie />
    </div>
  );
}
