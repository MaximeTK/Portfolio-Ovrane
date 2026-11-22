import { createContext, useContext } from 'react';

// Vrai dans la fenêtre du logiciel Ovrane : Illusion seul, sans le portfolio
export const ModeLogiciel = createContext(false);
export const useModeLogiciel = () => useContext(ModeLogiciel);

export const SANS_SESSION = "Le site n'a pas pu ouvrir votre session.";
