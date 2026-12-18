'use client';

import './fiches.css';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { appeler } from '../../api';
import { DUREES, ecrire, effacer, mouvementReduit, type Controle } from '../../partage/glyphes';
import { ecrireBrouillon, lireBrouillon, repris, useGarder } from '../../stockage';
import { useSondage } from '../../activite/sondage';
import { Dock, Fenetre, usePanneau, useVues, type ArbreDepart } from '../../dock/Dock';
import { useAvis, type Dire } from '../../elements/Avis';
import { Confirmer, MarqueAdmin, Panneau, type Onglet } from '../../dock/Panneau';
import { CANAUX, ConfirmerQuestion, ETATS, Etape, FLECHE, Marques, initialesDe, libelleEtat, ongletDejaAudite, ongletFicheEntreprise, sansProtocole, useFicheEntreprise, useQuestionsFiche } from '../../partage/FicheEntreprise';
import { ongletFicheOffre } from '../../partage/FicheOffre';
import { duree, useEchap, useEnvoiPose, useGeste } from '../commun';
import { ChoixCherche, MenuFiltre, useClicDehors } from '../../elements/Menu';
import { useOuvreur } from '../../elements/Groupes';
import { useCoches } from '../../elements/Case';
import { Action } from '../../elements/Action';
import { BarreOutils, BarreSelection } from '../../elements/BarreOutils';
import { Champ, Interrupteur, ChampSaisie, SectionFiche, LibelleValeur, OptionsModele, LIMITES } from '../../elements/Champ';
import { ICONES } from '../../elements/icones';
import { ouvrable } from '../../elements/Case';
import { lienSur, message, optionsGroupe, parVirgules, quand } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

const BARRES = <span className="barres vivant" aria-hidden="true"><i /><i /><i /><i /></span>;

const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};

// Fiches et panneau partagent leur rangée
export const arbreFiches = (panneau: (largeurEcran: number) => number | null): ArbreDepart => (zone, style, { ecart, fixe }) => {
  const lp = panneau(window.innerWidth) ?? (parseFloat(style.getPropertyValue('--panneau')) || 440);
  // Téléphone : la fiche prend toute la largeur, la liste revient à sa fermeture
  if (fixe && window.matchMedia(TEL).matches) return { dir: 'row', enfants: [{ id: 'fiches' }, { id: 'panneau' }], parts: [0, zone.w] };
  return { dir: 'row', enfants: [{ id: 'fiches' }, { id: 'panneau' }], parts: [Math.max(zone.w - lp - ecart, 470), lp] };
};

// Briques qui tournent au nom du compte, relues toutes les 5 s
export function useBriques(section: string) {
  const [actives, setActives] = useState(() => repris(`${section}:briques:actives`, new Set<string>()));
  useGarder(`${section}:briques`, { actives });
  const lire = useCallback(async () => {
    try {
      const vu = await appeler<{ briques_en_cours: { nom: string }[] }>('/pipeline');
      setActives(new Set(vu.briques_en_cours.map((b) => b.nom)));
    } catch {
      // Serveur injoignable : les lots restent jusqu'à la prochaine lecture
    }
  }, []);
  useSondage(lire, 5000);
  return { actives, lire };
}

export type Confirmation = { question: string; detail?: React.ReactNode; action: string; faire: () => Promise<void> } | null;

type Ligne = {
  siren: string; nom: string; secteur: string | null; localisation: string | null; effectif: string | null; site: string | null;
  email: string | null; telephone: string | null; tags: string[]; offres: number; etat: string;
};
// Un groupe de la liste séparée, dans l'ordre du serveur ; « - » : sans valeur
type Groupe = { cle: string; n: number };
type OptionsFiches = { lieux: Record<string, number>; secteurs: Record<string, number> };
// `adresse` : la demande qui a rendu la tranche, gardée avec elle
type ReponseFiches = {
  total_filtre: number; total: number; comptes: Record<string, number>; groupes: Groupe[]; options: OptionsFiches;
  lignes: Ligne[]; adresse?: string;
};
// Décomptes que la première tranche rapporte : onglets d'étapes et choix des filtres
type Decomptes = { total: number; filtre: number; comptes: Record<string, number>; options: OptionsFiches };
type FiltresFiches = { lieu: string; secteur: string; offres: number };
// Séparer par : un titre par groupe ; « Aucun » rend une seule liste
type Separation = 'ville' | 'etat' | 'secteur' | 'aucun';
const SEPARATIONS: { cle: Separation; libelle: string }[] = [{ cle: 'ville', libelle: 'Ville' },
  { cle: 'etat', libelle: 'États' }, { cle: 'secteur', libelle: 'Secteur' }, { cle: 'aucun', libelle: 'Aucun' }];
// Par ordre : les noms dans un sens ou l'autre, ou le nombre d'offres, groupes compris
type Ordre = 'az' | 'za' | 'plus' | 'moins';
const ORDRES: { cle: Ordre; libelle: string }[] = [{ cle: 'az', libelle: 'A → Z' }, { cle: 'za', libelle: 'Z → A' },
  { cle: 'plus', libelle: "Plus d'offres" }, { cle: 'moins', libelle: "Moins d'offres" }];
// Lignes lues par demande au défilement ; lignes rendues au-delà de l'écran
const TRANCHE = 50;
const MARGE = 8;
// Hauteur d'un titre de groupe, la même qu'en CSS
const TETE = 44;
// Onglets d'étapes : toutes les fiches, puis une étape chacune
const ETAPES = [{ code: '', libelle: 'Toutes', classe: '' }, ...ETATS];
const nombre = (n = 0) => n.toLocaleString('fr-FR');

