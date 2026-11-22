'use client';

import './offres.css';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useUIStore } from '@/lib/uiStore';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { useSondage } from '../../activite/sondage';

import { Fenetre, usePanneau } from '../../dock/Dock';
import { Confirmer, Panneau, type Onglet } from '../../dock/Panneau';
import { ConfirmerQuestion, ongletFicheEntreprise, useFicheEntreprise, useQuestionsFiche } from '../../partage/FicheEntreprise';
import { OFFRE_CHANGEE, ongletFicheOffre } from '../../partage/FicheOffre';
import { DUREES, ecrire, effacer, mouvementReduit, type Controle } from '../../partage/glyphes';
import type { ProprietesPage } from '../liste';
import { useEtatVeille, useGestesStock } from './commun';
import { ongletProfilIncomplet, useOngletAjout, useOngletDirect, useOngletReglages, type Incomplet } from './candidature';
import { useEchap, useGeste } from '../commun';
import { Action, ActionSupprimer } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { ActionOnglet } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { Case, ouvrable } from '../../elements/Case';
import { ChampSaisie } from '../../elements/Champ';
import { ChoixCherche } from '../../elements/Menu';
import { ChampRecherche } from '../../elements/ChampRecherche';
import { dateUtc, jourMoisIso, libelleSource, lienSur, message, nomProfil, optionsGroupe } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

type OffreFile = {
  cle: string; entreprise_brute: string; entreprise_siren: string | null; titre: string; lieu: string; source: string;
  publiee_le: string; etape: string; langue: string; metiers: string[]; rattachement: string; raison: string;
  profil_cv: string; cv_auto: boolean; postule_le: string;
};
// Un menu par colonne : chaque valeur et ses offres sous les autres filtres
// `totaux` : pour chaque menu, les offres sans son propre filtre
type Menu = 'sources' | 'profils' | 'entreprises' | 'intitules' | 'lieux';
type Groupes = Partial<Record<Menu | 'totaux', Record<string, number>>>;
type Filtres = { source: string; profil: string; entreprise: string; intitule: string; lieu: string; du: string; au: string };
type ReponseFile = { comptes: Record<string, number>; trouvees?: number; statistiques?: { total: number }; groupes: Groupes; offres: OffreFile[]; total_filtre: number };
type Ecartee = { cle: string; motif: string; detail: string; source: string; titre: string; entreprise: string; lieu: string; publiee_le: string; url: string };
type ReponseEcartees = { resume: { par_motif: Record<string, number> }; groupes?: Groupes; offres: Ecartee[]; total_filtre: number };
type Ligne = OffreFile | Ecartee;
// Lignes lues par demande au défilement ; lignes rendues au-delà de l'écran
const TRANCHE = 50;
const MARGE = 8;
// Un rendu toutes les quatre lignes franchies : la marge couvre l'écart
const PAS = 4;
// Listes lues gardées en mémoire, au plus 20 : on y revient sans les relire
const LISTES = 20;
const AUCUNE: Record<number, Ligne[]> = {};
// La liste lue passe en dernier ; au-delà de LISTES, la plus ancienne part
function retenir<T>(listes: Record<string, T>, cle: string, valeur: T): Record<string, T> {
  const { [cle]: _avant, ...autres } = listes;
  const cles = Object.keys(autres);
  for (const c of cles.slice(0, Math.max(0, cles.length + 1 - LISTES))) delete autres[c];
  return { ...autres, [cle]: valeur };
}

// Passes dans l'ordre où une offre les traverse ; un motif filtre les écartées
// `etapes` : plusieurs étapes à la fois ; `admin` : passe montrée à l'admin seul
type Passe = { cle: string; libelle: string; motif?: string; etapes?: string; admin?: boolean };
const PASSES: Passe[] = [
  { cle: '', libelle: 'Total' },
  { cle: 'fenetre', libelle: 'Hors fenêtre', motif: 'hors fenêtre' },
  { cle: 'france', libelle: 'Hors France', motif: 'hors France' },
  { cle: 'banword', libelle: 'Tri banword', motif: 'terme banni' },
  { cle: 'ia', libelle: 'Tri par IA', motif: 'Hors-Contexte' },
  { cle: 'SOCLE', libelle: 'Socle', admin: true },
  { cle: 'INADAPTEE', libelle: "Tri fiche d'offre" },
  { cle: 'A_POSTULER', libelle: 'En file' },
  { cle: 'A_LA_MAIN', libelle: 'À faire' },
  { cle: 'ENVOYEE', libelle: 'Envoyée' },
  // Une envoyée passe dans un seul état de son suivi, d'après son courrier
  { cle: 'ENTRETIEN', libelle: 'Entretien' },
  { cle: 'A_REPONDRE', libelle: 'À répondre' },
  { cle: 'REFUS', libelle: 'Refus' },
  { cle: 'RELANCEE', libelle: 'Relancée' },
  { cle: 'ECHEC', libelle: 'Échec' },
  { cle: 'ECARTEE', libelle: 'Écartée' },
];
// Motif en double de « Inadaptée » : le compter deux fois gonflait le total
const MOTIF_FICHE = 'Hors-Profil';
// Tuiles du parcours qui ne sont pas une passe du menu
const SANS_SOCLE = 'A_POSTULER,A_LA_MAIN,ENVOYEE,INADAPTEE,ECHEC,ECARTEE';
// Trouvées : les offres vues au dernier cycle de veille, comptées à part
const TROUVEES: Passe = { cle: 'TROUVEES', libelle: 'Trouvées' };
const base = (cle: string) => PASSES.find((p) => p.cle === cle)!;
const nombre = (n: number) => n.toLocaleString('fr-FR');
const CLASSE_ETAPE: Record<string, string> = {
  A_POSTULER: 'file', ENVOYEE: 'env', A_LA_MAIN: 'main', INADAPTEE: 'inad', ECHEC: 'ech', ECARTEE: 'eca',
  ENTRETIEN: 'entretien', A_REPONDRE: 'arep', REFUS: 'refus', RELANCEE: 'relancee',
};
// Pourquoi une offre n'a pas de fiche : mot sous l'entreprise, infobulle
const RAISONS: Record<string, [string, string]> = {
  rattachee: ['rattachée', 'rattachée à une fiche'], creee: ['fiche créée', "fiche créée depuis l'offre"],
  inconnue: ['introuvable', 'employeur introuvable dans Sirene'],
  a_identifier: ['à identifier', "employeur pas encore recherché (il l'est après l'envoi)"],
  intermediaire: ['intermédiaire', 'pas un employeur (cabinet, jobboard, mention générique)'],
  hors_cible: ['hors cible', 'hors cible (effectif, statut)'],
};
const PREFIXE_BANNI = 'terme banni : ';
const libelleMotif = (m: string) => (m.startsWith(PREFIXE_BANNI) ? `terme banni « ${m.slice(PREFIXE_BANNI.length)} »` : m);

