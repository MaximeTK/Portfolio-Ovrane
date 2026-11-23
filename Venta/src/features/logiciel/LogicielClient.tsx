'use client';

import { useEffect, useState } from 'react';
import { reprendrePreferences, useUIStore } from '@/lib/uiStore';
import { lireJson } from '@/lib/reseau';
import { SiteHeader } from '@/features/site/SiteHeader';
import { PageView } from '@/features/site/PageView';
import type { EnvoiAuth } from '@/features/chat/useChatController';
import { demarrerSansOrganique } from '@/features/fond/backgroundStore';
import { ModeLogiciel, SANS_SESSION } from './contexte';
import { alignerSession, deconnecterTout, suivreLogiciel, useLogiciel } from './pont';

// Jamais appelée : la page de connexion du site n'existe pas dans le logiciel
const sansAuth: EnvoiAuth = () => Promise.reject(new Error(SANS_SESSION));
const BOUTON = 'min-h-11 rounded-full border border-white/60 px-5 text-sm font-medium hover:border-white';

// La fenêtre du logiciel : l'en-tête et les pages d'Illusion, rien d'autre
export default function LogicielClient() {
  const [session, setSession] = useState<'attente' | 'prete' | 'echec'>('attente');
  const [erreur, setErreur] = useState('');
  const erreurIllusion = useUIStore((s) => s.erreurIllusion);
  // Sans le pont, se déconnecter ne mènerait nulle part
  const relie = useLogiciel((s) => !!s.etat);

  // À l'arrivée : préférences, en-tête éveillé, côté Illusion, sans fond organique
  useEffect(() => {
    demarrerSansOrganique();
    reprendrePreferences();
    useUIStore.setState({ appState: 'awake', cote: 'illusion' });
    suivreLogiciel();
  }, []);

  // La session du site s'aligne sur celle du logiciel avant toute page
  useEffect(() => {
    let actif = true;
    alignerSession().then(() => actif && setSession('prete')).catch((e) => {
      if (!actif) return;
      setErreur(e instanceof Error && e.message ? e.message : SANS_SESSION);
      setSession('echec');
    });
    return () => {
      actif = false;
    };
  }, []);

  // La session du site peut expirer avant celle du logiciel : recharger la rouvre
  useEffect(() => {
    if (session !== 'prete') return;
    const minuteur = setInterval(() => {
      void lireJson<{ compte?: unknown }>('/api/auth/compte')
        .then((lu) => {
          if (lu && !lu.compte) window.location.reload();
        })
        .catch(() => undefined);
    }, 600_000);
    return () => clearInterval(minuteur);
  }, [session]);

  // Alignement ou compte d'Illusion en échec : réessayer, ou changer de compte
  const panne = session === 'echec' ? erreur : session === 'prete' ? erreurIllusion : null;
  return (
    <ModeLogiciel.Provider value>
      <div className="relative min-h-screen overflow-hidden bg-transparent font-sans text-white">
        <SiteHeader />
        {session === 'prete' && <PageView sendAuth={sansAuth} utilisateur={null} />}
        {panne && (
          <div role="alert" className="fixed inset-0 z-30 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p>{panne}</p>
            <div className="flex gap-3">
              <button type="button" className={BOUTON} onClick={() => window.location.reload()}>
                Réessayer
              </button>
              {relie && (
                <button type="button" className={BOUTON} onClick={() => void deconnecterTout().catch(() => undefined)}>
                  Se déconnecter
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </ModeLogiciel.Provider>
  );
}