// Fiches entreprises par étape, lues par tranches au défilement ; seul l'admin coche
export function ListeFiches({ section, titre, admin, gestes, etat }: {
  // La section qui monte la liste garde ses choix et ses fiches sous son nom
  section: string; titre: string; admin: boolean; gestes: React.ReactNode; etat: EtatFiches;
}) {
  const { avis, dire, version, relire, selection, setSelection: choisir, etape, setEtape, canaux, filtres, separer, setSeparer, ordre, setOrdre,
    decomptes, poserDecomptes, confirmation, setConfirmation } = etat;
  const { onglet, objet, ouvrir, fermer, estOuvert } = usePanneau();
  const ouvreur = useOuvreur();
  const question = useQuestionsFiche();
  const versionFiche = useFicheEntreprise((s) => s.version);
  // Recherche et première tranche restent d'une visite à l'autre
  const garde = `${section}:fiches`;
  const [saisie, setSaisie] = useState(() => repris(`${garde}:saisie`, ''));
  const [cherche, setCherche] = useState(() => repris(`${garde}:cherche`, ''));
  const [donnees, setDonnees] = useState(() => repris<ReponseFiches | null>(`${garde}:donnees`, null));
  useGarder(garde, { saisie, cherche, donnees });
  // Groupes repliés de la liste séparée
  const [replies, setReplies] = useState<Set<string>>(new Set());
  const [erreur, setErreur] = useState('');
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const defile = useRef<HTMLDivElement>(null);
  const rang = useRef(0);

  // La frappe se pose avant de partir
  useEffect(() => {
    if (saisie.trim() === cherche) return;
    const minuteur = setTimeout(() => setCherche(saisie.trim()), 250);
    return () => clearTimeout(minuteur);
  }, [saisie, cherche]);

  // La première tranche vient avec les décomptes ; ce critère nomme la liste
  const critere = new URLSearchParams({
    q: cherche, etat: etape, tags: canaux.join(','), lieu: filtres.lieu, secteur: filtres.secteur,
    offres_min: String(filtres.offres), separer, ordre,
  }).toString();
  const adresse = `/vues/collecte/fiches?${critere}&page=1&taille=${TRANCHE}`;
  // Listes déjà lues, par critère : revenir à une étape la montre sans la relire
  const caches = useRef(new Map<string, { donnees: ReponseFiches; tranches: Record<number, Ligne[]> }>());
  const lue = donnees?.adresse === adresse ? donnees : caches.current.get(critere)?.donnees ?? null;
  const total = lue?.total_filtre ?? 0;
  // Tranches lues après la première : gardées tant que la liste reste la même
  const [tranches, setTranches] = useState<Record<number, Ligne[]>>({});
  const enVol = useRef(new Set<number>());
  const generation = useRef(0);

  // Hauteur réelle d'une ligne, mesurée au rendu
  const [hauteur, setHauteur] = useState(44);
  const [ecran, setEcran] = useState({ haut: 0, rang: 0 });
  const mesurer = useCallback(() => {
    const el = defile.current;
    if (!el) return;
    // Un rendu par ligne franchie, pas un par pixel défilé
    const r = Math.floor(el.scrollTop / hauteur), haut = el.clientHeight;
    setEcran((v) => (v.rang === r && v.haut === haut ? v : { haut, rang: r }));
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
    const h = defile.current?.querySelector('.ligne[data-rang]')?.getBoundingClientRect().height;
    if (h && Math.abs(h - hauteur) > 0.5) setHauteur(h);
  }, [hauteur, lue, tranches]);
  // Parties : un titre par groupe puis ses lignes ; sans séparation, une seule, sans titre
  const groupes = lue?.groupes ?? [];
  const parties: (Groupe & { titre: boolean; ouverte: boolean; rang: number; y: number; lignes: number; fin: number })[] = [];
  for (const g of groupes.length ? groupes : [{ cle: '', n: total }]) {
    const avant = parties[parties.length - 1];
    const titre = groupes.length > 0, ouverte = !titre || !replies.has(g.cle);
    const y = avant?.fin ?? 0, lignes = y + (titre ? TETE : 0);
    parties.push({ ...g, titre, ouverte, rang: avant ? avant.rang + avant.n : 0, y, lignes, fin: lignes + (ouverte ? g.n * hauteur : 0) });
  }
  // Ce qui existe : l'écran et quelques lignes de part et d'autre ; `j0`, `j1` : ses lignes
  const haut0 = (ecran.rang - MARGE) * hauteur, bas0 = (ecran.rang + MARGE) * hauteur + ecran.haut;
  const vues = parties.filter((p) => p.fin > haut0 && p.y < bas0).map((p) => {
    const j0 = Math.max(0, Math.floor((haut0 - p.lignes) / hauteur));
    const j1 = p.ouverte ? Math.max(j0, Math.min(p.n, Math.ceil((bas0 - p.lignes) / hauteur))) : j0;
    // Un titre se rend dès qu'une de ses lignes se voit : il reste collé en haut
    return { ...p, j0, j1, debut: p.titre ? p.y : p.lignes + j0 * hauteur, fin: j1 > j0 ? p.lignes + j1 * hauteur : p.lignes };
  });
  const debut = vues[0]?.debut ?? 0, reste = (parties[parties.length - 1]?.fin ?? 0) - (vues[vues.length - 1]?.fin ?? 0);
  const rangsVus = vues.filter((p) => p.j1 > p.j0);
  const t0 = rangsVus.length ? Math.floor((rangsVus[0].rang + rangsVus[0].j0) / TRANCHE) : 0;
  const t1 = rangsVus.length ? Math.floor((rangsVus[rangsVus.length - 1].rang + rangsVus[rangsVus.length - 1].j1 - 1) / TRANCHE) : -1;
  const ligneDe = (i: number) => (i < TRANCHE ? lue?.lignes[i] : tranches[Math.floor(i / TRANCHE)]?.[i % TRANCHE]);

  // Une tranche en vol à la fois ; la réponse d'une liste quittée se perd
  const lireTranche = useCallback((k: number) => {
    if (enVol.current.has(k)) return;
    enVol.current.add(k);
    const vague = generation.current;
    appeler<ReponseFiches>(`/vues/collecte/fiches?${critere}&page=${k + 1}&taille=${TRANCHE}`)
      .then((r) => {
        if (vague !== generation.current) return;
        setTranches((t) => ({ ...t, [k]: r.lignes }));
        const c = caches.current.get(critere);
        if (c) c.tranches = { ...c.tranches, [k]: r.lignes };
      })
      .catch((e) => vague === generation.current && setErreur(message(e)))
      .finally(() => vague === generation.current && enVol.current.delete(k));
  }, [critere]);
  // Autre liste : reprise de la mémoire et remontée en haut ; liste relue : tout tombe
  const listeVue = useRef(critere);
  useEffect(() => {
    generation.current += 1;
    enVol.current.clear();
    if (listeVue.current === critere) {
      caches.current.clear();
      setTranches({});
      return;
    }
    listeVue.current = critere;
    setTranches(caches.current.get(critere)?.tranches ?? {});
    defile.current?.scrollTo({ top: 0 });
  }, [critere, version, versionFiche]);
  // Les tranches à l'écran non lues partent ; la première vient des décomptes
  useEffect(() => {
    for (let k = Math.max(1, t0); k <= t1; k += 1) {
      if (!tranches[k]) lireTranche(k);
    }
  }, [t0, t1, tranches, lireTranche]);
  // Toutes les 8 s, la première tranche et celles à l'écran se relisent
  const lire = useCallback(async () => {
    const n = ++rang.current;
    for (let k = Math.max(1, t0); k <= t1; k += 1) lireTranche(k);
    try {
      const vu = await appeler<ReponseFiches>(adresse);
      if (n !== rang.current) return;
      setDonnees({ ...vu, adresse });
      caches.current.set(critere, { donnees: { ...vu, adresse }, tranches: caches.current.get(critere)?.tranches ?? {} });
      poserDecomptes({ total: vu.total, filtre: vu.total_filtre, comptes: vu.comptes, options: vu.options });
      setErreur('');
    } catch (e) {
      if (n === rang.current) setErreur(message(e));
    }
  }, [adresse, critere, t0, t1, lireTranche, poserDecomptes]);
  useSondage(lire, 8000, true, `${adresse}|${version}|${versionFiche}`);
  // Une liste déjà montrée qui ne se relit plus le dit par un avis
  useEffect(() => {
    if (erreur && lue?.lignes.length) dire(erreur, true);
  }, [erreur, lue, dire]);

  // Échap referme la confirmation d'abord, puis le panneau
  useEchap(() => {
    if (!confirmation && !question && onglet) fermer();
  });

  // Autre étape : la liste s'efface, puis la nouvelle s'écrit dès qu'elle est lue
  const passage = useRef<{ efface: Controle | null; ecrit: Controle | null; minuteur: number; aEcrire: boolean }>({ efface: null, ecrit: null, minuteur: 0, aEcrire: false });
  const arreterPassage = useCallback(() => {
    const p = passage.current;
    clearTimeout(p.minuteur);
    p.efface?.annuler();
    p.ecrit?.annuler();
    Object.assign(p, { efface: null, ecrit: null, aEcrire: false });
  }, []);
  useLayoutEffect(() => arreterPassage, [arreterPassage]);
  const choisirEtape = (code: string) => {
    if (code === etape) return;
    arreterPassage();
    const p = passage.current;
    if (!defile.current || mouvementReduit()) return setEtape(code);
    p.efface = effacer(defile.current, { duree: DUREES.effacer });
    p.minuteur = window.setTimeout(() => {
      p.aEcrire = true;
      setEtape(code);
    }, DUREES.effacer);
  };
  useLayoutEffect(() => {
    const p = passage.current;
    if (!p.aEcrire || !lue || !defile.current) return;
    p.aEcrire = false;
    p.efface?.annuler();
    p.efface = null;
    p.ecrit = ecrire(defile.current, { duree: DUREES.contenu - DUREES.effacer });
  }, [etape, lue]);

  // Suggestions de la recherche : noms, SIREN, lieux et sites des fiches lues
  const suggestions = (lue?.lignes ?? []).flatMap((l) => [l.nom, l.siren, l.localisation ?? '', l.site ?? '']);
  const chargees = [...(lue?.lignes ?? []), ...Object.values(tranches).flat()].map((l) => l.siren);
  const { cocher } = useCoches(selection, choisir, chargees);
  const n = selection.size;
  // Toute la liste cochée : autant de fiches que la liste, celles lues comprises
  const toutes = total > 0 && n === total && chargees.every((s) => selection.has(s));
  const toutSelectionner = () => geste(async () => {
    choisir(new Set((await appeler<{ sirens: string[] }>(`/vues/collecte/fiches/sirens?${critere}`)).sirens));
  });
  // Une fiche après l'autre ; celles qui n'ont pas pu l'être restent cochées
  const ecarter = () => {
    const reste = new Set(selection);
    return geste(async () => {
      for (const s of selection) {
        await appeler(`/entreprises/${s}/etat`, { methode: 'POST', corps: { nouvel_etat: 'ECARTEE' } });
        reste.delete(s);
      }
      dire(`${n} fiche${n > 1 ? 's' : ''} écartée${n > 1 ? 's' : ''}.`);
    }, () => {
      choisir(reste);
      relire();
    });
  };
  const nFiltres = [filtres.lieu, filtres.secteur, filtres.offres > 0, canaux.length > 0].filter(Boolean).length;
  const nomGroupe = (cle: string) => (cle === '-' ? `Sans ${separer === 'secteur' ? 'secteur' : 'ville'}` : separer === 'etat' ? libelleEtat(cle) : cle);
  const basculerPartie = (cle: string) => setReplies((r) => {
    const s = new Set(r);
    if (s.has(cle)) s.delete(cle);
    else s.add(cle);
    return s;
  });

  const rangee = (i: number) => {
    const l = ligneDe(i);
    // Une tranche pas encore arrivée : des lignes vides de même hauteur
    if (!l) return <div key={`attente-${i}`} className="ligne attente" aria-hidden="true" style={{ height: hauteur }} />;
    const coche = selection.has(l.siren);
    const classe = ETATS.find((x) => x.code === l.etat)?.classe ?? 'f-col';
    return (
      <div key={`${i}|${l.siren}`} data-rang={i} role="button" aria-label={l.nom}
        className={`ligne${coche ? ' coche' : ''}${l.siren === objet && onglet === 'fiche-entreprise' ? ' ouverte' : ''}`}
        {...ouvrable('fiche-entreprise', l.siren, () => ouvrir('fiche-entreprise', l.siren))}>
        {admin ? (
          <button type="button" role="checkbox" aria-checked={coche} className={`hexa ${classe}`}
            title="Sélectionner" aria-label={`Sélectionner ${l.nom}`} onClick={(ev) => {
              ev.stopPropagation();
              cocher([l.siren], !coche);
            }}>
            <span className="h-ini">{initialesDe(l.nom)}</span>{ICONES.coche}
          </button>
        ) : <span className={`hexa ${classe}`} aria-hidden="true">{initialesDe(l.nom)}</span>}
        <span className="l-id"><span className="l-nom" title={l.nom}>{l.nom}</span><span className="l-secteur" title={l.secteur ?? undefined}>{l.secteur ?? '—'}</span></span>
        <span className="l-lieu">{l.localisation ?? '—'}</span>
        <Marques tags={l.tags} />
        {/* Fiche à peine collectée, pas encore cherchée : un tiret plutôt qu'un zéro */}
        <span className={`nb l-offres${l.offres ? '' : ' zero'}`} title="Offres">{l.offres || (l.etat === 'COLLECTEE' ? '—' : 0)}</span>
        <Etape etat={l.etat} className="col-etat" />
      </div>
    );
  };

  return (
    <Fenetre id="fiches" as="div" className="tableau" aria-label={titre} titrePrise={`Glisser pour détacher ${titre.toLowerCase()}`}>
      <BarreOutils recherche={{ section: garde, suggestions, valeur: saisie, changer: setSaisie, placeholder: 'Nom, SIREN, ville, site…', 'aria-label': 'Rechercher dans les fiches' }}
        filtre={(
          <Action icone={ICONES.filtres} allume={estOuvert('filtres') || nFiltres > 0} aria-haspopup="dialog" aria-expanded={estOuvert('filtres')}
            title={nFiltres ? `Filtres · ${nFiltres}` : 'Filtres'} aria-label="Filtres" {...ouvreur('filtres')} />
        )}>
        {admin && (
          <Action icone={ICONES.reglages} allume={onglet === 'admin'} aria-pressed={onglet === 'admin'} title="Administration" aria-label="Administration"
            onClick={() => (onglet === 'admin' ? fermer() : ouvrir('admin'))} />
        )}
      </BarreOutils>
      <div className="etapes-rangee">
        <div className="onglets-fe etapes-ong" role="tablist" aria-label="Étapes">
          {ETAPES.map((e) => (
            <button key={e.code} type="button" role="tab" aria-selected={etape === e.code} className="onglet-fe" onClick={() => choisirEtape(e.code)}>
              {e.code && <span className={`trait ${e.classe}`} aria-hidden="true" />}
              {e.libelle}
              <b>{nombre(e.code ? decomptes.comptes[e.code] : decomptes.total)}</b>
            </button>
          ))}
        </div>
        <MenuFiltre lib="Séparer par" valeur={SEPARATIONS.find((s) => s.cle === separer)?.libelle} arreter choix={SEPARATIONS} courant={separer}
          choisir={(c) => {
            setSeparer(c as Separation);
            setReplies(new Set());
          }} />
        <MenuFiltre lib="Par ordre" valeur={ORDRES.find((o) => o.cle === ordre)?.libelle} arreter choix={ORDRES} courant={ordre}
          choisir={(c) => setOrdre(c as Ordre)} />
      </div>
      {/* Écarter tient la place de Supprimer : la fiche reste en base */}
      {admin && (
        <BarreSelection n={n} feminin toutes={toutes} toutSelectionner={toutSelectionner} vider={() => choisir(new Set())}>
          {gestes}
          <Action icone={ICONES.ecarter} disabled={occupe} onClick={ecarter}>Écarter</Action>
        </BarreSelection>
      )}
      {confirmation ? (
        <Confirmer question={confirmation.question} detail={confirmation.detail} action={confirmation.action} onAnnuler={() => setConfirmation(null)}
          onConfirmer={async () => {
            await confirmation.faire();
            setConfirmation(null);
          }} />
      ) : question && <ConfirmerQuestion question={question} fermer={fermer} />}
      <div className="liste-ent">
        <div className="lignes-tete">
          {admin ? (
            <button type="button" role="checkbox" aria-checked={toutes} className="hexa" title="Tout sélectionner" aria-label="Tout sélectionner"
              disabled={occupe || !total} onClick={() => (toutes ? choisir(new Set()) : toutSelectionner())}>{ICONES.coche}</button>
          ) : <span />}
          <span>Entreprise</span><span>Ville</span><span>Canaux</span><span>Offres</span><span className="col-etat">État</span>
        </div>
        <div className="defile" ref={defile} onScroll={mesurer}>
          {debut > 0 && <div className="espaceur" aria-hidden="true" style={{ height: debut }} />}
          {vues.map((p) => {
            const lignes = Array.from({ length: p.j1 - p.j0 }, (_, j) => rangee(p.rang + p.j0 + j));
            if (!p.titre) return <Fragment key="§liste">{lignes}</Fragment>;
            return (
              <section key={p.cle} className="partie-f" aria-label={nomGroupe(p.cle)}>
                <button type="button" className="partie-tete" aria-expanded={p.ouverte} onClick={() => basculerPartie(p.cle)}>
                  {ICONES.chevron}
                  {separer === 'etat' && <i className={`partie-pt ${ETATS.find((e) => e.code === p.cle)?.classe ?? ''}`} aria-hidden="true" />}
                  <b>{nomGroupe(p.cle)}</b><span className="partie-n">{nombre(p.n)}</span>
                </button>
                {p.j0 > 0 && p.j1 > p.j0 && <div className="espaceur" aria-hidden="true" style={{ height: p.j0 * hauteur }} />}
                {lignes}
              </section>
            );
          })}
          {reste > 0 && <div className="espaceur" aria-hidden="true" style={{ height: reste }} />}
          {!total && <p className="vide-liste">{erreur || (lue ? 'Aucune entreprise' : 'Chargement des fiches…')}</p>}
        </div>
      </div>
      {avis}
    </Fenetre>
  );
}

