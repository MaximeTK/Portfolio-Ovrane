import { createContext, useContext } from 'react';
import { create } from 'zustand';

// Vrai dans la fenêtre du logiciel Ovrane : Illusion seul, sans le portfolio
export const ModeLogiciel = createContext(false);
export const useModeLogiciel = () => useContext(ModeLogiciel);

// Hub, puis entrée dans Illusion (ouvre → brique) et retour (ecarte → efface)
export type PhaseHub = 'ok' | 'fond' | 'hub' | 'ouvre' | 'barre' | 'fenetres' | 'colle' | 'passe' | 'brique' | 'ecarte' | 'ferme'
  | 'depart' | 'retour' | 'efface';
export const useHub = create<{ phase: PhaseHub }>(() => ({ phase: 'ok' }));
// Le titre de la barre d'Illusion ramène au hub : les fenêtres partent au clic
// Déjà écartées, elles se referment sans repasser par l'écart
export const revenirAuHub = (colle: boolean) => {
  if (useHub.getState().phase === 'brique') useHub.setState({ phase: colle ? 'ecarte' : 'ferme' });
};

export const SANS_SESSION = "Le site n'a pas pu ouvrir votre session.";