// Une seule minuterie pour tous les chronos, lancée tant qu'il y en a un
const abonnesHorloge = new Set<() => void>();
let minuteurHorloge: ReturnType<typeof setInterval>;
const abonnerHorloge = (f: () => void) => {
  if (!abonnesHorloge.size) minuteurHorloge = setInterval(() => document.visibilityState === 'visible' && abonnesHorloge.forEach((a) => a()), 1000);
  abonnesHorloge.add(f);
  return () => {
    abonnesHorloge.delete(f);
    if (!abonnesHorloge.size) clearInterval(minuteurHorloge);
  };
};
const lireSeconde = () => Math.floor(Date.now() / 1000);

// « 6:04:47:12 » : jours, heures, minutes, secondes depuis l'envoi
function Chrono({ iso }: { iso: string }) {
  const seconde = useSyncExternalStore(abonnerHorloge, lireSeconde, lireSeconde);
  const s = Math.max(0, seconde - Math.floor(dateUtc(iso).getTime() / 1000));
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 86400)}:${deux(Math.floor(s / 3600) % 24)}:${deux(Math.floor(s / 60) % 60)}:${deux(s % 60)}`;
}

// Une case vide par colonne : un colspan créerait des colonnes fantômes
function Cases({ n }: { n: number }) {
  return <>{Array.from({ length: n }, (_, i) => <td key={i} />)}</>;
}

// Une ligne ne se rend de nouveau que si son offre ou son état change
const pareilles = <P extends { o: object }>(a: P, b: P) =>
  (Object.keys(a) as (keyof P)[]).every((k) => (k === 'o' ? a.o === b.o || JSON.stringify(a.o) === JSON.stringify(b.o) : a[k] === b[k]));

const LigneFile = memo(function LigneFile({ i, o, etape, coche, ouverte, cocher, ouvrirOffre, ouvrirEntreprise }: {
  i: number; o: OffreFile; etape: string; coche: boolean; ouverte: boolean;
  cocher: (cle: string, oui: boolean) => void; ouvrirOffre: (cle: string) => void; ouvrirEntreprise: (s: string, cle?: string) => void;
}) {
  const sous = [(o.langue ?? '').toUpperCase(), (o.metiers ?? []).join(', ')].filter(Boolean).join(' · ');
  return (
    <tr
      data-rang={i} className={`${coche ? 'coche' : ''}${ouverte ? ' ouverte' : ''}` || undefined} {...ouvrable('fiche-offre', o.cle, () => ouvrirOffre(o.cle))}
      aria-label={`${o.titre} chez ${o.entreprise_brute} : ouvrir la fiche de l'offre`}
    >
      <td onClick={(e) => e.stopPropagation()}>
        <Case aria-label={`Sélectionner ${o.entreprise_brute}`} checked={coche} onChange={(e) => cocher(o.cle, e.target.checked)} />
      </td>
      <td className="d">{jourMoisIso(o.publiee_le)}</td>
      <td title={o.entreprise_brute}>
        {o.entreprise_siren ? (
          <>
            <button type="button" className="ent" data-ouvre="fiche-entreprise" data-objet={o.entreprise_siren} onClick={(e) => { e.stopPropagation(); ouvrirEntreprise(o.entreprise_siren!, o.cle); }}>{o.entreprise_brute || '—'}</button>
            <button type="button" className="sous lien-fiche" data-ouvre="fiche-entreprise" data-objet={o.entreprise_siren} onClick={(e) => { e.stopPropagation(); ouvrirEntreprise(o.entreprise_siren!, o.cle); }}>voir la fiche</button>
          </>
        ) : (
          <><b className="ent">{o.entreprise_brute || '—'}</b><span className="sous" title={RAISONS[o.rattachement]?.[1]}>{RAISONS[o.rattachement]?.[0] ?? o.rattachement}</span></>
        )}
      </td>
      <td title={o.titre}>{o.titre || '—'}{sous && <span className="sous">{sous}</span>}</td>
      <td>{o.lieu || '—'}</td>
      <td className="d">{nomProfil(o.profil_cv) || (o.cv_auto ? 'automatique' : '—')}{o.cv_auto && o.profil_cv && <span className="auto">auto</span>}</td>
      <td className="d">{libelleSource(o.source)}</td>
      <td><span className={`eo ${CLASSE_ETAPE[o.etape] ?? ''}`} title={o.raison || undefined}>{etape}</span></td>
      <td className={`chrono${o.postule_le ? '' : ' vide'}`} title={o.postule_le ? "Temps écoulé depuis l'envoi : jours:heures:minutes:secondes" : undefined}>
        {o.postule_le ? <Chrono iso={o.postule_le} /> : '—'}
      </td>
    </tr>
  );
}, pareilles);

