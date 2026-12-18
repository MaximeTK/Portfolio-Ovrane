'use client';

import './offres.css';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useUIStore } from '@/lib/uiStore';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { useSondage } from '../../activite/sondage';
import { Fenetre, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { BoutonFermer, Confirmer, Panneau, type Onglet } from '../../dock/Panneau';
import { ConfirmerQuestion, initialesDe, ongletFicheEntreprise, useFicheEntreprise, useQuestionsFiche } from '../../partage/FicheEntreprise';
import { OFFRE_CHANGEE, ongletFicheOffre } from '../../partage/FicheOffre';
import { DUREES, ecrire, effacer, mouvementReduit, type Controle } from '../../partage/glyphes';
import type { ProprietesPage } from '../liste';
import { useEtatVeille, useGestesStock } from './commun';
import { ongletProfilIncomplet, useOngletAjout, useOngletDirect, useOngletReglages, type Incomplet } from './candidature';
import { useEchap, useGeste } from '../commun';
import { Action, ActionSupprimer } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { BarreOutils } from '../../elements/BarreOutils';
import { useOuvreur } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { Outdated } from '../../elements/Outdated';
import { ouvrable } from '../../elements/Case';
import { ChampSaisie } from '../../elements/Champ';
import { ChoixCherche, MenuCoches } from '../../elements/Menu';
import { dateUtc, jourMoisIso, libelleSource, message, nomProfil, optionsGroupe } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

// `titre_court` et `lieu_court` : la ligne ; le titre et le lieu entiers restent à la fiche
type OffreFile = {
  cle: string; entreprise_brute: string; entreprise_siren: string | null; titre: string; titre_court?: string;
  lieu: string; lieu_court?: string; source: string; publiee_le: string; etape: string; rattachement: string;
  raison: string; profil_cv: string; cv_auto: boolean; postule_le: string; fermee_le?: string | null;
};
// Un menu par colonne : chaque valeur et ses offres sous les autres filtres
// `totaux` : pour chaque menu, les offres sans son propre filtre
type Menu = 'sources' | 'profils' | 'entreprises' | 'intitules' | 'lieux';
type Groupes = Partial<Record<Menu | 'totaux', Record<string, number>>>;
type Filtres = { source: string; profil: string; entreprise: string; intitule: string; lieu: string; du: string; au: string };
type ReponseFile = { comptes: Record<string, number>; trouvees?: number; statistiques?: { total: number }; groupes: Groupes; offres: OffreFile[]; total_filtre: number };
type Ecartee = {
  cle: string; motif: string; detail: string; source: string; titre: string; titre_court?: string;
  entreprise: string; lieu: string; lieu_court?: string; publiee_le: string;
};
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
// Toute offre à laquelle on ne postule pas : chaque motif, dit sur sa ligne
const TOUS_MOTIFS = '*';
// Hors fenêtre se lit à part de la file : coché, il est seul
const HORS = 'fenetre';
const PASSES: Passe[] = [
  { cle: '', libelle: 'Total' },
  { cle: HORS, libelle: 'Hors fenêtre', motif: TOUS_MOTIFS },
  { cle: 'SOCLE', libelle: 'Socle', admin: true },
  { cle: 'A_POSTULER', libelle: 'En file' },
  { cle: 'A_LA_MAIN', libelle: 'À faire' },
  { cle: 'ENVOYEE', libelle: 'Envoyée' },
  // Une envoyée passe dans un seul état de son suivi, d'après son courrier
  { cle: 'ENTRETIEN', libelle: 'Entretien' },
  { cle: 'A_REPONDRE', libelle: 'À répondre' },
  { cle: 'REFUS', libelle: 'Refus' },
  { cle: 'RELANCEE', libelle: 'Relancée' },
  { cle: 'ECHEC', libelle: 'Échec' },
];
// Étapes de la file déjà comptées sous « Hors fenêtre », jamais en case à part
const ETAPES_HORS = ['INADAPTEE', 'ECARTEE', 'PERIMEE'];
// Le Total : les étapes de la file ; l'inadaptée n'est qu'hors fenêtre
const SANS_SOCLE = 'A_POSTULER,A_LA_MAIN,ENVOYEE,ENTRETIEN,A_REPONDRE,REFUS,RELANCEE,' +
  'ECHEC,ECARTEE,PERIMEE';
// Trouvées : les offres vues au dernier cycle de veille, comptées à part
const TROUVEES: Passe = { cle: 'TROUVEES', libelle: 'Trouvées' };
const base = (cle: string) => PASSES.find((p) => p.cle === cle)!;
const nombre = (n: number) => n.toLocaleString('fr-FR');
const CLASSE_ETAPE: Record<string, string> = {
  A_POSTULER: 'file', ENVOYEE: 'env', A_LA_MAIN: 'main', INADAPTEE: 'inad', ECHEC: 'ech', ECARTEE: 'eca', PERIMEE: 'eca',
  ENTRETIEN: 'entretien', A_REPONDRE: 'arep', REFUS: 'refus', RELANCEE: 'relancee',
};
// Pourquoi une offre n'a pas de fiche : infobulle de l'entreprise
const RAISONS: Record<string, string> = {
  rattachee: 'rattachée à une fiche', creee: "fiche créée depuis l'offre", inconnue: 'employeur introuvable dans Sirene',
  a_identifier: "employeur pas encore recherché (il l'est après l'envoi)", intermediaire: 'pas un employeur (cabinet, jobboard, mention générique)',
  hors_cible: 'hors cible (effectif, statut)',
};
const PREFIXE_BANNI = 'terme banni : ';
const libelleMotif = (m: string) => (m.startsWith(PREFIXE_BANNI) ? `terme banni « ${m.slice(PREFIXE_BANNI.length)} »` : m);
// Le néon d'un motif : orange l'inadaptée, rouge un terme banni, neutre le reste
const classeMotif = (m: string) => (m === 'Inadapté' ? 'inad' : m.startsWith(PREFIXE_BANNI) ? 'ech' : 'eca');

// Téléphone, mode fixe : la fiche ouverte prend toute la largeur de la liste
const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
const arbreOffres: ArbreDepart = (zone, style, { ecart, fixe }) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  if (fixe && window.matchMedia(TEL).matches) return { dir: 'row', enfants: [{ id: 'offres' }, { id: 'panneau' }], parts: [0, zone.w] };
  return { dir: 'row', enfants: [{ id: 'offres' }, { id: 'panneau' }], parts: [Math.max(zone.w - lp - ecart, 470), lp] };
};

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

