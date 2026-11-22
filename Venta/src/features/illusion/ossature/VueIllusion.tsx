'use client';

import { use } from 'react';
import dynamic from 'next/dynamic';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import type { Compte } from '../api';
import { PAGE_DEPART, chargerAdministration } from '../pages/liste';
import { REGISTRE } from '../pages/registre';
import { RacineIllusion } from './RacineIllusion';

// La proposition de profil du logiciel Ovrane, dans sa seule fenêtre
const PropositionProfil = dynamic(() => import('@/features/logiciel/OeilLogiciel').then((m) => m.PropositionProfil));

// Une page d'Illusion ouverte dans le site, chargée à la première ouverture
export default function VueIllusion({ compte, page, recherche }: { compte: Compte; page: string; recherche: string }) {
  // Attendu avant de monter : l'ouverture trouve les fenêtres de la page
  const admin = compte.admin ? use(chargerAdministration()).REGISTRE_ADMIN : null;
  const Composant = REGISTRE[page] ?? admin?.[page] ?? REGISTRE[PAGE_DEPART];
  const logiciel = useModeLogiciel();
  return (
    <RacineIllusion compte={compte} page={page}>
      <Composant compte={compte} recherche={recherche} />
      {logiciel && <PropositionProfil />}
    </RacineIllusion>
  );
}
