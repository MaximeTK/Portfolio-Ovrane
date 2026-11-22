'use client';

import '../styles/illusion.css';
import '../styles/themes.css';
import { useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useUIStore, partiesIllusion } from '@/lib/uiStore';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import { classesTheme, useApparence } from '../apparence';
import type { Compte } from '../api';
import { DUREES, ecrire } from '../partage/glyphes';
import { LienIllusion } from '../partage/LienIllusion';
import { Menu, useMenu } from '../elements/Menu';
import { ADMINISTRATION, NOM_LAPIS, SLUG_LAPIS } from '../pages/liste';

const TRAIT = { className: 'icone', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
// Icônes des pages d'administration, reprises des canaux des planches
const ICONES_ADMIN: Record<string, React.ReactNode> = {
  veille: <svg {...TRAIT}><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>,
  workflows: <svg {...TRAIT}><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="8" r="2" /><path d="M6 7v10M18 10c0 4-6 3-10 7" /></svg>,
  constructeur: <svg {...TRAIT}><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></svg>,
  relations: <svg {...TRAIT}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="17.5" cy="9" r="2.5" /><path d="M17.5 14c2.4 0 4 1.7 4 4.5" /></svg>,
  metriques: <svg {...TRAIT}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
  'parametres-serveur': <svg {...TRAIT}><rect x="3" y="4" width="18" height="7" /><rect x="3" y="13" width="18" height="7" /><path d="M7 7.5h.01M7 16.5h.01" /></svg>,
};

// L'œil du logiciel Ovrane, chargé dans sa seule fenêtre
const OeilLogiciel = dynamic(() => import('@/features/logiciel/OeilLogiciel').then((m) => m.OeilLogiciel));

type ProprietesEntete = { compte: Compte; visible: boolean };

// Canaux d'Illusion dans l'en-tête du site, à la place de ceux d'Ovrane
export function Entete({ compte, visible }: ProprietesEntete) {
  const page = useUIStore((s) => partiesIllusion(s.page)?.slug ?? null);
  const matiere = useApparence((s) => s.matiere);
  const theme = useApparence((s) => s.theme);
  const logiciel = useModeLogiciel();
  // Les fenêtres ne bougent pas au passage ; seuls les noms des canaux s'écrivent
  const barre = useRef<HTMLDivElement>(null);
  const vuAvant = useRef(visible);
  useEffect(() => {
    if (vuAvant.current === visible) return;
    vuAvant.current = visible;
    // Ceux d'Ovrane sont la navigation voisine, dans la même case de l'en-tête
    const canaux = visible ? barre.current?.querySelectorAll('.onglet') : barre.current?.parentElement?.querySelectorAll(':scope > nav button');
    const ecrits = Array.from(canaux ?? []).map((c) => ecrire(c, { duree: DUREES.canaux, texte: true }));
    return () => ecrits.forEach((c) => c.annuler());
  }, [visible]);
  const onglet = (slug: string, titre: string) => (
    <LienIllusion
      vers={slug}
      className={`onglet${page === slug ? ' actif' : ''}`}
      aria-current={page === slug ? 'page' : undefined}
    >
      {titre}
    </LienIllusion>
  );

  return (
    <div ref={barre} inert={!visible} className={`ov ov-barre mat-${matiere} ${classesTheme(theme)}${visible ? ' visible' : ''}`}>
      <nav className={`barre-canaux${compte.admin ? ' admin' : ''}`} aria-label="Canaux d'Illusion">
        <div className="cote gauche">
          {onglet('entreprises', 'Entreprises')}
          {onglet('offres', 'Offres')}
          {onglet(SLUG_LAPIS, NOM_LAPIS)}
          {onglet('documents', 'Documents')}
          {onglet('appels', 'Appels')}
        </div>
        {/* Place de l'emblème, posé au-dessus ; dans le logiciel, son propre œil */}
        <div className="centre">{logiciel && <OeilLogiciel />}</div>
        <div className="cote droite">
          {onglet('profil', 'Profil')}
          {onglet('jobboards', 'Jobboards')}
          {onglet('recherche', 'Recherches')}
          {onglet('mails', 'Mails')}
          {onglet('statistiques', 'Statistiques')}
          {compte.admin && <MenuAdministration page={page} />}
        </div>
      </nav>
    </div>
  );
}

// Menu des pages d'administration, au bout de droite pour un compte admin
function MenuAdministration({ page }: { page: string | null }) {
  const { ouvert, setOuvert, fermer, hote } = useMenu();
  const actif = ADMINISTRATION.some((p) => p.slug === page);

  return (
    <div ref={hote} className="menu-hote">
      <button type="button" className={`onglet${actif ? ' actif' : ''}`} aria-haspopup="menu" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        Administration
        <svg className="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {ouvert && (
        <Menu role="menu" aria-label="Administration">
          {ADMINISTRATION.map((p) => (
            <LienIllusion
              key={p.slug}
              role="menuitem"
              vers={p.slug}
              className={`menu-option${page === p.slug ? ' actif' : ''}`}
              aria-current={page === p.slug ? 'page' : undefined}
              onClick={fermer}
            >
              {ICONES_ADMIN[p.slug]}
              {p.titre}
            </LienIllusion>
          ))}
        </Menu>
      )}
    </div>
  );
}