// Une ligne ne se rend de nouveau que si son offre ou son état change
const pareilles = <P extends { o: object }>(a: P, b: P) =>
  (Object.keys(a) as (keyof P)[]).every((k) => (k === 'o' ? a.o === b.o || JSON.stringify(a.o) === JSON.stringify(b.o) : a[k] === b[k]));

// Une offre, de la file ou hors fenêtre : l'hexagone coche, la ligne ouvre sa fiche
// Hors fenêtre : son motif à la place de l'étape, sans profil ni chrono
const LigneOffre = memo(function LigneOffre({ i, o, etape, coche, ouverte, cocher, ouvrirOffre, ouvrirEntreprise }: {
  i: number; o: Ligne; etape: string; coche: boolean; ouverte: boolean; cocher: (cle: string, oui: boolean) => void;
  ouvrirOffre: (cle: string) => void; ouvrirEntreprise: (s: string, cle?: string) => void;
}) {
  const f = 'etape' in o ? o : null, e = 'etape' in o ? null : o;
  const entreprise = f ? f.entreprise_brute : e?.entreprise ?? '';
  const classe = f ? CLASSE_ETAPE[f.etape] ?? 'file' : classeMotif(e?.motif ?? '');
  return (
    <div data-rang={i} role="button" className={`ligne-o${coche ? ' coche' : ''}${ouverte ? ' ouverte' : ''}`}
      {...ouvrable('fiche-offre', o.cle, () => ouvrirOffre(o.cle))} aria-label={`${o.titre} chez ${entreprise} : ouvrir la fiche de l'offre`}>
      <button type="button" role="checkbox" aria-checked={coche} className={`hexa o-${classe}`} title="Sélectionner" aria-label={`Sélectionner ${o.titre}`}
        onClick={(ev) => {
          ev.stopPropagation();
          cocher(o.cle, !coche);
        }}>
        <span className="h-ini">{initialesDe(entreprise || o.titre || '?')}</span>{ICONES.coche}
      </button>
      <span className="o-offre">
        <span className="o-titre" title={o.titre}>{o.titre_court || o.titre || '—'}</span>
        {f?.entreprise_siren ? (
          <button type="button" className="o-ent" data-ouvre="fiche-entreprise" data-objet={f.entreprise_siren} title="Voir la fiche entreprise"
            onClick={(ev) => {
              ev.stopPropagation();
              ouvrirEntreprise(f.entreprise_siren!, f.cle);
            }}>{entreprise || '—'}</button>
        ) : <span className="o-ent" title={f ? RAISONS[f.rattachement] ?? f.rattachement : entreprise}>{entreprise || '—'}</span>}
      </span>
      <span className="o-meta">
        <span className="o-date">{jourMoisIso(o.publiee_le)}{f && <Outdated fermee={f.fermee_le} />}</span>
        <span className="o-lieu" title={o.lieu || undefined}>{o.lieu_court || o.lieu || '—'}</span>
        <span className="o-src">{libelleSource(o.source)}</span>
      </span>
      {f && <span className="o-profil">{nomProfil(f.profil_cv) || (f.cv_auto ? 'automatique' : '—')}</span>}
      <span className="o-etat col-etat">
        <span className={`eo ${f ? CLASSE_ETAPE[f.etape] ?? '' : classe}`} title={(f ? f.raison : e?.detail) || undefined}>{etape}</span>
        {f?.postule_le && <span className="o-chrono" title="Temps écoulé depuis l'envoi : jours:heures:minutes:secondes"><Chrono iso={f.postule_le} /></span>}
      </span>
    </div>
  );
}, pareilles);