// Onglet Filtres : lieu et secteur parmi les fiches suivies, un minimum d'offres, les canaux
function CorpsFiltres({ etat }: { etat: EtatFiches }) {
  const { filtres, setFiltres, canaux, basculerCanal, decomptes } = etat;
  const poser = (f: Partial<FiltresFiches>) => setFiltres((v) => ({ ...v, ...f }));
  // « Tous » et son total, puis chaque valeur et son nombre, « sans » en dernier
  const liste = (cle: 'lieu' | 'secteur', comptes: Record<string, number>, libelle: string) => (
    <ChoixCherche id={`filtre-${cle}`} libelle={libelle} valeur={filtres[cle]} choisir={(v) => poser({ [cle]: v })}
      options={[{ valeur: '', nom: 'Tous', n: decomptes.total }, ...optionsGroupe(comptes, filtres[cle], (v) => (v === '-' ? `sans ${libelle.toLowerCase()}` : v))
        .map((o) => ({ valeur: o.valeur, nom: o.nom, n: o.compte }))]} />
  );
  return (
    <div className="section-f filtres-f">
      {liste('lieu', decomptes.options.lieux, 'Lieu')}
      {liste('secteur', decomptes.options.secteurs, 'Secteur')}
      <ChampSaisie id="filtre-offres" libelle="Offres au minimum" type="number" min={0} max={100000} placeholder="0" value={filtres.offres || ''}
        onChange={(e) => poser({ offres: Math.min(100000, Math.max(0, parseInt(e.target.value, 10) || 0)) })} />
      <Champ libelle="Canaux" groupe>
        <div className="rangee" role="group" aria-label="Canaux">
          {CANAUX.map((c) => {
            const oui = canaux.includes(c.nom);
            return <button key={c.nom} type="button" className={`choix${oui ? ' actif' : ''}`} aria-pressed={oui} onClick={() => basculerCanal(c.nom, !oui)}>{c.libelle ?? c.nom}</button>;
          })}
        </div>
      </Champ>
    </div>
  );
}

