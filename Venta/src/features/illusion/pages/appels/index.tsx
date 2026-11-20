'use client';

import './appels.css';
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { useSondage } from '../../activite/sondage';

import { Fenetre, LARGEUR_ACTIVITE, usePanneau, useVues, type ArbreDepart } from '../../dock/Dock';
import { ECART } from '../../dock/moteur';
import { BoutonFermer, Confirmer, Panneau, type Elements, type Onglet } from '../../dock/Panneau';
import { ongletFicheOffre } from '../../partage/FicheOffre';
import type { ProprietesPage } from '../liste';
import { demarrer, nomEnDirect, oublierAvis, terminer, useDirect, type Mode, type Tour } from './direct';
import { useParametresOuverts, duree, useEchap, useGeste } from '../commun';
import { Action } from '../../elements/Action';
import { ChampSaisie, ChampListe, OptionsModele, SectionFiche } from '../../elements/Champ';
import { ChoixCherche } from '../../elements/Menu';
import { ChampRecherche } from '../../elements/ChampRecherche';
import { ActionOnglet, useOuvreur } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { ouvrable } from '../../elements/Case';
import { useAvis, type Dire } from '../../elements/Avis';
import { dateUtc, dollars, jourMois, message, optionsGroupe, quand } from '../../elements/format';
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
type Parametres = { ruby_cle: boolean; ruby_modele_parole: string; ruby_modele: string; modeles: { nom: string; modele?: string }[] };

// Lignes lues par demande au défilement ; lignes rendues au-delà de l'écran
const TRANCHE = 50;
const MARGE = 8;
const SANS_FILTRE: Filtres = { du: '', au: '', offre: '', mode: '', analyse: '' };
const MODES: Record<string, string> = { pc: 'sur PC', telephone: 'au téléphone' };
const MODELES_PAROLE = ['universal-streaming-multilingual', 'universal-3-6-pro'];

const minutes = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const libelleOffre = (o: OffreEnvoyee) => `${o.entreprise} — ${o.titre} · ${jourMois(o.envoyee_le)}`;


// Activité | liste | détail ou panneau : fermés, leur place va à la liste.
const ARBRE: ArbreDepart = (zone, style) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  const reste = zone.w - LARGEUR_ACTIVITE - 2 * ECART;
  // Mêmes largeurs qu'ailleurs : le détail fermé rend son écart au panneau
  return { dir: 'row', enfants: [{ id: 'activite' }, { id: 'appels' }, { id: 'appel' }, { id: 'panneau' }], parts: [LARGEUR_ACTIVITE, Math.max(reste - lp, 1), 0, lp - ECART] };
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

// Une case vide par colonne : un colspan créerait des colonnes fantômes
function Cases({ n }: { n: number }) {
  return <>{Array.from({ length: n }, (_, i) => <td key={i} />)}</>;
}

export default function PageAppels({ compte }: ProprietesPage) {
  const direct = useDirect();
  return (
    <PageDock id="appels" principal="appels" arbre={ARBRE} panneau={direct.appel ? 'direct' : compte.admin ? 'reglages' : null}
      fenetres={{ appels: { mini: [420, 220], pref: [560, 360], flot: [640, 480] }, appel: { mini: [400, 260], pref: [520, 400], flot: [560, 620] } }}>
      <Appels admin={compte.admin} />
    </PageDock>
  );
}

