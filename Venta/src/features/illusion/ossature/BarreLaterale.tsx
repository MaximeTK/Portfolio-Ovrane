'use client';

import { isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { partiesIllusion, retenirLocal, useUIStore } from '@/lib/uiStore';
import { INDISPONIBLE } from '@/lib/messages';
import { posterJson } from '@/lib/reseau';
import { Verre } from '@/features/fenetres/Verre';
import { revenirAuHub, useHub, useModeLogiciel } from '@/features/logiciel/contexte';
import { FlechesHistoire, useBandeActive } from '@/features/logiciel/BandeLogiciel';
import { deconnecterTout } from '@/features/logiciel/pont';
import { lireApparence, useApparence } from '../apparence';
import type { Compte } from '../api';
import { useBarre } from '../dock/barre';
import { retirerGarde } from '../dock/Dock';
import { usePC } from '../dock/mode';
import { useReduites, type Reduite, type SousOnglet } from '../dock/reduites';
import { Action } from '../elements/Action';
import { ChampZone } from '../elements/Champ';
import { ICONES, ICONES_ADMIN, LOGO_PROMPT } from '../elements/icones';
import { Menu, useMenu } from '../elements/Menu';
import { effacerBrouillons } from '../stockage';
import { ADMINISTRATION, SECTION_PROMPT, SLUG_LAPIS, estPrompt, titreDe } from '../pages/liste';
import { ArbrePrompt } from '../pages/prompt/section';
import { initialesDe, useCompteOvrane } from '../pages/compte';
import { DUREES, ecrire, mouvementReduit } from '../partage/glyphes';
import { LienIllusion, ouvrirIllusion } from '../partage/LienIllusion';

// Le tableau de bord, puis les pages dans l'ordre des anciens canaux de l'en-tête
const PAGES: [string, ReactNode][] = [
  ['accueil', ICONES.tableau],
  ['entreprises', ICONES.immeuble],
  ['offres', ICONES.offre],
  [SLUG_LAPIS, ICONES.radar],
  ['documents', ICONES.dossier],
  ['appels', ICONES.telephone],
  ['profil', ICONES.compte],
  ['jobboards', ICONES.fiche],
  ['recherche', ICONES.recherche],
  ['mails', ICONES.enveloppe],
  ['statistiques', ICONES.barres],
];

// Icône de chaque page, en tête de ses onglets ouverts
const ICONE_PAGE: Record<string, ReactNode> = { activite: ICONES.veilles, reglages: ICONES.curseurs, compte: ICONES.compte, ...Object.fromEntries(PAGES), ...ICONES_ADMIN };
// Icône d'une fenêtre selon l'onglet qu'elle montre ; une fiche garde l'icône de base
const ICONE_SORTE: [RegExp, ReactNode][] = [[/^filtre/, ICONES.filtres], [/^admin/, ICONES.bouclier], [/^reglage/, ICONES.reglages],
  [/^ecrire/, ICONES.crayon], [/^(nouve|creer|ajout)/, ICONES.plus]];
const iconeDe = (sorte = '') => ICONE_SORTE.find(([m]) => m.test(sorte))?.[1] ?? ICONES.onglets;
// Le nom d'un onglet sans celui de sa catégorie : « Entreprise · ALTEN » devient « ALTEN »
const sansCategorie = (titre: string, page: string) => {
  const prefixe = `${titreDe(page).replace(/s$/, '')} · `;
  return titre.startsWith(prefixe) ? titre.slice(prefixe.length) : titre;
};

// Le logo d'Illusion, celui de l'emblème du site : gauche, droite, milieu
export const LOGO = (
  <svg viewBox="0 0 325.934 274.525" fill="none" stroke="currentColor" aria-hidden="true" data-protege="logo">
    <path d="M9.4632 262.426L112.954 181.479V19.5844" strokeWidth="30.72" pathLength={1} />
    <path d="M316.471 262.426L212.98 181.479V19.5844" strokeWidth="30.72" pathLength={1} />
    <path d="M163.063 262.272V161.894V0" strokeWidth="30.72" pathLength={1} />
  </svg>
);
// Celui de Prompt, section d'Ovrane à part d'Illusion
const LOGO_SECTION_PROMPT = (
  <svg viewBox={LOGO_PROMPT.vb} fill="none" stroke="currentColor" aria-hidden="true" data-protege="logo">
    {LOGO_PROMPT.d.map((d) => <path key={d} d={d} strokeWidth={LOGO_PROMPT.trait} pathLength={1} />)}
  </svg>
);

// Tablette et téléphone : le rail, ou la barre en tiroir par-dessus la page
const ETROIT = '(max-width: 1099px)';
const suivreEtroit = (f: () => void) => {
  const m = window.matchMedia(ETROIT);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
// Un doigt parti à moins de 32 px du bord gauche tire le tiroir
const BORD = 32;
// Section d'administration repliée, gardée dans ce navigateur
const CLE_ADMIN = 'illusion:admin-replie';
// Le journal des versions du logiciel
const JOURNAL = 'https://github.com/MaximeTK/Ovrane-Bridge/releases';
// Ce que le menu du compte envoie aux admins
type Sorte = 'aide' | 'commentaire';
type Sous = 'langue' | 'plus' | 'legal';

// Hors d'Illusion : par le logiciel dans le navigateur, sinon un nouvel onglet
function ouvrirDehors(adresse: string) {
  const url = new URL(adresse, window.location.origin);
  const api = window.pywebview?.api;
  if (api?.ouvrir_lien && url.origin === window.location.origin) void api.ouvrir_lien(url.href).catch(() => undefined);
  else window.open(url.href, '_blank', 'noopener');
}

// Barre latérale d'Illusion : pages ou onglets, puis le compte et son menu
export function BarreLaterale({ compte }: { compte: Compte }) {
  const ici = useUIStore((s) => partiesIllusion(s.page)?.slug);
  const logiciel = useModeLogiciel();
  // Sans la bande du logiciel, les flèches de l'historique passent ici
  const bande = useBandeActive();
  const { vue, repliee, tiroir, fermeture, auDoigt, voir, replier, ouvrirTiroir, fermerTiroir } = useBarre();
  const reduites = useReduites((s) => s.liste);
  const fermees = useReduites((s) => s.fermees);
  const souvenirs = useReduites((s) => s.souvenirs);
  const { reduire, restaurer, oublier, rouvrirPage, fermerPrincipale, retirerSouvenir, demander } = useReduites.getState();
  const pc = usePC();
  const disposition = lireApparence((s) => s.disposition);
  const etroit = useSyncExternalStore(suivreEtroit, () => window.matchMedia(ETROIT).matches, () => false);
  // Tiré au doigt depuis le bord : le tiroir le suit, puis s'ouvre ou repart
  const [tire, setTire] = useState<'' | 'suit' | 'lache'>('');
  const place = useRef<HTMLDivElement>(null);
  const ouvert = etroit && tiroir;
  const rail = etroit ? !tiroir && !tire : repliee;
  // Le tiroir repart à gauche avant de se fermer, sauf mouvement réduit
  const fermer = () => (ouvert && !mouvementReduit() ? fermerTiroir() : ouvrirTiroir(false));
  // La maison mène à l'accueil d'Ovrane : le hub du logiciel, sinon celui du site
  const accueil = () => {
    fermer();
    if (logiciel) revenirAuHub(pc && disposition !== 'ecart');
    else useUIStore.getState().setPage(null);
  };
  // Pseudo et photo du compte Ovrane, relus quand la page Compte les change
  const lu = useCompteOvrane((s) => s.compte);
  useEffect(() => {
    void useCompteOvrane.getState().relire();
  }, []);
  const nom = lu?.pseudo || compte.pseudo || compte.email;
  // eslint-disable-next-line @next/next/no-img-element
  const avatar = lu?.photo ? <img className="bl-avatar" src={lu.photo} alt="" /> : <span className="bl-avatar" aria-hidden="true">{initialesDe(nom)}</span>;
  // Aide ou commentaire demandé depuis le menu du compte
  const [retour, setRetour] = useState<Sorte | null>(null);
  const [adminReplie, setAdminReplie] = useState(() => {
    try {
      return localStorage.getItem(CLE_ADMIN) === 'true';
    } catch {
      return false;
    }
  });
  // Prompt est une section à part : sa marque, sa page et ses seuls onglets
  const prompt = estPrompt(ici);
  const section = prompt ? 'Prompt' : 'Illusion';
  const marque = <>{prompt ? LOGO_SECTION_PROMPT : LOGO}<span className="bl-titre">{section}</span></>;
  // Le logo et le nom mènent à la page de départ ; de là, dans le logiciel, au hub
  const versHub = logiciel && ici === (prompt ? 'prompt' : 'accueil');
  // Entrée par le hub : le logo et le nom s'écrivent, celui du centre parti
  const arrivee = useHub((s) => s.phase === 'brique');
  // Barre montée déjà arrivée, à un changement de page : rien ne se rejoue
  const joue = useRef(arrivee);
  useLayoutEffect(() => {
    const marque = place.current?.querySelector<HTMLElement>('.bl-marque');
    if (!arrivee) joue.current = false;
    if (!arrivee || joue.current || !marque) return;
    joue.current = true;
    const glitch = ecrire(marque, { duree: DUREES.ouvrir });
    // Les traits du logo se tracent, comme au hub
    const traits = mouvementReduit() ? [] : [...marque.querySelectorAll('svg path')].map((p) => p.animate(
      [{ strokeDasharray: '1', strokeDashoffset: '1' }, { strokeDasharray: '1', strokeDashoffset: '0' }],
      { duration: 450, easing: 'cubic-bezier(.45,0,.2,1)' }));
    return () => {
      glitch.annuler();
      for (const t of traits) t.cancel();
    };
  }, [arrivee]);

  // Tiroir ouvert : Échap le referme
  useEffect(() => {
    if (!ouvert) return;
    const echap = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (mouvementReduit()) ouvrirTiroir(false);
      else fermerTiroir();
    };
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [ouvert, ouvrirTiroir, fermerTiroir]);

  // Sortie sans fin d'animation (écran élargi entre-temps) : fermé quand même
  useEffect(() => {
    if (!fermeture) return;
    const t = window.setTimeout(() => ouvrirTiroir(false), 400);
    return () => clearTimeout(t);
  }, [fermeture, ouvrirTiroir]);
  useEffect(() => {
    if (tire !== 'lache') return;
    const t = window.setTimeout(() => setTire(''), 300);
    return () => clearTimeout(t);
  }, [tire]);

  // Tiroir fermé : un doigt parti du bord gauche vers la droite l'ouvre en le tirant
  useEffect(() => {
    if (!etroit || tiroir) return;
    let depart: { x: number; y: number; t: number } | null = null;
    let suit = false, course = 0, fait = 0;
    // À découvrir : tout le tiroir au téléphone, au-delà du rail en tablette
    const largeur = () => {
      const p = place.current, a = p?.firstElementChild;
      return p && a ? a.getBoundingClientRect().width - p.getBoundingClientRect().width : 0;
    };
    const toucher = (e: TouchEvent) => {
      const t = e.touches[0];
      depart = e.touches.length === 1 && t.clientX <= BORD && !document.querySelector('dialog[open]') ? { x: t.clientX, y: t.clientY, t: e.timeStamp } : null;
      suit = false;
      course = 0;
    };
    const glisser = (e: TouchEvent) => {
      if (!depart) return;
      const t = e.touches[0], dx = t.clientX - depart.x, dy = t.clientY - depart.y;
      if (!suit) {
        // Vertical, le geste reste à la page ; vers la droite, il tire le tiroir
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) depart = null;
        if (!depart || dx < 12 || dx < Math.abs(dy) * 1.2) return;
        suit = true;
        setTire('suit');
      }
      course ||= largeur();
      fait = Math.max(0, course ? Math.min(dx, course) : dx);
      place.current?.style.setProperty('--tire', `${fait}px`);
    };
    const lacher = (e: TouchEvent) => {
      if (!depart || !suit) {
        depart = null;
        return;
      }
      const vite = fait / Math.max(e.timeStamp - depart.t, 1) > 0.5;
      depart = null;
      if (vite || fait > (course || largeur()) * 0.35) {
        ouvrirTiroir(true, true);
        setTire('');
      } else {
        place.current?.style.setProperty('--tire', '0px');
        setTire('lache');
      }
    };
    window.addEventListener('touchstart', toucher, { passive: true });
    window.addEventListener('touchmove', glisser, { passive: true });
    window.addEventListener('touchend', lacher);
    window.addEventListener('touchcancel', lacher);
    return () => {
      window.removeEventListener('touchstart', toucher);
      window.removeEventListener('touchmove', glisser);
      window.removeEventListener('touchend', lacher);
      window.removeEventListener('touchcancel', lacher);
    };
  }, [etroit, tiroir, ouvrirTiroir]);

  // Une page rappelée rouvre ses fenêtres réduites ; le tiroir se referme
  const lien = (slug: string, icone: ReactNode, titre = titreDe(slug), classe = 'bl-lien') => (
    <LienIllusion key={slug} vers={slug} className={classe} title={rail ? titre : undefined} aria-current={ici === slug ? 'page' : undefined}
      onClick={() => { rouvrirPage(slug); fermer(); }}>
      {icone}
      <span className="bl-lib">{titre}</span>
    </LienIllusion>
  );
  // Montrée ici : chez elle sans être réduite, ou invitée sur cette page
  const montreeIci = (page: string, fen: string) => {
    const e = reduites.find((x) => x.cle === `${page}/${fen}`);
    return page === ici ? !e?.reduite : !!e && e.hote === ici && !e.reduite;
  };
  // Tablette et téléphone : une page à la fois, la principale d'une autre y mène
  const ouvrirPrincipale = (page: string, r: Reduite | undefined, allumee: boolean) => {
    if (!ici) return;
    const fen = r?.fen ?? document.querySelector<HTMLElement>('.coquille.dock > [data-principal]')?.dataset.fen;
    if (allumee) {
      if (fen) reduire({ cle: `${page}/${fen}`, page, fen, titre: titreDe(page), principal: true });
    } else if (page === ici || pc) {
      if (r?.reduite) restaurer(r.cle, ici);
      else demander({ page, cle: null });
    } else {
      rouvrirPage(page);
      ouvrirIllusion(page);
    }
    fermer();
  };
  // Éclairé, un clic le réduit ; grisé, il s'ouvre ici, seul (sur PC)
  const ouvrirSous = (page: string, s: SousOnglet, allume: boolean) => {
    if (allume && s.fen) reduire({ cle: `${page}/${s.fen}`, page, fen: s.fen, titre: s.label ?? s.fen });
    else {
      demander({ page, cle: s.cle, objet: s.objet });
      if (page !== ici && !pc) ouvrirIllusion(page);
    }
    fermer();
  };
  // Page montée : elle ferme l'onglet ; sinon il quitte ce qu'elle garde
  const fermerSous = (page: string, s: SousOnglet) => {
    if (page === ici || reduites.some((e) => e.page === page && e.hote === ici)) return demander({ page, cle: s.cle, objet: s.objet, fermer: true });
    const sv = souvenirs[page];
    if (sv) retirerGarde(sv.dock, s.cle, s.objet);
    if (s.fen) oublier(`${page}/${s.fen}`);
    retirerSouvenir(page, s.k);
  };
  // Une autre fenêtre réduite (le détail d'un appel) : rouverte chez elle
  const ouvrirAutre = (r: Reduite) => {
    restaurer(r.cle, r.page);
    if (r.page !== ici) ouvrirIllusion(r.page);
    fermer();
  };
  const fermerAutre = (r: Reduite) => {
    if (r.page === ici) document.querySelector<HTMLElement>(`.coquille.dock > [data-fen="${r.fen}"]:not([data-cle]) > .f-ctrl [title="Fermer"]`)?.click();
    oublier(r.cle);
  };
  // Onglets par provenance : la page affichée d'abord, puis les autres
  const groupes = [...new Set([...(ici ? [ici] : []), ...reduites.map((r) => r.page), ...Object.keys(souvenirs)])].filter((p) => estPrompt(p) === prompt);
  // Catégories repliées : leurs fenêtres restent ouvertes, seule la liste se cache
  const [repliees, setRepliees] = useState<string[]>([]);
  // Outils : accueil, barre, écart, vue ; dans le logiciel, posés dans la bande
  const outils = (
    <div className="bl-outils">
      <button type="button" className="bl-outil" title="Accueil" aria-label="Revenir à l'accueil d'Ovrane" onClick={accueil}>
        {ICONES.maison}
      </button>
      <button type="button" className="bl-outil bl-reduire" title={rail ? 'Déplier' : 'Réduire'} aria-label={rail ? 'Déplier la barre' : 'Réduire la barre'}
        onClick={() => (etroit ? (tiroir ? fermer() : ouvrirTiroir(true)) : replier(!repliee))}>
        {ICONES.panneau}
      </button>
      {pc && (
        <button type="button" className="bl-outil" title="Fenêtres écartées" aria-label="Fenêtres écartées" aria-pressed={disposition === 'ecart'}
          onClick={() => useApparence.getState().choisirDisposition(disposition === 'ecart' ? 'fixe' : 'ecart')}>
          {ICONES.ecart}
        </button>
      )}
      <div className="bl-vues" role="group" aria-label="Contenu de la barre">
        <button type="button" title="Pages" aria-label="Pages" aria-pressed={vue === 'pages'} onClick={() => voir('pages')}>
          {ICONES.liste}
        </button>
        <button type="button" title="Onglets ouverts" aria-label="Onglets ouverts" aria-pressed={vue === 'onglets'} onClick={() => voir('onglets')}>
          {ICONES.onglets}
        </button>
      </div>
      {/* Dans la bande, Réduire ferme déjà le tiroir : les outils ne bougent pas */}
      {ouvert && !bande && (
        <button type="button" className="bl-fermer" title="Fermer" aria-label="Fermer la barre" onClick={fermer}>
          {ICONES.croix}
        </button>
      )}
    </div>
  );

  return (
    <>
      <div ref={place} data-tire={tire || undefined}
        className={`barre-place${rail ? ' rail' : ''}${ouvert ? ' tiroir' : ''}${ouvert && auDoigt ? ' au-doigt' : ''}${ouvert && fermeture ? ' fermeture' : ''}`}>
        {bande && outils}
        <Verre as="aside" className="barre-laterale" aria-label={section}
          onAnimationEnd={(e: React.AnimationEvent) => e.target === e.currentTarget && e.animationName === 'bl-sortie' && ouvrirTiroir(false)}>
          {!bande && outils}
          <div className="bl-tete">
            {versHub ? (
              <button type="button" className="bl-marque" title="Ovrane" aria-label={`${section} : revenir à Ovrane`} onClick={() => { fermer(); revenirAuHub(pc && disposition !== 'ecart'); }}>
                {marque}
              </button>
            ) : (
              <LienIllusion vers={prompt ? 'prompt' : 'accueil'} className="bl-marque" title={prompt ? 'Prompt' : 'Tableau de bord'}
                aria-label={prompt ? 'Prompt' : 'Illusion : tableau de bord'} onClick={fermer}>
                {marque}
              </LienIllusion>
            )}
            {!bande && <FlechesHistoire className="bl-histoire" />}
          </div>
          {vue === 'pages' && prompt ? (
            <nav className="bl-defile" aria-label="Pages de Prompt">
              {SECTION_PROMPT.map((p) => lien(p.slug, ICONES.prompt, p.titre))}
              <ArbrePrompt fermer={fermer} />
            </nav>
          ) : vue === 'pages' ? (
            <nav className="bl-defile" aria-label="Pages d'Illusion">
              {/* Le tableau de bord d'abord, puis l'Activité, puis les pages */}
              {lien(...PAGES[0])}
              {lien('activite', ICONES.veilles)}
              {PAGES.slice(1).map(([slug, icone]) => lien(slug, icone))}
              {compte.admin && (
                <button type="button" className="bl-sep" aria-expanded={!adminReplie} title={`${rail ? 'Administration : ' : ''}${adminReplie ? 'Déplier' : 'Replier'}`}
                  onClick={() => {
                    retenirLocal(CLE_ADMIN, String(!adminReplie));
                    setAdminReplie(!adminReplie);
                  }}>
                  <span className="bl-lib">Administration</span>{ICONES.chevron}
                </button>
              )}
              {compte.admin && !adminReplie && ADMINISTRATION.map((p) => lien(p.slug, ICONES_ADMIN[p.slug], p.titre))}
            </nav>
          ) : (
            <div className="bl-defile">
              {groupes.map((page) => {
                const principale = reduites.find((r) => r.page === page && r.principal);
                // Fermée par sa croix, la principale quitte la liste jusqu'au retour
                const avecPrincipale = !fermees.includes(page);
                const allumee = page === ici ? !principale?.reduite : !!principale && principale.hote === ici && !principale.reduite;
                const sous = souvenirs[page]?.liste ?? [];
                const autres = reduites.filter((r) => r.page === page && !r.principal && !r.fen.startsWith('panneau'));
                if (!avecPrincipale && !sous.length && !autres.length) return null;
                const repliee = repliees.includes(page);
                return (
                  <section key={page} className="bl-groupe" aria-label={titreDe(page)}>
                    <button type="button" className="bl-tete-groupe" aria-expanded={!repliee} title={repliee ? 'Déplier' : 'Replier'}
                      onClick={() => setRepliees((l) => (repliee ? l.filter((x) => x !== page) : [...l, page]))}>
                      <span className="bl-lib">{titreDe(page)}</span>
                      {ICONES.chevron}
                    </button>
                    {!repliee && (
                      <ul className="cartes-ouvertes" aria-label="Onglets ouverts">
                        {avecPrincipale && (
                          <li className={`carte-ouverte principale ${allumee ? 'montree' : 'eteinte'}`}>
                            <button type="button" className="co-ouvrir" title={rail ? titreDe(page) : undefined} onClick={() => ouvrirPrincipale(page, principale, allumee)}>
                              <span className="co-ic" aria-hidden="true">{ICONE_PAGE[page] ?? ICONES.onglets}</span>
                              <span className="co-nom">{titreDe(page)}</span>
                            </button>
                            <button type="button" className="co-fermer" title="Fermer l'onglet" aria-label={`Fermer ${titreDe(page)}`} onClick={() => fermerPrincipale(page)}>
                              {ICONES.croix_dock}
                            </button>
                          </li>
                        )}
                        {sous.map((s) => {
                          const allume = !!s.fen && montreeIci(page, s.fen);
                          return (
                            <li key={s.k} className={`carte-ouverte ${allume ? 'montree' : 'eteinte'}${s.cle === `fiche-${page.replace(/s$/, '')}` ? ' meme-categorie' : ''}`}>
                              <button type="button" className="co-ouvrir" title={rail ? s.label : undefined} onClick={() => ouvrirSous(page, s, allume)}>
                                {s.objet === undefined ? <span className="co-ic" aria-hidden="true">{iconeDe(s.cle)}</span> : isValidElement(s.pastille) ? s.pastille : (
                                  <span className={`co-hexa ${s.pastille?.classe ?? ''}`} aria-hidden="true">
                                    {s.pastille?.initiales ?? (s.label ?? '').split(/[\s·]+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join('').toUpperCase()}
                                  </span>
                                )}
                                <span className="co-nom">{typeof s.titre === 'string' ? sansCategorie(s.titre, page) : s.titre}</span>
                              </button>
                              <button type="button" className="co-fermer" title="Fermer l'onglet" aria-label={`Fermer ${s.label ?? "l'onglet"}`} onClick={() => fermerSous(page, s)}>
                                {ICONES.croix_dock}
                              </button>
                            </li>
                          );
                        })}
                        {autres.map((r) => (
                          <li key={r.cle} className="carte-ouverte eteinte">
                            <button type="button" className="co-ouvrir" title={rail ? r.titre : undefined} onClick={() => ouvrirAutre(r)}>
                              <span className="co-ic" aria-hidden="true">{iconeDe(r.sorte)}</span>
                              <span className="co-nom">{sansCategorie(r.titre, page)}</span>
                            </button>
                            <button type="button" className="co-fermer" title="Fermer l'onglet" aria-label={`Fermer ${r.titre}`} onClick={() => fermerAutre(r)}>
                              {ICONES.croix_dock}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
          <div className="bl-pied">
            <MenuCompte nom={nom} email={lu?.email || compte.email} avatar={avatar} rail={rail} logiciel={logiciel} fermerBarre={fermer}
              ecrire={(sorte) => {
                fermer();
                setRetour(sorte);
              }} />
          </div>
        </Verre>
      </div>
      {ouvert && <div className={`bl-voile${fermeture ? ' fermeture' : ''}`} aria-hidden="true" onClick={fermer} />}
      {retour && <ModaleRetour sorte={retour} page={ici ?? ''} fermer={() => setRetour(null)} />}
    </>
  );
}

// Le compte au pied de la barre : un clic ouvre son menu, au-dessus de sa ligne
function MenuCompte({ nom, email, avatar, rail, logiciel, fermerBarre, ecrire }: {
  nom: string; email: string; avatar: ReactNode; rail: boolean; logiciel: boolean; fermerBarre: () => void; ecrire: (sorte: Sorte) => void;
}) {
  const { ouvert, setOuvert, fermer, hote } = useMenu(true);
  const bouton = useRef<HTMLButtonElement>(null);
  // Ouvert au clavier, le focus va sur la première ligne
  const clavier = useRef(false);
  // Les sous-menus ouverts, du premier au plus profond
  const [sous, setSous] = useState<Sous[]>([]);
  // Sans ouvrir_lien, le logiciel chargerait la page à la place d'Illusion
  const sansLien = logiciel && typeof window.pywebview?.api?.ouvrir_lien !== 'function';

  // Échap rend le focus, les flèches parcourent ; posé avant celui de useMenu
  useLayoutEffect(() => {
    if (!ouvert) return;
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return bouton.current?.focus();
      const ici = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const menu = ici?.closest<HTMLElement>('[role=menu]');
      if (!ici || !menu || !hote.current?.contains(menu)) return;
      const lignes = [...menu.querySelectorAll<HTMLElement>(':scope > .menu-liste > [role^=menuitem]')];
      const i = lignes.indexOf(ici), de = menu.dataset.de as Sous | undefined;
      let vise: HTMLElement | null | undefined;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const pas = e.key === 'ArrowDown' ? 1 : -1;
        vise = lignes[i < 0 ? (pas > 0 ? 0 : lignes.length - 1) : (i + pas + lignes.length) % lignes.length];
      } else if (e.key === 'Home' || e.key === 'End') vise = e.key === 'Home' ? lignes[0] : lignes.at(-1);
      else if (e.key === 'ArrowRight' && ici.dataset.sous) {
        ici.click();
        requestAnimationFrame(() => hote.current?.querySelector<HTMLElement>(`[data-de=${ici.dataset.sous}] [role^=menuitem]`)?.focus());
      } else if (e.key === 'ArrowLeft' && de) {
        setSous((s) => s.slice(0, s.indexOf(de)));
        vise = hote.current?.querySelector<HTMLElement>(`[data-sous=${de}]`);
      } else return;
      e.preventDefault();
      vise?.focus();
    };
    document.addEventListener('keydown', touche, true);
    return () => document.removeEventListener('keydown', touche, true);
  }, [ouvert, hote]);

  const choisir = (geste: () => void) => () => {
    fermer();
    geste();
  };
  const deconnecter = async () => {
    if (logiciel) return deconnecterTout();
    await posterJson('/api/auth/logout').catch(() => undefined);
    effacerBrouillons();
    window.location.assign('/connexion');
  };
  // Une ligne : au survol, seuls les sous-menus de son niveau restent ouverts
  const ligne = (icone: ReactNode, libelle: string, geste: () => void, niveau: Sous[] = [], fin?: ReactNode, inactif?: string) => (
    <button key={libelle} type="button" role="menuitem" className="menu-option" aria-disabled={inactif ? true : undefined} title={inactif}
      onPointerEnter={() => setSous(niveau)} onClick={inactif ? undefined : choisir(geste)}>
      {icone}<span>{libelle}</span>{fin && <span className="fin">{fin}</span>}
    </button>
  );
  // Une page du site hors d'Illusion, la flèche de sortie au bout
  const dehors = (adresse: string, libelle: string, niveau: Sous[]) =>
    ligne(null, libelle, () => ouvrirDehors(adresse), niveau, ICONES.sortie, sansLien ? 'Mettez à jour Ovrane pour ouvrir cette page' : undefined);
  const ouvreSous = (cle: Sous, niveau: Sous[], icone: ReactNode, libelle: string) => (
    <button type="button" role="menuitem" className="menu-option" data-sous={cle} aria-haspopup="menu" aria-expanded={sous.includes(cle)}
      onPointerEnter={() => setSous([...niveau, cle])} onClick={() => setSous([...niveau, cle])}>
      {icone}<span>{libelle}</span><span className="fin">{ICONES.chevron}</span>
    </button>
  );
  const sousMenu = (cle: Sous, libelle: string, lignes: ReactNode) => sous.includes(cle) && (
    <Menu role="menu" aria-label={libelle} className="bl-menu bl-sous" data-de={cle} popover="manual"
      ref={(m) => { if (m && !m.matches(':popover-open')) m.showPopover(); }}>
      <div className="menu-liste">{lignes}</div>
    </Menu>
  );
  const page = (vers: string, icone: ReactNode, libelle: string, recherche = '') => (
    <LienIllusion vers={recherche ? `${vers}?${recherche}` : vers} role="menuitem" className="menu-option" onPointerEnter={() => setSous([])}
      onClick={() => {
        useReduites.getState().rouvrirPage(vers);
        fermer();
        fermerBarre();
      }}>
      {icone}<span>{libelle}</span>
    </LienIllusion>
  );

  return (
    <div ref={hote} className="bl-compte-hote" onBlur={(e) => ouvert && !e.currentTarget.contains(e.relatedTarget as Node | null) && fermer()}>
      <button ref={bouton} type="button" className="bl-lien bl-compte" title={rail ? nom : undefined} aria-haspopup="menu" aria-expanded={ouvert}
        onClick={(e) => {
          clavier.current = e.detail === 0;
          setSous([]);
          setOuvert((o) => !o);
        }}>
        {avatar}
        <span className="bl-lib">{nom}</span>
        {ICONES.chevron}
      </button>
      {ouvert && (
        <Menu role="menu" aria-label={`Compte ${email}`} className="bl-menu" popover="manual" tabIndex={-1}
          ref={(m) => {
            if (!m || m.matches(':popover-open')) return;
            m.showPopover();
            (clavier.current ? m.querySelector<HTMLElement>('[role^=menuitem]') : m)?.focus();
          }}>
          <div className="menu-liste">
            <p className="bl-menu-tete" aria-hidden="true">{avatar}<span>{email}</span></p>
            {page('reglages', ICONES.reglages, 'Paramètres', 'groupe=compte')}
            {page('statistiques', ICONES.barres, 'Utilisation')}
            {ouvreSous('langue', [], ICONES.globe, 'Langue')}
            {ligne(ICONES.aide, 'Obtenir de l’aide', () => ecrire('aide'))}
            {ligne(ICONES.bulle, 'Envoyer un commentaire', () => ecrire('commentaire'))}
            {ouvreSous('plus', [], ICONES.info, 'En savoir plus')}
            <hr className="bl-filet" />
            {ligne(ICONES.offre, 'Voir le journal des modifications', () => ouvrirDehors(JOURNAL))}
            <hr className="bl-filet" />
            {ligne(ICONES.deconnexion, 'Se déconnecter', () => void deconnecter())}
          </div>
          {sousMenu('langue', 'Langue', (
            <>
              <button type="button" role="menuitemradio" aria-checked="true" className="menu-option" onClick={fermer}>
                <span>Français</span><span className="fin">{ICONES.coche}</span>
              </button>
              <button type="button" role="menuitemradio" aria-checked="false" aria-disabled="true" className="menu-option" title="Bientôt">
                <span>English</span>
              </button>
            </>
          ))}
          {sousMenu('plus', 'En savoir plus', (
            <>
              {dehors('/', 'À propos d’Ovrane', ['plus'])}
              <hr className="bl-filet" />
              {dehors('/confidentialite#conf-droits', 'Vos choix en matière de confidentialité', ['plus'])}
              {ouvreSous('legal', ['plus'], null, 'Mentions légales')}
            </>
          ))}
          {sousMenu('legal', 'Mentions légales', (
            <>
              {dehors('/confidentialite', 'Politique de confidentialité', ['plus', 'legal'])}
              {dehors('/conditions', 'Conditions d’utilisation', ['plus', 'legal'])}
            </>
          ))}
        </Menu>
      )}
    </div>
  );
}

// Aide ou commentaire : le dessin de Confirmer, une zone de texte et Envoyer
function ModaleRetour({ sorte, page, fermer }: { sorte: Sorte; page: string; fermer: () => void }) {
  const boite = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [texte, setTexte] = useState('');
  const [etat, setEtat] = useState<'' | 'envoi' | 'envoye'>('');
  const [erreur, setErreur] = useState('');
  // Modale : la page attend derrière, la saisie a le focus
  useLayoutEffect(() => {
    const d = boite.current;
    if (!d) return;
    d.showModal();
    d.style.setProperty('--fw', `${d.offsetWidth}px`);
    d.style.setProperty('--fh', `${d.offsetHeight}px`);
    d.querySelector('textarea')?.focus();
    return () => d.close();
  }, []);
  const envoyer = async () => {
    if (!texte.trim() || etat === 'envoi') return;
    setEtat('envoi');
    setErreur('');
    const res = await posterJson('/api/retours', { sorte, texte: texte.trim(), page }).catch(() => null);
    const lu = await res?.json().catch(() => null);
    if (res?.ok) return setEtat('envoye');
    setEtat('');
    setErreur(lu?.error || INDISPONIBLE);
  };
  return (
    <Verre as="dialog" ref={boite} className="confirmer-f retour-f" aria-labelledby={`${id}t`}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        fermer();
      }}
      onCancel={(e: React.SyntheticEvent) => {
        e.preventDefault();
        fermer();
      }}>
      <span className="ouv-ligne" aria-hidden="true" />
      <span className="ouv-ligne" aria-hidden="true" />
      <h2 id={`${id}t`} className="confirmer-titre">{sorte === 'aide' ? 'Obtenir de l’aide' : 'Envoyer un commentaire'}</h2>
      {etat === 'envoye' ? (
        <p className="confirmer-detail" role="status">Message envoyé. Merci !</p>
      ) : (
        <form className="confirmer-champs" onSubmit={(e) => {
          e.preventDefault();
          void envoyer();
        }}>
          <ChampZone id={`${id}z`} libelle={sorte === 'aide' ? 'Votre question' : 'Votre commentaire'} rows={6} maxLength={4000} value={texte}
            placeholder={sorte === 'aide' ? 'Ce qui bloque, sur quelle page…' : 'Une idée, un souci, une remarque…'} onChange={(e) => setTexte(e.target.value)} />
          {erreur && <p role="alert" className="erreur-c">{erreur}</p>}
        </form>
      )}
      <div className="confirmer-gestes">
        {etat === 'envoye' ? <Action plein onClick={fermer}>Fermer</Action> : (
          <>
            <Action onClick={fermer}>Annuler</Action>
            <Action plein disabled={!texte.trim() || etat === 'envoi'} onClick={() => void envoyer()}>Envoyer</Action>
          </>
        )}
      </div>
    </Verre>
  );
}