// Onglets d'un geste (fiche, offre, question) ; les autres, ceux des actions
const OUVERTS_PAR_UN_GESTE = new Set(['fiche-entreprise', 'deja-audit', 'fiche-offre', 'deja-base']);

// Après un geste, un onglet d'action ne reste que s'il est ouvert ; Filtres, tant qu'il l'est
export function PanneauFiches({ avant = [], apres = [], filtres }: { avant?: Onglet[]; apres?: Onglet[]; filtres?: Onglet }) {
  const { ouvrir, estOuvert } = usePanneau();
  const objets = useVues().vues[0].objets;
  const deja = useFicheEntreprise((s) => s.deja);
  // Fiches lues : leur pastille reprend l'hexagone de leur ligne
  const lues = useFicheEntreprise(useShallow((s) => Object.fromEntries(Object.entries(s.fiches).map(([k, f]) => [k, f.donnees?.e]))));
  const elements = {
    'fiche-entreprise': (s: string): Onglet => {
      const e = lues[s];
      return { ...ongletFicheEntreprise(s, { ouvrirOffre: (c) => ouvrir('fiche-offre', c), dejaEnOnglet: true }),
        ...(e && { pastille: { initiales: initialesDe(e.nom), classe: ETATS.find((x) => x.code === e.etat)?.classe ?? 'f-col' } }) };
    },
    'fiche-offre': (c: string) => ongletFicheOffre(c, { ouvrirEntreprise: (s) => ouvrir('fiche-entreprise', s) }),
  };
  // « Voir l'audit » rouvre la fiche sans objet : celle de l'audit passe après
  const onglets = [...avant, ...(deja ? [ongletDejaAudite()] : []), ...apres, ...(filtres && estOuvert(filtres.cle) ? [filtres] : [])];
  const parGeste = Object.keys(elements).some((cle) => objets[cle] !== undefined) || onglets.some((o) => OUVERTS_PAR_UN_GESTE.has(o.cle));
  // Un onglet ouvert garde les autres de son groupe : Admin et ses réglages
  const groupes = new Set(onglets.filter((o) => o.groupe && estOuvert(o.cle)).map((o) => o.groupe));
  return <Panneau elements={elements} onglets={onglets.filter((o) => !parGeste || OUVERTS_PAR_UN_GESTE.has(o.cle) || estOuvert(o.cle) || groupes.has(o.groupe))} />;
}

// État commun d'une page de fiches : avis, sélection, filtres, ordre, relecture
export function useEtatFiches(section: string) {
  const { dire, vue } = useAvis('avis-fiches', true);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [version, setVersion] = useState(0);
  const relire = useCallback(() => setVersion((v) => v + 1), []);
  // Étape, filtres, séparation, ordre et décomptes restent d'une visite à l'autre
  const garde = `${section}:fiches`;
  const [etape, setEtape] = useState(() => repris(`${garde}:etat`, ''));
  const [canaux, setCanaux] = useState(() => repris<string[]>(`${garde}:canaux`, []));
  const [filtres, setFiltres] = useState(() => repris<FiltresFiches>(`${garde}:filtres`, { lieu: '', secteur: '', offres: 0 }));
  const [separer, setSeparer] = useState(() => repris<Separation>(`${garde}:separer`, 'aucun'));
  const [ordre, setOrdre] = useState(() => repris<Ordre>(`${garde}:ordre`, 'az'));
  const [decomptes, setDecomptes] = useState<Decomptes>(() => repris(`${garde}:decomptes`, { total: 0, filtre: 0, comptes: {}, options: { lieux: {}, secteurs: {} } }));
  useGarder(garde, { etat: etape, canaux, filtres, separer, ordre, decomptes });
  const basculerCanal = useCallback((nom: string, oui: boolean) => setCanaux((c) => (oui ? [...c, nom] : c.filter((n) => n !== nom))), []);
  // Les mêmes décomptes relus toutes les 8 s ne refont pas la page
  const poserDecomptes = useCallback((d: Decomptes) => setDecomptes((v) => (JSON.stringify(v) === JSON.stringify(d) ? v : d)), []);
  return {
    avis: vue, dire, selection, setSelection, confirmation, setConfirmation, version, relire, etape, setEtape, canaux, basculerCanal,
    filtres, setFiltres, separer, setSeparer, ordre, setOrdre, decomptes, poserDecomptes,
  };
}
type EtatFiches = ReturnType<typeof useEtatFiches>;

// Page de fiches : liste et panneau ; gestes et onglets de la page
export function PageFiches({ section, admin, etat, arbre, fenetres, panneau, gestes, avant = [], apres }: Pick<React.ComponentProps<typeof Dock>, 'arbre' | 'fenetres' | 'panneau'> & Pick<React.ComponentProps<typeof PanneauFiches>, 'avant' | 'apres'> & {
  section: string; admin: boolean; etat: EtatFiches;
  // `gestes` : sur la sélection
  gestes?: React.ReactNode;
}) {
  // Sans minimum sur téléphone : la liste s'efface derrière la fiche ouverte
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  const filtres: Onglet = { cle: 'filtres', titre: 'Filtres', label: 'Filtres des fiches', groupe: 'filtres', corps: <CorpsFiltres etat={etat} /> };
  return (
    <PageDock id={section} principal="fiches" arbre={arbre} fenetres={{ fiches: { mini: [tel ? 0 : 470, 220] }, ...fenetres }} panneau={panneau}>
      <ListeFiches section={section} titre="Fiches entreprises" admin={admin} gestes={gestes} etat={etat} />
      <PanneauFiches avant={avant} apres={apres} filtres={filtres} />
    </PageDock>
  );
}

export type Lot = { brique: string; famille: string; libelle: string; aide: string; icone: React.ReactNode; plein?: boolean };

