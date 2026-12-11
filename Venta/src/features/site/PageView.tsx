'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { partiesIllusion, useUIStore, vueIllusion } from '@/lib/uiStore';
import { INDISPONIBLE } from '@/lib/messages';
import { lireJson } from '@/lib/reseau';
import { ErreurIllusion, lireCompte, lireCompteDuLogiciel } from '@/features/illusion/api';
import { ADMINISTRATION, ALIAS_PAGES, MON_ESPACE, PAGE_DEPART, SECTION_PROMPT, chargerAdministration, estAdmin, estPrompt, titreDe } from '@/features/illusion/pages/liste';
import { PROJETS, trouverProjet } from './projets';
import { ProjectPage, Sommaire } from './ProjectPage';
import { ConditionsPage, ConfidentialitePage, LegalPage } from './LegalPage';
import { ConnexionPage } from './ConnexionPage';
import type { EnvoiAuth } from '@/features/chat/useChatController';
import { SANS_SESSION, useModeLogiciel } from '@/features/logiciel/contexte';

// Illusion ne se charge que pour un compte qui y a accès
const chargerIllusion = () => import('@/features/illusion/ossature/VueIllusion');
const VueIllusion = dynamic(chargerIllusion);
const ReglagesVisiteur = dynamic(() => import('@/features/illusion/pages/reglages/visiteur'));

// Vues qui ne sont pas des études de cas, et leur titre d'onglet
const VUES: Record<string, string> = {
  legal: 'Informations légales', conditions: 'Conditions d’utilisation', confidentialite: 'Politique de confidentialité', reglages: 'Réglages', connexion: 'Compte',
};

interface PageViewProps {
  sendAuth: EnvoiAuth;
  utilisateur: string | null;
}

