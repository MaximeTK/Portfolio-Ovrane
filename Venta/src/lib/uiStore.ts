import { create } from 'zustand';
import type { Compte } from '@/features/illusion/api';

type ViewMode = 'dashboard' | 'messaging';
type AppState = 'sleeping' | 'processing' | 'awake';
type Cote = 'ovrane' | 'illusion';

// Choix « voix coupée », teinte des boîtes et flou, gardés dans ce navigateur
export const CLE_SON = 'ovrane:son-coupe';
export const CLE_VERRE = 'ovrane:verre';
// Flou et opacité du verre des fenêtres d'Illusion, clés de la Bande 16
export const CLE_FLOU = 'ovrane:flou-verre';
export const CLE_PLEIN = 'ovrane:plein-verre';
export const VERRE_DEFAUT = 0.55;
export const VERRE_MAX = 0.9;
export const FLOU_DEFAUT = 40;
export const FLOU_MAX = 40;
export const PLEIN_DEFAUT = 0.7;
const MAX_FENETRES = 10;

/** Fenêtre flottante : Markdown d'une réponse, ou image de public/assets */
export interface Fenetre {
  id: string;
  kind: 'text' | 'image';
  content: string;
  x: number;
  y: number;
  zIndex: number;
}

interface UIState {
  viewMode: ViewMode;
  appState: AppState;
  // Vue ouverte ; une page d'Illusion s'écrit « illusion/<page>?<recherche> »
  page: string | null;
  // Canaux de l'en-tête : ceux d'Ovrane, ou d'Illusion si le compte y a accès
  cote: Cote;
  // Compte d'Illusion : undefined avant lecture, null sans accès, plus l'erreur
  compteIllusion: Compte | null | undefined;
  erreurIllusion: string | null;
  isAppLocked: boolean;
  lockedMessage?: string;
  windows: Fenetre[];
  maxZIndex: number;
  sonCoupe: boolean;
  verreOpacite: number;
  verreFlou: number;
  verrePlein: number;

  setViewMode: (mode: ViewMode) => void;
  basculerSon: () => void;
  reglerVerre: (opacite: number) => void;
  reglerFlou: (pixels: number) => void;
  reglerPlein: (part: number) => void;
  setAppState: (state: AppState) => void;
  setPage: (page: string | null) => void;
  setCote: (cote: Cote) => void;
  setAppLocked: (locked: boolean, message?: string) => void;
  addWindow: (kind: Fenetre['kind'], content: string, position?: { x: number; y: number }) => string;
  // Texte d'une réponse qui s'allonge pendant qu'Ovrane la dit
  setWindowContent: (id: string, content: string) => void;
  closeWindow: (id: string) => void;
  moveWindow: (id: string, x: number, y: number) => void;
  focusWindow: (id: string) => void;
  closeAllWindows: () => void;
}

// Stockage bloqué : le choix ne vaut que pour cette visite
export function retenirLocal(cle: string, valeur: string) {
  try {
    localStorage.setItem(cle, valeur);
  } catch {
    // Rien à faire de plus
  }
}

// Préférences du navigateur (voix, teinte, flou, opacité), relues à l'arrivée
export function reprendrePreferences() {
  try {
    const ui = useUIStore.getState();
    if (localStorage.getItem(CLE_SON) === '1') useUIStore.setState({ sonCoupe: true });
    const verre = localStorage.getItem(CLE_VERRE);
    if (verre !== null && Number(verre) >= 0 && Number(verre) <= VERRE_MAX) ui.reglerVerre(Number(verre));
    const flou = localStorage.getItem(CLE_FLOU);
    if (flou !== null && Number(flou) >= 0 && Number(flou) <= FLOU_MAX) ui.reglerFlou(Number(flou));
    const plein = localStorage.getItem(CLE_PLEIN);
    if (plein !== null && Number(plein) >= 0 && Number(plein) <= 1) ui.reglerPlein(Number(plein));
  } catch {
    // Stockage bloqué : réglages par défaut
  }
}

// Une page ou la messagerie ouverte : l'œil a quitté le centre de l'écran
export const horsAccueil = (s: Pick<UIState, 'page' | 'viewMode'>) => s.page !== null || s.viewMode === 'messaging';

