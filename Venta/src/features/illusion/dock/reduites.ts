import type { ReactElement, ReactNode } from 'react';
import { create } from 'zustand';
import { partiesIllusion, useUIStore } from '@/lib/uiStore';
import { aOublier } from '../stockage';

// Fenêtre réduite (grisée dans la barre), ou invitée sur la page `hote`
export type Reduite = { cle: string; page: string; fen: string; titre: string; hote: string | null; reduite: boolean;
  sorte?: string; principal?: boolean };
// Sous-onglet d'une page : une vue ouverte, et la fenêtre qui la montre
export type SousOnglet = { k: string; cle: string; objet?: string; titre: ReactNode; label?: string;
  pastille?: { initiales: string; classe?: string } | ReactElement; fen?: string };
// Vue à montrer ou fermer par le dock de sa page ; sans clé, la principale
export type Demande = { page: string; cle: string | null; objet?: string; fermer?: boolean };
type Souvenir = { dock: string; liste: SousOnglet[]; signature: string };
type EtatReduites = {
  liste: Reduite[];
  // Pages dont la fenêtre principale est fermée, jusqu'au retour sur elles
  fermees: string[];
  // Les sous-onglets de chaque page, gardés une fois la page quittée
  souvenirs: Record<string, Souvenir>;
  demande: Demande | null;
  reduire: (r: Omit<Reduite, 'hote' | 'reduite'>) => void;
  // Montrée sur la page `ici`, loin de la sienne : invitée
  heberger: (r: Omit<Reduite, 'hote' | 'reduite'>, ici: string) => void;
  // Rouverte chez elle, elle quitte la liste ; ailleurs, elle y est invitée
  restaurer: (cle: string, ici: string) => void;
  oublier: (cle: string) => void;
  fermerPrincipale: (page: string) => void;
  // Page rappelée : sa principale revient, fermée ou réduite
  rouvrirPage: (page: string) => void;
  poserSouvenir: (page: string, dock: string, liste: SousOnglet[]) => void;
  retirerSouvenir: (page: string, k: string) => void;
  demander: (d: Demande | null) => void;
};

// Ce qui se voit d'une liste de sous-onglets : rangée seulement si cela change
const signer = (l: SousOnglet[]) => l.map((s) => [s.k, s.fen, typeof s.titre === 'string' ? s.titre : '', s.label,
  s.pastille && 'initiales' in s.pastille ? `${s.pastille.initiales} ${s.pastille.classe}` : !!s.pastille].join('|')).join('\n');

export const useReduites = create<EtatReduites>((set) => ({
  liste: [],
  fermees: [],
  souvenirs: {},
  demande: null,
  reduire: (r) => set((s) => ({ liste: s.liste.some((x) => x.cle === r.cle)
    ? s.liste.map((x) => (x.cle === r.cle ? { ...x, ...r, hote: null, reduite: true } : x))
    : [...s.liste, { ...r, hote: null, reduite: true }] })),
  heberger: (r, ici) => set((s) => (s.liste.some((x) => x.cle === r.cle && x.hote === ici && !x.reduite) ? s : { liste: s.liste.some((x) => x.cle === r.cle)
    ? s.liste.map((x) => (x.cle === r.cle ? { ...x, hote: ici, reduite: false } : x))
    : [...s.liste, { ...r, hote: ici, reduite: false }] })),
  restaurer:(cle, ici) => set((s) => ({ liste: s.liste.flatMap((x) => (x.cle !== cle ? [x] : x.page === ici ? [] : [{ ...x, reduite: false, hote: ici }])) })),
  oublier: (cle) => set((s) => (s.liste.some((x) => x.cle === cle) ? { liste: s.liste.filter((x) => x.cle !== cle) } : s)),
  fermerPrincipale: (page) => set((s) => ({ fermees: s.fermees.includes(page) ? s.fermees : [...s.fermees, page],
    liste: s.liste.filter((x) => x.page !== page || !x.principal) })),
  rouvrirPage: (page) => set((s) => (s.fermees.includes(page) || s.liste.some((x) => x.page === page && x.principal && !x.hote)
    ? { fermees: s.fermees.filter((p) => p !== page), liste: s.liste.filter((x) => x.page !== page || !x.principal || !!x.hote) } : s)),
  poserSouvenir: (page, dock, liste) => set((s) => {
    const avant = s.souvenirs[page], signature = signer(liste);
    if ((!avant && !liste.length) || (avant?.dock === dock && avant.signature === signature)) return s;
    const souvenirs = { ...s.souvenirs };
    if (liste.length) souvenirs[page] = { dock, liste, signature };
    else delete souvenirs[page];
    return { souvenirs };
  }),
  retirerSouvenir: (page, k) => set((s) => {
    const avant = s.souvenirs[page];
    if (!avant) return s;
    const liste = avant.liste.filter((x) => x.k !== k), souvenirs = { ...s.souvenirs };
    if (liste.length) souvenirs[page] = { ...avant, liste, signature: signer(liste) };
    else delete souvenirs[page];
    return { souvenirs };
  }),
  demander: (demande) => set({ demande }),
}));
aOublier(() => useReduites.setState({ liste: [], fermees: [], souvenirs: {}, demande: null }));

// Page changée : invitées rendues, principale rouverte, vieille demande oubliée
useUIStore.subscribe((s, avant) => {
  if (s.page === avant.page) return;
  const quittee = partiesIllusion(avant.page)?.slug, arrivee = partiesIllusion(s.page)?.slug;
  useReduites.setState((r) => {
    const invitees = !!quittee && r.liste.some((e) => e.hote === quittee);
    const rouverte = !!arrivee && r.fermees.includes(arrivee);
    const perimee = !!r.demande && r.demande.page !== arrivee;
    if (!invitees && !rouverte && !perimee) return r;
    return {
      liste: invitees ? r.liste.flatMap((e) => (e.hote !== quittee ? [e] : e.page === arrivee ? [] : [{ ...e, hote: null, reduite: true }])) : r.liste,
      fermees: rouverte ? r.fermees.filter((p) => p !== arrivee) : r.fermees,
      demande: perimee ? null : r.demande,
    };
  });
});