export function PageView({ sendAuth, utilisateur }: PageViewProps) {
  const logiciel = useModeLogiciel();
  const page = useUIStore((s) => s.page);
  const setPage = useUIStore((s) => s.setPage);
  const compteIllusion = useUIStore((s) => s.compteIllusion);
  const erreurIllusion = useUIStore((s) => s.erreurIllusion);
  const conteneurRef = useRef<HTMLDivElement>(null);
  // Jeton du lien de mot de passe oublié, lu dans le fragment de /connexion
  const [reinit, setReinit] = useState(() =>
    typeof window !== 'undefined' && window.location.pathname === '/connexion' ? new URLSearchParams(window.location.hash.slice(1)).get('reinit') : null,
  );
  // Adresse d'Illusion à l'arrivée : sa page s'ouvre une fois le compte connu
  const [entree] = useState(() => {
    const morceaux = typeof window !== 'undefined' ? /^\/illusion(?:\/([^/]*))?\/?$/.exec(window.location.pathname) : null;
    if (morceaux) return { slug: morceaux[1] ?? '', recherche: window.location.search.slice(1) };
    // Le logiciel n'a que des pages d'Illusion : toute autre adresse y mène
    return logiciel ? { slug: '', recherche: '' } : null;
  });
  const entreeFaite = useRef(false);
  // Adresse prouvée ou changée depuis la vue Compte : l'accès se relit
  const [acces, setAcces] = useState(0);
  // Garde la dernière page affichée pendant le fondu de fermeture
  const [affichee, setAffichee] = useState(page);
  if (page && page !== affichee) setAffichee(page);

  useEffect(() => {
    if (!page || !conteneurRef.current) return;
    conteneurRef.current.scrollTo({ top: 0 });
    conteneurRef.current.focus({ preventScroll: true });
  }, [page]);

  // Une vue ouverte ajoute une entrée d'historique et nomme l'onglet
  useEffect(() => {
    const illusion = partiesIllusion(page);
    if (page && window.history.state?.page !== page) window.history.pushState({ page }, '', illusion ? `/${page}` : '/');
    // Retour à l'accueil depuis Illusion : l'adresse redevient celle du site
    else if (!page && window.history.state?.page && window.location.pathname !== '/') window.history.pushState({ page: null }, '', '/');
    // Prompt est une section d'Ovrane : son nom seul, sans celui d'Illusion
    const nom = illusion ? (estPrompt(illusion.slug) ? titreDe(illusion.slug) : `${titreDe(illusion.slug)} · Illusion`) : page ? VUES[page] ?? trouverProjet(page)?.nom : undefined;
    const titre = nom ? `${nom} — Ovrane` : 'Ovrane';
    document.title = titre;
    // Next réécrit son titre au changement d'URL : celui de la vue est remis
    const veille = new MutationObserver(() => {
      if (document.title !== titre) document.title = titre;
    });
    veille.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => veille.disconnect();
  }, [page]);

  // Le retour arrière du navigateur rouvre la vue précédente, ou l'accueil
  useEffect(() => {
    const retour = (e: PopStateEvent) => setPage(e.state?.page ?? null);
    window.addEventListener('popstate', retour);
    return () => window.removeEventListener('popstate', retour);
  }, [setPage]);

  // /connexion et les documents légaux ouvrent leur vue sur l'URL de base
  useEffect(() => {
    const vue = window.location.pathname.slice(1);
    if (logiciel || !['connexion', 'conditions', 'confidentialite'].includes(vue)) return;
    setPage(vue);
    // Après les effets du routeur de Next, qui remettrait sinon l'URL d'arrivée
    const minuteur = setTimeout(() => window.history.replaceState(null, '', '/'));
    return () => clearTimeout(minuteur);
  }, [logiciel, setPage]);

  // Compte d'Illusion relu à chaque connexion ; code préparé dès l'accès ouvert
  useEffect(() => {
    let actif = true;
    (logiciel ? lireCompteDuLogiciel() : lireJson<{ compte?: unknown }>('/api/auth/compte').then((data) => (data?.compte ? lireCompte() : null)))
      .then((compte) => {
        if (!actif) return;
        // Le logiciel n'a pas de vue Compte : un compte absent y est une erreur
        useUIStore.setState({ compteIllusion: compte, erreurIllusion: compte || !logiciel ? null : SANS_SESSION });
        if (compte) void chargerIllusion();
        if (compte?.admin) void chargerAdministration();
      })
      .catch((e) => actif && useUIStore.setState({ compteIllusion: null, erreurIllusion: e instanceof ErreurIllusion && e.message ? e.message : INDISPONIBLE }));
    return () => {
      actif = false;
    };
  }, [utilisateur, logiciel, acces]);

  // Adresse d'Illusion : sa page, ou l'accueil des canaux ; sans accès, Compte
  useEffect(() => {
    if (!entree || entreeFaite.current || compteIllusion === undefined) return;
    entreeFaite.current = true;
    if (!compteIllusion && !erreurIllusion) {
      window.history.replaceState(null, '', '/');
      setPage('connexion');
      return;
    }
    const demande = ALIAS_PAGES[entree.slug] ?? entree.slug;
    // Le tableau de bord est la page de départ, dans le logiciel comme sur le site
    const connue = [...MON_ESPACE, ...ADMINISTRATION, ...SECTION_PROMPT].some((p) => p.slug === demande);
    // Prompt lit les dossiers de ce PC par le logiciel : hors de lui, il ne s'ouvre pas
    const slug = connue && (compteIllusion?.admin || !estAdmin(demande)) && (logiciel || !estPrompt(demande)) ? demande : PAGE_DEPART;
    const vue = vueIllusion(slug, entree.recherche);
    window.history.replaceState({ page: vue }, '', `/${vue}`);
    setPage(vue);
  }, [entree, compteIllusion, erreurIllusion, logiciel, setPage]);

  // Sans accès à Illusion, ses pages laissent place à la vue Compte
  useEffect(() => {
    if (partiesIllusion(page) && compteIllusion === null && !erreurIllusion) setPage('connexion');
  }, [page, compteIllusion, erreurIllusion, setPage]);

  // Réglages avec un compte : ses fenêtres d'Illusion
  useEffect(() => {
    if (page === 'reglages' && compteIllusion) setPage('illusion/reglages');
  }, [page, compteIllusion, setPage]);

  // Le logiciel n'a pas la vue Compte : sa déconnexion est dans ses Réglages
  useEffect(() => {
    if (logiciel && page === 'connexion') setPage(vueIllusion('reglages', 'groupe=logiciel'));
  }, [logiciel, page, setPage]);

  const illusion = partiesIllusion(affichee);
  const projet = affichee && !VUES[affichee] && !illusion ? trouverProjet(affichee) : undefined;
  const rang = projet ? PROJETS.indexOf(projet) : -1;

  // Header sans fond : le texte qui remonte est coupé avant les onglets
  return (
    <>
    <div
      ref={conteneurRef}
      tabIndex={-1}
      inert={!page}
      aria-hidden={!page}
      className={`fixed inset-x-0 bottom-0 z-20 overflow-y-auto overscroll-contain outline-none ${
        // Coupé sous l'en-tête plutôt que fondu : un masque couperait le flou du verre
        illusion || affichee === 'reglages' ? 'top-0' : 'top-14 [scrollbar-gutter:stable_both-edges] [touch-action:pan-y]'
      } ${
        // Ni fondu ni translation : sous une opacité, le verre ne voit plus le fond
        page ? '' : 'pointer-events-none invisible'
      }`}
    >
      {illusion ? (
        compteIllusion ? (
          <VueIllusion compte={compteIllusion} page={illusion.slug} recherche={illusion.recherche} />
        ) : (
          // Le logiciel montre lui-même l'erreur, avec ses gestes de sortie
          erreurIllusion && !logiciel && <p role="alert" className="grid min-h-screen place-items-center p-6 text-center font-sans text-white">{erreurIllusion}</p>
        )
      ) : affichee === 'reglages' ? (
        <ReglagesVisiteur />
      ) : (
        <div key={affichee ?? ''} className="apparition -mt-14">
          {affichee === 'legal' && <LegalPage />}
          {affichee === 'conditions' && <ConditionsPage />}
          {affichee === 'confidentialite' && <ConfidentialitePage />}
          {affichee === 'connexion' && !logiciel && (
            <ConnexionPage sendAuth={sendAuth} utilisateur={utilisateur} reinit={reinit} finirReinit={() => setReinit(null)} relireAcces={() => setAcces((n) => n + 1)} />
          )}
          {projet && <ProjectPage projet={projet} rang={rang + 1} total={PROJETS.length} suivant={PROJETS[(rang + 1) % PROJETS.length]} />}
        </div>
      )}
    </div>
    {projet && <Sommaire key={projet.slug} projet={projet} visible={!!page} />}
    </>
  );
}