type Selection = { tout: boolean; ids: Set<string> };

// Liste virtuelle : défiler ne rend qu'elle, pas toute la page
function Tableau({ plage, hauteurVue, motif, total, lue, lues, lireTranche, passes, choisie, selection, cocher, ouverte, ouvrirOffre, ouvrirEntreprise }: {
  plage: React.RefObject<{ t0: number; t1: number }>; hauteurVue: React.RefObject<number>; motif?: string; total: number;
  lue: ReponseFile | ReponseEcartees | null; lues: Record<number, Ligne[]>; lireTranche: (k: number) => void; passes: Passe[]; choisie: string;
  selection: Selection; cocher: (cle: string, oui: boolean) => void; ouverte: (cle: string) => boolean;
  ouvrirOffre: (cle: string) => void; ouvrirEntreprise: (s: string, cle?: string) => void;
}) {
  const liste = useRef<HTMLDivElement>(null);
  // Hauteur réelle d'une ligne, mesurée au rendu
  const [hauteur, setHauteur] = useState(hauteurVue.current);
  const [ecran, setEcran] = useState({ haut: 0, rang: 0 });
  // Le défileur, parent de la liste : sa référence n'est pas encore posée
  const mesurer = useCallback(() => {
    const el = liste.current?.parentElement;
    if (!el) return;
    // Sa barre de défilement rétrécit les lignes : la tête des colonnes la suit
    el.parentElement?.style.setProperty('--gouttiere', `${el.offsetWidth - el.clientWidth}px`);
    // Un rendu par PAS lignes franchies, pas un par pixel défilé
    const rang = Math.floor(el.scrollTop / hauteur), haut = el.clientHeight;
    setEcran((v) => (Math.abs(v.rang - rang) < PAS && v.haut === haut ? v : { haut, rang }));
  }, [hauteur]);
  useLayoutEffect(() => {
    const el = liste.current?.parentElement;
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
  // Remesurée quand des lignes arrivent ou que l'autre liste prend la place
  useLayoutEffect(() => {
    const h = liste.current?.querySelector('[data-rang]')?.getBoundingClientRect().height;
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

  return (
    <div ref={liste} className="lignes-o">
      {premiere > 0 && <div className="espaceur" aria-hidden="true" style={{ height: premiere * hauteur }} />}
      {rangs.map((i) => {
        const o = ligneDe(i);
        // Une tranche pas encore arrivée : des lignes vides de même hauteur
        if (!o) return <div key={`attente-${i}`} className="ligne-o attente" aria-hidden="true" style={{ height: hauteur }} />;
        const etape = !('etape' in o) ? libelleMotif(o.motif)
          : passes.find((p) => p.cle === o.etape)?.libelle ?? (o.etape === 'PERIMEE' ? 'Hors délai' : o.etape);
        return (
          <LigneOffre key={`${i}|${o.cle}`} i={i} o={o} etape={etape} coche={cochee(o.cle)} ouverte={ouverte(o.cle)}
            cocher={cocher} ouvrirOffre={ouvrirOffre} ouvrirEntreprise={ouvrirEntreprise} />
        );
      })}
      {derniere < total && <div className="espaceur" aria-hidden="true" style={{ height: (total - derniere) * hauteur }} />}
      {lue && !total && (
        <p className="vide-liste">{motif ? 'Aucune offre écartée à cette passe.' : choisie ? 'Aucune offre à cette passe.' : 'Aucune offre : démarrez la veille pour en ramener.'}</p>
      )}
    </div>
  );
}

export default function PageOffres({ compte, recherche }: ProprietesPage) {
  // Sans minimum sur téléphone : la liste s'efface derrière la fiche ouverte
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  const adresse = new URLSearchParams(recherche);
  return (
    <PageDock id="offres" principal="offres" arbre={arbreOffres} fenetres={{ offres: { mini: [tel ? 0 : 470, 220] } }} panneau={null}>
      <Offres admin={compte.admin} direct={adresse.get('panneau') === 'direct'} etape={adresse.get('etape')} />
    </PageDock>
  );
}

// `etape` : la tuile demandée par l'adresse (tableau de bord), sinon la dernière
function Offres({ admin, direct, etape }: { admin: boolean; direct: boolean; etape: string | null }) {
  const { onglet, objet, ouvrir, estOuvert, fermer } = usePanneau();
  const ouvreur = useOuvreur();
  const { dire, vue: avis } = useAvis();
  // Sélection : `tout` coché, `ids` en sont les exceptions ; sinon les cochées
  const [selection, setSelection] = useState<{ tout: boolean; ids: Set<string> }>(() => ({ tout: false, ids: new Set() }));
  const [confirmation, setConfirmation] = useState<'supprimer' | 'historique' | null>(null);
  const [incomplet, setIncomplet] = useState<Incomplet | null>(null);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  // Ce qui a été lu et choisi reste d'une visite à l'autre, relu en arrière-plan
  // `etats` : les états cochés au menu ; aucun, le Total
  const [etats, setEtats] = useState<string[]>(() => (etape ? [etape] : repris<string[]>('offres:etats', [])));
  // Le menu suit chaque clic ; la liste ne change qu'une fois l'ancienne effacée
  const [coches, setCoches] = useState(etats);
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
  useGarder('offres', { etats, filtres, q, file, ecartees, premieres, tranches }, true);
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
  const passes: Passe[] = [
    { ...PASSES[0], etapes: admin ? `SOCLE,${SANS_SOCLE}` : SANS_SOCLE },
    ...PASSES.slice(1).filter((p) => (admin || !p.admin) && (!groupeActif || !p.motif)),
    ...Object.keys(file?.comptes ?? {}).filter((e) => !ETAPES_HORS.includes(e) && !PASSES.some((p) => p.cle === e))
      .map((e) => ({ cle: e, libelle: e })),
  ];
  // Les états du menu : chacun filtre la liste, son néon dit l'étape
  const tuiles: Tuile[] = [
    { passe: TROUVEES, libelle: 'Trouvées', classe: 't-blanc' },
    { passe: base(HORS), libelle: 'Hors fenêtre', classe: 't-orange' },
    { passe: base('A_POSTULER'), libelle: 'En file', classe: 't-offres' },
    { passe: base('ECHEC'), libelle: 'Échecs', classe: 't-rouge' },
    { passe: base('ENVOYEE'), libelle: 'Envoyées', classe: 't-envoi' },
    { passe: base('A_LA_MAIN'), libelle: 'À faire', classe: 't-faire' },
    { passe: base('ENTRETIEN'), libelle: 'Entretien', classe: 't-entretien' },
    { passe: base('A_REPONDRE'), libelle: 'À répondre', classe: 't-arep' },
    { passe: base('REFUS'), libelle: 'Refus', classe: 't-refus' },
    { passe: base('RELANCEE'), libelle: 'Relancée', classe: 't-relance' },
  ];
  // Le menu est le seul filtre d'étape : un état gardé d'avant ne vaut plus
  // Cochés, leurs étapes s'unissent ; Hors fenêtre lit ses écartées, seul
  const cochees = tuiles.filter((t) => etats.includes(t.passe.cle));
  const choisie: Passe = cochees.some((t) => t.passe.motif) ? base(HORS) : cochees.length ? {
    cle: cochees.map((t) => t.passe.cle).join(','), libelle: '',
    etapes: cochees.map((t) => t.passe.etapes ?? t.passe.cle).join(','),
  } : passes[0];
  const motif = choisie.motif;

  // La liste montrée lit sa première tranche avec les décomptes ; l'autre, 10 lignes
  const { profil: _profil, ...sansProfil } = filtres;
  const { du, au } = filtres;
  const critereFile = new URLSearchParams({ etape: motif ? '' : choisie.etapes ?? choisie.cle, ...filtres, q }).toString();
  // Les écartées n'ont pas de profil : les autres filtres les resserrent
  const critereEcartees = new URLSearchParams({ motif: motif === TOUS_MOTIFS ? '' : motif ?? '', q, ...sansProfil }).toString();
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

  // Tranches à l'écran et hauteur de ligne, tenues à jour par la liste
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
  // Une lecture de la file à la fois : le sondage attend celle en vol
  const lectureFile = useRef<{ adresse: string; arret: AbortController; fin: Promise<void> }>(null);
  const lireFile = useCallback(() => {
    if (lectureFile.current?.adresse === adresseFile) return lectureFile.current.fin;
    const arret = new AbortController();
    const fin = appeler<ReponseFile>(adresseFile, { signal: arret.signal }).then((r) => {
      setFile(r);
      setPremieres((p) => retenir(p, adresseFile, r));
    }).catch((e) => {
      if ((e as Error).name !== 'AbortError') dire(message(e), true);
    }).finally(() => {
      if (lectureFile.current?.arret === arret) lectureFile.current = null;
    });
    lectureFile.current = { adresse: adresseFile, arret, fin };
    return fin;
  }, [adresseFile, dire]);
  // Autre liste, geste ou départ : la lecture en vol s'annule
  useEffect(() => {
    void lireFile();
    return () => {
      lectureFile.current?.arret.abort();
      lectureFile.current = null;
    };
  }, [lireFile, tour]);
  // Toutes les 5 s, la file relit ses décomptes et ses seules tranches à l'écran
  useSondage(() => {
    for (let k = Math.max(1, plage.current.t0); k <= plage.current.t1; k += 1) lireTranche(k);
    return lireFile();
  }, 5000, !motif);
  // Les écartées ne se lisent que hors fenêtre : le menu ne les compte plus
  useEffect(() => {
    if (!motif) return;
    const arret = new AbortController();
    appeler<ReponseEcartees>(adresseEcartees, { signal: arret.signal }).then((r) => {
      setEcartees(r);
      setPremieres((p) => retenir(p, adresseEcartees, r));
    }).catch((e) => {
      if ((e as Error).name !== 'AbortError') dire(message(e), true);
    });
    return () => arret.abort();
  }, [adresseEcartees, motif, tour, dire]);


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
  const reglages = useOngletReglages({ admin, actif: estOuvert('reglages') || estOuvert('admin') });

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
    if (modifs.profil && motif) {
      setEtats([]);
      setCoches([]);
    }
  };
  // La date compte pour un filtre, ses deux bornes ensemble
  const nFiltres = [du || au, filtres.entreprise, filtres.intitule, filtres.lieu, filtres.profil, filtres.source].filter(Boolean).length;
  // Une liste par filtre : « Tous » et son total, puis chaque valeur et son nombre
  const choixFiltre = (cle: 'entreprise' | 'intitule' | 'lieu' | 'profil' | 'source', menu: Menu, libelle: string, tous: string, nom: (v: string) => string) => (
    <ChoixCherche id={`filtre-${cle}`} libelle={libelle} valeur={filtres[cle]} choisir={(v) => changerFiltres({ [cle]: v })}
      options={[{ valeur: '', nom: tous, n: groupes.totaux?.[menu] ?? 0 }, ...optionsGroupe(groupes[menu], filtres[cle], nom).map((o) => ({ valeur: o.valeur, nom: o.nom, n: o.compte }))]} />
  );
  // Filtres en dialogue serré : deux champs par rangée si la place le permet
  const ongletFiltres: Onglet = {
    cle: 'filtres', titre: 'Filtres', label: 'Filtres des offres', groupe: 'filtres',
    corps: (
      <div className="section-f filtres-o">
        <ChampSaisie id="filtre-du" libelle="Du" type="date" value={du} max={au || undefined} onChange={(e) => changerFiltres({ du: e.target.value })} />
        <ChampSaisie id="filtre-au" libelle="Au" type="date" value={au} min={du || undefined} onChange={(e) => changerFiltres({ au: e.target.value })} />
        {choixFiltre('entreprise', 'entreprises', 'Entreprise', 'Toutes', (v) => (v === '-' ? 'sans entreprise' : v))}
        {choixFiltre('intitule', 'intitules', 'Intitulé', 'Tous', (v) => (v === '-' ? 'sans intitulé' : v))}
        {choixFiltre('lieu', 'lieux', 'Lieu', 'Tous', (v) => (v === '-' ? 'sans lieu' : v))}
        {choixFiltre('profil', 'profils', 'Profil', 'Tous', (v) => (v === '-' ? 'automatique' : nomProfil(v)))}
        {choixFiltre('source', 'sources', 'Source', 'Toutes', (v) => (v === '-' ? 'sans source' : libelleSource(v)))}
      </div>
    ),
  };
  // Autres états : la liste s'efface, puis la nouvelle s'écrit en glyphes
  const passage = useRef<{ efface: Controle | null; ecrit: Controle | null; minuteur: number; aEcrire: boolean }>({ efface: null, ecrit: null, minuteur: 0, aEcrire: false });
  const arreterPassage = useCallback(() => {
    const p = passage.current;
    clearTimeout(p.minuteur);
    p.efface?.annuler();
    p.ecrit?.annuler();
    Object.assign(p, { efface: null, ecrit: null, aEcrire: false });
  }, []);
  useLayoutEffect(() => arreterPassage, [arreterPassage]);
  const choisir = (suite: string[]) => {
    const montrer = () => {
      // La nouvelle liste se lit depuis son début
      defile.current?.scrollTo({ top: 0 });
      setEtats(suite);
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
  }, [etats, lue]);
  // Hors fenêtre coché décoche les autres états, et l'inverse
  const basculer = (c: string) => {
    const suite = coches.includes(c) ? coches.filter((x) => x !== c) : c === HORS ? [c] : [...coches.filter((x) => x !== HORS), c];
    setCoches(suite);
    choisir(suite);
  };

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
  // La ligne de la fiche montrée, suivie par Précédente et Suivante
  const ouverte = (cle: string) => (onglet === 'fiche-offre' ? cle === objet : onglet === 'fiche-entreprise' && cle === ligne);
  const reglagesOuverts = onglet === 'reglages' || onglet === 'admin';

  return (
    <>
      <Fenetre id="offres" as="div" className="tableau" aria-label="Offres" titrePrise="Glisser pour détacher les offres">
        <BarreOutils recherche={{ section: 'offres', suggestions, valeur: saisie, changer: setSaisie, placeholder: 'Poste, entreprise, lieu…', 'aria-label': 'Rechercher dans les offres' }}
          filtre={(
            <MenuCoches lib="État" titre="États des offres" coches={coches} basculer={basculer}
              valeur={tuiles.filter((t) => coches.includes(t.passe.cle)).map((t) => t.libelle).join(', ') || 'Tous'}
              choix={tuiles.map((t) => ({ cle: t.passe.cle, libelle: t.libelle, classe: t.classe, disabled: groupeActif && !!t.passe.motif }))} />
          )}
          ajout={{ libelle: 'Ajouter une offre', title: 'Ajouter une offre', 'aria-haspopup': 'dialog', 'aria-expanded': estOuvert('ajout'), ...ouvreur('ajout') }}>
          <Action icone={ICONES.filtres} allume={estOuvert('filtres') || nFiltres > 0} aria-haspopup="dialog" aria-expanded={estOuvert('filtres')}
            title={nFiltres ? `Filtres · ${nFiltres}` : 'Filtres'} aria-label="Filtres" {...ouvreur('filtres')} />
          <Action icone={ICONES.reglages} allume={reglagesOuverts} aria-pressed={reglagesOuverts} title="Réglages des candidatures" aria-label="Réglages des candidatures"
            onClick={() => (reglagesOuverts ? fermer() : ouvrir('reglages'))} />
        </BarreOutils>
        {confirmation === 'supprimer' && (
          <Confirmer question={`Supprimer ${nChoisies} offre${nChoisies > 1 ? 's' : ''} ?`} detail="Leurs dossiers sont effacés, leurs mails détachés." action="Supprimer"
            occupe={occupe} onAnnuler={() => setConfirmation(null)} onConfirmer={() => void supprimer()} />
        )}
        {question && <ConfirmerQuestion question={question} fermer={fermer} />}
        <div className={`liste-o${motif ? ' ecartees' : ''}`}>
          {nChoisies > 0 && (
            <div className="bande-sel" role="group" aria-label="Sélection">
              <span className="bs-n">{nombre(nChoisies)} sélectionnée{nChoisies > 1 ? 's' : ''}</span>
              {!tout && <Action className="bs-tout" onClick={() => setSelection({ tout: true, ids: new Set() })}>Tout sélectionner</Action>}
              <ActionSupprimer n={nChoisies} title={`Supprimer ${nChoisies} offre(s)`} aria-haspopup="dialog" onClick={() => setConfirmation('supprimer')} />
              <BoutonFermer titre="Tout désélectionner" onClick={() => setSelection({ tout: false, ids: new Set() })} />
            </div>
          )}
          <div className="lignes-tete">
            <button type="button" role="checkbox" aria-checked={tout && !ids.size} className="hexa o-tout" title="Tout sélectionner" aria-label="Tout sélectionner"
              onClick={() => setSelection({ tout: !(tout && !ids.size), ids: new Set() })}>{ICONES.coche}</button>
            <span>Offre</span><span>Date</span><span>Lieu</span>{!motif && <span className="t-profil">Profil</span>}<span>Source</span>
            <span className="col-etat">{motif ? 'Motif' : 'Étape'}</span>
          </div>
          <div className="defile" ref={defile}>
            <Tableau key={cheminTranche} plage={plage} hauteurVue={hauteurVue} motif={motif} total={total} lue={lue} lues={lues} lireTranche={lireTranche} passes={passes}
              choisie={choisie.cle} selection={selection} cocher={cocher} ouverte={ouverte} ouvrirOffre={ouvrirOffre} ouvrirEntreprise={ouvrirEntreprise} />
          </div>
        </div>
        {avis}
      </Fenetre>
      <Panneau elements={elements} onglets={onglets} />
    </>
  );
}

// Une tuile : son nombre filtre la liste ; son néon dit l'étape
export type Tuile = { passe: Passe; libelle: string; classe?: string };

// Les tuiles d'Offres, reprises par le tableau de bord
export function Tuiles({ tuiles, label, passe, choisir, groupeActif, compte }: {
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
