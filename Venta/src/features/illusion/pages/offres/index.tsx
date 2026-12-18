'use client';

import './offres.css';
import {
  Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore,
} from 'react';
import { useUIStore } from '@/lib/uiStore';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { useSondage } from '../../activite/sondage';
import { Fenetre, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { Confirmer, Panneau, type Onglet } from '../../dock/Panneau';
import { ConfirmerQuestion, initialesDe, ongletFicheEntreprise, useFicheEntreprise, useQuestionsFiche } from '../../partage/FicheEntreprise';
import { OFFRE_CHANGEE, ongletFicheOffre } from '../../partage/FicheOffre';
import { DUREES, ecrire, effacer, mouvementReduit, type Controle } from '../../partage/glyphes';
import type { ProprietesPage } from '../liste';
import { useEtatVeille, useGestesStock } from './commun';
import { ongletProfilIncomplet, useOngletAjout, useOngletDirect, useOngletReglages, type Incomplet } from './candidature';
import { useEchap, useGeste } from '../commun';
import { Action } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { BarreOutils, BarreSelection } from '../../elements/BarreOutils';
import { useOuvreur } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { ouvrable } from '../../elements/Case';
import { ChampSaisie } from '../../elements/Champ';
import { ChoixCherche, MenuFiltre } from '../../elements/Menu';
import { dateUtc, jourMoisIso, libelleSource, message, nomProfil, optionsGroupe } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

// `titre_court` et `lieu_court` : la ligne ; le titre et le lieu entiers restent à la fiche
type OffreFile = {
  cle: string; entreprise_brute: string; entreprise_siren: string | null; titre: string; titre_court?: string;
  lieu: string; lieu_court?: string; source: string; publiee_le: string; etape: string; rattachement: string;
  raison: string; profil_cv: string; cv_auto: boolean; postule_le: string;
};
// Un menu par colonne : chaque valeur et ses offres sous les autres filtres
// `totaux` : pour chaque menu, les offres sans son propre filtre
type Menu = 'sources' | 'profils' | 'entreprises' | 'intitules' | 'lieux';
type Groupes = Partial<Record<Menu | 'totaux', Record<string, number>>>;
type Filtres = { source: string; profil: string; entreprise: string; intitule: string; lieu: string; du: string; au: string };
// Une partie de la liste séparée : sa clé et ses offres, dans l'ordre de toute la liste
type Partie = { cle: string; n: number };
type ReponseFile = {
  comptes: Record<string, number>; trouvees?: number; fenetre?: number;
  statistiques?: { total: number }; groupes: Groupes; offres: OffreFile[]; total_filtre: number;
  parties?: Partie[];
};
type Ecartee = {
  cle: string; motif: string; detail: string; source: string; titre: string; titre_court?: string;
  entreprise: string; lieu: string; lieu_court?: string; publiee_le: string;
};
type ReponseEcartees = {
  resume: { par_motif: Record<string, number> }; groupes?: Groupes; offres: Ecartee[];
  total_filtre: number; parties?: Partie[];
};
type Ligne = OffreFile | Ecartee;
// Lignes lues par demande au défilement ; lignes rendues au-delà de l'écran
const TRANCHE = 50;
const MARGE = 8;
// Un rendu toutes les quatre lignes franchies : la marge couvre l'écart
const PAS = 4;
// Hauteur d'un titre de partie, la même qu'en CSS
const TETE = 44;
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

// Une passe des tuiles du tableau de bord ; un motif la ferme sous un profil
type Passe = { cle: string; libelle: string; motif?: string; etapes?: string; admin?: boolean };
// Hors fenêtre se lit à part de la file : les écartées et leur motif
const HORS = 'fenetre';
// Le Total : les étapes de la file ; l'inadaptée n'est qu'hors fenêtre
const SANS_SOCLE = 'A_POSTULER,A_LA_MAIN,ENVOYEE,ENTRETIEN,A_REPONDRE,REFUS,RELANCEE,' +
  'ECHEC,ECARTEE,PERIMEE';
// Un onglet à la fois : le Total, puis chaque état avec le néon de son étape
const ONGLETS = [
  { cle: '', libelle: 'Total', classe: '' },
  { cle: 'TROUVEES', libelle: 'Trouvées', classe: 'o-blanc' },
  { cle: HORS, libelle: 'Hors fenêtre', classe: 'o-inad' },
  { cle: 'A_POSTULER', libelle: 'En file', classe: 'o-file' },
  { cle: 'ECHEC', libelle: 'Échecs', classe: 'o-ech' },
  { cle: 'ENVOYEE', libelle: 'Envoyées', classe: 'o-env' },
  { cle: 'A_LA_MAIN', libelle: 'À faire', classe: 'o-main' },
  { cle: 'ENTRETIEN', libelle: 'Entretien', classe: 'o-entretien' },
  { cle: 'A_REPONDRE', libelle: 'À répondre', classe: 'o-arep' },
  { cle: 'REFUS', libelle: 'Refus', classe: 'o-refus' },
  { cle: 'RELANCEE', libelle: 'Relancée', classe: 'o-relancee' },
];
// L'étape d'une ligne ; une étape imprévue garde son code
const ETAPES: Record<string, string> = {
  SOCLE: 'Socle', A_POSTULER: 'En file', A_LA_MAIN: 'À faire', ENVOYEE: 'Envoyée',
  ENTRETIEN: 'Entretien', A_REPONDRE: 'À répondre', REFUS: 'Refus', RELANCEE: 'Relancée',
  ECHEC: 'Échec', PERIMEE: 'Hors délai',
};
// Séparer par : un titre par partie ; « Aucun » rend une seule liste
type Separation = 'date' | 'source' | 'profil' | 'lieu' | 'aucun';
const SEPARATIONS: { cle: Separation; libelle: string }[] = [
  { cle: 'date', libelle: 'Date' }, { cle: 'source', libelle: 'Source' },
  { cle: 'profil', libelle: 'Profil' }, { cle: 'lieu', libelle: 'Lieu' },
  { cle: 'aucun', libelle: 'Aucun' },
];
// Par ordre : la date de publication, sur toute la liste
type Ordre = 'desc' | 'asc';
const ORDRES: { cle: Ordre; libelle: string }[] = [
  { cle: 'desc', libelle: 'Plus récentes' }, { cle: 'asc', libelle: 'Plus anciennes' },
];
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
// Le titre d'un jour : « Aujourd'hui », « Hier », sinon le jour en toutes lettres
const nomDuJour = (cle: string): [string, string] => {
  if (!cle) return ['Sans date', ''];
  const [a, m, j] = cle.split('-').map(Number), d = new Date(a, m - 1, j), auj = new Date();
  const minuit = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate());
  const ecart = Math.round((minuit.getTime() - d.getTime()) / 86_400_000);
  const annee = a === auj.getFullYear() ? {} : { year: 'numeric' as const };
  const long = d.toLocaleDateString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', ...annee,
  });
  if (ecart === 0) return ["Aujourd'hui", long];
  if (ecart === 1) return ['Hier', long];
  return [long[0].toUpperCase() + long.slice(1), ''];
};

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
      <span className="o-date">{jourMoisIso(o.publiee_le)}</span>
      <span className="o-lieu" title={o.lieu || undefined}>{o.lieu_court || o.lieu || '—'}</span>
      <span className="o-src">{libelleSource(o.source)}</span>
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
// Séparée, chaque partie a son titre, collé en haut tant qu'elle défile
function Tableau({
  plage, hauteurVue, hors, total, lue, lues, lireTranche, choisie, selection, cocher, ouverte,
  ouvrirOffre, ouvrirEntreprise, replies, basculer, nomPartie,
}: {
  plage: React.RefObject<{ t0: number; t1: number }>; hauteurVue: React.RefObject<number>;
  hors: boolean; total: number; lue: ReponseFile | ReponseEcartees | null;
  lues: Record<number, Ligne[]>;
  lireTranche: (k: number) => void; choisie: string; selection: Selection;
  cocher: (cle: string, oui: boolean) => void; ouverte: (cle: string) => boolean;
  ouvrirOffre: (cle: string) => void; ouvrirEntreprise: (s: string, cle?: string) => void;
  replies: Set<string>; basculer: (cle: string) => void;
  nomPartie: (cle: string) => [string, string];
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
  }, [hauteur, hauteurVue, hors, lue, lues]);
  // Parties : un titre puis ses lignes ; sans séparation, une seule, sans titre
  const groupes = lue?.parties ?? [];
  type Bloc = Partie & {
    titre: boolean; depliee: boolean; rang: number; y: number; lignes: number;
  };
  const parties: (Bloc & { fin: number })[] = [];
  for (const g of groupes.length ? groupes : [{ cle: '', n: total }]) {
    const avant = parties[parties.length - 1];
    const titre = groupes.length > 0, depliee = !titre || !replies.has(g.cle);
    const y = avant?.fin ?? 0, lignes = y + (titre ? TETE : 0);
    const fin = lignes + (depliee ? g.n * hauteur : 0);
    parties.push({ ...g, titre, depliee, rang: avant ? avant.rang + avant.n : 0, y, lignes, fin });
  }
  // Ce qui existe : l'écran et quelques lignes de part et d'autre ; `j0`, `j1` : ses lignes
  const haut0 = (ecran.rang - MARGE) * hauteur, bas0 = (ecran.rang + MARGE) * hauteur + ecran.haut;
  const vues = parties.filter((p) => p.fin > haut0 && p.y < bas0).map((p) => {
    const j0 = Math.max(0, Math.floor((haut0 - p.lignes) / hauteur));
    const j1 = p.depliee ? Math.max(j0, Math.min(p.n, Math.ceil((bas0 - p.lignes) / hauteur))) : j0;
    // Un titre se rend dès qu'une de ses lignes se voit : il reste collé en haut
    const fin = j1 > j0 ? p.lignes + j1 * hauteur : p.lignes;
    return { ...p, j0, j1, debut: p.titre ? p.y : p.lignes + j0 * hauteur, fin };
  });
  const debut = vues[0]?.debut ?? 0;
  const reste = (parties[parties.length - 1]?.fin ?? 0) - (vues[vues.length - 1]?.fin ?? 0);
  const rangsVus = vues.filter((p) => p.j1 > p.j0), dernier = rangsVus[rangsVus.length - 1];
  const t0 = rangsVus.length ? Math.floor((rangsVus[0].rang + rangsVus[0].j0) / TRANCHE) : 0;
  const t1 = dernier ? Math.floor((dernier.rang + dernier.j1 - 1) / TRANCHE) : -1;
  const ligneDe = (i: number) => (i < TRANCHE ? lue?.offres[i] : lues[Math.floor(i / TRANCHE)]?.[i % TRANCHE]);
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
  // Une ligne garde la clé de son offre d'une lecture à l'autre ; un doublon, son rang
  const rendues = new Set<string>();
  const rangee = (i: number) => {
    const o = ligneDe(i);
    // Une tranche pas encore arrivée : des lignes vides de même hauteur
    if (!o) {
      const style = { height: hauteur };
      return (
        <div key={`attente-${i}`} className="ligne-o attente" aria-hidden="true" style={style} />
      );
    }
    const cle = rendues.has(o.cle) ? `${o.cle}|${i}` : o.cle;
    rendues.add(o.cle);
    const etape = 'etape' in o ? ETAPES[o.etape] ?? o.etape : libelleMotif(o.motif);
    return (
      <LigneOffre key={cle} i={i} o={o} etape={etape} coche={cochee(o.cle)} ouverte={ouverte(o.cle)}
        cocher={cocher} ouvrirOffre={ouvrirOffre} ouvrirEntreprise={ouvrirEntreprise} />
    );
  };

  return (
    <div ref={liste} className="lignes-o">
      {debut > 0 && <div className="espaceur" aria-hidden="true" style={{ height: debut }} />}
      {vues.map((p) => {
        const lignes = Array.from({ length: p.j1 - p.j0 }, (_, j) => rangee(p.rang + p.j0 + j));
        if (!p.titre) return <Fragment key="§liste">{lignes}</Fragment>;
        const [lib, sous] = nomPartie(p.cle);
        return (
          <section key={p.cle} className="partie-o" aria-label={lib}>
            <button type="button" className="partie-tete" aria-expanded={p.depliee}
              onClick={() => basculer(p.cle)}>
              {ICONES.chevron}<b>{lib}</b>{sous && <span className="partie-sous">{sous}</span>}
              <span className="partie-n">{nombre(p.n)}</span>
            </button>
            {p.j0 > 0 && p.j1 > p.j0 && (
              <div className="espaceur" aria-hidden="true" style={{ height: p.j0 * hauteur }} />
            )}
            {lignes}
          </section>
        );
      })}
      {reste > 0 && <div className="espaceur" aria-hidden="true" style={{ height: reste }} />}
      {lue && !total && (
        <p className="vide-liste">
          {hors ? 'Aucune offre hors fenêtre.' : choisie ? 'Aucune offre à cet état.'
            : 'Aucune offre : démarrez la veille pour en ramener.'}
        </p>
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

// `etape` : l'onglet demandé par l'adresse (tableau de bord), sinon le dernier
function Offres({ admin, direct, etape: demandee }: {
  admin: boolean; direct: boolean; etape: string | null;
}) {
  const { onglet, objet, ouvrir, estOuvert, fermer } = usePanneau();
  const ouvreur = useOuvreur();
  const { dire, vue: avis } = useAvis();
  // Sélection : `tout` coché, `ids` en sont les exceptions ; sinon les cochées
  const [selection, setSelection] = useState<{ tout: boolean; ids: Set<string> }>(() => ({ tout: false, ids: new Set() }));
  const [confirmation, setConfirmation] = useState<'supprimer' | 'historique' | null>(null);
  const [incomplet, setIncomplet] = useState<Incomplet | null>(null);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  // Ce qui a été lu et choisi reste d'une visite à l'autre, relu en arrière-plan
  // Un onglet inconnu, gardé d'avant, ramène au Total
  const [etape, setEtape] = useState(() => {
    const voulue = demandee ?? repris('offres:etape', '');
    return ONGLETS.some((o) => o.cle === voulue) ? voulue : '';
  });
  const [separer, setSeparer] = useState(() => repris<Separation>('offres:separer', 'date'));
  const [ordre, setOrdre] = useState<Ordre>(() => repris<Ordre>('offres:ordre', 'desc'));
  // Parties repliées de la liste séparée
  const [replies, setReplies] = useState<Set<string>>(new Set());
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
  useGarder('offres', {
    etape, separer, ordre, filtres, q, file, ecartees, premieres, tranches,
  }, true);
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

  // Sous un profil, Hors fenêtre se ferme : ses écartées n'en ont pas
  const groupeActif = !!filtres.profil;
  const hors = etape === HORS;
  const totales = admin ? `SOCLE,${SANS_SOCLE}` : SANS_SOCLE;
  // Une écartée n'a pas de profil : séparées par lui, elles ne le sont pas
  const separation = hors && separer === 'profil' ? 'aucun' : separer;

  // La liste montrée lit sa première tranche avec les décomptes ; hors fenêtre, 10 lignes
  const { profil: _profil, ...sansProfil } = filtres;
  const { du, au } = filtres;
  const rangement = { separer: separation, ordre };
  const critereFile = new URLSearchParams({
    etape: hors ? '' : etape || totales, ...filtres, q, ...(hors ? {} : rangement),
  }).toString();
  // Les écartées n'ont pas de profil : les autres filtres les resserrent
  const critereEcartees = new URLSearchParams({ q, ...sansProfil, ...rangement }).toString();
  const adresseFile = `/vues/offres/liste?${critereFile}&page=1&taille=${hors ? 10 : TRANCHE}`;
  const adresseEcartees = `/vues/offres/ecartees?${critereEcartees}&page=1&taille=${TRANCHE}`;
  // Les tranches suivantes, sans recompter la file ; ce chemin nomme aussi la liste
  const cheminTranche = hors ? `/vues/offres/ecartees?${critereEcartees}`
    : `/vues/offres/liste?${critereFile}&decomptes=0`;
  // Une liste déjà lue revient de mémoire, relue ensuite en arrière-plan
  const adresse = hors ? adresseEcartees : adresseFile;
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
  }, 5000, !hors);
  // Les écartées ne se lisent que hors fenêtre ; leurs onglets comptent par la file
  useEffect(() => {
    if (!hors) return;
    const arret = new AbortController();
    appeler<ReponseEcartees>(adresseEcartees, { signal: arret.signal }).then((r) => {
      setEcartees(r);
      setPremieres((p) => retenir(p, adresseEcartees, r));
    }).catch((e) => {
      if ((e as Error).name !== 'AbortError') dire(message(e), true);
    });
    return () => arret.abort();
  }, [adresseEcartees, hors, tour, dire]);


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
    // « Tout » : le serveur relit l'onglet, la recherche et les filtres
    const corps = tout ? { etape: etape || totales, filtres: { ...filtres, q }, sauf: [...ids] }
      : { cles: [...ids] };
    const r = await appeler<{ offres: number; candidatures: number; fichiers: number; mails: number }>(tout ? '/vues/offres/supprimer-tout' : '/offres/supprimer', { methode: 'POST', corps });
    setSelection({ tout: false, ids: new Set() });
    return `${r.offres} offre(s) supprimée(s) : ${r.candidatures} candidature(s), ${r.fichiers} fichier(s), ${r.mails} mail(s) détaché(s).`;
  });
  const viderHistorique = () => agir(async () => `${(await appeler<{ efface: number }>('/candidatures/vider', { methode: 'POST' })).efface} candidature(s) effacée(s) de l'historique.`);
  const reprendre = () => agir(async () => `${(await appeler<{ reprises: number }>('/candidatures/echecs/reprendre', { methode: 'POST' })).reprises} offre(s) rendue(s) à la file.`);

  // Hors fenêtre, tout sauf le profil se compte parmi les écartées
  const ecartes = hors ? ecartees?.groupes : undefined;
  const groupes: Groupes = { ...file?.groupes, ...ecartes, totaux: { ...file?.groupes?.totaux, ...ecartes?.totaux } };
  // Suggestions de la recherche : entreprises, intitulés et lieux, les plus vus d'abord
  const suggestions = (['entreprises', 'intitules', 'lieux'] as const).flatMap((m) => Object.entries(groupes[m] ?? {}))
    .filter(([v]) => v !== '-').sort((a, b) => b[1] - a[1]).map(([v]) => v);
  const changerFiltres = (modifs: Partial<Filtres>) => {
    setFiltres((f) => ({ ...f, ...modifs }));
    // Un profil choisi hors fenêtre ramène au Total, seule liste qui en a
    if (modifs.profil && hors) setEtape('');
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
  // Autre onglet : la liste s'efface, puis la nouvelle s'écrit en glyphes
  const passage = useRef<{ efface: Controle | null; ecrit: Controle | null; minuteur: number; aEcrire: boolean }>({ efface: null, ecrit: null, minuteur: 0, aEcrire: false });
  const arreterPassage = useCallback(() => {
    const p = passage.current;
    clearTimeout(p.minuteur);
    p.efface?.annuler();
    p.ecrit?.annuler();
    Object.assign(p, { efface: null, ecrit: null, aEcrire: false });
  }, []);
  useLayoutEffect(() => arreterPassage, [arreterPassage]);
  const choisirEtape = (cle: string) => {
    if (cle === etape) return;
    arreterPassage();
    const p = passage.current;
    if (!defile.current || mouvementReduit()) return setEtape(cle);
    p.efface = effacer(defile.current, { duree: DUREES.effacer });
    p.minuteur = window.setTimeout(() => {
      p.aEcrire = true;
      setEtape(cle);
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
  }, [etape, lue]);
  // Le compte d'un onglet : le Total additionne ses étapes, socle compris pour l'admin
  const comptes = file?.comptes ?? {};
  const compte = (cle: string) => {
    if (cle === '') return totales.split(',').reduce((s, e) => s + (comptes[e] ?? 0), 0);
    if (cle === 'TROUVEES') return file?.trouvees ?? 0;
    return cle === HORS ? file?.fenetre ?? 0 : comptes[cle] ?? 0;
  };
  const nomPartie = (cle: string): [string, string] => {
    if (separation === 'date') return nomDuJour(cle);
    if (separation === 'source') return [cle ? libelleSource(cle) : 'Sans source', ''];
    if (separation === 'profil') return [cle ? nomProfil(cle) : 'Automatique', ''];
    return [cle || 'Sans lieu', ''];
  };
  const basculerPartie = (cle: string) => setReplies((r) => {
    const s = new Set(r);
    if (s.has(cle)) s.delete(cle);
    else s.add(cle);
    return s;
  });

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
            <Action icone={ICONES.filtres} allume={estOuvert('filtres') || nFiltres > 0}
              aria-haspopup="dialog" aria-expanded={estOuvert('filtres')}
              title={nFiltres ? `Filtres · ${nFiltres}` : 'Filtres'} aria-label="Filtres"
              {...ouvreur('filtres')} />
          )}
          ajout={{ libelle: 'Ajouter une offre', title: 'Ajouter une offre', 'aria-haspopup': 'dialog', 'aria-expanded': estOuvert('ajout'), ...ouvreur('ajout') }}>
          <Action icone={ICONES.reglages} allume={reglagesOuverts} aria-pressed={reglagesOuverts} title="Réglages des candidatures" aria-label="Réglages des candidatures"
            onClick={() => (reglagesOuverts ? fermer() : ouvrir('reglages'))} />
        </BarreOutils>
        <div className="etapes-rangee">
          <div className="onglets-fe etapes-ong" role="tablist" aria-label="États des offres">
            {ONGLETS.map((o) => (
              <button key={o.cle} type="button" role="tab" aria-selected={etape === o.cle}
                className="onglet-fe" disabled={groupeActif && o.cle === HORS}
                onClick={() => choisirEtape(o.cle)}>
                {o.classe && <span className={`trait ${o.classe}`} aria-hidden="true" />}
                {o.libelle}
                <b>{nombre(compte(o.cle))}</b>
              </button>
            ))}
          </div>
          <MenuFiltre lib="Séparer par" arreter courant={separation}
            valeur={SEPARATIONS.find((s) => s.cle === separation)?.libelle}
            choix={hors ? SEPARATIONS.filter((s) => s.cle !== 'profil') : SEPARATIONS}
            choisir={(c) => {
              setSeparer(c as Separation);
              setReplies(new Set());
            }} />
          <MenuFiltre lib="Par ordre" arreter choix={ORDRES} courant={ordre}
            valeur={ORDRES.find((o) => o.cle === ordre)?.libelle}
            choisir={(c) => setOrdre(c as Ordre)} />
        </div>
        <BarreSelection n={nChoisies} feminin toutes={tout && !ids.size}
          toutSelectionner={() => setSelection({ tout: true, ids: new Set() })}
          vider={() => setSelection({ tout: false, ids: new Set() })}
          supprimer={{
            title: `Supprimer ${nChoisies} offre(s)`, 'aria-haspopup': 'dialog',
            onClick: () => setConfirmation('supprimer'),
          }} />
        {confirmation === 'supprimer' && (
          <Confirmer question={`Supprimer ${nChoisies} offre${nChoisies > 1 ? 's' : ''} ?`} detail="Leurs dossiers sont effacés, leurs mails détachés." action="Supprimer"
            occupe={occupe} onAnnuler={() => setConfirmation(null)} onConfirmer={() => void supprimer()} />
        )}
        {question && <ConfirmerQuestion question={question} fermer={fermer} />}
        <div className={`liste-o${hors ? ' ecartees' : ''}`}>
          <div className="lignes-tete">
            <button type="button" role="checkbox" aria-checked={tout && !ids.size} className="hexa o-tout" title="Tout sélectionner" aria-label="Tout sélectionner"
              onClick={() => setSelection({ tout: !(tout && !ids.size), ids: new Set() })}>{ICONES.coche}</button>
            <span>Offre</span><span className="t-date">Date</span>
            <span className="t-lieu">Lieu</span><span className="t-src">Source</span>
            {!hors && <span className="t-profil">Profil</span>}
            <span className="col-etat">{hors ? 'Motif' : 'Étape'}</span>
          </div>
          <div className="defile" ref={defile}>
            <Tableau key={cheminTranche} plage={plage} hauteurVue={hauteurVue} hors={hors}
              total={total} lue={lue} lues={lues} lireTranche={lireTranche} choisie={etape}
              selection={selection} cocher={cocher} ouverte={ouverte} ouvrirOffre={ouvrirOffre}
              ouvrirEntreprise={ouvrirEntreprise}
              replies={replies} basculer={basculerPartie} nomPartie={nomPartie} />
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

// Les tuiles reprises par le tableau de bord ; chacune ouvre Offres sur son onglet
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
