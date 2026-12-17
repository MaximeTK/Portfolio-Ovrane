'use client';

import './appels.css';
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { useSondage } from '../../activite/sondage';

import { Fenetre, usePanneau, useVues, type ArbreDepart } from '../../dock/Dock';
import { BoutonFermer, Confirmer, Panneau, type Elements, type Onglet } from '../../dock/Panneau';
import { ongletFicheOffre } from '../../partage/FicheOffre';
import { initialesDe } from '../../partage/FicheEntreprise';
import type { ProprietesPage } from '../liste';
import { abandonner, demarrer, oublierAvis, reprendre, terminer, useDirect, type AppelEnCours, type Mode, type Tour } from './direct';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import { useParametresOuverts, duree, useEchap, useGeste } from '../commun';
import { Action } from '../../elements/Action';
import { BarreOutils } from '../../elements/BarreOutils';
import { ouvrable, useCoches } from '../../elements/Case';
import { ChampSaisie, ChampListe, OptionsModele, SectionFiche, LIMITES } from '../../elements/Champ';
import { ChoixCherche } from '../../elements/Menu';
import { ActionOnglet, useOuvreur } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { useAvis, type Dire } from '../../elements/Avis';
import { dateUtc, dollars, heure, jourMois, message, optionsGroupe } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

// Une ligne de /vues/appels : l'appel, son offre, et si son analyse est faite
type LigneAppel = {
  id: number; titre: string; mode: Mode; debut: string; duree_s: number; analyse: boolean; cout: number; fin: string | null;
  offre_cle: string; entreprise: string; intitule: string;
};
// Un menu par filtre : chaque valeur et ses appels sous les autres filtres
// `totaux` : pour chaque menu, les appels sans son propre filtre
type Menu = 'offres' | 'modes' | 'analyses';
type Groupes = Partial<Record<Menu | 'totaux', Record<string, number>>>;
type Filtres = { du: string; au: string; offre: string; mode: string; analyse: string };
// `noms` : l'offre de chaque valeur du menu ; `adresse` : sa demande
type ListeLue = { total_filtre: number; groupes?: Groupes; noms?: Record<string, string>; appels: LigneAppel[]; adresse?: string };
// Ce que /vues/appels/offres rend : les offres envoyées et leur jour
type OffreEnvoyee = { cle: string; entreprise: string; titre: string; envoyee_le: string };
// Ce que /appels/{appel} rend : la transcription nommée, l'analyse et l'offre
type DetailAppel = {
  id: number; titre: string; mode: Mode; debut: string; fin: string | null; offre_cle: string; offre: string; cout: number;
  analyse: string; segments: (Tour & { nom: string })[];
};
type Parametres = { ruby_modele: string; modeles: { nom: string; modele?: string }[] };

// Lignes lues par demande au défilement ; lignes rendues au-delà de l'écran
const TRANCHE = 50;
const MARGE = 8;
const SANS_FILTRE: Filtres = { du: '', au: '', offre: '', mode: '', analyse: '' };
const MODES: Record<string, string> = { pc: 'sur PC', telephone: 'au téléphone' };
// Les étapes de l'appel dans le logiciel, erreur à part
const ETAPES: Record<string, string> = {
  enregistre: 'Enregistrement', modele: 'Téléchargement du modèle', transcrit: 'Transcription', range: 'Rangement', analyse: 'Analyse',
};
const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};

const minutes = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const libelleOffre = (o: OffreEnvoyee) => `${o.entreprise} — ${o.titre} · ${jourMois(o.envoyee_le)}`;
const nombre = (n = 0) => n.toLocaleString('fr-FR');
// « Aujourd'hui 16:00 », « Hier 17:17 », sinon « 20/11 09:25 »
function jourAppel(iso: string) {
  const d = dateUtc(iso), jours = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  return `${jours === 0 ? "Aujourd'hui" : jours === 1 ? 'Hier' : jourMois(iso)} ${heure(d)}`;
}
// L'état d'un appel : en cours au logiciel, à clore, transcrit ou analysé
const etatDe = (a: { fin: string | null; analyse: boolean | string }, tenu: boolean) => (tenu ? { classe: 'ap-dir', libelle: 'En cours' }
  : !a.fin ? { classe: 'ap-clo', libelle: 'À clore' } : a.analyse ? { classe: 'ap-ana', libelle: 'Analysé' } : { classe: 'ap-tra', libelle: 'Transcrit' });
const initialesAppel = (a: { entreprise?: string; titre: string }) => initialesDe(a.entreprise || a.titre || 'Appel');

// Liste | détail ou panneau ; au téléphone, l'un à la place de l'autre
const ARBRE: ArbreDepart = (zone, style, { ecart, fixe }) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  const enfants = [{ id: 'appels' }, { id: 'appel' }, { id: 'panneau' }];
  if (fixe && window.matchMedia(TEL).matches) return { dir: 'row', enfants, parts: [0, 0, zone.w] };
  // Mêmes largeurs qu'ailleurs : le détail fermé rend son écart au panneau
  return { dir: 'row', enfants, parts: [Math.max(zone.w - lp - ecart, 1), 0, lp - ecart] };
};