const LigneEcartee = memo(function LigneEcartee({ i, o }: { i: number; o: Ecartee }) {
  return (
    <tr data-rang={i}>
      <td className="d">{jourMoisIso(o.publiee_le)}</td>
      <td><span className="motif" title={o.detail || undefined}>{libelleMotif(o.motif)}</span></td>
      <td title={o.entreprise}><b className="ent">{o.entreprise || '—'}</b></td>
      <td title={o.titre}>{o.titre || '—'}</td>
      <td>{o.lieu || '—'}</td>
      <td className="d">{libelleSource(o.source)}</td>
      <td>{lienSur(o.url) ? <a className="lien-d" href={lienSur(o.url)} target="_blank" rel="noopener noreferrer" aria-label={`Voir l'offre ${o.titre}`}>voir</a> : null}</td>
    </tr>
  );
}, pareilles);

type Selection = { tout: boolean; ids: Set<string> };

// Tableau virtuel : défiler ne rend que lui, pas toute la page
function Tableau({ plage, hauteurVue, motif, total, lue, lues, lireTranche, passes, choisie, selection, setSelection, cocher, ouverte, ouvrirOffre, ouvrirEntreprise }: {
  plage: React.RefObject<{ t0: number; t1: number }>; hauteurVue: React.RefObject<number>; motif?: string; total: number;
  lue: ReponseFile | ReponseEcartees | null; lues: Record<number, Ligne[]>; lireTranche: (k: number) => void; passes: Passe[]; choisie: string;
  selection: Selection; setSelection: (s: Selection) => void; cocher: (cle: string, oui: boolean) => void; ouverte: (cle: string) => boolean;
  ouvrirOffre: (cle: string) => void; ouvrirEntreprise: (s: string, cle?: string) => void;
}) {
  const table = useRef<HTMLTableElement>(null);
  // Hauteur réelle d'une ligne (deux étages pour une offre), mesurée au rendu
  const [hauteur, setHauteur] = useState(hauteurVue.current);
  const [ecran, setEcran] = useState({ haut: 0, rang: 0 });
  // Le défileur est le parent du tableau : sa référence n'est pas encore posée
  const mesurer = useCallback(() => {
    const el = table.current?.parentElement;
    if (!el) return;
    // Un rendu par PAS lignes franchies, pas un par pixel défilé
    const rang = Math.floor(el.scrollTop / hauteur), haut = el.clientHeight;
    setEcran((v) => (Math.abs(v.rang - rang) < PAS && v.haut === haut ? v : { haut, rang }));
  }, [hauteur]);
  useLayoutEffect(() => {
    const el = table.current?.parentElement;
    if (!el) return;
    mesurer();
    const obs = new ResizeObserver(mesurer);
    obs.observe(el);
    el.addEventListener('scroll', mesurer);
    return () => {
      obs.disconnect();
      el.removeEventListener('scroll', mesurer);
    };
  }, [mesurer]);
  // Remesurée quand des lignes arrivent ou que l'autre tableau prend la place
  useLayoutEffect(() => {
    const h = table.current?.querySelector('tbody tr[data-rang]')?.getBoundingClientRect().height;
    if (!h || Math.abs(h - hauteur) <= 0.5) return;
    hauteurVue.current = h;
    setHauteur(h);
  }, [hauteur, hauteurVue, motif, lue, lues]);
  const premiere = Math.min(total, Math.max(0, ecran.rang - MARGE));
  const derniere = Math.min(total, ecran.rang + Math.ceil(ecran.haut / hauteur) + MARGE);
  const t0 = Math.floor(premiere / TRANCHE), t1 = Math.floor(Math.max(premiere, derniere - 1) / TRANCHE);
  const ligneDe = (i: number) => (i < TRANCHE ? lue?.offres[i] : lues[Math.floor(i / TRANCHE)]?.[i % TRANCHE]);
  const rangs = Array.from({ length: Math.max(0, derniere - premiere) }, (_, j) => premiere + j);
  useEffect(() => {
    plage.current = { t0, t1 };
  }, [plage, t0, t1]);
  // Tranches à l'écran non lues : elles partent ; la première vient des décomptes
  useEffect(() => {
    for (let k = Math.max(1, t0); k <= t1; k += 1) {
      if (!lues[k]) lireTranche(k);
    }
  }, [t0, t1, lues, lireTranche]);
  const { tout, ids } = selection;
  const cochee = (cle: string) => tout !== ids.has(cle);

  return motif ? (
    <table ref={table} className="ecartees">
      <thead><tr><th>Publiée</th><th>Motif</th><th>Entreprise</th><th>Intitulé</th><th>Lieu</th><th>Source</th><th><span className="cache">Ouvrir l&apos;offre</span></th></tr></thead>
      <tbody>
        {premiere > 0 && <tr className="espaceur" aria-hidden="true" style={{ height: premiere * hauteur }}><Cases n={7} /></tr>}
        {rangs.map((i) => {
          const o = ligneDe(i) as Ecartee | undefined;
          // Une tranche pas encore arrivée : des lignes vides de même hauteur
          if (!o) return <tr key={`attente-${i}`} className="attente" aria-hidden="true" style={{ height: hauteur }}><Cases n={7} /></tr>;
          return <LigneEcartee key={`${i}|${o.cle}`} i={i} o={o} />;
        })}
        {derniere < total && <tr className="espaceur" aria-hidden="true" style={{ height: (total - derniere) * hauteur }}><Cases n={7} /></tr>}
        {lue && !total && <tr className="vide"><td colSpan={7}>Aucune offre écartée à cette passe.</td></tr>}
      </tbody>
    </table>
  ) : (
    <table ref={table} className="file">
      <thead>
        <tr>
          <th><Case aria-label="Tout sélectionner" checked={tout && !ids.size} onChange={(e) => setSelection({ tout: e.target.checked, ids: new Set() })} /></th>
          <th>Publiée</th><th>Entreprise</th><th>Intitulé</th><th>Lieu</th><th>Profil</th><th>Source</th><th>Étape</th><th>Timer</th>
        </tr>
      </thead>
      <tbody>
        {premiere > 0 && <tr className="espaceur" aria-hidden="true" style={{ height: premiere * hauteur }}><Cases n={9} /></tr>}
        {rangs.map((i) => {
          const o = ligneDe(i) as OffreFile | undefined;
          if (!o) return <tr key={`attente-${i}`} className="attente" aria-hidden="true" style={{ height: hauteur }}><Cases n={9} /></tr>;
          return (
            <LigneFile key={`${i}|${o.cle}`} i={i} o={o} etape={passes.find((p) => p.cle === o.etape)?.libelle ?? o.etape} coche={cochee(o.cle)} ouverte={ouverte(o.cle)}
              cocher={cocher} ouvrirOffre={ouvrirOffre} ouvrirEntreprise={ouvrirEntreprise} />
          );
        })}
        {derniere < total && <tr className="espaceur" aria-hidden="true" style={{ height: (total - derniere) * hauteur }}><Cases n={9} /></tr>}
        {lue && !total && (
          <tr className="vide"><td colSpan={9}>{choisie ? 'Aucune offre à cette passe.' : 'Aucune offre : démarrez la veille pour en ramener.'}</td></tr>
        )}
      </tbody>
    </table>
  );
}

