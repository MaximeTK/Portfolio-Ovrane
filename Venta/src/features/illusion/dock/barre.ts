import { create } from 'zustand';
import { retenirLocal } from '@/lib/uiStore';

// La barre latérale : sa vue, réduite ou non (gardé dans ce navigateur), son tiroir
export type VueBarre = 'pages' | 'onglets';
const CLE_REPLIEE = 'illusion:barre-repliee';
type EtatBarre = {
  vue: VueBarre;
  repliee: boolean;
  // Téléphone et tablette : la barre ouverte par-dessus la page
  tiroir: boolean;
  // Le tiroir repart à gauche avant de se fermer ; tiré au doigt, il n'a pas d'entrée
  fermeture: boolean;
  auDoigt: boolean;
  voir: (v: VueBarre) => void;
  replier: (r: boolean) => void;
  ouvrirTiroir: (o: boolean, auDoigt?: boolean) => void;
  fermerTiroir: () => void;
};
export const useBarre = create<EtatBarre>((set) => ({
  vue: 'pages',
  repliee: false,
  tiroir: false,
  fermeture: false,
  auDoigt: false,
  voir: (vue) => set({ vue }),
  replier: (repliee) => {
    retenirLocal(CLE_REPLIEE, String(repliee));
    set({ repliee });
  },
  ouvrirTiroir: (tiroir, auDoigt = false) => set({ tiroir, fermeture: false, auDoigt }),
  fermerTiroir: () => set({ fermeture: true }),
}));
// Réduite à la dernière visite : relue une fois, au chargement du module
try {
  if (typeof window !== 'undefined' && localStorage.getItem(CLE_REPLIEE) === 'true') useBarre.setState({ repliee: true });
} catch {
  // Stockage bloqué : la barre s'ouvre dépliée
}