// La page d'Illusion d'une vue « illusion/<page>?<recherche> », sinon null
export function partiesIllusion(vue: string | null | undefined) {
  if (!vue?.startsWith('illusion/')) return null;
  const marque = vue.indexOf('?');
  return marque < 0 ? { slug: vue.slice(9), recherche: '' } : { slug: vue.slice(9, marque), recherche: vue.slice(marque + 1) };
}

export const vueIllusion = (slug: string, recherche = '') => `illusion/${slug}${recherche ? `?${recherche}` : ''}`;

export const useUIStore = create<UIState>((set) => ({
  viewMode: 'dashboard',
  appState: 'sleeping',
  page: null,
  cote: 'ovrane',
  compteIllusion: undefined,
  erreurIllusion: null,
  isAppLocked: false,
  lockedMessage: undefined,
  windows: [],
  maxZIndex: 100,
  sonCoupe: false,
  verreOpacite: VERRE_DEFAUT,
  verreFlou: FLOU_DEFAUT,
  verrePlein: PLEIN_DEFAUT,

  // Le chat est d'Ovrane : l'ouvrir ou le fermer remet ses canaux
  setViewMode: (mode) => set({ viewMode: mode, cote: 'ovrane' }),
  // --verre-opacite teinte toutes les boîtes en verre (globals.css)
  reglerVerre: (opacite) => {
    document.documentElement.style.setProperty('--verre-opacite', String(opacite));
    retenirLocal(CLE_VERRE, String(opacite));
    set({ verreOpacite: opacite });
  },
  // --verre-flou : le flou du verre des fenêtres d'Illusion (illusion.css)
  reglerFlou: (pixels) => {
    document.documentElement.style.setProperty('--verre-flou', `${pixels}px`);
    retenirLocal(CLE_FLOU, String(pixels));
    set({ verreFlou: pixels });
  },
  // --verre-plein : part du verre opaque de l'ancien Illusion, de 0 à 1
  reglerPlein: (part) => {
    const racine = document.documentElement;
    racine.style.setProperty('--verre-plein', String(part));
    racine.classList.toggle('verre-opaque', part >= 1);
    retenirLocal(CLE_PLEIN, String(part));
    set({ verrePlein: part });
  },
  basculerSon: () =>
    set((s) => {
      retenirLocal(CLE_SON, s.sonCoupe ? '0' : '1');
      return { sonCoupe: !s.sonCoupe };
    }),
  setAppState: (state) => set({ appState: state }),
  // Ouvrir ou fermer une page ramène au tableau de bord ; l'en-tête suit la page
  setPage: (page) => set({ page, viewMode: 'dashboard', cote: partiesIllusion(page) ? 'illusion' : 'ovrane' }),
  setCote: (cote) => set({ cote }),
  setAppLocked: (locked, message) => set({ isAppLocked: locked, lockedMessage: message }),

  // Sans position : près du centre, décalé pour ne pas couvrir la précédente
  addWindow: (kind, content, position) => {
    const id = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    set((s) => {
      const decalage = Math.floor(Math.random() * 30);
      const fenetre: Fenetre = {
        id,
        kind,
        content,
        x: position?.x ?? window.innerWidth / 2 - 200 + decalage,
        y: position?.y ?? window.innerHeight / 2 - 150 + decalage,
        zIndex: s.maxZIndex + 1,
      };
      // Au-delà de 10, la plus ancienne se ferme
      return { maxZIndex: fenetre.zIndex, windows: [...s.windows, fenetre].slice(-MAX_FENETRES) };
    });
    return id;
  },
  setWindowContent: (id, content) => set((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, content } : w)) })),
  closeWindow: (id) => set((s) => ({ windows: s.windows.filter((w) => w.id !== id) })),
  moveWindow: (id, x, y) => set((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, x, y } : w)) })),
  focusWindow: (id) =>
    set((s) => ({
      maxZIndex: s.maxZIndex + 1,
      windows: s.windows.map((w) => (w.id === id ? { ...w, zIndex: s.maxZIndex + 1 } : w)),
    })),
  closeAllWindows: () => set({ windows: [] }),
}));
