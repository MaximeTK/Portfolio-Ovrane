'use client';

import { useSyncExternalStore } from 'react';
import { useHub, type PhaseHub } from '@/features/logiciel/contexte';
import { lireApparence, type Disposition } from '../apparence';

// Le mode écart n'existe que sur un PC : grand écran et souris
export const PC = '(min-width: 1100px) and (pointer: fine)';
// Entrée par le hub et retour : les fenêtres passent par l'écart
const PAR_ECART: PhaseHub[] = ['ouvre', 'barre', 'fenetres', 'ecarte', 'ferme', 'depart'];
const suivre = (f: () => void) => {
  const m = window.matchMedia(PC);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
export const usePC = () => useSyncExternalStore(suivre, () => window.matchMedia(PC).matches, () => true);

// Disposition en vigueur : l'écart demandé, sur un PC seulement
export function useModeFenetres(): Disposition {
  const demandee = lireApparence((s) => s.disposition);
  const impose = useHub((s) => PAR_ECART.includes(s.phase));
  return usePC() && (demandee === 'ecart' || impose) ? 'ecart' : 'fixe';
}