// Lots bloqués par famille ; un clic arrête, deux abandonnent la fiche
export function Lots({ lots, actives, selection, dire, relire, demander }: {
  lots: Lot[]; actives: Set<string>; selection: Set<string>; dire: Dire; relire: () => void; demander: (c: Confirmation) => void;
}) {
  const occupees = new Set(lots.filter((l) => actives.has(l.brique)).map((l) => l.famille));
  const n = selection.size;
  const lancer = async (lot: Lot) => {
    const sirens = [...selection];
    try {
      const r = await appeler<{ lancee: boolean; occupee_par: string }>(`/briques/${lot.brique}/lancer`, { methode: 'POST', corps: { sirens: sirens.length ? sirens : null } });
      dire(r.lancee ? `Brique ${lot.brique} lancée sur ${sirens.length ? `${sirens.length} fiche(s)` : 'toutes les fiches éligibles'}.`
        : r.occupee_par ? `« ${r.occupee_par} » tourne déjà : les temps de l'audit écrivent la même fiche et attendent leur tour.`
        : `Brique ${lot.brique} déjà en cours.`, !r.lancee);
    } catch (e) {
      dire(message(e), true);
    }
    relire();
  };
  const arreter = async (lot: Lot) => {
    try {
      const r = await appeler<{ arretee: boolean; force: boolean }>(`/briques/${lot.brique}/arreter`, { methode: 'POST' });
      dire(!r.arretee ? 'Aucun lot en cours.' : r.force ? 'Arrêt forcé — la fiche en cours est abandonnée.' : "Arrêt demandé — la fiche en cours se termine. Recliquer l'abandonne.", !r.arretee);
    } catch (e) {
      dire(message(e), true);
    }
    relire();
  };
  return lots.map((lot) => {
    if (actives.has(lot.brique)) {
      return (
        <Action className="encours" icone={BARRES} key={lot.brique} aria-pressed="true" title={`${lot.aide}. En marche — cliquer pour arrêter.`} onClick={() => arreter(lot)}><span className="txt">{lot.libelle}</span><span className="etat-a">en cours</span>
        </Action>
      );
    }
    const bloque = occupees.has(lot.famille);
    const titre = bloque ? `${lot.aide}. Un autre temps de l'audit tourne : ils écrivent la même fiche et ne peuvent pas se croiser.`
      : `${lot.aide}. Cliquer pour lancer sur ${n ? `les ${n} fiche(s) cochées` : 'toutes les fiches éligibles'} ; le résultat est écrit en base.`;
    // Sans sélection, la brique prend toutes les fiches éligibles : on demande
    const clic = () => (n ? lancer(lot) : demander({
      question: `Lancer la brique « ${lot.brique} » sur toutes les fiches éligibles ?`, detail: `${lot.aide}.`, action: 'Lancer', faire: () => lancer(lot),
    }));
    return lot.plein ? (
      <Action plein key={lot.brique} disabled={bloque} title={titre} onClick={clic}>
        <span className="txt">{lot.libelle}</span>{n > 0 && <span className="nb-sel">&nbsp;{n}</span>}{FLECHE}
      </Action>
    ) : (
      <Action icone={lot.icone} key={lot.brique} disabled={bloque} title={titre} onClick={clic}><span className="txt">{lot.libelle}</span>{n > 0 && <span className="nb-sel">&nbsp;{n}</span>}
      </Action>
    );
  });
}

/* Réglages globaux d'une brique, enregistrés seuls à chaque changement */

export type ChampReglage = {
  cle: string; libelle: string; type: 'nombre' | 'texte' | 'liste' | 'booleen' | 'catalogue' | 'modele';
  catalogue?: string; exemple?: string; aide?: string; admin?: boolean;
};
type Parametres = Record<string, unknown> & { modeles?: { nom: string }[] };
// Une liste se tape en texte et ne redevient liste qu'à l'envoi
const versSaisie = (champ: ChampReglage, valeur: unknown) => (champ.type === 'liste' ? ((valeur as string[] | undefined) ?? []).join(', ') : valeur);
const versReglage = (champ: ChampReglage, valeur: unknown) => (champ.type === 'liste' ? parVirgules(String(valeur ?? '')) : valeur);

export function useReglages(section: string, champs: ChampReglage[], dire: Dire, apres?: () => void) {
  const [parametres, setParametres] = useState(() => repris<Parametres | null>(`${section}:reglages:parametres`, null));
  useGarder(`${section}:reglages`, { parametres });
  const depuis = useCallback((p: Parametres) => Object.fromEntries(champs.map((c) => [c.cle, versSaisie(c, p[c.cle])])), [champs]);
  // Les réglages gardés remplissent le formulaire, la lecture le met à jour
  const [valeurs, setValeurs] = useState<Record<string, unknown>>(() => (parametres ? depuis(parametres) : {}));
  // Un enregistrement rendu dépasse la lecture d'ouverture, partie avant lui
  const ecrit = useRef(false);
  const ouverts = useRef(valeurs);
  useEffect(() => {
    appeler<Parametres>('/parametres').then((p) => {
      if (ecrit.current) return;
      setParametres(p);
      // Une saisie faite avant la lecture l'emporte sur elle
      setValeurs((v) => {
        const saisis = Object.entries(v).filter(([k, x]) => x !== ouverts.current[k]);
        return { ...depuis(p), ...Object.fromEntries(saisis) };
      });
    }).catch((e) => dire(message(e), true));
  }, [depuis, dire]);
  const change = !!parametres && JSON.stringify(champs.map((c) => versReglage(c, valeurs[c.cle]))) !== JSON.stringify(champs.map((c) => parametres[c.cle]));
  const enregistrer = async () => {
    const envoye = valeurs;
    try {
      const p = await appeler<Parametres>('/parametres', { methode: 'PUT', corps: Object.fromEntries(champs.map((c) => [c.cle, versReglage(c, envoye[c.cle])])) });
      ecrit.current = true;
      setParametres(p);
      // Ce qui a changé pendant l'envoi reste ; le reste prend la forme du serveur
      setValeurs((v) => ({ ...depuis(p), ...Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== envoye[k])) }));
      apres?.();
    } catch (e) {
      dire(`Enregistrement refusé : ${message(e)}`, true);
    }
  };
  useEnvoiPose(change ? JSON.stringify(valeurs) : '', enregistrer);
  return {
    parametres, valeurs,
    poser: (cle: string, valeur: unknown) => setValeurs((v) => ({ ...v, [cle]: valeur })),
  };
}
type Reglages = ReturnType<typeof useReglages>;

// Puces et recherche dans un champ ; Entrée prend le premier résultat
function Catalogue({ id, nom, codes, poser }: { id: string; nom: string; codes: string[]; poser: (codes: string[]) => void }) {
  const [libelles, setLibelles] = useState<Record<string, string>>({});
  const [question, setQuestion] = useState('');
  const [trouves, setTrouves] = useState<{ code: string; libelle: string }[]>([]);
  const refermer = useCallback(() => setTrouves([]), []);
  const hote = useClicDehors(trouves.length > 0, refermer);
  const rang = useRef(0);
  useEffect(() => {
    const manquants = codes.filter((c) => !(c in libelles));
    if (!manquants.length) return;
    appeler<{ code: string; libelle: string }[]>(`/catalogues/${nom}?codes=${encodeURIComponent(manquants.join(','))}`)
      .then((lus) => setLibelles((l) => ({ ...l, ...Object.fromEntries(manquants.map((c) => [c, lus.find((e) => e.code === c)?.libelle ?? ''])) })))
      .catch(() => undefined);
  }, [codes, libelles, nom]);
  const proposer = async (q: string) => {
    setQuestion(q);
    // Les réponses arrivent dans le désordre : seule la dernière compte
    const n = ++rang.current;
    if (!q.trim()) return setTrouves([]);
    try {
      const lus = await appeler<{ code: string; libelle: string }[]>(`/catalogues/${nom}?q=${encodeURIComponent(q.trim())}`);
      if (n === rang.current) setTrouves(lus.filter((e) => !codes.includes(e.code)));
    } catch {
      setTrouves([]);
    }
  };
  const prendre = (e: { code: string; libelle: string }) => {
    setLibelles((l) => ({ ...l, [e.code]: e.libelle }));
    poser([...codes, e.code]);
    setQuestion('');
    setTrouves([]);
  };
  // Une ville se reconnaît à son nom, son code INSEE ne dit rien
  const avecCode = nom !== 'communes';
  return (
    <div className="catalogue" ref={hote}>
      {codes.map((c) => (
        <span key={c} className="puce" title={libelles[c] || c}>
          {avecCode && <b>{c}</b>}<span>{libelles[c] || (avecCode ? '' : c)}</span>
          <button type="button" aria-label={`Retirer ${libelles[c] || c}`} onClick={() => poser(codes.filter((x) => x !== c))}>{ICONES.croix}</button>
        </span>
      ))}
      <input id={id} type="search" placeholder="Ajouter…" autoComplete="off" maxLength={LIMITES.ligne} value={question} onChange={(e) => proposer(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && trouves.length) {
            e.preventDefault();
            setTrouves([]);
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            if (trouves[0]) prendre(trouves[0]);
          }
        }} />
      {trouves.length > 0 && (
        <div className="propositions" role="listbox" aria-label="Résultats">
          {trouves.map((e) => <button key={e.code} type="button" role="option" aria-selected="false" onClick={() => prendre(e)}>{avecCode && <b>{e.code}</b>}<span>{e.libelle}</span></button>)}
        </div>
      )}
    </div>
  );
}