export default function PageOffres({ compte, recherche }: ProprietesPage) {
  return (
    <PageDock id="offres" principal="offres" panneau={compte.admin ? 'admin' : null}>
      <Offres admin={compte.admin} direct={new URLSearchParams(recherche).get('panneau') === 'direct'} />
    </PageDock>
  );
}

function Offres({ admin, direct }: { admin: boolean; direct: boolean }) {
  const { onglet, ouvrir, estOuvert, fermer } = usePanneau();
  const { dire, vue: avis } = useAvis();
  // Sélection : `tout` coché, `ids` en sont les exceptions ; sinon les cochées
  const [selection, setSelection] = useState<{ tout: boolean; ids: Set<string> }>(() => ({ tout: false, ids: new Set() }));
  const [confirmation, setConfirmation] = useState<'supprimer' | 'historique' | null>(null);
  const [incomplet, setIncomplet] = useState<Incomplet | null>(null);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  // Ce qui a été lu et choisi reste d'une visite à l'autre, relu en arrière-plan
  const [passe, setPasse] = useState(() => repris('offres:passe', ''));
  const [filtres, setFiltres] = useState<Filtres>(() => {
    // Seuls les filtres connus se reprennent ; l'ancien « depuis » devient « du »
    const { depuis, source = '', profil = '', entreprise = '', intitule = '', lieu = '', du = depuis ?? '', au = '' } =
      repris<Partial<Filtres> & { depuis?: string }>('offres:filtres', {});
    return { source, profil, entreprise, intitule, lieu, du, au };
  });
  const [q, setQ] = useState(() => repris('offres:q', ''));
  const [file, setFile] = useState(() => repris<ReponseFile | null>('offres:file', null));
  const [ecartees, setEcartees] = useState(() => repris<ReponseEcartees | null>('offres:ecartees', null));
  // Chaque liste lue garde sa première tranche et les suivantes, par adresse
  const [premieres, setPremieres] = useState(() => repris<Record<string, ReponseFile | ReponseEcartees>>('offres:premieres', {}));
  const [tranches, setTranches] = useState(() => repris<Record<string, Record<number, Ligne[]>>>('offres:tranches', {}));
  useGarder('offres', { passe, filtres, q, file, ecartees, premieres, tranches });
  // La recherche part 300 ms après la dernière frappe
  const [saisie, setSaisie] = useState(q);
  useEffect(() => {
    if (saisie === q) return;
    const minuteur = setTimeout(() => setQ(saisie), 300);
    return () => clearTimeout(minuteur);
  }, [saisie, q]);
  const [ligne, setLigne] = useState<string | null>(null);
  const [tour, setTour] = useState(0);
  const defile = useRef<HTMLDivElement>(null);
  const recharger = useCallback(() => setTour((t) => t + 1), []);

  const [etat, relireEtat] = useEtatVeille(dire);
  const gestes = useGestesStock(etat, relireEtat, dire, recharger);

  // Sous un profil, les étapes seules ; un motif imprévu a sa passe
  const groupeActif = !!filtres.profil;
  const parMotif = ecartees?.resume.par_motif ?? {};
  const passes: Passe[] = [
    { ...PASSES[0], etapes: admin ? undefined : SANS_SOCLE },
    ...PASSES.slice(1).filter((p) => (admin || !p.admin) && (!groupeActif || !p.motif)),
    ...Object.keys(file?.comptes ?? {}).filter((e) => !PASSES.some((p) => p.cle === e)).map((e) => ({ cle: e, libelle: e })),
    ...(groupeActif ? [] : Object.keys(parMotif).filter((m) => m !== MOTIF_FICHE && !PASSES.some((p) => p.motif && m.startsWith(p.motif)))
      .map((m) => ({ cle: `motif:${m}`, libelle: m, motif: m }))),
  ];
  const compte = (p: Passe): number => {
    if (p.motif) {
      const motifs = p.motif.split('|');
      return Object.entries(parMotif).filter(([m]) => motifs.some((x) => m.startsWith(x))).reduce((n, [, v]) => n + v, 0);
    }
    if (!p.cle) return passes.slice(1).reduce((n, q) => n + compte(q), 0);
    if (p === TROUVEES) return file?.trouvees ?? 0;
    return (p.etapes ?? p.cle).split(',').reduce((n, e) => n + (file?.comptes?.[e] ?? 0), 0);
  };
  const n = (e: string) => file?.comptes?.[e] ?? 0;
  const tuiles: Tuile[] = [
    { passe: TROUVEES, libelle: 'Trouvées', classe: 't-blanc' },
    { passe: base('fenetre'), libelle: 'Hors fenêtre', classe: 't-orange' },
    { passe: base('A_POSTULER'), libelle: 'En file', classe: 't-offres' },
    { passe: base('ECHEC'), libelle: 'Échecs', classe: n('ECHEC') ? 't-rouge urgent' : 't-rouge' },
    { passe: base('ENVOYEE'), libelle: 'Envoyées', classe: 't-envoi' },
    { passe: base('A_LA_MAIN'), libelle: 'À faire', classe: n('A_LA_MAIN') ? 't-faire urgent' : 't-faire' },
    { passe: base('ENTRETIEN'), libelle: 'Entretien', classe: 't-entretien' },
    { passe: base('A_REPONDRE'), libelle: 'À répondre', classe: 't-arep' },
    { passe: base('REFUS'), libelle: 'Refus', classe: 't-refus' },
    { passe: base('RELANCEE'), libelle: 'Relancée', classe: 't-relance' },
  ];
  // Les tuiles sont le seul filtre d'étape : une passe gardée d'avant ne vaut plus
  const choisie = tuiles.find((t) => t.passe.cle === passe)?.passe ?? passes[0];
  const motif = choisie.motif;

  // La liste montrée lit sa première tranche avec les décomptes ; l'autre, 10 lignes
  const { profil: _profil, ...sansProfil } = filtres;
  const { du, au } = filtres;
  const critereFile = new URLSearchParams({ etape: motif ? '' : choisie.etapes ?? choisie.cle, ...filtres, q }).toString();
  // Les écartées n'ont pas de profil : les autres filtres les resserrent
  const critereEcartees = new URLSearchParams({ motif: motif ?? '', q, ...sansProfil }).toString();
  const adresseFile = `/candidatures?${critereFile}&page=1&taille=${motif ? 10 : TRANCHE}`;
  const adresseEcartees = `/vues/offres/ecartees?${critereEcartees}&page=1&taille=${motif ? TRANCHE : 10}`;
  // Les tranches suivantes, sans recompter la file ; ce chemin nomme aussi la liste
  const cheminTranche = motif ? `/vues/offres/ecartees?${critereEcartees}` : `/candidatures?${critereFile}&decomptes=0`;
  // Une liste déjà lue revient de mémoire, relue ensuite en arrière-plan
  const adresse = motif ? adresseEcartees : adresseFile;
  const lue = premieres[adresse] ?? null;
  const lues = tranches[cheminTranche] ?? AUCUNE;
  const total = lue?.total_filtre ?? 0;
  const enVol = useRef(new Set<string>());
  const generation = useRef(0);

  // Tranches à l'écran et hauteur de ligne, tenues à jour par le tableau
  const plage = useRef({ t0: 0, t1: 0 });
  const hauteurVue = useRef(44);

  // Une tranche en vol à la fois ; une réponse rejoint sa liste, même quittée
  const lireTranche = useCallback((k: number) => {
    const chemin = cheminTranche, cle = `${chemin}|${k}`;
    if (enVol.current.has(cle)) return;
    enVol.current.add(cle);
    const n = generation.current;
    appeler<{ offres: Ligne[] }>(`${chemin}&page=${k + 1}&taille=${TRANCHE}`)
      .then((r) => n === generation.current && setTranches((t) => retenir(t, chemin, { ...t[chemin], [k]: r.offres })))
      .catch((e) => n === generation.current && dire(message(e), true))
      .finally(() => n === generation.current && enVol.current.delete(cle));
  }, [cheminTranche, dire]);
  // Autre liste : reprise de mémoire, en haut ; un geste vide la mémoire
  const listeVue = useRef(cheminTranche);
  const tourVu = useRef(tour);
  useEffect(() => {
    if (tourVu.current !== tour) {
      tourVu.current = tour;
      generation.current += 1;
      enVol.current.clear();
      setTranches({});
      // La liste montrée garde sa première tranche jusqu'à sa relecture
      setPremieres((p) => (p[adresse] ? { [adresse]: p[adresse] } : {}));
    }
    if (listeVue.current === cheminTranche) return;
    listeVue.current = cheminTranche;
    setSelection({ tout: false, ids: new Set() });
    defile.current?.scrollTo({ top: 0 });
  }, [cheminTranche, tour, adresse]);
  // Toutes les 5 s, la file relit ses décomptes et ses seules tranches à l'écran
  const [sonde, setSonde] = useState(0);
  useSondage(() => {
    setSonde((s) => s + 1);
    for (let k = Math.max(1, plage.current.t0); k <= plage.current.t1; k += 1) lireTranche(k);
  }, 5000, !motif);
  useEffect(() => {
    const arret = new AbortController();
    appeler<ReponseFile>(adresseFile, { signal: arret.signal }).then((r) => {
      setFile(r);
      setPremieres((p) => retenir(p, adresseFile, r));
    }).catch((e) => {
      if ((e as Error).name !== 'AbortError') dire(message(e), true);
    });
    return () => arret.abort();
  }, [adresseFile, tour, sonde, dire]);
  useEffect(() => {
    const arret = new AbortController();
    appeler<ReponseEcartees>(adresseEcartees, { signal: arret.signal }).then((r) => {
      setEcartees(r);
      setPremieres((p) => retenir(p, adresseEcartees, r));
    }).catch((e) => {
      if ((e as Error).name !== 'AbortError') dire(message(e), true);
    });
    return () => arret.abort();
  }, [adresseEcartees, tour, dire]);


  // Une passe qui finit, un stock ou une fiche qui change : la file se relit
  const signature = etat ? `${etat.en_cours}|${etat.tri_en_cours}|${etat.stock.offres}` : '';
  const vue = useRef(signature);
  useEffect(() => {
    if (vue.current && signature && vue.current !== signature) recharger();
    vue.current = signature;
  }, [signature, recharger]);
  useEffect(() => {
    window.addEventListener(OFFRE_CHANGEE, recharger);
    return () => window.removeEventListener(OFFRE_CHANGEE, recharger);
  }, [recharger]);

  const ajout = useOngletAjout({ admin, actif: estOuvert('ajout'), dire, relire: recharger, montrerIncomplet: (i) => {
    setIncomplet(i);
    ouvrir('profil-incomplet');
  } });
  const reglages = useOngletReglages({ admin, actif: estOuvert('reglages') || estOuvert('admin'), fermer, dire });

  const ouvrirOffre = useCallback((cle: string) => {
    setLigne(cle);
    ouvrir('fiche-offre', cle);
  }, [ouvrir]);
  const enDirect = useOngletDirect({ actif: admin && estOuvert('direct'), ouvrirFiche: ouvrirOffre });
  // Montré par aucune fenêtre, le profil à compléter s'oublie
  const incompletVu = estOuvert('profil-incomplet');
  useEffect(() => {
    if (!incompletVu) setIncomplet(null);
  }, [incompletVu]);
  // « Maintenant » de l'Activité mène ici avec ?panneau=direct
  useEffect(() => {
    if (!direct) return;
    if (admin) ouvrir('direct');
    // Une fois l'entrée d'historique posée, la vue oublie la demande
    const minuteur = setTimeout(() => {
      const vue = 'illusion/offres';
      window.history.replaceState({ page: vue }, '', `/${vue}`);
      useUIStore.setState({ page: vue });
    });
    return () => clearTimeout(minuteur);
  }, [direct, admin, ouvrir]);
  const ouvrirEntreprise = useCallback((s: string, cle?: string) => {
    if (cle) setLigne(cle);
    ouvrir('fiche-entreprise', s);
  }, [ouvrir]);

  // Les questions de la fiche entreprise se posent en barre à la place des outils
  const question = useQuestionsFiche();
  const sansQuestion = () => useFicheEntreprise.setState({ question: null });

  // Échap ferme la confirmation, sinon le panneau ; celle d'une carte, seule
  const { confirmer, fermerVider } = gestes;
  useEchap((e) => {
    if ((e.target as Element | null)?.closest?.('.confirmer')) return;
    if (confirmation) setConfirmation(null);
    else if (confirmer) fermerVider();
    else if (question) sansQuestion();
    else if (onglet) fermer();
  });

  // Gestes sur les candidatures : sélection, échecs et historique
  // « Tout » ne coche rien : il retient les décochées, le nombre en découle
  const { tout, ids } = selection;
  // Stable pour les lignes mémorisées : elle part de la sélection du moment
  const cocher = useCallback((cle: string, oui: boolean) => setSelection(({ tout: t, ids: i }) => {
    const suite = new Set(i);
    if (oui !== t) suite.add(cle);
    else suite.delete(cle);
    return { tout: t, ids: suite };
  }), []);
  const nChoisies = tout ? Math.max(0, total - ids.size) : ids.size;
  const agir = (faire: () => Promise<string>) => geste(async () => dire(await faire()), () => {
    setConfirmation(null);
    recharger();
  });
  const supprimer = () => agir(async () => {
    // « Tout » : le serveur relit la tuile, la recherche et les filtres
    const corps = tout ? { etape: choisie.etapes ?? choisie.cle, filtres: { ...filtres, q }, sauf: [...ids] } : { cles: [...ids] };
    const r = await appeler<{ offres: number; candidatures: number; fichiers: number; mails: number }>(tout ? '/vues/offres/supprimer-tout' : '/offres/supprimer', { methode: 'POST', corps });
    setSelection({ tout: false, ids: new Set() });
    return `${r.offres} offre(s) supprimée(s) : ${r.candidatures} candidature(s), ${r.fichiers} fichier(s), ${r.mails} mail(s) détaché(s).`;
  });
  const viderHistorique = () => agir(async () => `${(await appeler<{ efface: number }>('/candidatures/vider', { methode: 'POST' })).efface} candidature(s) effacée(s) de l'historique.`);
  const reprendre = () => agir(async () => `${(await appeler<{ reprises: number }>('/candidatures/echecs/reprendre', { methode: 'POST' })).reprises} offre(s) rendue(s) à la file.`);

  // Sur une passe d'écartées, tout sauf le profil se compte parmi elles
  const ecartes = motif ? ecartees?.groupes : undefined;
  const groupes: Groupes = { ...file?.groupes, ...ecartes, totaux: { ...file?.groupes?.totaux, ...ecartes?.totaux } };
  // Suggestions de la recherche : entreprises, intitulés et lieux, les plus vus d'abord
  const suggestions = (['entreprises', 'intitules', 'lieux'] as const).flatMap((m) => Object.entries(groupes[m] ?? {}))
    .filter(([v]) => v !== '-').sort((a, b) => b[1] - a[1]).map(([v]) => v);
  const changerFiltres = (modifs: Partial<Filtres>) => {
    setFiltres((f) => ({ ...f, ...modifs }));
    // Un profil choisi sur une passe d'écartées ramène à la file, seule rangée
    if (modifs.profil && motif) setPasse('');
  };
  // La date compte pour un filtre, ses deux bornes ensemble
  const nFiltres = [du || au, filtres.entreprise, filtres.intitule, filtres.lieu, filtres.profil, filtres.source].filter(Boolean).length;
  // Une liste par filtre : « Tous » et son total, puis chaque valeur et son nombre
  const choixFiltre = (cle: 'entreprise' | 'intitule' | 'lieu' | 'profil' | 'source', menu: Menu, libelle: string, tous: string, nom: (v: string) => string) => (
    <ChoixCherche id={`filtre-${cle}`} libelle={libelle} valeur={filtres[cle]} choisir={(v) => changerFiltres({ [cle]: v })}
      options={[{ valeur: '', nom: tous, n: groupes.totaux?.[menu] ?? 0 }, ...optionsGroupe(groupes[menu], filtres[cle], nom).map((o) => ({ valeur: o.valeur, nom: o.nom, n: o.compte }))]} />
  );
  const ongletFiltres: Onglet = {
    cle: 'filtres', titre: 'Filtres', label: 'Filtres des offres', groupe: 'filtres',
    corps: (
      <div className="section-f">
        <div className="grille-2">
          <ChampSaisie id="filtre-du" libelle="Du" type="date" value={du} max={au || undefined} onChange={(e) => changerFiltres({ du: e.target.value })} />
          <ChampSaisie id="filtre-au" libelle="Au" type="date" value={au} min={du || undefined} onChange={(e) => changerFiltres({ au: e.target.value })} />
        </div>
        {choixFiltre('entreprise', 'entreprises', 'Entreprise', 'Toutes', (v) => (v === '-' ? 'sans entreprise' : v))}
        {choixFiltre('intitule', 'intitules', 'Intitulé', 'Tous', (v) => (v === '-' ? 'sans intitulé' : v))}
        {choixFiltre('lieu', 'lieux', 'Lieu', 'Tous', (v) => (v === '-' ? 'sans lieu' : v))}
        {choixFiltre('profil', 'profils', 'Profil', 'Tous', (v) => (v === '-' ? 'automatique' : nomProfil(v)))}
        {choixFiltre('source', 'sources', 'Source', 'Toutes', (v) => (v === '-' ? 'sans source' : libelleSource(v)))}
      </div>
    ),
  };
  // Autre tuile : la liste s'efface, puis la nouvelle s'écrit en glyphes
  const passage = useRef<{ efface: Controle | null; ecrit: Controle | null; minuteur: number; aEcrire: boolean }>({ efface: null, ecrit: null, minuteur: 0, aEcrire: false });
  const arreterPassage = useCallback(() => {
    const p = passage.current;
    clearTimeout(p.minuteur);
    p.efface?.annuler();
    p.ecrit?.annuler();
    Object.assign(p, { efface: null, ecrit: null, aEcrire: false });
  }, []);
  useLayoutEffect(() => arreterPassage, [arreterPassage]);
  // Rechoisir la passe active la relâche : c'est un filtre, pas un onglet
  const choisir = (c: string) => {
    const montrer = () => {
      // La nouvelle liste se lit depuis son début
      defile.current?.scrollTo({ top: 0 });
      setPasse(c === passe ? '' : c);
    };
    arreterPassage();
    const p = passage.current;
    if (!defile.current || mouvementReduit()) return montrer();
    p.efface = effacer(defile.current, { duree: DUREES.effacer });
    p.minuteur = window.setTimeout(() => {
      p.aEcrire = true;
      montrer();
    }, DUREES.effacer);
  };
  // Lignes effacées : la nouvelle liste s'écrit dès qu'elle est lue
  useLayoutEffect(() => {
    const p = passage.current;
    if (!p.aEcrire || !lue || !defile.current) return;
    p.aEcrire = false;
    p.efface?.annuler();
    p.efface = null;
    p.ecrit = ecrire(defile.current, { duree: DUREES.contenu - DUREES.effacer });
  }, [passe, lue]);

  // L'admin a son onglet : les gestes sur le stock et les réglages du serveur
  const ongletAdmin: Onglet = {
    cle: 'admin', titre: 'Admin', label: 'Administration de la page Offres', admin: true, groupe: 'reglages',
    corps: (
      <>
        {gestes.barre}
        {confirmation === 'historique' && (
          <Confirmer question="Vider l'historique ?" admin detail={`Ses ${file?.statistiques?.total ?? 0} candidatures partent, les offres restent.`} action="Vider"
            occupe={occupe} onAnnuler={() => setConfirmation(null)} onConfirmer={() => void viderHistorique()} />
        )}
        <div className="section-f">
          <div className="gestes-admin" role="group" aria-label="Gestes sur le stock">
            <Action icone={ICONES.tag} title={gestes.titreTri} onClick={gestes.etiquettes}>{gestes.libelleTri}</Action>
            <Action icone={ICONES.vider} title="Toutes les offres du stock partent, les fiches entreprises restent" aria-haspopup="dialog" aria-expanded={confirmer} onClick={gestes.ouvrirVider}>Vider les offres</Action>
            <Action icone={ICONES.reprendre} title="Les offres dont la candidature a échoué retournent dans la file" disabled={occupe} onClick={() => void reprendre()}>Reprendre les échecs</Action>
            <Action icone={ICONES.vider} title="Les candidatures partent, les offres restent" aria-haspopup="dialog" aria-expanded={confirmation === 'historique'} onClick={() => setConfirmation('historique')}>Vider l&apos;historique</Action>
          </div>
        </div>
        {reglages.serveur.corps}
      </>
    ),
    pied: reglages.serveur.pied,
  };
  // Admin et Réglages vont ensemble ; les autres ne paraissent qu'ouverts
  const onglets: Onglet[] = [
    ...(admin ? [ongletAdmin] : []),
    reglages.onglet,
    ...[ongletFiltres, ajout, ...(admin ? [enDirect] : [])].filter((o) => estOuvert(o.cle)),
    ...(incomplet ? [ongletProfilIncomplet(incomplet, () => {
      setIncomplet(null);
      ouvrir('ajout');
    })] : []),
  ];
  const elements = {
    'fiche-offre': (cle: string) => ongletFicheOffre(cle, { ouvrirEntreprise: (s) => ouvrirEntreprise(s) }),
    'fiche-entreprise': (s: string) => ongletFicheEntreprise(s, { ouvrirOffre }),
  };
  const ouverte = (cle: string) => cle === ligne && (onglet === 'fiche-offre' || onglet === 'fiche-entreprise');

  return (
    <>
      <Fenetre id="offres" as="div" className="tableau" aria-label="Offres" titrePrise="Glisser pour détacher les offres">
        <div className="outils">
          <label className="recherche" title="Rechercher dans les offres">
            {ICONES.loupe}
            <ChampRecherche section="offres" suggestions={suggestions} valeur={saisie} changer={setSaisie} placeholder="Poste, entreprise, lieu…" aria-label="Rechercher dans les offres" />
          </label>
          <span className="espace" />
          <div className="actions" role="group" aria-label="Actions">
            <ActionSupprimer n={nChoisies} title={`Supprimer ${nChoisies} offre(s)`} aria-haspopup="dialog" disabled={!nChoisies} onClick={() => setConfirmation('supprimer')} />
            <ActionOnglet cle="filtres" icone={ICONES.filtres} title="Filtrer les offres : date, entreprise, intitulé, lieu, profil, source">
              {nFiltres ? `Filtres · ${nFiltres}` : 'Filtres'}
            </ActionOnglet>
            <ActionOnglet cle="ajout" plein iconeApres={ICONES.plus_pages} title="Ajouter une offre">
              Ajouter une offre
            </ActionOnglet>
            <ActionOnglet cle="reglages" txt={false} icone={ICONES.reglages} title="Réglages des candidatures" aria-label="Réglages des candidatures" />
          </div>
        </div>
        {confirmation === 'supprimer' && (
          <Confirmer question={`Supprimer ${nChoisies} offre${nChoisies > 1 ? 's' : ''} ?`} detail="Leurs dossiers sont effacés, leurs mails détachés." action="Supprimer"
            occupe={occupe} onAnnuler={() => setConfirmation(null)} onConfirmer={() => void supprimer()} />
        )}
        {question && <ConfirmerQuestion question={question} fermer={fermer} />}
        <Tuiles tuiles={tuiles} label="Parcours des offres : chaque tuile filtre le tableau" passe={choisie.cle} choisir={choisir} groupeActif={groupeActif} compte={compte} />
        <div className="defile" ref={defile}>
          <Tableau key={cheminTranche} plage={plage} hauteurVue={hauteurVue} motif={motif} total={total} lue={lue} lues={lues} lireTranche={lireTranche} passes={passes}
            choisie={choisie.cle} selection={selection} setSelection={setSelection} cocher={cocher} ouverte={ouverte} ouvrirOffre={ouvrirOffre} ouvrirEntreprise={ouvrirEntreprise} />
        </div>
        {avis}
      </Fenetre>
      <Panneau elements={elements} onglets={onglets} />
    </>
  );
}

// Une tuile : son nombre filtre le tableau ; son néon dit l'étape
type Tuile = { passe: Passe; libelle: string; classe?: string };

function Tuiles({ tuiles, label, passe, choisir, groupeActif, compte }: {
  tuiles: Tuile[]; label: string; passe: string; choisir: (cle: string) => void; groupeActif: boolean; compte: (p: Passe) => number;
}) {
  return (
    <div className="tuiles-o" role="group" aria-label={label}>
      <div className="grille-o">
        {tuiles.map((t) => (
          <div key={t.passe.cle} className={`tuile-o${t.classe ? ` ${t.classe}` : ''}${passe === t.passe.cle ? ' allumee' : ''}`}>
            <button type="button" className="tuile-choix" aria-pressed={passe === t.passe.cle} disabled={groupeActif && !!t.passe.motif} onClick={() => choisir(t.passe.cle)}>
              <span className="etiquette">{t.libelle}</span><b>{nombre(compte(t.passe))}</b>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
