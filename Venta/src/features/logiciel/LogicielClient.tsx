'use client';

import { Suspense, useEffect, useState } from 'react';
import { reprendrePreferences, useUIStore } from '@/lib/uiStore';
import { lireJson } from '@/lib/reseau';
import { PageView } from '@/features/site/PageView';
import type { EnvoiAuth } from '@/features/chat/useChatController';
import { attendreProfil, useBackgroundStore } from '@/features/fond/backgroundStore';
import { lireApparence } from '@/features/illusion/apparence';
import { BandeLogiciel } from './BandeLogiciel';
import { ModeLogiciel, SANS_SESSION, useHub, type PhaseHub } from './contexte';
import { Hub } from './Hub';
import { alignerSession, deconnecterTout, suivreLogiciel, useLogiciel } from './pont';

// Jamais appelée : la page de connexion du site n'existe pas dans le logiciel
const sansAuth: EnvoiAuth = () => Promise.reject(new Error(SANS_SESSION));
const BOUTON = 'min-h-11 rounded-full border border-white/60 px-5 text-sm font-medium hover:border-white';
// Illusion à l'écran, devant le logo resté au centre : de la barre à son départ
const DEDANS: PhaseHub[] = ['barre', 'fenetres', 'colle', 'passe', 'brique', 'ecarte', 'ferme', 'depart'];

// La fenêtre du logiciel : les pages d'Illusion, rien d'autre
export default function LogicielClient() {
  const [session, setSession] = useState<'attente' | 'prete' | 'echec'>('attente');
  const [erreur, setErreur] = useState('');
  const erreurIllusion = useUIStore((s) => s.erreurIllusion);
  const compteIllusion = useUIStore((s) => s.compteIllusion);
  // Sans le pont, se déconnecter ne mènerait nulle part
  const relie = useLogiciel((s) => !!s.etat);
  // Le hub d'abord ; Illusion monté dessous, montré quand sa barre glisse
  const phase = useHub((s) => s.phase);
  const dedans = DEDANS.includes(phase);
  // Le noir ne s'ouvre que sur l'apparence du compte et le fond du profil peint
  const [apparence, setApparence] = useState(false);
  const [plafond, setPlafond] = useState(false);
  const fondPeint = useBackgroundStore((s) => s.arrivee === null);
  const charge = plafond || session === 'echec' || (apparence && fondPeint);

  // À l'arrivée : préférences, site éveillé, côté Illusion, profil attendu
  useEffect(() => {
    attendreProfil();
    reprendrePreferences();
    useUIStore.setState({ appState: 'awake', cote: 'illusion' });
    suivreLogiciel();
    // Sa copie sur le PC sert quand le serveur est injoignable (public/sw.js)
    const sw = navigator.serviceWorker;
    if (sw && !sw.controller) {
      // 1re visite : la page et ses fichiers, venus avant lui, se redemandent
      const garder = async () => {
        await fetch(location.pathname, { headers: { Accept: 'text/html' } });
        const fichiers = performance.getEntriesByType('resource')
          .filter((e) => !['fetch', 'xmlhttprequest'].includes((e as PerformanceResourceTiming).initiatorType))
          .map((e) => new URL(e.name))
          .filter((u) => u.origin === location.origin && !/^\/(api|__ovrane)\//i.test(u.pathname));
        await Promise.all(fichiers.map((u) => fetch(u).catch(() => {})));
      };
      sw.addEventListener('controllerchange', () => void garder().catch(() => {}), { once: true });
    }
    sw?.register('/sw.js').catch(() => {});
    // Une panne ne retient pas l'arrivée plus de 6 s ; le fond tardif se fondra
    const minuteur = window.setTimeout(() => {
      setPlafond(true);
      useBackgroundStore.setState({ arrivee: null });
    }, 6000);
    return () => clearTimeout(minuteur);
  }, []);

  // Session alignée : le profil du fond se lit sans attendre Illusion
  useEffect(() => {
    if (session === 'prete') void useBackgroundStore.getState().loadPreference();
  }, [session]);

  // Compte lu : son apparence, demandée aussi par le fond du site, est posée
  useEffect(() => {
    if (compteIllusion === undefined) return;
    let actif = true;
    void lireApparence.getState().charger().then(() => actif && setApparence(true));
    return () => {
      actif = false;
    };
  }, [compteIllusion]);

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
        {/* Au hub ou en panne, la bande sur toute la largeur ; Illusion a la sienne */}
        {(session !== 'prete' || !compteIllusion || !dedans) && <BandeLogiciel illusion={false} />}
        {session === 'prete' && (
          <div className={`hub-illusion${dedans ? ` dedans ph-${phase}` : ''}`} inert={phase !== 'brique' || undefined}>
            {/* Illusion se charge à part : son attente ne retient pas le hub */}
            <Suspense fallback={null}>
              <PageView sendAuth={sansAuth} utilisateur={null} />
            </Suspense>
          </div>
        )}
        <Hub pret={session === 'prete' && !!compteIllusion} panne={!!panne} charge={charge} />
        {panne && (
          <div role="alert" className="hub-panne flex flex-col items-center gap-4 text-center">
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