function Appels({ admin }: { admin: boolean }) {
  const { onglet, objet, ouvrir, estOuvert, fermer } = usePanneau();
  const { vues, focus, fermerVue } = useVues();
  const ouvreur = useOuvreur();
  const direct = useDirect();
  const { dire, vue: avis } = useAvis('avis-appels', true);
  // Ce qui a été lu et choisi reste d'une visite à l'autre, relu en arrière-plan
  const [choisi, setChoisi] = useState(() => repris<number | null>('appels:choisi', null));
  const [filtres, setFiltres] = useState(() => repris<Filtres>('appels:filtres', SANS_FILTRE));
  const [q, setQ] = useState(() => repris('appels:q', ''));
  const [liste, setListe] = useState(() => repris<ListeLue | null>('appels:liste', null));
  const [offres, setOffres] = useState(() => repris<OffreEnvoyee[]>('appels:offres', []));
  useGarder('appels', { choisi, filtres, q, liste, offres });
  // La recherche part 300 ms après la dernière frappe
  const [saisie, setSaisie] = useState(q);
  useEffect(() => {
    if (saisie === q) return;
    const minuteur = setTimeout(() => setQ(saisie), 300);
    return () => clearTimeout(minuteur);
  }, [saisie, q]);
  const [version, setVersion] = useState(0);
  const [tour, setTour] = useState(0);
  const defile = useRef<HTMLDivElement>(null);

  // Après un geste : la liste, les offres envoyées et l'appel montré se relisent
  const lireOffres = useCallback(() => appeler<{ offres: OffreEnvoyee[] }>('/vues/appels/offres').then((r) => setOffres(r.offres), (e) => dire(message(e), true)), [dire]);
  const relire = useCallback(() => {
    setTour((t) => t + 1);
    setVersion((v) => v + 1);
    return lireOffres();
  }, [lireOffres]);
  // Lus à l'arrivée et après chaque geste ; l'appel terminé s'affiche vite.
  useEffect(() => {
    if (direct.analyse !== null) setChoisi(direct.analyse);
    else void relire();
  }, [direct.analyse, relire]);
  useEffect(() => {
    if (!direct.avis) return;
    dire(direct.avis.texte, direct.avis.erreur);
    oublierAvis();
  }, [direct.avis, dire]);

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
  const [hauteur, setHauteur] = useState(56);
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
    const h = defile.current?.querySelector('tbody tr[data-rang]')?.getBoundingClientRect().height;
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
    if (direct.appel?.id === a.id) {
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
  const suggestions = [liste?.appels ?? [], ...Object.values(tranches)].flat().flatMap((a) => [a.entreprise, a.intitule, a.titre]);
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

  return (
    <>
      <Fenetre id="appels" as="main" className="tableau liste-appels" aria-label="Appels" titrePrise="Glisser pour détacher la liste des appels">
        <div className="outils">
          <label className="recherche" title="Rechercher dans les appels">
            {ICONES.loupe}
            <ChampRecherche section="appels" suggestions={suggestions} valeur={saisie} changer={setSaisie} placeholder="Titre, entreprise, intitulé…" aria-label="Rechercher dans les appels" />
          </label>
          <span className="espace" />
          <div className="actions" role="group" aria-label="Actions">
            <ActionOnglet cle="filtres" icone={ICONES.filtres} title="Filtrer les appels : date, offre, mode, analyse">
              {nFiltres ? `Filtres · ${nFiltres}` : 'Filtres'}
            </ActionOnglet>
            <Action plein iconeApres={ICONES.plus_pages} aria-haspopup="dialog" aria-expanded={estOuvert('nouvel') || estOuvert('direct')} {...ouvreur(direct.appel ? 'direct' : 'nouvel')}>
              Nouvel appel
            </Action>
            <ActionOnglet cle="reglages" txt={false} icone={ICONES.reglages} title="Réglages" aria-label="Réglages" />
          </div>
        </div>
        <div className="defile" ref={defile} onScroll={mesurer}>
          <table>
            <thead><tr><th>Quand</th><th>Appel</th><th>Durée</th><th>Coût</th><th aria-label="Analyse" /></tr></thead>
            <tbody>
              {premiere > 0 && <tr className="espaceur" aria-hidden="true" style={{ height: premiere * hauteur }}><Cases n={5} /></tr>}
              {rangs.map((i) => {
                const a = ligneDe(i);
                // Une tranche pas encore arrivée : des lignes vides de même hauteur
                if (!a) return <tr key={`attente-${i}`} className="attente" aria-hidden="true" style={{ height: hauteur }}><Cases n={5} /></tr>;
                const enDirect = direct.appel?.id === a.id;
                const classe = (enDirect && onglet === 'direct') || (onglet === 'appel' && objet === String(a.id)) ? 'ouverte' : onglet === null && a.id === choisi ? 'choisi' : '';
                const offre = [a.entreprise, a.intitule].filter(Boolean).join(' · ');
                return (
                  <tr key={`${i}|${a.id}`} data-rang={i} className={classe} {...ouvrable('appel', a.id, () => ouvrirLigne(a))} aria-selected={classe !== ''} title={enDirect ? 'Voir la transcription en direct' : undefined}>
                    <td className="mono d">{quand(a.debut)}</td>
                    <td><span className="t-appel" title={a.titre || 'Appel'}>{a.titre || 'Appel'}</span><span className={`offre-appel${offre ? '' : ' sans'}`} title={offre || undefined}>{offre || 'aucune offre'}</span></td>
                    <td className="d">{a.fin ? duree(a.duree_s) : <span className="direct-c">en cours</span>}</td>
                    <td className="mono d">{a.fin ? dollars(a.cout) : '—'}</td>
                    <td>{a.analyse && <span className="analyse-faite">analysé</span>}</td>
                  </tr>
                );
              })}
              {derniere < total && <tr className="espaceur" aria-hidden="true" style={{ height: (total - derniere) * hauteur }}><Cases n={5} /></tr>}
              {lue && !total && (
                <tr className="vide-f"><td colSpan={5}>{q || nFiltres ? 'Aucun appel ne répond à la recherche ou aux filtres.' : 'Aucun appel enregistré : démarrez le premier par « Nouvel appel ».'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {avis}
      </Fenetre>
      <Detail offres={offres} choisi={choisi} version={version} setChoisi={setChoisi} dire={dire} relire={relire} oublier={oublier} />
      <PanneauAppels admin={admin} offres={offres} version={version} dire={dire} relire={relire} connue={connue} oublier={oublier} filtres={ongletFiltres} />
    </>
  );
}

type ProprietesDetail = {
  offres: OffreEnvoyee[]; choisi: number | null; version: number; setChoisi: (id: number | null) => void; dire: Dire; relire: () => Promise<void>; oublier: (id: number) => void;
};

// L'appel choisi au clic gauche ; sans appel ou panneau ouvert, fenêtre fermée
function Detail({ offres, choisi, version, setChoisi, dire, relire, oublier }: ProprietesDetail) {
  const { onglet } = usePanneau();
  // Fermée, elle garde son appel le temps de se replier ; effacé, non
  const [montre, setMontre] = useState(choisi);
  if (choisi !== null && montre !== choisi) setMontre(choisi);
  return (
    <Fenetre id="appel" className="detail-appel" hidden={onglet !== null || choisi === null} aria-label="Appel choisi" titrePrise="Glisser pour détacher l'appel choisi">
      <BoutonFermer titre="Fermer la fenêtre" label="Fermer la fenêtre de l'appel choisi" onClick={() => setChoisi(null)} />
      {montre !== null && (
        <ContenuAppel key={montre} id={montre} offres={offres} version={version} dire={dire} relire={relire} supprime={() => {
          setMontre(null);
          oublier(montre);
        }} />
      )}
    </Fenetre>
  );
}

type ProprietesContenu = { id: number; offres: OffreEnvoyee[]; version: number; dire: Dire; relire: () => Promise<void>; supprime: () => void };

// Un appel en fenêtre : titre, offre, voix, transcription, analyse, gestes.
// Le micro d'abord, puis le son de l'appel, chaque piste par lettre
const nomsDe = (d: DetailAppel) => Object.fromEntries(d.segments.map((s) => [`${s.piste}:${s.locuteur || ''}`, s.nom])
  .sort(([a], [b]) => Number(a.startsWith('appel')) - Number(b.startsWith('appel')) || a.localeCompare(b)));

function ContenuAppel({ id, offres, version, dire, relire, supprime }: ProprietesContenu) {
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
  const analyseEnCours = direct.analyse === id;

  const montrer = useCallback((d: DetailAppel) => {
    detailVu.current = d;
    setDetail(d);
    setTitre(d.titre);
    setNoms(nomsDe(d));
  }, []);
  useEffect(() => {
    if (analyseEnCours) return;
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
  }, [id, version, analyseEnCours, montrer]);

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
    // La durée facturée est perdue avec la page : la transcription la remplace.
    const secondes = Math.max(0, ...a.segments.map((s) => s.fin)) / 1000;
    await appeler(`/appels/${a.id}/fin`, { methode: 'POST', corps: { secondes: secondes * (a.mode === 'pc' ? 2 : 1), secondes_voix: secondes, analyser: a.segments.length > 0 } });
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
  const enDirect = lu !== null && direct.appel?.id === lu.id;

  return (
    <div className="appel-d">
      {analyseEnCours ? (
        <p className="vide-appel" role="status"><b>Analyse de la conversation…</b>Elle prend une minute au plus.</p>
      ) : erreur ? (
        <p className="vide-appel" role="alert"><b>Appel illisible.</b>{erreur}</p>
      ) : !lu ? (
        <p className="vide-appel" aria-busy><b>Lecture de l’appel…</b></p>
      ) : (
        <>
          <div className="tete-appel">
            <input className="titre-appel" value={titre} placeholder="Titre de l'appel" aria-label="Titre de l'appel" onChange={(e) => setTitre(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={() => titre.trim() !== lu.titre && void modifier({ titre }, 'Titre enregistré.')} />
            <p className="meta-appel">
              {[quand(lu.debut), lu.mode === 'pc' ? 'sur PC' : 'au téléphone', lu.fin ? duree(Math.round((dateUtc(lu.fin).getTime() - dateUtc(lu.debut).getTime()) / 1000)) : 'en cours', lu.fin ? dollars(lu.cout) : ''].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="champ">
            <span className="lib-offre">
              <label htmlFor={`${base}-offre`}>Offre concernée</label>
              {lu.offre_cle && <button type="button" className="lien-d" aria-haspopup="dialog" data-ouvre="fiche-offre" data-objet={lu.offre_cle} onClick={() => ouvrir('fiche-offre', lu.offre_cle)}>Voir la fiche</button>}
            </span>
            <select id={`${base}-offre`} className="saisie" value={lu.offre_cle} onChange={(e) => void modifier({ offre_cle: e.target.value }, 'Appel rattaché.')}>
              <option value="">— aucune offre —</option>
              {lu.offre_cle && !offres.some((o) => o.cle === lu.offre_cle) && <option value={lu.offre_cle}>{lu.offre || lu.offre_cle}</option>}
              {offres.map((o) => <option key={o.cle} value={o.cle}>{libelleOffre(o)}</option>)}
            </select>
          </div>
          {voix.length > 0 && (
            <form className="voix-appel" aria-label="Noms des voix" onSubmit={(e) => { e.preventDefault(); void modifier({ locuteurs: noms }, 'Noms des voix enregistrés.'); }}>
              {voix.map((cle) => {
                const [piste, lettre] = cle.split(':');
                return (
                  <ChampSaisie id={`${base}-voix-${cle}`} libelle={<>{piste === 'appel' ? "Son de l'appel" : 'Micro'}{lettre ? ` · voix ${lettre}` : ''}</>} key={cle} value={noms[cle]} onChange={(e) => setNoms((n) => ({ ...n, [cle]: e.target.value }))} />
                );
              })}
              <Action type="submit">Enregistrer les noms</Action>
            </form>
          )}
          <div className="defile-appel">
            <h3 className="etiquette">Transcription</h3>
            {lu.segments.length ? (
              <ol className="transcription">
                {lu.segments.map((s) => (
                  <li key={`${s.piste}-${s.ordre}`}>
                    <time>{minutes(s.debut)}</time>
                    <b className={(lu.mode === 'pc' && s.piste === 'micro') || s.nom === 'Moi' ? 'v-moi' : 'v-autre'}>{s.nom}</b>{s.texte}
                  </li>
                ))}
              </ol>
            ) : <p className="texte-f">Rien n&apos;a été transcrit.</p>}
            <h3 className="etiquette">Analyse</h3>
            {lues ? (
              <dl className="analyse">{lues.map((p, i) => <Fragment key={i}><dt>{p.titre}</dt><dd>{p.corps}</dd></Fragment>)}</dl>
            ) : lu.analyse ? <p className="analyse-brute">{lu.analyse}</p> : <p className="texte-f">Pas encore d&apos;analyse.</p>}
          </div>
          {confirmer && (
            <Confirmer question="Supprimer l'appel ?" detail="Sa transcription et son analyse sont effacées." action="Supprimer"
              onAnnuler={() => setConfirmer(false)} onConfirmer={supprimer} />
          )}
          <div className="pied-appel">
            {!lu.fin && !enDirect && (
              <Action plein iconeApres={ICONES.coche} disabled={geste !== null} title="L'appel s'est interrompu sans « Terminer » (onglet fermé, coupure) : il se clôt sur la durée de sa transcription, estimée à son dernier tour de parole." onClick={() => void clore()}>
                {geste === 'clore' ? 'Clôture…' : "Clore l'appel"}
              </Action>
            )}
            <Action icone={ICONES.reprendre} disabled={!lu.segments.length || geste !== null || enDirect} onClick={() => void analyser()}>{geste === 'analyser' ? 'Analyse en cours…' : lu.analyse ? "Refaire l'analyse" : 'Analyser'}
            </Action>
            <Action rouge icone={ICONES.supprimer} aria-haspopup="dialog" disabled={enDirect} onClick={() => setConfirmer(true)}>Supprimer l&apos;appel
            </Action>
          </div>
        </>
      )}
    </div>
  );
}

type ProprietesPanneau = {
  admin: boolean; offres: OffreEnvoyee[]; version: number; dire: Dire; relire: () => Promise<void>;
  connue: (id: number) => LigneAppel | undefined; oublier: (id: number) => void; filtres: Onglet;
};

// Panneau : éléments, Nouvel appel ou En direct, Réglages, Filtres ouverts.
function PanneauAppels({ admin, offres, version, dire, relire, connue, oublier, filtres }: ProprietesPanneau) {
  const { ouvrir, estOuvert, fermer } = usePanneau();
  const { vues, fermerVue } = useVues();
  const ouverts = vues[0].objets;
  const direct = useDirect();
  const reglages = useOngletReglages(admin, estOuvert('reglages') || estOuvert('admin'), fermer, dire);
  const nouvel = useOngletNouvel(offres, () => {
    ouvrir('direct');
    void relire();
  }, fermer);
  // L'appel terminé, toute fenêtre du direct se ferme, panneau compris.
  useEffect(() => {
    if (!direct.appel) vues.filter((v) => v.cle === 'direct' && !v.ferme).forEach((v) => fermerVue(v.id));
  }, [vues, direct.appel, fermerVue]);
  const elements: Elements = {
    appel: (n) => {
      const ligne = connue(Number(n));
      return {
        cle: 'appel', titre: ligne ? `Appel · ${quand(ligne.debut)}` : 'Appel', label: `Appel · ${ligne?.titre || 'sans titre'}`,
        corps: <ContenuAppel id={Number(n)} offres={offres} version={version} dire={dire} relire={relire} supprime={() => oublier(Number(n))} />,
      };
    },
    'fiche-offre': (c) => ongletFicheOffre(c),
  };
  // Les onglets d'actions ne restent que s'ils sont ouverts.
  const parGeste = Object.keys(elements).some((c) => ouverts[c] !== undefined);
  const onglets = [direct.appel ? ongletDirect() : nouvel, ...(admin ? [reglages.admin] : []), reglages.onglet, ...(estOuvert('filtres') ? [filtres] : [])].filter((o) => !parGeste || estOuvert(o.cle));
  return <Panneau elements={elements} onglets={onglets} />;
}

function useOngletNouvel(offres: OffreEnvoyee[], demarre: () => void, fermer: () => void): Onglet {
  const [mode, setMode] = useState<Mode>('pc');
  const [offre, setOffre] = useState('');
  const [titre, setTitre] = useState('');
  const [erreur, setErreur] = useState('');
  const { occupe, geste } = useGeste(setErreur);
  const lancer = (e: React.FormEvent) => {
    e.preventDefault();
    setErreur('');
    return geste(async () => {
      await demarrer({ mode, offre_cle: offre, titre: titre.trim() });
      setTitre('');
      demarre();
    });
  };
  return {
    cle: 'nouvel', titre: 'Nouvel appel', groupe: 'nouvel',
    corps: (
      <form id="nouvel-appel" className="ruby-f" aria-label="Nouvel appel" onSubmit={lancer}>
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
        <ChampSaisie id="nouvel-titre" libelle="Titre" placeholder="Premier échange RH" value={titre} onChange={(e) => setTitre(e.target.value)} />
        <p className="aide-champ">Seul le texte est gardé, jamais l&apos;audio : prévenez votre interlocuteur que l&apos;appel est transcrit.</p>
        <p className="aide-champ">Sur le PC, le navigateur demande quel onglet ou quel écran partager : choisissez celui de l&apos;appel et cochez « Partager l&apos;audio ». Un casque évite que le micro reprenne la voix de l&apos;interlocuteur.</p>
      </form>
    ),
    pied: (
      <>
        <Action onClick={fermer}>Annuler</Action>
        <Action plein iconeApres={ICONES.fleche_pages} type="submit" form="nouvel-appel" disabled={occupe}>{occupe ? 'Ouverture…' : "Démarrer l'enregistrement"}</Action>
      </>
    ),
  };
}

function ongletDirect(): Onglet {
  return { cle: 'direct', titre: 'En direct', label: 'Appel en cours', groupe: 'direct', corps: <EnDirect />, pied: <PiedDirect /> };
}

// La transcription qui arrive : tours finis, puis la phrase en cours estompée.
function EnDirect() {
  const direct = useDirect();
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const liste = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && setMaintenant(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    liste.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [direct.tours.length, direct.partiels]);
  const appel = direct.appel;
  if (!appel) return null;
  const mode = appel.mode;
  return (
    <div className="ruby-f">
      <p className="live-tete"><span className="voyant-live" aria-hidden="true" /><span className="live-titre">{appel.titre || 'Appel'} — transcription en cours</span>
        <time aria-label="Durée de l'appel">{minutes(Math.max(0, maintenant - direct.debut))}</time></p>
      <p className="meta-f">{[mode === 'pc' ? "Sur le PC · micro et son de l'appel" : 'Téléphone en haut-parleur · micro seul, voix séparées', appel.offre].filter(Boolean).join(' · ')}</p>
      {/* L'annonce dite à voix haute vaut prévention (C. pén., art. 226-1). */}
      <p className="aide-champ">À dire en premier : « Je prends des notes avec un outil de transcription, cela vous convient ? » S&apos;il refuse, terminez l&apos;appel puis supprimez-le.</p>
      <ol className="tours-direct" ref={liste} aria-live="polite">
        {direct.tours.map((t) => (
          <li key={`${t.piste}-${t.ordre}`}><b className={mode === 'pc' && t.piste === 'micro' ? 'v-moi' : 'v-autre'}>{nomEnDirect(t.piste, t.locuteur, mode)}</b>{t.texte}</li>
        ))}
        {direct.partiels.map((p) => (
          <li key={`partiel-${p.piste}`} className="partiel"><b className={mode === 'pc' && p.piste === 'micro' ? 'v-moi' : 'v-autre'}>{mode === 'pc' && p.piste === 'micro' ? 'Moi' : '…'}</b>
            {p.texte}<span className="points" aria-hidden="true"><i /><i /><i /></span></li>
        ))}
        {!direct.tours.length && !direct.partiels.length && <li className="partiel">En attente de la première phrase…</li>}
      </ol>
    </div>
  );
}

function PiedDirect() {
  const direct = useDirect();
  return (
    <>
      <span className="aide-champ gauche">Seul le texte est gardé.</span>
      <Action rouge icone={ICONES.arreter} disabled={direct.cloture} onClick={() => void terminer()}>{direct.cloture ? 'Clôture…' : "Terminer l'appel"}
      </Action>
    </>
  );
}

// Réglages Appels : clé et modèle de transcription ; l'analyse, dans Admin.
function useOngletReglages(admin: boolean, actif: boolean, fermer: () => void, dire: Dire): { onglet: Onglet; admin: Onglet } {
  // Réglages gardés d'une visite à l'autre, relus à l'ouverture.
  const [lus, setLus] = useState(() => repris<Parametres | null>('appels:reglages', null));
  const [cle, setCle] = useState('');
  const [parole, setParole] = useState(() => lus?.ruby_modele_parole ?? '');
  const [modele, setModele] = useState(() => lus?.ruby_modele ?? '');
  useGarder('appels', { reglages: lus });
  const [erreur, setErreur] = useState('');
  const { occupe, geste } = useGeste(setErreur);
  const prendre = (p: Parametres) => {
    setLus(p);
    setCle('');
    setParole(p.ruby_modele_parole);
    setModele(p.ruby_modele);
  };
  useParametresOuverts<Parametres>(actif, prendre, setErreur);
  const changes = lus ? {
    ...(cle ? { ruby_cle: cle } : {}),
    ...(parole !== lus.ruby_modele_parole ? { ruby_modele_parole: parole } : {}),
  } : {};
  const serveur = lus && admin && modele !== lus.ruby_modele ? { ruby_modele: modele } : {};
  // Chaque formulaire envoie ses champs ; l'autre garde sa saisie
  const enregistrer = (envoi: Record<string, unknown>, reprendre: (p: Parametres) => void) => (e: React.FormEvent) => {
    e.preventDefault();
    if (!Object.keys(envoi).length) return;
    return geste(async () => {
      const r = await appeler<Parametres>('/parametres', { methode: 'PUT', corps: envoi });
      setLus(r);
      reprendre(r);
      setErreur('');
      dire('Réglages des appels enregistrés.');
    });
  };
  const etat = (
    <>
      {erreur && <p className="avis-f erreur" role="alert">{erreur}</p>}
      {!lus && !erreur && <p className="texte-f">Lecture des réglages…</p>}
    </>
  );
  const onglet: Onglet = {
    cle: 'reglages', titre: 'Réglages · Appels', label: 'Réglages · Appels', groupe: 'reglages',
    corps: (
      <form id="reglages-appels" className="ruby-f" aria-label="Réglages · Appels" onSubmit={enregistrer(changes, (r) => {
        setCle('');
        setParole(r.ruby_modele_parole);
      })}>
        {etat}
        {lus && (
          <SectionFiche titre="RUBY">
            <ChampSaisie id="ruby-cle" libelle="Clé AssemblyAI" aide="Sur assemblyai.com : 50 $ offerts à l&apos;inscription, soit environ 180 heures d&apos;appels en multilingual." type="password" autoComplete="off" placeholder={lus.ruby_cle ? 'enregistrée' : 'non renseignée'} value={cle} onChange={(e) => setCle(e.target.value)} />
            <ChampListe id="ruby-parole" libelle="Modèle de transcription" aide="Multilingual : 0,15 $/h, français, anglais, espagnol, allemand, italien, portugais. 3.6 Pro : 0,45 $/h, plus précis sur un haut-parleur de téléphone. Séparer les voix ajoute 0,12 $/h." value={parole} onChange={(e) => setParole(e.target.value)}>
                {MODELES_PAROLE.map((m) => <option key={m} value={m}>{m}</option>)}
              </ChampListe>
          </SectionFiche>
        )}
      </form>
    ),
    pied: (
      <>
        <Action onClick={() => { if (lus) { setCle(''); setParole(lus.ruby_modele_parole); } fermer(); }}>Annuler</Action>
        <Action plein iconeApres={ICONES.coche} type="submit" form="reglages-appels" disabled={!Object.keys(changes).length || occupe}>Enregistrer</Action>
      </>
    ),
  };
  // L'admin a son onglet, comme dans Offres : le modèle de l'analyse
  return {
    onglet,
    admin: {
      cle: 'admin', titre: 'Admin', label: 'Administration de la page Appels', admin: true, groupe: 'reglages',
      corps: (
        <form id="reglages-appels-admin" className="ruby-f" aria-label="Réglages du serveur" onSubmit={enregistrer(serveur, (r) => setModele(r.ruby_modele))}>
          {etat}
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
          <Action plein iconeApres={ICONES.coche} type="submit" form="reglages-appels-admin" disabled={!Object.keys(serveur).length || occupe}>Enregistrer</Action>
        </>
      ),
    },
  };
}