function ChampReglageVue({ champ, r }: { champ: ChampReglage; r: Reglages }) {
  const id = `rg-${champ.cle}`;
  const v = r.valeurs[champ.cle];
  const libelle = <>{champ.libelle}{champ.admin && <MarqueAdmin />}</>;
  if (champ.type === 'booleen') {
    return <Interrupteur libelle={libelle} aide={champ.aide} checked={!!v} onChange={(e) => r.poser(champ.cle, e.target.checked)} />;
  }
  return (
    <Champ pour={id} aide={champ.aide} libelle={libelle}>
      {champ.type === 'catalogue' ? <Catalogue id={id} nom={champ.catalogue!} codes={(v as string[] | undefined) ?? []} poser={(codes) => r.poser(champ.cle, codes)} />
        : champ.type === 'modele' ? (
          <select id={id} className="saisie" value={String(v ?? '')} onChange={(e) => r.poser(champ.cle, e.target.value)}>
            <OptionsModele modeles={r.parametres?.modeles ?? []} vide="Aucun" valeur={String(v ?? '')} detail={false} />
          </select>
        ) : (
          <input id={id} className="saisie" type={champ.type === 'nombre' ? 'number' : 'text'} maxLength={LIMITES.adresse} placeholder={champ.exemple} value={String(v ?? '')}
            onChange={(e) => r.poser(champ.cle, champ.type === 'nombre' ? parseInt(e.target.value, 10) || 0 : e.target.value)} />
        )}
    </Champ>
  );
}

// Catalogues d'abord, puis nombres et textes par deux, puis interrupteurs
export function CorpsReglages({ champs, r, aide }: { champs: ChampReglage[]; r: Reglages; aide?: React.ReactNode }) {
  if (!r.parametres) return <p className="texte-f">Chargement des réglages…</p>;
  const catalogues = champs.filter((c) => c.type === 'catalogue');
  const autres = champs.filter((c) => c.type !== 'catalogue' && c.type !== 'booleen');
  const inters = champs.filter((c) => c.type === 'booleen');
  return (
    <div className="pf">
      {catalogues.length > 0 && <div className="section-f">{catalogues.map((c) => <ChampReglageVue key={c.cle} champ={c} r={r} />)}</div>}
      <div className="section-f">
        <div className="grille-2 bas">{autres.map((c) => <ChampReglageVue key={c.cle} champ={c} r={r} />)}</div>
        {inters.map((c) => <ChampReglageVue key={c.cle} champ={c} r={r} />)}
        {aide && <p className="aide-champ">{aide}</p>}
      </div>
    </div>
  );
}

/* Lancement manuel d'une brique, suivi toutes les 1,5 s */

type Argument = { cle: string; libelle: string; type: string; requis: boolean; aide: string; exemple: string; parametre: string; separe: boolean; valeur: unknown };
type EtatAtelier = { en_cours: boolean; ok: boolean | null; erreur: string; rapport: Record<string, unknown>; depuis_s: number; duree_s: number };
type BriqueAtelier = { nom: string; arguments: Argument[]; etat: EtatAtelier };
type Valeurs = Record<string, string | boolean>;
type VueFiche = { siren: string; nom: string; etat: string; site: string | null };
type Divergence = { champ: string; saisi: string; fiche: string };
type AuditEnBase = { quand: string; prealable: boolean; resume: string };
type Produit = { fiche: VueFiche; produit: Record<string, unknown>; produit_prealable: boolean; base: AuditEnBase | null; test: boolean; garde: string };

const CONTROLES: Record<string, (v: string) => string> = {
  url: (v) => (/^https?:\/\/\S+$/i.test(v) ? '' : 'le site doit commencer par http:// ou https://'),
  site: (v) => (/^https?:\/\/\S+$/i.test(v) ? '' : 'le site doit commencer par http:// ou https://'),
  siren: (v) => (/^\d{9}$/.test(v) ? '' : 'le SIREN compte 9 chiffres'),
};
const LIBELLES_FICHE: Record<string, string> = { url: 'Site officiel', nom: 'Entreprise', siren: 'SIREN' };
// Ce qui avait été tapé la dernière fois, sinon ce que le serveur propose
const valeursDe = (nom: string, b: BriqueAtelier): Valeurs => {
  const retenues = lireBrouillon<Valeurs>(`atelier:${nom}`);
  return Object.fromEntries(b.arguments.filter((a) => !a.parametre).map((a) => [a.cle, (retenues[a.cle] ?? a.valeur ?? '') as string | boolean]));
};