// L'analyse en parties titrées ; sans titre reconnu, le texte tel quel.
function parties(texte: string) {
  const lues: { titre: string; corps: string }[] = [];
  for (const brute of texte.split('\n')) {
    const ligne = brute.replace(/^[#*\s]+/, '').replace(/\*\*/g, '');
    const titre = /^([A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ'’ ]{2,}?)\s*(?:—|–|:)\s*(.*)$/.exec(ligne);
    if (titre) lues.push({ titre: titre[1].trim(), corps: titre[2] });
    else if (lues.length) lues[lues.length - 1].corps += `${lues[lues.length - 1].corps ? '\n' : ''}${ligne}`;
    else if (ligne.trim()) return null;
  }
  return lues.length ? lues : null;
}

// La durée de l'appel qui s'enregistre, relue chaque seconde
function Minuteur({ debut, className }: { debut: number; className?: string }) {
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && setMaintenant(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <time className={className} aria-label="Durée de l'appel">{minutes(Math.max(0, maintenant - debut * 1000))}</time>;
}

export default function PageAppels({ compte }: ProprietesPage) {
  const { appel } = useDirect();
  // Sans minimum au téléphone : la liste s'efface derrière l'appel ouvert
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  return (
    <PageDock id="appels" principal="appels" arbre={ARBRE} panneau={appel ? 'direct' : null}
      fenetres={{ appels: { mini: [tel ? 0 : 420, 220], pref: [560, 360], flot: [640, 480] }, appel: { mini: [tel ? 0 : 400, 260], pref: [520, 400], flot: [560, 620] } }}>
      <Appels admin={compte.admin} moi={initialesDe(compte.pseudo || compte.email || 'Moi')} />
    </PageDock>
  );
}

function Appels({ admin, moi }: { admin: boolean; moi: string }) {
  const { onglet, objet, ouvrir, estOuvert, fermer } = usePanneau();
  const { vues, focus, fermerVue } = useVues();
  const ouvreur = useOuvreur();
  const direct = useDirect();
  const logiciel = useModeLogiciel();
  // L'appel que le logiciel tient encore ; en erreur, un autre peut partir
  const tenu = direct.appel;
  const { dire, vue: avis } = useAvis('avis-appels', true);
  // Ce qui a été lu et choisi reste d'une visite à l'autre, relu en arrière-plan
  const [choisi, setChoisi] = useState(() => repris<number | null>('appels:choisi', null));
  const [filtres, setFiltres] = useState(() => repris<Filtres>('appels:filtres', SANS_FILTRE));
  const [q, setQ] = useState(() => repris('appels:q', ''));
  const [liste, setListe] = useState(() => repris<ListeLue | null>('appels:liste', null));
  const [offres, setOffres] = useState(() => repris<OffreEnvoyee[]>('appels:offres', []));
  useGarder('appels', { choisi });
  useGarder('appels', { filtres, q, liste, offres }, true);
  // La recherche part 300 ms après la dernière frappe
  const [saisie, setSaisie] = useState(q);
  useEffect(() => {
    if (saisie === q) return;
    const minuteur = setTimeout(() => setQ(saisie), 300);
    return () => clearTimeout(minuteur);
  }, [saisie, q]);
  const [version, setVersion] = useState(0);
  const [tour, setTour] = useState(0);
  const [selection, setSelection] = useState<Set<number>>(new Set());
  const [confirmer, setConfirmer] = useState(false);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const defile = useRef<HTMLDivElement>(null);

  // Après un geste : la liste, les offres envoyées et l'appel montré se relisent
  const lireOffres = useCallback(() => appeler<{ offres: OffreEnvoyee[] }>('/vues/appels/offres').then((r) => setOffres(r.offres), (e) => dire(message(e), true)), [dire]);
  const relire = useCallback(() => {
    setTour((t) => t + 1);
    setVersion((v) => v + 1);
    return lireOffres();
  }, [lireOffres]);
  // Lus à l'arrivée et après chaque geste
  useEffect(() => {
    void relire();
  }, [relire]);
  // L'appel fini se dit, se montre et se relit au serveur.
  useEffect(() => {
    if (!direct.avis) return;
    dire(direct.avis.texte, direct.avis.erreur);
    setChoisi(direct.avis.appel);
    void relire();
    oublierAvis();
  }, [direct.avis, dire, relire]);

  // La première tranche lit les décomptes avec elle ; les suivantes, sans
  const critere = new URLSearchParams({ ...filtres, q }).toString();
  const adresse = `/vues/appels?${critere}&page=1&taille=${TRANCHE}`;
  const cheminTranche = `/vues/appels?${critere}&decomptes=0`;
  // La première tranche ne vaut que pour la liste qui l'a demandée
  const lue = liste?.adresse === adresse ? liste : null;
  const total = lue?.total_filtre ?? 0;
  // Tranches lues au-delà de la première : gardées tant que la liste reste la même
  const [tranches, setTranches] = useState<Record<number, LigneAppel[]>>({});
  const enVol = useRef(new Set<number>());
  const generation = useRef(0);

  // Hauteur réelle d'une ligne (deux étages par appel), mesurée au rendu
  const [hauteur, setHauteur] = useState(60);
  const [ecran, setEcran] = useState({ haut: 0, rang: 0 });
  const mesurer = useCallback(() => {
    const el = defile.current;
    if (!el) return;
    // Un rendu par ligne franchie, pas un par pixel défilé
    const rang = Math.floor(el.scrollTop / hauteur), haut = el.clientHeight;
    setEcran((v) => (v.rang === rang && v.haut === haut ? v : { haut, rang }));
  }, [hauteur]);
  useLayoutEffect(() => {
    const el = defile.current;
    if (!el) return;
    mesurer();
    const obs = new ResizeObserver(mesurer);
    obs.observe(el);
    return () => obs.disconnect();
  }, [mesurer]);
  // Remesurée quand des lignes arrivent
  useLayoutEffect(() => {
    const h = defile.current?.querySelector('.ap-ligne[data-rang]')?.getBoundingClientRect().height;
    if (h && Math.abs(h - hauteur) > 0.5) setHauteur(h);
  }, [hauteur, lue, tranches]);
  const premiere = Math.min(total, Math.max(0, ecran.rang - MARGE));
  const derniere = Math.min(total, ecran.rang + Math.ceil(ecran.haut / hauteur) + MARGE);
  const t0 = Math.floor(premiere / TRANCHE), t1 = Math.floor(Math.max(premiere, derniere - 1) / TRANCHE);
  const ligneDe = (i: number) => (i < TRANCHE ? lue?.appels[i] : tranches[Math.floor(i / TRANCHE)]?.[i % TRANCHE]);
  const rangs = Array.from({ length: Math.max(0, derniere - premiere) }, (_, j) => premiere + j);

  // Une tranche en vol à la fois ; la réponse d'une liste quittée se perd
  const lireTranche = useCallback((k: number) => {
    if (enVol.current.has(k)) return;
    enVol.current.add(k);
    const n = generation.current;
    appeler<{ appels: LigneAppel[] }>(`${cheminTranche}&page=${k + 1}&taille=${TRANCHE}`)
      .then((r) => n === generation.current && setTranches((t) => ({ ...t, [k]: r.appels })))
      .catch((e) => n === generation.current && dire(message(e), true))
      .finally(() => n === generation.current && enVol.current.delete(k));
  }, [cheminTranche, dire]);
  // Autre liste : vidée, remontée en haut ; même liste relue : ses tranches tombent
  const listeVue = useRef(cheminTranche);
  useEffect(() => {
    generation.current += 1;
    enVol.current.clear();
    setTranches({});
    if (listeVue.current === cheminTranche) return;
    listeVue.current = cheminTranche;
    defile.current?.scrollTo({ top: 0 });
  }, [cheminTranche, tour]);
  // Toutes les 5 s, la liste relit ses décomptes et ses seules tranches à l'écran
  const [sonde, setSonde] = useState(0);
  useSondage(() => {
    setSonde((s) => s + 1);
    for (let k = Math.max(1, t0); k <= t1; k += 1) lireTranche(k);
  }, 5000, true, adresse);
  // Les tranches à l'écran pas encore lues partent ; la première vient des décomptes
  useEffect(() => {
    for (let k = Math.max(1, t0); k <= t1; k += 1) {
      if (!tranches[k]) lireTranche(k);
    }
  }, [t0, t1, tranches, lireTranche]);
  useEffect(() => {
    const arret = new AbortController();
    appeler<ListeLue>(adresse, { signal: arret.signal }).then((r) => setListe({ ...r, adresse })).catch((e) => {
      if ((e as Error).name !== 'AbortError') dire(message(e), true);
    });
    return () => arret.abort();
  }, [adresse, tour, sonde, dire]);

  // Échap ferme le panneau, sauf celui qu'une confirmation a gardé pour elle
  useEchap(fermer);

  // L'appel en cours rouvre son direct ; un autre va dans la fenêtre active.
  const ouvrirLigne = (a: LigneAppel) => {
    if (tenu?.numero === a.id) {
      ouvrir('direct');
      return;
    }
    if (focus !== 'panneau') {
      ouvrir('appel', String(a.id));
      return;
    }
    setChoisi(a.id);
    fermer();
  };
  // Un appel lu dans une tranche, pour le titre de sa fenêtre
  const connue = (id: number) => [liste?.appels ?? [], ...Object.values(tranches)].flat().find((a) => a.id === id);
  // Effacé, l'appel quitte le détail et toute fenêtre qui le montrait
  const oublier = (id: number) => {
    setChoisi((c) => (c === id ? null : c));
    vues.filter((v) => v.cle === 'appel' && v.objets.appel === String(id) && !v.ferme).forEach((v) => fermerVue(v.id));
  };

  const { du, au } = filtres;
  const changerFiltres = (modifs: Partial<Filtres>) => setFiltres((f) => ({ ...f, ...modifs }));
  // La date compte pour un filtre, ses deux bornes ensemble
  const nFiltres = [du || au, filtres.offre, filtres.mode, filtres.analyse].filter(Boolean).length;
  const groupes = liste?.groupes ?? {};
  const noms = liste?.noms ?? {};
  // Suggestions de la recherche : entreprises, intitulés et titres des appels lus
  const chargees = [liste?.appels ?? [], ...Object.values(tranches)].flat();
  const suggestions = chargees.flatMap((a) => [a.entreprise, a.intitule, a.titre]);
  const { cocher } = useCoches(selection, setSelection, chargees.map((a) => a.id));
  // L'appel que tient le logiciel ne s'efface pas d'ici
  const aEffacer = [...selection].filter((id) => id !== tenu?.numero);
  const n = selection.size;
  const effacerSelection = () => {
    const reste = new Set(selection);
    return geste(async () => {
      for (const id of aEffacer) {
        await appeler(`/appels/${id}`, { methode: 'DELETE' });
        reste.delete(id);
        oublier(id);
      }
      dire(`${aEffacer.length} appel${aEffacer.length > 1 ? 's' : ''} effacé${aEffacer.length > 1 ? 's' : ''}, avec transcription et analyse.`);
    }, () => {
      setSelection(reste);
      setConfirmer(false);
      return relire();
    });
  };
  // Analyse : une valeur à la fois ; lieu : PC ou téléphone, ou les deux
  const puces = [
    { cle: 'tous', libelle: 'Tous', n: groupes.totaux?.analyses, actif: !filtres.analyse, choisir: () => changerFiltres({ analyse: '' }) },
    ...[['oui', 'Analysés'], ['non', 'Sans analyse']].map(([v, libelle]) => ({ cle: v, libelle, n: groupes.analyses?.[v] ?? 0, actif: filtres.analyse === v,
      choisir: () => changerFiltres({ analyse: filtres.analyse === v ? '' : v }) })),
    ...[['pc', 'Sur PC'], ['telephone', 'Au téléphone']].map(([v, libelle]) => ({ cle: v, libelle, n: groupes.modes?.[v] ?? 0, actif: filtres.mode === v,
      choisir: () => changerFiltres({ mode: filtres.mode === v ? '' : v }) })),
  ];
  // Une liste par filtre : « Tous » et son total, puis chaque valeur par son nom
  const choixFiltre = (cle: 'offre' | 'mode' | 'analyse', menu: Menu, libelle: string, tous: string, nom: (v: string) => string) => (
    <ChoixCherche id={`filtre-${cle}`} libelle={libelle} valeur={filtres[cle]} choisir={(v) => changerFiltres({ [cle]: v })}
      options={[{ valeur: '', nom: tous, n: groupes.totaux?.[menu] ?? 0 },
        ...optionsGroupe(groupes[menu], filtres[cle], nom).sort((a, b) => Number(a.valeur === '-') - Number(b.valeur === '-') || a.nom.localeCompare(b.nom, 'fr'))
          .map((o) => ({ valeur: o.valeur, nom: o.nom, n: o.compte }))]} />
  );
  const ongletFiltres: Onglet = {
    cle: 'filtres', titre: 'Filtres', label: 'Filtres des appels', groupe: 'filtres',
    corps: (
      <div className="section-f">
        <div className="grille-2">
          <ChampSaisie id="filtre-du" libelle="Du" type="date" value={du} max={au || undefined} onChange={(e) => changerFiltres({ du: e.target.value })} />
          <ChampSaisie id="filtre-au" libelle="Au" type="date" value={au} min={du || undefined} onChange={(e) => changerFiltres({ au: e.target.value })} />
        </div>
        {choixFiltre('offre', 'offres', 'Offre', 'Toutes', (v) => (v === '-' ? 'aucune offre' : noms[v] ?? 'offre supprimée'))}
        {choixFiltre('mode', 'modes', 'Mode', 'Tous', (v) => MODES[v] ?? v)}
        {choixFiltre('analyse', 'analyses', 'Analyse', 'Toutes', (v) => (v === 'oui' ? 'analysé' : 'sans analyse'))}
      </div>
    ),
  };
  // Un nouvel appel s'ouvre en dialogue ; celui qui tourne se rouvre dans le panneau
  const libre = !tenu || tenu.etape === 'erreur';

  return (
    <>
      <Fenetre id="appels" as="main" className="tableau liste-appels" aria-label="Appels" titrePrise="Glisser pour détacher la liste des appels">
        <BarreOutils recherche={{ section: 'appels', suggestions, valeur: saisie, changer: setSaisie, placeholder: 'Titre, entreprise, intitulé…', 'aria-label': 'Rechercher dans les appels' }}
          ajout={logiciel ? { libelle: 'Nouvel appel', title: libre ? 'Enregistrer un appel dans le logiciel' : "Voir l'appel en cours", 'aria-haspopup': 'dialog',
            'aria-expanded': estOuvert('nouvel') || estOuvert('direct'), ...(libre ? ouvreur('nouvel') : { onClick: () => ouvrir('direct') }) } : undefined}>
          <Action icone={ICONES.filtres} allume={estOuvert('filtres') || nFiltres > 0} aria-haspopup="dialog" aria-expanded={estOuvert('filtres')}
            title={nFiltres ? `Filtres · ${nFiltres}` : 'Filtres : date, offre, mode, analyse'} aria-label="Filtres" {...ouvreur('filtres')} />
          {admin && <ActionOnglet cle="admin" txt={false} icone={ICONES.reglages} title="Réglages" aria-label="Réglages" />}
        </BarreOutils>
        <div className="puces-ap" role="group" aria-label="Appels montrés">
          {puces.map((p) => (
            <button key={p.cle} type="button" className={`choix${p.actif ? ' actif' : ''}`} aria-pressed={p.actif} onClick={p.choisir}>
              {p.libelle}{p.n !== undefined && <b>{nombre(p.n)}</b>}
            </button>
          ))}
        </div>
        {n > 0 && (
          <div className="bande-sel" role="group" aria-label="Sélection">
            <span className="bs-n">{nombre(n)} sélectionné{n > 1 ? 's' : ''}</span>
            {aEffacer.length > 0 && <Action rouge icone={ICONES.supprimer} aria-haspopup="dialog" disabled={occupe} onClick={() => setConfirmer(true)}>Supprimer</Action>}
            <BoutonFermer titre="Tout désélectionner" onClick={() => setSelection(new Set())} />
          </div>
        )}
        {confirmer && aEffacer.length > 0 && (
          <Confirmer question={`Supprimer ${aEffacer.length} appel${aEffacer.length > 1 ? 's' : ''} ?`} detail="Leur transcription et leur analyse sont effacées." action="Supprimer"
            occupe={occupe} onAnnuler={() => setConfirmer(false)} onConfirmer={effacerSelection} />
        )}
        {tenu && (
          <div className={`ap-direct${onglet === 'direct' ? ' ouverte' : ''}`} role="button" tabIndex={0} aria-label="Appel en cours" onClick={() => ouvrir('direct')}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) ouvrir('direct'); }}>
            <span className={`voyant${tenu.etape === 'enregistre' ? '' : tenu.etape === 'erreur' ? ' erreur' : ' calme'}`} aria-hidden="true" />
            <span className="ap-d-txt"><b>{tenu.titre || 'Appel'}</b><span>{tenu.offre || (tenu.mode === 'pc' ? 'Sur le PC' : 'Téléphone en haut-parleur')}</span></span>
            {tenu.etape === 'enregistre' ? <Minuteur debut={tenu.debut} className="ap-d-temps mono" />
              : <span className="ap-d-temps mono">{tenu.etape === 'erreur' ? 'Erreur' : `${ETAPES[tenu.etape]}${tenu.etape === 'modele' || tenu.etape === 'transcrit' ? ` ${Math.round(tenu.progression)} %` : ''}`}</span>}
          </div>
        )}
        <div className="liste-ap">
          <div className="defile" ref={defile} onScroll={mesurer}>
            {premiere > 0 && <div className="espaceur" aria-hidden="true" style={{ height: premiere * hauteur }} />}
            {rangs.map((i) => {
              const a = ligneDe(i);
              // Une tranche pas encore arrivée : des lignes vides de même hauteur
              if (!a) return <div key={`attente-${i}`} className="ap-ligne attente" aria-hidden="true" style={{ height: hauteur }} />;
              const enDirect = tenu?.numero === a.id, coche = selection.has(a.id), etat = etatDe(a, enDirect);
              const ouverte = (enDirect && onglet === 'direct') || (onglet === 'appel' && objet === String(a.id)) || (onglet === null && a.id === choisi);
              const offre = [a.entreprise, a.intitule].filter(Boolean).join(' · ');
              return (
                <div key={`${i}|${a.id}`} data-rang={i} role="button" aria-label={a.titre || 'Appel'} className={`ap-ligne${coche ? ' coche' : ''}${ouverte ? ' ouverte' : ''}`}
                  {...ouvrable('appel', a.id, () => ouvrirLigne(a))} title={enDirect ? "Voir l'appel en cours" : undefined}>
                  <button type="button" role="checkbox" aria-checked={coche} className={`hexa ${etat.classe}`} title="Sélectionner" aria-label={`Sélectionner ${a.titre || 'cet appel'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      cocher([a.id], !coche);
                    }}>
                    <span className="h-ini">{initialesAppel(a)}</span>{ICONES.coche}
                  </button>
                  <span className="ap-titre" title={a.titre || 'Appel'}>{a.titre || 'Appel'}</span>
                  <span className={`eo ${etat.classe} col-etat`}>{etat.libelle}</span>
                  <span className="ap-bas">
                    <span className={`ap-offre${offre ? '' : ' sans'}`} title={offre || undefined}>{offre || 'aucune offre'}</span>
                    <span className="ap-meta mono">{[jourAppel(a.debut), a.mode === 'pc' ? 'PC' : 'Téléphone', a.fin ? duree(a.duree_s) : enDirect ? 'en cours' : 'interrompu'].join(' · ')}</span>
                  </span>
                </div>
              );
            })}
            {derniere < total && <div className="espaceur" aria-hidden="true" style={{ height: (total - derniere) * hauteur }} />}
            {lue && !total && <p className="vide-ap">{q || nFiltres ? 'Aucun appel ne répond à la recherche ou aux filtres.' : 'Aucun appel enregistré.'}</p>}
          </div>
        </div>
        {avis}
      </Fenetre>
      <Detail offres={offres} choisi={choisi} version={version} setChoisi={setChoisi} dire={dire} relire={relire} oublier={oublier} moi={moi} />
      <PanneauAppels admin={admin} offres={offres} version={version} dire={dire} relire={relire} connue={connue} oublier={oublier} filtres={ongletFiltres} moi={moi} />
    </>
  );
}

type ProprietesDetail = {
  offres: OffreEnvoyee[]; choisi: number | null; version: number; setChoisi: (id: number | null) => void; dire: Dire; relire: () => Promise<void>; oublier: (id: number) => void; moi: string;
};

// L'appel choisi au clic gauche ; sans appel ou panneau ouvert, fenêtre fermée
function Detail({ offres, choisi, version, setChoisi, dire, relire, oublier, moi }: ProprietesDetail) {
  const { onglet } = usePanneau();
  // Fermée, elle garde son appel le temps de se replier ; effacé, non
  const [montre, setMontre] = useState(choisi);
  if (choisi !== null && montre !== choisi) setMontre(choisi);
  return (
    <Fenetre id="appel" className="detail-appel" hidden={onglet !== null || choisi === null} aria-label="Appel choisi" titrePrise="Glisser pour détacher l'appel choisi" onFermer={() => setChoisi(null)}>
      {montre !== null && (
        <ContenuAppel key={montre} id={montre} offres={offres} version={version} dire={dire} relire={relire} moi={moi} supprime={() => {
          setMontre(null);
          oublier(montre);
        }} />
      )}
    </Fenetre>
  );
}

// Tête d'un appel : titre et sous-titre, puis précédent et suivant
function TeteAppel({ id, classe, titre, meta }: { id: number; classe: string; titre: React.ReactNode; meta: React.ReactNode }) {
  const tete = useRef<HTMLDivElement>(null);
  // Le voisin dans la liste montrée s'ouvre comme d'un clic sur sa ligne
  const voisin = (pas: number) => {
    const lignes = [...(tete.current?.closest('.dock')?.querySelectorAll<HTMLElement>('.ap-ligne[data-objet]') ?? [])];
    const i = lignes.findIndex((l) => l.dataset.objet === String(id));
    const l = i < 0 ? undefined : lignes[i + pas];
    if (!l) return;
    l.scrollIntoView({ block: 'nearest' });
    l.click();
  };
  return (
    <div ref={tete} className={`fe-tete tete ${classe}`}>
      <div className="fe-titre">{titre}<div className="fe-meta">{meta}</div></div>
      <div className="fe-nav">
        <button type="button" className="f-btn fe-haut" title="Précédent" aria-label="Appel précédent" onClick={() => voisin(-1)}>{ICONES.suite}</button>
        <button type="button" className="f-btn" title="Suivant" aria-label="Appel suivant" onClick={() => voisin(1)}>{ICONES.suite}</button>
      </div>
    </div>
  );
}

type ProprietesContenu = { id: number; offres: OffreEnvoyee[]; version: number; dire: Dire; relire: () => Promise<void>; supprime: () => void; moi: string };

// Un appel en fenêtre : titre, offre, voix, transcription, analyse, gestes.
// Le micro d'abord, puis le son de l'appel, chaque piste par lettre
const nomsDe = (d: DetailAppel) => Object.fromEntries(d.segments.map((s) => [`${s.piste}:${s.locuteur || ''}`, s.nom])
  .sort(([a], [b]) => Number(a.startsWith('appel')) - Number(b.startsWith('appel')) || a.localeCompare(b)));

function ContenuAppel({ id, offres, version, dire, relire, supprime, moi }: ProprietesContenu) {
  const { ouvrir } = usePanneau();
  const direct = useDirect();
  const [detail, setDetail] = useState(() => repris<DetailAppel | null>(`appels:detail-${id}`, null));
  useGarder('appels', { [`detail-${id}`]: detail });
  const detailVu = useRef(detail);
  const [erreur, setErreur] = useState('');
  const [titre, setTitre] = useState(() => detail?.titre ?? '');
  const [noms, setNoms] = useState<Record<string, string>>(() => (detail ? nomsDe(detail) : {}));
  const [geste, setGeste] = useState<'clore' | 'analyser' | null>(null);
  const [confirmer, setConfirmer] = useState(false);
  const { geste: effacer } = useGeste((t) => dire(t, true));
  const base = useId();
  // Tenu par le logiciel ; tant qu'il le traite, le détail attend sa fin
  const tenu = direct.appel?.numero === id ? direct.appel : null;
  const traite = tenu && tenu.etape !== 'erreur' ? tenu.etape : null;

  const montrer = useCallback((d: DetailAppel) => {
    detailVu.current = d;
    setDetail(d);
    setTitre(d.titre);
    setNoms(nomsDe(d));
  }, []);
  useEffect(() => {
    if (traite) return;
    let vivant = true;
    appeler<DetailAppel>(`/appels/${id}`).then((d) => {
      if (!vivant) return;
      // Inchangé depuis la dernière visite : rien ne bouge sous la main
      if (JSON.stringify(detailVu.current) !== JSON.stringify(d)) montrer(d);
      setErreur('');
    }).catch((e) => {
      if (!vivant) return;
      setDetail(null);
      setErreur(message(e));
    });
    return () => {
      vivant = false;
    };
  }, [id, version, traite, montrer]);

  const lu = detail && detail.id === id ? detail : null;
  const modifier = async (corps: Record<string, unknown>, texte: string) => {
    if (!lu) return;
    try {
      montrer(await appeler<DetailAppel>(`/appels/${lu.id}`, { methode: 'PUT', corps }));
      dire(texte);
      await relire();
    } catch (e) {
      dire(message(e), true);
    }
  };
  const faire = async (quoi: 'clore' | 'analyser', action: (appel: DetailAppel) => Promise<string>) => {
    if (!lu) return;
    setGeste(quoi);
    try {
      dire(await action(lu));
    } catch (e) {
      dire(message(e), true);
    } finally {
      setGeste(null);
      await relire();
    }
  };
  const clore = () => faire('clore', async (a) => {
    // Clos sans le logiciel : la durée est celle du dernier tour transcrit
    const secondes = Math.max(0, ...a.segments.map((s) => s.fin)) / 1000;
    await appeler(`/appels/${a.id}/fin`, { methode: 'POST', corps: { secondes, secondes_voix: 0, analyser: a.segments.length > 0 } });
    return 'Appel clos.';
  });
  const analyser = () => faire('analyser', async (a) => {
    montrer(await appeler<DetailAppel>(`/appels/${a.id}/analyse`, { methode: 'POST' }));
    return 'Analyse rédigée.';
  });
  const supprimer = () => effacer(async () => {
    await appeler(`/appels/${id}`, { methode: 'DELETE' });
    supprime();
    dire('Appel effacé, avec sa transcription et son analyse.');
  }, () => {
    setConfirmer(false);
    return relire();
  });

  const voix = Object.keys(noms);
  const lues = lu?.analyse ? parties(lu.analyse) : null;
  const enDirect = tenu !== null;
  const etat = etatDe({ fin: lu?.fin ?? null, analyse: lu?.analyse ?? '' }, enDirect);
  const analyseLibelle = geste === 'analyser' ? 'Analyse en cours…' : lu?.analyse ? "Refaire l'analyse" : 'Analyser';

  if (traite || erreur || !lu) {
    return (
      <div className="fiche-ent ap-fiche">
        <p className="vide-appel" role={erreur ? 'alert' : 'status'} aria-busy={!traite && !erreur ? true : undefined}>
          {traite ? <b>{ETAPES[traite]}…</b> : erreur ? <><b>Appel illisible.</b>{erreur}</> : <b>Lecture de l’appel…</b>}
        </p>
      </div>
    );
  }
  return (
    <div className="fiche-ent ap-fiche">
      <TeteAppel id={id} classe={etat.classe}
        titre={<input className="titre-appel" maxLength={200} value={titre} placeholder="Titre de l'appel" aria-label="Titre de l'appel" onChange={(e) => setTitre(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={() => titre.trim() !== lu.titre && void modifier({ titre }, 'Titre enregistré.')} />}
        meta={<>
          <span className="mono">{jourAppel(lu.debut)}</span><span>{lu.mode === 'pc' ? 'Sur le PC' : 'Au téléphone'}</span>
          <span className="mono">{lu.fin ? duree(Math.round((dateUtc(lu.fin).getTime() - dateUtc(lu.debut).getTime()) / 1000)) : 'en cours'}</span>
          {lu.fin && <span className="mono">{dollars(lu.cout)}</span>}
          <span className={`eo ${etat.classe}`}>{etat.libelle}</span>
        </>} />
      <div className="vue-fe ap-lecture">
        <ol className="ap-fil" aria-label="Transcription">
          {lu.segments.length ? lu.segments.map((s) => {
            const mien = (lu.mode === 'pc' && s.piste === 'micro') || s.nom === 'Moi';
            return (
              <li key={`${s.piste}-${s.ordre}`} className={`tour${mien ? ' moi' : ''}`}>
                <span className="hexa" aria-hidden="true">{mien ? moi : initialesDe(s.nom || '?')}</span>
                <div className="bulle">
                  <span className="b-tete"><b className={mien ? 'v-moi' : 'v-autre'}>{s.nom}</b><time className="mono">{minutes(s.debut)}</time></span>
                  <p>{s.texte}</p>
                </div>
              </li>
            );
          }) : <li className="texte-f">Rien n&apos;a été transcrit.</li>}
        </ol>
        <aside className="ap-cote" aria-label="Offre, voix et analyse">
          <section className="bloc-ap">
            <header className="bloc-tete">
              <label htmlFor={`${base}-offre`}>Offre concernée</label>
              {lu.offre_cle && <button type="button" className="lien-d" aria-haspopup="dialog" data-ouvre="fiche-offre" data-objet={lu.offre_cle} onClick={() => ouvrir('fiche-offre', lu.offre_cle)}>Voir la fiche</button>}
            </header>
            <select id={`${base}-offre`} className="saisie" value={lu.offre_cle} onChange={(e) => void modifier({ offre_cle: e.target.value }, 'Appel rattaché.')}>
              <option value="">— aucune offre —</option>
              {lu.offre_cle && !offres.some((o) => o.cle === lu.offre_cle) && <option value={lu.offre_cle}>{lu.offre || lu.offre_cle}</option>}
              {offres.map((o) => <option key={o.cle} value={o.cle}>{libelleOffre(o)}</option>)}
            </select>
          </section>
          {voix.length > 0 && (
            <form className="bloc-ap" aria-label="Noms des voix" onSubmit={(e) => { e.preventDefault(); void modifier({ locuteurs: noms }, 'Noms des voix enregistrés.'); }}>
              <header className="bloc-tete"><span>Voix</span><Action className="enregistrer" type="submit" disabled={JSON.stringify(noms) === JSON.stringify(nomsDe(lu))}>Enregistrer</Action></header>
              <div className="voix-ap">
                {voix.map((cle) => {
                  const [piste, lettre] = cle.split(':');
                  return (
                    <ChampSaisie id={`${base}-voix-${cle}`} libelle={<>{piste === 'appel' ? "Son de l'appel" : 'Micro'}{lettre ? ` · voix ${lettre}` : ''}</>} key={cle} maxLength={LIMITES.mot} value={noms[cle]} onChange={(e) => setNoms((n) => ({ ...n, [cle]: e.target.value }))} />
                  );
                })}
              </div>
            </form>
          )}
          <section className="bloc-ap">
            <header className="bloc-tete">
              <span>Analyse</span>
              {lu.analyse && (
                <button type="button" className="f-btn" title={analyseLibelle} aria-label={analyseLibelle} disabled={!lu.segments.length || geste !== null || enDirect} onClick={() => void analyser()}>{ICONES.reprendre}</button>
              )}
            </header>
            {lues ? (
              <dl className="analyse">{lues.map((p, i) => <Fragment key={i}><dt>{p.titre}</dt><dd>{p.corps}</dd></Fragment>)}</dl>
            ) : lu.analyse ? <p className="analyse-brute">{lu.analyse}</p> : (
              <Action plein icone={ICONES.reprendre} disabled={!lu.segments.length || geste !== null || enDirect} onClick={() => void analyser()}>{analyseLibelle}</Action>
            )}
          </section>
          <div className="gestes-ap">
            {!lu.fin && !enDirect && (
              <Action icone={ICONES.coche} disabled={geste !== null} title="L'appel s'est interrompu sans « Terminer » (logiciel fermé, coupure) : il se clôt sur la durée de sa transcription, estimée à son dernier tour de parole." onClick={() => void clore()}>
                {geste === 'clore' ? 'Clôture…' : "Clore l'appel"}
              </Action>
            )}
            <Action rouge icone={ICONES.supprimer} aria-haspopup="dialog" disabled={enDirect} onClick={() => setConfirmer(true)}>Supprimer l&apos;appel</Action>
          </div>
        </aside>
        {confirmer && (
          <Confirmer question="Supprimer l'appel ?" detail="Sa transcription et son analyse sont effacées." action="Supprimer"
            onAnnuler={() => setConfirmer(false)} onConfirmer={supprimer} />
        )}
      </div>
    </div>
  );
}

type ProprietesPanneau = {
  admin: boolean; offres: OffreEnvoyee[]; version: number; dire: Dire; relire: () => Promise<void>;
  connue: (id: number) => LigneAppel | undefined; oublier: (id: number) => void; filtres: Onglet; moi: string;
};

// Panneau : éléments, Nouvel appel ou appel en cours, Admin, Filtres ouverts.
function PanneauAppels({ admin, offres, version, dire, relire, connue, oublier, filtres, moi }: ProprietesPanneau) {
  const { ouvrir, estOuvert, fermer } = usePanneau();
  const { vues, fermerVue } = useVues();
  const ouverts = vues[0].objets;
  const { appel } = useDirect();
  const logiciel = useModeLogiciel();
  const reglages = useOngletReglages(estOuvert('admin'), fermer, dire);
  const [nouvel, accord] = useOngletNouvel(offres, () => {
    ouvrir('direct');
    void relire();
  }, fermer);
  // Sans appel au logiciel, toute fenêtre du direct se ferme, panneau compris.
  const sansAppel = appel === null;
  useEffect(() => {
    if (sansAppel) vues.filter((v) => v.cle === 'direct' && !v.ferme).forEach((v) => fermerVue(v.id));
  }, [vues, sansAppel, fermerVue]);
  const elements: Elements = {
    appel: (n) => {
      const ligne = connue(Number(n));
      return {
        cle: 'appel', titre: ligne ? `Appel · ${jourAppel(ligne.debut)}` : 'Appel', label: `Appel · ${ligne?.titre || 'sans titre'}`,
        pastille: ligne && { initiales: initialesAppel(ligne), classe: etatDe(ligne, appel?.numero === ligne.id).classe },
        corps: <ContenuAppel id={Number(n)} offres={offres} version={version} dire={dire} relire={relire} moi={moi} supprime={() => oublier(Number(n))} />,
      };
    },
    'fiche-offre': (c) => ongletFicheOffre(c),
  };
  // Les onglets d'actions ne restent que s'ils sont ouverts.
  const parGeste = Object.keys(elements).some((c) => ouverts[c] !== undefined);
  // Un nouvel appel, dans le logiciel seul, quand aucun n'y tourne
  const libre = logiciel && (!appel || appel.etape === 'erreur');
  // Appel tenu : le nouvel appel quitte ses fenêtres en plus, restées vides
  useEffect(() => {
    if (!libre) vues.filter((v) => v.cle === 'nouvel' && v.id !== 'panneau' && !v.ferme).forEach((v) => fermerVue(v.id));
  }, [vues, libre, fermerVue]);
  const onglets = [...(appel ? [ongletDirect(appel, dire, relire)] : []), ...(libre ? [nouvel] : []), ...(admin ? [reglages] : []), ...(estOuvert('filtres') ? [filtres] : [])]
    .filter((o) => !parGeste || estOuvert(o.cle));
  return (
    <>
      <Panneau elements={elements} onglets={onglets} />
      {accord}
    </>
  );
}

// L'onglet, puis sa fenêtre d'accord : le panneau rend deux fois son corps
function useOngletNouvel(offres: OffreEnvoyee[], demarre: () => void, fermer: () => void): [Onglet, React.ReactNode] {
  const [mode, setMode] = useState<Mode>('pc');
  const [offre, setOffre] = useState('');
  const [titre, setTitre] = useState('');
  const [erreur, setErreur] = useState('');
  // Le micro ne s'ouvre qu'une fois l'accord de l'interlocuteur confirmé
  const [accord, setAccord] = useState(false);
  const { occupe, geste } = useGeste(setErreur);
  const demander = (e: React.FormEvent) => {
    e.preventDefault();
    setErreur('');
    setAccord(true);
  };
  const lancer = () => geste(async () => {
    await demarrer({ mode, offre_cle: offre, titre: titre.trim() });
    setTitre('');
    demarre();
  }, () => setAccord(false));
  const onglet: Onglet = {
    cle: 'nouvel', titre: 'Nouvel appel', groupe: 'nouvel',
    corps: (
      <form id="nouvel-appel" className="ruby-f" aria-label="Nouvel appel" onSubmit={demander}>
        {erreur && <p className="avis-f erreur" role="alert">{erreur}</p>}
        <div className="champ"><span className="lib-champ" id="lieu-appel">Où se passe l&apos;appel</span>
          <div className="lieux-f" role="radiogroup" aria-labelledby="lieu-appel">
            <label className="choix lieu-f"><input type="radio" name="lieu-appel" className="cache" checked={mode === 'pc'} onChange={() => setMode('pc')} />
              <b>Sur le PC (Meet, Teams, Zoom…)</b><small>micro + son de l&apos;appel</small></label>
            <label className="choix lieu-f"><input type="radio" name="lieu-appel" className="cache" checked={mode === 'telephone'} onChange={() => setMode('telephone')} />
              <b>Téléphone en haut-parleur</b><small>micro seul</small></label>
          </div>
        </div>
        <ChampListe id="nouvel-offre" libelle="Offre concernée" value={offre} onChange={(e) => setOffre(e.target.value)}>
            <option value="">— aucune offre —</option>
            {offres.map((o) => <option key={o.cle} value={o.cle}>{libelleOffre(o)}</option>)}
          </ChampListe>
        <ChampSaisie id="nouvel-titre" libelle="Titre" maxLength={200} placeholder="Premier échange RH" value={titre} onChange={(e) => setTitre(e.target.value)} />
      </form>
    ),
    pied: (
      <>
        <Action onClick={fermer}>Annuler</Action>
        <Action plein iconeApres={ICONES.fleche_pages} type="submit" form="nouvel-appel" disabled={occupe}>{occupe ? 'Ouverture…' : "Démarrer l'enregistrement"}</Action>
      </>
    ),
  };
  return [onglet, accord && (
    // Pendant l'ouverture du micro, la fenêtre attend sa fin
    <Confirmer question="Prévenez votre interlocuteur" detail="Dites-lui : « Je prends des notes avec un outil de transcription, cela vous convient ? »"
      annuler="Il refuse" action="Il accepte, enregistrer" occupe={occupe} onAnnuler={() => !occupe && setAccord(false)} onConfirmer={lancer} />
  )];
}

function ongletDirect(appel: AppelEnCours, dire: Dire, relire: () => Promise<void>): Onglet {
  return {
    cle: 'direct', titre: 'Appel en cours', label: 'Appel en cours', groupe: 'direct',
    pastille: { initiales: initialesDe(appel.offre.split(' — ')[0] || appel.titre || 'Appel'), classe: 'ap-dir' },
    corps: <EnDirect appel={appel} dire={dire} relire={relire} />,
  };
}

// L'appel en cours : voyant et durée, puis les étapes du logiciel une à une.
function EnDirect({ appel, dire, relire }: { appel: AppelEnCours; dire: Dire; relire: () => Promise<void> }) {
  const enregistre = appel.etape === 'enregistre';
  const lieu = appel.mode === 'pc' ? "Sur le PC · micro et son de l'appel" : 'Téléphone en haut-parleur · micro seul';
  const pourcent = appel.etape === 'modele' || appel.etape === 'transcrit' ? `${Math.round(appel.progression)} %` : '';
  // Les étapes après l'enregistrement ; le modèle ne paraît que s'il se télécharge
  const etapes = Object.keys(ETAPES).filter((e) => e !== 'modele' || appel.etape === 'modele');
  const rang = etapes.indexOf(appel.etape);
  return (
    <div className="fiche-ent ap-fiche">
      <TeteAppel id={appel.numero} classe="ap-dir"
        titre={<h3 title={appel.titre || 'Appel'}>{appel.titre || 'Appel'}</h3>}
        meta={<><span>{appel.mode === 'pc' ? 'Sur le PC' : 'Au téléphone'}</span><span className="eo ap-dir">{appel.etape === 'erreur' ? 'Erreur' : ETAPES[appel.etape]}</span></>} />
      <div className="vue-fe ap-direct-vue">
        {appel.etape === 'erreur' ? (
          <div className="dr-bloc">
            <p className="avis-f erreur" role="alert">{appel.erreur || 'Erreur du logiciel Ovrane.'}</p>
            <p className="dr-lieu">{[lieu, appel.offre].filter(Boolean).join(' · ')}</p>
            <PiedDirect erreur numero={appel.numero} dire={dire} relire={relire} />
          </div>
        ) : enregistre ? (
          <div className="dr-bloc">
            <span className="dr-voyant"><span className="voyant" aria-hidden="true" />Enregistrement</span>
            <Minuteur debut={appel.debut} className="dr-temps mono" />
            <p className="dr-lieu">{[lieu, appel.offre].filter(Boolean).join(' · ')}</p>
            <PiedDirect erreur={false} numero={appel.numero} dire={dire} relire={relire} />
          </div>
        ) : (
          <div className="dr-bloc">
            {pourcent && (
              <div className="dr-jauge"><span className="cap">{ETAPES[appel.etape]}</span><b className="mono">{pourcent}</b><span className="dr-barre"><i style={{ width: pourcent.replace(' ', '') }} /></span></div>
            )}
            <ol className="dr-etapes" aria-label="Étapes du logiciel">
              {etapes.map((e, i) => (
                <li key={e} className={i < rang ? 'faite' : i === rang ? 'active' : undefined} aria-current={i === rang ? 'step' : undefined}>
                  <span className="dr-point" aria-hidden="true" />{ETAPES[e]}{i === rang && pourcent && <b className="mono">{pourcent}</b>}
                </li>
              ))}
            </ol>
            <p className="dr-lieu">{[lieu, appel.offre].filter(Boolean).join(' · ')}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// Terminer ou abandonner pendant l'enregistrement, Réessayer après une erreur
function PiedDirect({ erreur, numero, dire, relire }: { erreur: boolean; numero: number; dire: Dire; relire: () => Promise<void> }) {
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const [confirmer, setConfirmer] = useState(false);
  const abandon = () => geste(async () => {
    await abandonner(numero);
    dire("Appel abandonné : rien n'a été gardé.");
  }, () => {
    setConfirmer(false);
    return relire();
  });
  return erreur ? (
    <Action plein icone={ICONES.reprendre} disabled={occupe} onClick={() => void geste(reprendre)}>Réessayer</Action>
  ) : (
    <div className="dr-gestes">
      <Action className="dr-terminer" icone={ICONES.arreter} disabled={occupe} onClick={() => void geste(terminer)}>{occupe ? 'Clôture…' : "Terminer l'appel"}
      </Action>
      <Action rouge aria-haspopup="dialog" disabled={occupe} onClick={() => setConfirmer(true)}>Abandonner</Action>
      {confirmer && (
        <Confirmer question="Abandonner l'enregistrement ?" detail="L'audio est effacé de ce PC sans être transcrit, et l'appel est retiré d'Illusion." action="Abandonner"
          occupe={occupe} onAnnuler={() => setConfirmer(false)} onConfirmer={abandon} />
      )}
    </div>
  );
}

// Réglages Appels de l'admin, comme dans Offres : le modèle de l'analyse.
function useOngletReglages(actif: boolean, fermer: () => void, dire: Dire): Onglet {
  // Réglages gardés d'une visite à l'autre, relus à l'ouverture.
  const [lus, setLus] = useState(() => repris<Parametres | null>('appels:reglages', null));
  const [modele, setModele] = useState(() => lus?.ruby_modele ?? '');
  useGarder('appels', { reglages: lus });
  const [erreur, setErreur] = useState('');
  const { occupe, geste } = useGeste(setErreur);
  const prendre = (p: Parametres) => {
    setLus(p);
    setModele(p.ruby_modele);
  };
  useParametresOuverts<Parametres>(actif, prendre, setErreur);
  const serveur = lus && modele !== lus.ruby_modele ? { ruby_modele: modele } : {};
  const enregistrer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Object.keys(serveur).length) return;
    return geste(async () => {
      prendre(await appeler<Parametres>('/parametres', { methode: 'PUT', corps: serveur }));
      setErreur('');
      dire('Réglages des appels enregistrés.');
    });
  };
  return {
    cle: 'admin', titre: 'Admin', label: 'Administration de la page Appels', admin: true, groupe: 'reglages',
    corps: (
      <form id="reglages-appels-admin" className="ruby-f" aria-label="Réglages du serveur" onSubmit={enregistrer}>
        {erreur && <p className="avis-f erreur" role="alert">{erreur}</p>}
        {!lus && !erreur && <p className="texte-f">Lecture des réglages…</p>}
        {lus && (
          <SectionFiche titre="Serveur">
            <ChampListe id="ruby-modele" libelle="Modèle de l'analyse" aide="Celui qui lit la transcription et en tire le résumé, les questions, les engagements et ce qu'il reste à faire. Vide : celui des mails." value={modele} onChange={(e) => setModele(e.target.value)}>
              <OptionsModele modeles={lus.modeles ?? []} vide="— celui des mails —" valeur={modele} />
            </ChampListe>
          </SectionFiche>
        )}
      </form>
    ),
    pied: (
      <>
        <Action onClick={() => { if (lus) setModele(lus.ruby_modele); fermer(); }}>Annuler</Action>
        <Action plein className="enregistrer" type="submit" form="reglages-appels-admin" disabled={!Object.keys(serveur).length || occupe}>Enregistrer</Action>
      </>
    ),
  };
}
