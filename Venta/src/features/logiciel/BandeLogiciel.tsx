'use client';

import './bande.css';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Verre } from '@/features/fenetres/Verre';
import { allerHistoire, useHistoire, useRemise } from '@/features/illusion/dock/Dock';
import { useModeLogiciel } from './contexte';
import { pont, type Pont } from './pont';

// Ovrane.exe sans barre de titre se dit « Ovrane-Logiciel/2 » ou plus
const sansTitre = () => /Ovrane-Logiciel\/([2-9]|\d{2,})/.test(navigator.userAgent);
const immuable = () => () => {};
// Un geste de la fenêtre, demandé au logiciel ; muet, rien
const geste = <T,>(f: (api: Pont) => Promise<T>) => pont().then(f).catch(() => undefined);

// La bande est là : Ovrane.exe sans barre de titre, dans le logiciel
export function useBandeActive() {
  const logiciel = useModeLogiciel();
  return useSyncExternalStore(immuable, sansTitre, () => false) && logiciel;
}

// L'écran d'Illusion d'avant ou d'après : pages et onglets compris
export function FlechesHistoire({ className }: { className: string }) {
  const recul = useHistoire((h) => h.pos > 0), avance = useHistoire((h) => h.pos < h.liste.length - 1);
  return (
    <span className={className} role="group" aria-label="Historique">
      <button type="button" aria-label="Écran précédent" title="Précédent" disabled={!recul} onClick={() => allerHistoire(-1)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8H3M7 4 3 8l4 4" /></svg>
      </button>
      <button type="button" aria-label="Écran suivant" title="Suivant" disabled={!avance} onClick={() => allerHistoire(1)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
      </button>
    </span>
  );
}

// La barre du logiciel, sur toute la largeur : saisie, elle déplace la fenêtre
export function BandeLogiciel({ illusion }: { illusion: boolean }) {
  const active = useBandeActive();
  const [agrandie, setAgrandie] = useState(true);
  // L'icône de remise des fenêtres de la page montrée
  const vu = useRemise((s) => s.vu), remettre = useRemise((s) => s.remettre);

  // Agrandie ou fenêtrée : relu à l'arrivée et quand la fenêtre change de taille
  useEffect(() => {
    if (!active) return;
    let minuteur = 0;
    const lire = () => void geste((api) => api.agrandie()).then((v) => typeof v === 'boolean' && setAgrandie(v));
    const relire = () => {
      clearTimeout(minuteur);
      minuteur = window.setTimeout(lire, 150);
    };
    lire();
    window.addEventListener('resize', relire);
    return () => {
      clearTimeout(minuteur);
      window.removeEventListener('resize', relire);
    };
  }, [active]);
  if (!active) return null;

  const basculer = () => void geste((api) => api.agrandir()).then((v) => typeof v === 'boolean' && setAgrandie(v));
  // Deux clics sur la bande : agrandie ou fenêtrée, comme une barre de titre
  const saisir = (e: React.MouseEvent) => {
    if (e.button !== 0 || (e.target as Element).closest('button')) return;
    e.preventDefault();
    if (e.detail === 2) basculer();
    else void geste((api) => api.deplacer());
  };
  const nom = agrandie ? 'Mode fenêtré' : 'Agrandir';

  return (
    <Verre as="header" className="bande-logiciel pleine" onMouseDown={saisir}>
      {/* Illusion à l'écran : ses flèches, au bord de sa barre latérale */}
      {illusion && <FlechesHistoire className="bande-boutons bande-histoire" />}
      <span className="bande-boutons" role="group" aria-label="Fenêtre">
        {illusion && remettre && (
          <button type="button" className={`bande-remise${vu ? ' vu' : ''}`} tabIndex={vu ? 0 : -1} aria-label="Remettre les fenêtres à leur place" title="Remettre les fenêtres à leur place" onClick={remettre}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11v9h-11zM6.5 3.5v9M9.5 3.5v9" /></svg>
          </button>
        )}
        <button type="button" aria-label="Réduire" title="Réduire" onClick={() => void geste((api) => api.reduire())}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5h10" /></svg>
        </button>
        <button type="button" aria-label={nom} title={nom} onClick={basculer}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d={agrandie ? 'M3.5 5.5h7v7h-7zM5.5 5.5v-2h7v7h-2' : 'M3.5 3.5h9v9h-9z'} /></svg>
        </button>
        <button type="button" className="fermer" aria-label="Fermer" title="Fermer" onClick={() => void geste((api) => api.cacher())}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
        </button>
      </span>
    </Verre>
  );
}