export function useAtelier(nom: 'parser' | 'audit', dire: Dire, relireTable: () => void) {
  // La brique, sa sortie et son résultat restent d'une visite à l'autre
  const [brique, setBrique] = useState(() => repris<BriqueAtelier | null>(`${nom}:atelier:brique`, null));
  const [valeurs, setValeurs] = useState<Valeurs>(() => (brique ? valeursDe(nom, brique) : {}));
  const [test, setTest] = useState(true);
  const [etat, setEtat] = useState(() => repris<EtatAtelier | null>(`${nom}:atelier:etat`, null));
  const [produit, setProduit] = useState(() => repris<Produit | null>(`${nom}:atelier:produit`, null));
  useGarder(`${nom}:atelier`, { brique, etat, produit });
  const [dejaBase, setDejaBase] = useState<{ fiche: VueFiche; reprises: { champ: string; fiche: string }[]; divergences: Divergence[]; choix: Record<string, 'fiche' | 'saisi'> } | null>(null);
  // Le lancement dont il reste à écrire le résultat, une fois la brique finie
  const garde = useRef<{ valeurs: Valeurs; test: boolean } | null>(null);

  const charger = useCallback(async () => {
    try {
      const b = (await appeler<BriqueAtelier[]>('/atelier')).find((x) => x.nom === nom) ?? null;
      setBrique(b);
      if (!b) return;
      setEtat(b.etat);
      setValeurs((v) => (Object.keys(v).length ? v : valeursDe(nom, b)));
    } catch (e) {
      dire(message(e), true);
    }
  }, [nom, dire]);
  useEffect(() => {
    charger();
  }, [charger]);
  useEffect(() => {
    if (Object.keys(valeurs).length) ecrireBrouillon(`atelier:${nom}`, valeurs);
  }, [nom, valeurs]);

  const ecrireParser = async (g: { valeurs: Valeurs }) => {
    try {
      const r = await appeler<{ siren: string; nom: string; creee: boolean; etat: string }>('/atelier/parser/appliquer', { methode: 'POST', corps: { siren: g.valeurs.siren ?? '', nom: g.valeurs.nom ?? '' } });
      dire(`${r.nom} (${r.siren}) : fiche ${r.creee ? 'créée' : 'mise à jour'}, état ${libelleEtat(r.etat)}.`);
      relireTable();
    } catch (e) {
      dire(message(e), true);
    }
  };
  const ecrireAudit = async (siren: string) => {
    try {
      const r = await appeler<{ siren: string; nom: string; etat: string }>('/atelier/audit/appliquer', { methode: 'POST', corps: { siren } });
      dire(`${r.nom} (${r.siren}) : audit rangé, état ${libelleEtat(r.etat)}.`);
      setProduit((p) => p && { ...p, garde: 'Audit rangé sur la fiche.' });
      relireTable();
    } catch (e) {
      dire(message(e), true);
    }
  };
  // Ce que l'audit vient de produire, et ce que la base porte en face
  const presenterAudit = async (g: { valeurs: Valeurs; test: boolean }) => {
    try {
      const vu = await appeler<Omit<Produit, 'test' | 'garde'> & { erreur: string }>('/atelier/audit/produit', {
        methode: 'POST', corps: { siren: g.valeurs.siren ?? '', nom: g.valeurs.entreprise ?? '', url: g.valeurs.site ?? '' },
      });
      if (!vu.produit) return vu.erreur && dire(vu.erreur, true);
      setProduit({ ...vu, test: g.test, garde: '' });
      if (!g.test && !vu.base) ecrireAudit(vu.fiche.siren);
    } catch (e) {
      dire(message(e), true);
    }
  };

  const lire = useCallback(async () => {
    try {
      const e = await appeler<EtatAtelier>(`/atelier/${nom}`);
      setEtat(e);
      if (e.en_cours || !garde.current) return;
      const g = garde.current;
      garde.current = null;
      if (!e.ok) return;
      if (nom === 'audit') presenterAudit(g);
      else ecrireParser(g);
    } catch {
      // Le serveur ne répond pas : la prochaine lecture reprendra
    }
  }, [nom]); // eslint-disable-line react-hooks/exhaustive-deps
  useSondage(lire, 1500, !!etat?.en_cours);

  const avecReglages = (v: Valeurs) => ({ ...v, ...Object.fromEntries((brique?.arguments ?? []).filter((a) => a.parametre).map((a) => [a.cle, a.valeur])) });
  const partir = async (v: Valeurs) => {
    try {
      const r = await appeler<{ lancee: boolean }>(`/atelier/${nom}`, { methode: 'POST', corps: { valeurs: avecReglages(v) } });
      // L'audit se présente dans les deux modes ; le parser n'écrit qu'hors mode test
      if (r.lancee) garde.current = nom === 'audit' || !test ? { valeurs: v, test } : null;
      if (r.lancee) setProduit(null);
      dire(r.lancee ? (test ? 'Test lancé — rien ne sera écrit en base.' : 'Lancé — le résultat sera écrit sur la fiche à la fin.')
        : `Brique ${nom} déjà lancée depuis ici : attendez-la, ou arrêtez-la.`, !r.lancee);
    } catch (e) {
      dire(message(e), true);
    }
    lire();
  };

  const motifs = (brique?.arguments ?? []).filter((a) => !a.parametre).flatMap((a) => {
    const v = valeurs[a.cle];
    const rempli = typeof v === 'string' ? v.trim() : v;
    if (a.requis && !rempli) return [`${a.libelle} est obligatoire`];
    const motif = typeof rempli === 'string' && rempli && CONTROLES[a.cle]?.(rempli);
    return motif ? [motif] : [];
  });

  const executer = async (ouvrir: (cle: string) => void) => {
    if (etat?.en_cours) {
      try {
        const r = await appeler<{ arretee: boolean }>(`/atelier/${nom}/arreter`, { methode: 'POST' });
        dire(r.arretee ? "Brique tuée — ce qu'elle avait dit reste affiché." : 'Aucun lancement en cours.', !r.arretee);
      } catch (e) {
        dire(message(e), true);
      }
      return lire();
    }
    const siren = String(valeurs.siren ?? '').trim();
    try {
      // Hors mode test, l'audit passe par le pipeline qui écrit sur la fiche du SIREN
      if (nom === 'audit' && !test) {
        if (!/^\d{9}$/.test(siren)) return dire('Hors mode test, renseignez le SIREN de la fiche à mettre à jour.', true);
        const r = await appeler<{ lancee: boolean }>(`/entreprises/${siren}/briques/audit`, { methode: 'POST' });
        return dire(r.lancee ? 'Brique audit lancée par le pipeline — le résultat est écrit en base, suivez le journal.' : 'Brique audit déjà en cours.', !r.lancee);
      }
      if (nom === 'audit') {
        const vu = await appeler<{ fiche: VueFiche | null; base: AuditEnBase | null }>('/atelier/audit/fiche', { methode: 'POST', corps: { siren, nom: valeurs.entreprise ?? '', url: valeurs.site ?? '' } });
        if (vu.fiche && vu.base) {
          useFicheEntreprise.setState({ deja: { ...vu.base, siren: vu.fiche.siren, nom: vu.fiche.nom, retour: 'executer', lancer: () => partir(valeurs) } });
          return ouvrir('deja-audit');
        }
        return partir(valeurs);
      }
      // Le parser s'accorde avec la fiche avant de partir, pas après
      const vu = await appeler<{ fiche: VueFiche | null; reprises: { champ: string; fiche: string }[]; divergences: Divergence[] }>('/atelier/parser/fiche', {
        methode: 'POST', corps: { siren, nom: valeurs.nom ?? '', url: valeurs.url ?? '' },
      });
      if (vu.fiche && vu.divergences.length) {
        setDejaBase({ fiche: vu.fiche, reprises: vu.reprises, divergences: vu.divergences, choix: Object.fromEntries(vu.divergences.map((d) => [d.champ, 'fiche'])) });
        return ouvrir('deja-base');
      }
      const v = { ...valeurs, ...Object.fromEntries(vu.reprises.map((r) => [r.champ, r.fiche])) };
      setValeurs(v);
      return partir(v);
    } catch (e) {
      dire(message(e), true);
    }
  };

  const trancher = (ouvrir: (cle: string) => void) => {
    if (!dejaBase) return;
    // Ce qui part est ce qui s'affiche : le formulaire reprend les valeurs retenues
    const v = { ...valeurs, ...Object.fromEntries(dejaBase.reprises.map((r) => [r.champ, r.fiche])),
      ...Object.fromEntries(dejaBase.divergences.filter((d) => dejaBase.choix[d.champ] === 'fiche').map((d) => [d.champ, d.fiche])) };
    setValeurs(v);
    setDejaBase(null);
    ouvrir('executer');
    partir(v);
  };

  return {
    nom, brique, valeurs, test, etat, produit, dejaBase, motifs, executer, trancher,
    poser: (cle: string, v: string | boolean) => setValeurs((x) => ({ ...x, [cle]: cle === 'siren' && typeof v === 'string' ? v.replace(/\s+/g, '') : v })),
    setTest, setDejaBase, setProduit, ecrireAudit, recharger: charger,
  };
}
type Atelier = ReturnType<typeof useAtelier>;

const LIBELLES_RAPPORT: Record<string, string> = {
  site: 'Site lu', pages_visitees: 'Pages visitées', offres_url: "Page d'offres", offres_score: 'Score de la page d\'offres', offres_preuve: 'Preuve retenue',
  offres_preuve_dure: 'Preuve dure', spontanee_url: 'Candidature spontanée', spontanee_raison: 'Repérée par', email: 'Email principal', emails: 'Emails',
  telephone: 'Téléphone principal', implantations: 'Implantations', couleurs: "Couleurs de l'identité",
};
// Le détail page par page pèse des milliers de lignes : le compte suffit
const RAPPORT_MASQUE = new Set(['pages', 'offres_details', '_prealable']);
const libelleRapport = (cle: string) => LIBELLES_RAPPORT[cle] ?? cle.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

function ValeurRapport({ cle, v }: { cle: string; v: unknown }): React.ReactNode {
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (typeof v === 'number') return v.toLocaleString('fr-FR');
  if (typeof v === 'string') return lienSur(v) ? <a className="lien" href={lienSur(v)} target="_blank" rel="noopener noreferrer" title={v}>{sansProtocole(v)}</a> : v;
  if (Array.isArray(v)) {
    if (cle === 'couleurs') return <span className="couleurs">{v.filter((c) => /^#[0-9a-f]{6}$/i.test(String(c))).map((c) => <span key={c}><i style={{ background: c }} />{c}</span>)}</span>;
    // Une adresse vaut seule ; une implantation, par numéro, ville et adresse
    const textes = v.map((x) => (x && typeof x === 'object' ? (cle === 'emails' ? String((x as { email?: string }).email ?? '') : Object.values(x).filter((y) => y !== null && y !== '' && typeof y !== 'object').join(' — ')) : String(x))).filter(Boolean);
    return textes.length > 1 && v.some((x) => x && typeof x === 'object') && cle !== 'emails' ? textes.map((t) => <span key={t}>{t}</span>) : textes.join(' · ');
  }
  if (v && typeof v === 'object') return Object.entries(v).filter(([, y]) => y !== null && y !== '' && !(Array.isArray(y) && !y.length)).map(([k, y]) => `${libelleRapport(k)} : ${Array.isArray(y) ? y.join(', ') : typeof y === 'object' ? JSON.stringify(y) : y}`).join(' · ');
  return String(v);
}

function Rapport({ rapport }: { rapport: Record<string, unknown> }) {
  const lignes = Object.entries(rapport ?? {}).filter(([cle, v]) => !RAPPORT_MASQUE.has(cle) && v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length));
  if (!lignes.length) return null;
  return (
    <ul className="liste-f">
      {lignes.map(([cle, v]) => (
        <LibelleValeur key={cle} as="li" libelle={libelleRapport(cle)}><span className={`d${Array.isArray(v) && v.some((x) => x && typeof x === 'object') && cle !== 'emails' ? ' pile' : ''}`}><ValeurRapport cle={cle} v={v} /></span></LibelleValeur>
      ))}
    </ul>
  );
}

function ChampAtelier({ a, at }: { a: Argument; at: Atelier }) {
  const { ouvrir } = usePanneau();
  const id = `at-${at.nom}-${a.cle}`;
  return (
    <ChampSaisie id={id} titre={a.aide} libelle={<>{a.libelle}{a.requis && <abbr title="Obligatoire"> *</abbr>}</>} type={a.cle === 'url' || a.cle === 'site' ? 'url' : 'text'} placeholder={a.exemple} value={String(at.valeurs[a.cle] ?? '')} onChange={(e) => at.poser(a.cle, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (at.etat?.en_cours || !at.motifs.length) && at.executer(ouvrir)} />
  );
}

export function CorpsAtelier({ at }: { at: Atelier }) {
  if (!at.brique) return <p className="texte-f">Chargement de la brique…</p>;
  const args = at.brique.arguments.filter((a) => !a.parametre);
  const textes = args.filter((a) => a.type !== 'booleen');
  const premier = textes.find((a) => a.requis) ?? textes[0];
  const etat = at.etat;
  const sortie = etat && (etat.en_cours || etat.ok !== null);
  const p = at.produit;
  return (
    <div className="pf">
      <div className="section-f">
        {premier && <ChampAtelier a={premier} at={at} />}
        <div className="grille-2">{textes.filter((a) => a !== premier).map((a) => <ChampAtelier key={a.cle} a={a} at={at} />)}</div>
        <div className="grille-2 inters">
          {args.filter((a) => a.type === 'booleen' && !a.separe).map((a) => (
            <Interrupteur key={a.cle} libelle={a.libelle} title={a.aide} checked={!!at.valeurs[a.cle]} onChange={(e) => at.poser(a.cle, e.target.checked)} />
          ))}
          <Interrupteur libelle={<>Mode test<MarqueAdmin /></>} title={at.nom === 'parser'
            ? "Coché : la brique tourne, son résultat s'affiche ici, et rien n'est écrit en base. Décoché : à la fin, le résultat est écrit sur la fiche."
            : "Coché : la brique tourne, sa sortie s'affiche ici, et rien n'est écrit en base. Décoché : le lancement passe par le pipeline et le résultat est conservé."} checked={at.test} onChange={(e) => at.setTest(e.target.checked)} />
          {args.filter((a) => a.type === 'booleen' && a.separe).map((a) => (
            <Interrupteur key={a.cle} libelle={<>{a.libelle}<MarqueAdmin /></>} title={a.aide} checked={!!at.valeurs[a.cle]} onChange={(e) => at.poser(a.cle, e.target.checked)} />
          ))}
        </div>
      </div>
      {sortie && (
        <div className="section-f">
          <div className="titre-badge">
            <h3>Sortie</h3>
            <span className={`badge${etat.en_cours ? '' : etat.ok ? ' fini' : ' echec'}`} title={etat.erreur || undefined}>
              {etat.en_cours ? `en cours · ${duree(etat.depuis_s)}` : etat.ok ? `terminée en ${duree(etat.duree_s)}` : `en échec — ${etat.erreur || 'voir le journal du serveur'}`}
            </span>
          </div>
          {p ? (
            <>
              <p className="note-f">{p.garde || (p.base
                ? `${p.test ? 'Mode test : rien n’est écrit. ' : ''}La fiche ${p.fiche.nom} porte déjà ${p.base.prealable ? 'une collecte brute' : 'une analyse complète'}, du ${quand(p.base.quand)} ; ce lancement a produit ${p.produit_prealable ? 'une collecte brute' : 'une analyse complète'}.`
                : `Mode test : rien n'est écrit. La fiche ${p.fiche.nom} n'a encore aucun audit en base.`)}</p>
              {!p.test && p.base && !p.garde && (
                <div className="gestes-f">
                  <Action onClick={() => at.setProduit({ ...p, garde: "La fiche garde ce qu'elle avait : ce résultat reste affiché, et rien n'est écrit." })}>Garder celle de la fiche</Action>
                  <Action onClick={() => at.ecrireAudit(p.fiche.siren)}>Remplacer par ce résultat</Action>
                </div>
              )}
              <Rapport rapport={p.produit} />
            </>
          ) : <Rapport rapport={etat.rapport} />}
        </div>
      )}
    </div>
  );
}

export function PiedAtelier({ at }: { at: Atelier }) {
  const { ouvrir } = usePanneau();
  const enCours = !!at.etat?.en_cours;
  // Une brique qui tourne s'arrête toujours : seul le lancement se grise
  return (
    <Action plein iconeApres={enCours ? ICONES.croix : ICONES.executer} disabled={!enCours && at.motifs.length > 0} title={!enCours && at.motifs.length ? `Impossible de lancer : ${at.motifs.join(' ; ')}.` : undefined} onClick={() => at.executer(ouvrir)}>{enCours ? 'Arrêter' : 'Exécuter'}</Action>
  );
}

// « Déjà en base » : ce qui est repris de la fiche et ce qui diffère, par champ
export function CorpsDejaBase({ at }: { at: Atelier }) {
  const d = at.dejaBase;
  if (!d) return <p className="texte-f">Rien à trancher.</p>;
  return (
    <div className="pf">
      <p className="texte-f"><b>{d.fiche.nom}</b> ({d.fiche.siren}) est déjà dans le pipeline, à l&apos;état {libelleEtat(d.fiche.etat)}. Ce que porte sa fiche ne correspond pas à ce qui est saisi : le parser lira ce que vous choisissez ici.</p>
      {d.reprises.length > 0 && (
        <SectionFiche titre="Repris de la fiche">
          <ul className="liste-f">{d.reprises.map((r) => <LibelleValeur key={r.champ} as="li" libelle={LIBELLES_FICHE[r.champ] ?? r.champ} d>{r.fiche}</LibelleValeur>)}</ul>
        </SectionFiche>
      )}
      <SectionFiche titre="Ce qui diffère — à trancher">
        {d.divergences.map((v) => (
          <div key={v.champ}>
            <p className="lib-champ arb">{LIBELLES_FICHE[v.champ] ?? v.champ}</p>
            <div className="grille-2 arbitre" role="radiogroup" aria-label={LIBELLES_FICHE[v.champ] ?? v.champ}>
              {(['fiche', 'saisi'] as const).map((c) => (
                <label key={c} className="choix tranche">
                  <input type="radio" name={`tranche-${v.champ}`} className="cache" checked={d.choix[v.champ] === c} onChange={() => at.setDejaBase({ ...d, choix: { ...d.choix, [v.champ]: c } })} />
                  <span className="tr-lib">{c === 'fiche' ? 'Prendre la fiche' : 'Garder ce qui est saisi'}</span>
                  <span className="tr-val">{c === 'fiche' ? v.fiche : v.saisi}</span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </SectionFiche>
    </div>
  );
}

export function PiedDejaBase({ at }: { at: Atelier }) {
  const { ouvrir } = usePanneau();
  return (
    <>
      <Action onClick={() => {
        ouvrir('executer');
        at.setDejaBase(null);
      }}>Annuler</Action>
      <Action plein onClick={() => at.trancher(ouvrir)}>Lancer le parser{FLECHE}</Action>
    </>
  );
}
