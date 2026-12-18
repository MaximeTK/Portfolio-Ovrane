'use client';

import './mails.css';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { useSondage } from '../../activite/sondage';

import { Fenetre, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { Confirmer, Panneau, type Onglet } from '../../dock/Panneau';
import { ETATS, initialesDe, ongletFicheEntreprise, useFicheEntreprise } from '../../partage/FicheEntreprise';
import { ongletFicheOffre } from '../../partage/FicheOffre';
import type { ProprietesPage } from '../liste';
import { NATURES, Nature, SousTag, adresseSeule, nomAffiche, ongletFil, teinte, useOngletEcrire, useOngletEtiqueter, useOngletExecuter, useOngletReglages, type MailLu, pluriel } from './panneaux';
import { useEchap, useGeste } from '../commun';
import { Action } from '../../elements/Action';
import { BarreOutils, BarreSelection } from '../../elements/BarreOutils';
import { ChampSaisie } from '../../elements/Champ';
import { ICONES } from '../../elements/icones';
import { ouvrable } from '../../elements/Case';
import { useAvis, type Dire } from '../../elements/Avis';
import { ActionOnglet, useOuvreur } from '../../elements/Groupes';
import { ChoixCherche } from '../../elements/Menu';
import { dateUtc, heure, jourMois, message, optionsGroupe } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

// Ce que /mails rend : la première tranche, ses décomptes, l'état de l'écoute
// `adresse` : la demande qui a rendu la tranche, gardée avec elle
type EtatBoite = {
  ecoute: boolean; etape: string; total_filtre: number; mails: MailLu[]; adresse?: string;
  resume: {
    total: number; envoyes: number; recus: number; par_etiquette: Record<string, number>; totaux?: { natures: number; sens: number };
    expediteurs?: { valeur: string; n: number }[]; entreprises?: { valeur: string; nom: string; n: number }[];
  };
};
type Filtres = {
  etiquette: string; sens: string; recherche: string; du: string; au: string; piece: string; offre: string; brouillon: string;
  fil: string; de: string; entreprise: string;
};
const VIDES: Filtres = { etiquette: '', sens: '', recherche: '', du: '', au: '', piece: '', offre: '', brouillon: '', fil: '', de: '', entreprise: '' };
// Le sens, l'offre (liée ou à rattacher) et la taille du fil : un choix chacun
const SENS: [string, string][] = [['', 'Tous'], ['entrant', 'Reçus'], ['sortant', 'Envoyés']];
const OFFRES: [string, string][] = [['', 'Toutes'], ['liee', 'Liées'], ['sans', 'À rattacher']];
const FILS: [string, string][] = [['', 'Toutes'], ['1', '1 message'], ['2-3', '2 ou 3'], ['4+', '4 et plus']];
// Lignes lues par demande au défilement ; lignes rendues au-delà de l'écran
const TRANCHE = 50;
const MARGE = 8;
// Téléphone, mode fixe : le fil ouvert prend toute la largeur de la boîte
const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
// Boîte | fil : le fil a la largeur d'un panneau, moins de la moitié de la page
const arbreMails: ArbreDepart = (zone, style, { ecart, fixe }) => {
  const lp = Math.min(parseFloat(style.getPropertyValue('--panneau')) || 440, Math.round(zone.w * 0.46));
  if (fixe && window.matchMedia(TEL).matches) return { dir: 'row', enfants: [{ id: 'boite' }, { id: 'panneau' }], parts: [0, zone.w] };
  return { dir: 'row', enfants: [{ id: 'boite' }, { id: 'panneau' }], parts: [Math.max(zone.w - lp - ecart, 360), lp] };
};
// Les natures dans l'ordre de leurs noms ; les inconnues après
const rangNature = (tag: string) => (Object.keys(NATURES).indexOf(tag) + 1 || 99);

// Le jour d'un mail : aujourd'hui, hier, cette semaine, puis son mois
const minuit = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function jourDe(iso: string, maintenant: Date) {
  const d = dateUtc(iso), jours = Math.round((minuit(maintenant) - minuit(d)) / 864e5);
  return jours < 1 ? 'Aujourd’hui' : jours === 1 ? 'Hier' : jours < 7 ? 'Cette semaine' : d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
}

export default function PageMails({ compte, recherche }: ProprietesPage) {
  // Sans minimum sur téléphone : la boîte s'efface derrière le fil ouvert
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  return (
    <PageDock id="mails" principal="boite" panneau={null} arbre={arbreMails} fenetres={{ boite: { mini: [tel ? 0 : 360, 220] } }}>
      <Boite admin={compte.admin} voulu={new URLSearchParams(recherche).get('fil')} />
    </PageDock>
  );
}

function Boite({ admin, voulu }: { admin: boolean; voulu: string | null }) {
  const { onglet, objet, ouvrir, fermer, estOuvert } = usePanneau();
  // Le fil demandé par l'adresse (fiche d'une offre) s'ouvre une fois
  const ouvertPour = useRef<string | null>(null);
  useEffect(() => {
    if (!voulu || ouvertPour.current === voulu) return;
    ouvertPour.current = voulu;
    ouvrir('fil', voulu);
  }, [voulu, ouvrir]);
  const ouvreur = useOuvreur();
  const { dire, vue: avis } = useAvis('avis-boite', true);
  // Sélection : `tout` coché, `ids` en sont les exceptions ; sinon les cochés
  const [selection, setSelection] = useState<{ tout: boolean; ids: Set<string> }>(() => ({ tout: false, ids: new Set() }));
  const [confirmation, setConfirmation] = useState<'supprimer' | null>(null);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  // Boîte et filtres gardés d'une visite à l'autre, relus derrière
  const [filtres, setFiltres] = useState(() => ({ ...VIDES, ...repris<Partial<Filtres>>('mails:filtres', {}) }));
  const [boite, setBoite] = useState(() => repris<EtatBoite | null>('mails:etat', null));
  useGarder('mails', { filtres, etat: boite }, true);
  const { etiquette, sens, recherche, du, au, piece, offre, brouillon, fil, de, entreprise } = filtres;
  // La recherche part 300 ms après la dernière frappe
  const [saisie, setSaisie] = useState(recherche);
  useEffect(() => {
    if (saisie === recherche) return;
    const minuteur = setTimeout(() => setFiltres((f) => ({ ...f, recherche: saisie })), 300);
    return () => clearTimeout(minuteur);
  }, [saisie, recherche]);
  const [tour, setTour] = useState(0);
  const defile = useRef<HTMLDivElement>(null);
  const recharger = useCallback(() => setTour((t) => t + 1), []);

  // La première tranche vient avec les décomptes de la boîte
  const critere = new URLSearchParams(filtres).toString();
  const adresse = `/mails?${critere}&page=1&taille=${TRANCHE}`;
  // Les tranches suivantes, sans recompter la boîte ; ce chemin nomme la liste
  const cheminTranche = `/mails?${critere}&decomptes=0`;
  // La première tranche ne vaut que pour la liste qui l'a demandée
  const lue = boite?.adresse === adresse ? boite : null;
  const total = lue?.total_filtre ?? 0;
  // Tranches lues après la première : gardées tant que la liste reste la même
  const [tranches, setTranches] = useState<Record<number, MailLu[]>>({});
  const enVol = useRef(new Set<number>());
  const generation = useRef(0);

  // Hauteur réelle d'une ligne et d'un titre de jour, mesurées au rendu
  const [hauteur, setHauteur] = useState(62);
  const [hJour, setHJour] = useState(38);
  const [ecran, setEcran] = useState({ haut: 0, rang: 0, large: 0 });
  const mesurer = useCallback(() => {
    const el = defile.current;
    if (!el) return;
    // Un rendu par ligne franchie, pas un par pixel défilé
    const rang = Math.floor(el.scrollTop / hauteur), haut = el.clientHeight, large = el.clientWidth;
    setEcran((v) => (v.rang === rang && v.haut === haut && v.large === large ? v : { haut, rang, large }));
  }, [hauteur]);
  useLayoutEffect(() => {
    const el = defile.current;
    if (!el) return;
    mesurer();
    const obs = new ResizeObserver(mesurer);
    obs.observe(el);
    return () => obs.disconnect();
  }, [mesurer]);
  // Remesurées quand des lignes arrivent ou que la boîte change de largeur
  useLayoutEffect(() => {
    const h = defile.current?.querySelector('.ligne-m[data-rang]')?.getBoundingClientRect().height;
    if (h && Math.abs(h - hauteur) > 0.5) setHauteur(h);
    const j = defile.current?.querySelector('.jour-m')?.getBoundingClientRect().height;
    if (j && Math.abs(j - hJour) > 0.5) setHJour(j);
  }, [hauteur, hJour, lue, tranches, ecran.large]);
  const ligneDe = (i: number) => (i < TRANCHE ? lue?.mails[i] : tranches[Math.floor(i / TRANCHE)]?.[i % TRANCHE]);
  // Rangs lus qui ouvrent un jour, et son titre ; la suite attend sa lecture
  const jours = useMemo(() => {
    const maintenant = new Date(), debuts = new Map<number, string>();
    let avant: string | null = null;
    for (let i = 0; i < total; i += 1) {
      const m = i < TRANCHE ? lue?.mails[i] : tranches[Math.floor(i / TRANCHE)]?.[i % TRANCHE];
      const j = m ? jourDe(m.recu_le, maintenant) : null;
      if (j && (i === 0 || (avant !== null && j !== avant))) debuts.set(i, j);
      avant = j;
    }
    return debuts;
  }, [lue, tranches, total]);
  const titresAvant = (i: number) => [...jours.keys()].filter((k) => k < i).length;
  // Le rang en haut de l'écran : les titres de jour au-dessus le font remonter
  let rang = ecran.rang;
  while (rang > 0 && rang * hauteur + titresAvant(rang + 1) * hJour > ecran.rang * hauteur) rang -= 1;
  const premiere = Math.min(total, Math.max(0, rang - MARGE));
  const derniere = Math.min(total, rang + Math.ceil(ecran.haut / hauteur) + MARGE);
  const t0 = Math.floor(premiere / TRANCHE), t1 = Math.floor(Math.max(premiere, derniere - 1) / TRANCHE);
  const rangs = Array.from({ length: Math.max(0, derniere - premiere) }, (_, j) => premiere + j);

  // Une tranche en vol à la fois ; la réponse d'une liste quittée se perd
  const lireTranche = useCallback((k: number) => {
    if (enVol.current.has(k)) return;
    enVol.current.add(k);
    const vague = generation.current;
    appeler<{ mails: MailLu[] }>(`${cheminTranche}&page=${k + 1}&taille=${TRANCHE}`)
      .then((r) => vague === generation.current && setTranches((t) => ({ ...t, [k]: r.mails })))
      .catch((e) => vague === generation.current && dire(message(e), true))
      .finally(() => vague === generation.current && enVol.current.delete(k));
  }, [cheminTranche, dire]);
  // Autre liste : vidée et remontée en haut ; liste relue : ses tranches tombent
  const listeVue = useRef(cheminTranche);
  useEffect(() => {
    generation.current += 1;
    enVol.current.clear();
    setTranches({});
    if (listeVue.current === cheminTranche) return;
    listeVue.current = cheminTranche;
    setSelection({ tout: false, ids: new Set() });
    defile.current?.scrollTo({ top: 0 });
  }, [cheminTranche, tour]);
  // Toutes les 5 s, la boîte relit ses décomptes et ses seules tranches à l'écran
  const [sonde, setSonde] = useState(0);
  useSondage(() => {
    setSonde((s) => s + 1);
    for (let k = Math.max(1, t0); k <= t1; k += 1) lireTranche(k);
  }, 5000, true, adresse);
  // Les tranches à l'écran non lues partent ; la première vient des décomptes
  useEffect(() => {
    for (let k = Math.max(1, t0); k <= t1; k += 1) {
      if (!tranches[k]) lireTranche(k);
    }
  }, [t0, t1, tranches, lireTranche]);
  useEffect(() => {
    const arret = new AbortController();
    appeler<EtatBoite>(adresse, { signal: arret.signal }).then((r) => setBoite({ ...r, adresse })).catch((e) => {
      if ((e as Error).name !== 'AbortError') dire(message(e), true);
    });
    return () => arret.abort();
  }, [adresse, tour, sonde, dire]);

  // Échap ferme la confirmation, sinon le panneau s'il est libre
  useEchap((e) => {
    if (confirmation) setConfirmation(null);
    else if (!e.defaultPrevented) fermer();
  }, true);

  // « Tout » ne coche rien : il retient les décochés, le nombre en découle
  const { tout, ids } = selection;
  const coche = (id: string) => tout !== ids.has(id);
  const cocher = (id: string, oui: boolean) => {
    const suite = new Set(ids);
    if (oui !== tout) suite.add(id);
    else suite.delete(id);
    setSelection({ tout, ids: suite });
  };
  const n = tout ? Math.max(0, total - ids.size) : ids.size;
  // « Tout » : le serveur relit la recherche et les filtres, sauf les décochés
  const choix = tout ? { tout, filtres, sauf: [...ids] } : { identifiants: [...ids] };
  const remonter = () => defile.current?.scrollTo({ top: 0 });
  const agir = (faire: () => Promise<unknown>) => geste(faire, () => {
    setConfirmation(null);
    recharger();
  });
  const supprimer = () => agir(async () => {
    const r = await appeler<{ efface: number }>('/mails/supprimer', { methode: 'POST', corps: choix });
    setSelection({ tout: false, ids: new Set() });
    dire(`${r.efface} mail(s) supprimé(s).`);
  });

  const resume = boite?.resume;
  // Suggestions de la recherche : qui écrit, à qui, et les objets lus
  const suggestions = [...new Set([...(resume?.expediteurs ?? []).map((e) => nomAffiche(e.valeur)),
    ...(lue?.mails ?? []).flatMap((m) => [nomAffiche(m.destinataire), m.sujet])].filter(Boolean))];
  // La date compte pour un filtre ; la nature a ses puces
  const nFiltres = [sens, du || au, piece, offre, brouillon, fil, de, entreprise].filter(Boolean).length;
  const changerFiltres = (modifs: Partial<Filtres>) => setFiltres((f) => ({ ...f, ...modifs }));
  // Un groupe de choix des filtres : un clic choisit, le premier remet à zéro
  const choixDe = (valeurs: [string, string][], cle: keyof Filtres) => valeurs.map(([v, nom]) => (
    <button key={v} type="button" className={`choix${filtres[cle] === v ? ' actif' : ''}`} aria-pressed={filtres[cle] === v} onClick={() => changerFiltres({ [cle]: v })}>{nom}</button>
  ));
  // Un expéditeur : son nom, puis son adresse quand elle diffère
  const auteur = (v: string) => (nomAffiche(v) === adresseSeule(v) ? v : `${nomAffiche(v)} · ${adresseSeule(v)}`);
  const natures = optionsGroupe(resume?.par_etiquette, etiquette, (v) => NATURES[v] ?? v)
    .filter((o) => o.valeur !== 'envoi_manuel').sort((a, b) => rangNature(a.valeur) - rangNature(b.valeur));
  const nomEntreprise = useCallback((s: string | null) => (s && resume?.entreprises?.find((e) => e.valeur === s)?.nom) || '', [resume?.entreprises]);
  const ongletFiltres: Onglet = {
    cle: 'filtres', titre: 'Filtres', label: 'Filtres des mails', groupe: 'filtres',
    corps: (
      <div className="filtres-m">
        <div className="groupe-m" role="group" aria-label="Sens">
          <span className="cap" aria-hidden="true">Sens</span>
          <div className="rangee">{choixDe(SENS, 'sens')}</div>
        </div>
        <div className="groupe-m" role="group" aria-label="Contient">
          <span className="cap" aria-hidden="true">Contient</span>
          <div className="rangee">
            {([['piece', 'Pièce jointe'], ['brouillon', 'Brouillon rédigé']] as const)
              .map(([cle, nom]) => (
                <button key={cle} type="button" className={`choix${filtres[cle] ? ' actif' : ''}`}
                  aria-pressed={!!filtres[cle]}
                  onClick={() => changerFiltres({ [cle]: filtres[cle] ? '' : '1' })}>{nom}</button>
              ))}
          </div>
        </div>
        <div className="groupe-m" role="group" aria-label="Offre">
          <span className="cap" aria-hidden="true">Offre</span>
          <div className="rangee">{choixDe(OFFRES, 'offre')}</div>
        </div>
        <div className="groupe-m" role="group" aria-label="Conversation">
          <span className="cap" aria-hidden="true">Conversation</span>
          <div className="rangee">{choixDe(FILS, 'fil')}</div>
        </div>
        <div className="grille-2">
          <ChampSaisie id="filtre-du" libelle="Du" type="date" value={du} max={au || undefined}
            onChange={(e) => changerFiltres({ du: e.target.value })} />
          <ChampSaisie id="filtre-au" libelle="Au" type="date" value={au} min={du || undefined}
            onChange={(e) => changerFiltres({ au: e.target.value })} />
        </div>
        <ChoixCherche id="filtre-de" libelle="De" libre valeur={de}
          choisir={(v) => changerFiltres({ de: v })}
          options={[{ valeur: '', nom: 'Tous' }, ...(resume?.expediteurs ?? [])
            .map((e) => ({ valeur: e.valeur, nom: auteur(e.valeur), n: e.n }))]} />
        <ChoixCherche id="filtre-entreprise" libelle="Entreprise" libre valeur={entreprise}
          choisir={(v) => changerFiltres({ entreprise: v })}
          options={[{ valeur: '', nom: 'Toutes' }, ...(resume?.entreprises ?? [])
            .map((e) => ({ valeur: e.valeur, nom: e.nom, n: e.n }))]} />
      </div>
    ),
  };
  const maintenant = new Date();

  return (
    <>
      <Fenetre id="boite" as="main" className="boite-m" aria-label="Mails" titrePrise="Glisser pour détacher la boîte">
        <BarreOutils recherche={{ section: 'mails', suggestions, valeur: saisie, changer: setSaisie, placeholder: 'Expéditeur, destinataire, objet…', 'aria-label': 'Rechercher dans la boîte' }}
          filtre={(
            <Action icone={ICONES.filtres} allume={estOuvert('filtres') || nFiltres > 0}
              aria-haspopup="dialog" aria-expanded={estOuvert('filtres')} aria-label="Filtres"
              title={nFiltres ? `Filtres · ${nFiltres}` : 'Filtres'} {...ouvreur('filtres')} />
          )}
          ajout={{ libelle: 'Écrire', title: 'Écrire un mail', 'aria-haspopup': 'dialog', 'aria-expanded': estOuvert('ecrire'), ...ouvreur('ecrire') }}>
          <Action icone={ICONES.reglages} allume={onglet === 'reglages' || onglet === 'admin'} aria-pressed={onglet === 'reglages' || onglet === 'admin'} title="Réglages" aria-label="Réglages"
            onClick={() => (onglet === 'reglages' || onglet === 'admin' ? fermer() : ouvrir('reglages'))} />
        </BarreOutils>
        <div className="corps-m">
          {/* La molette fait défiler les natures de côté */}
          <div className="puces-m" role="group" aria-label="Natures" onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>
            <button type="button" className={`choix${etiquette ? '' : ' actif'}`} aria-pressed={!etiquette} onClick={() => changerFiltres({ etiquette: '' })}>
              Toutes<b>{resume?.totaux?.natures ?? 0}</b>
            </button>
            {natures.map((o) => (
              <button key={o.valeur} type="button" className={`choix${etiquette === o.valeur ? ' actif' : ''}`} aria-pressed={etiquette === o.valeur}
                onClick={() => changerFiltres({ etiquette: etiquette === o.valeur ? '' : o.valeur })}>
                {o.nom}<span className="trait" style={teinte(o.valeur)} aria-hidden="true" /><b>{o.compte}</b>
              </button>
            ))}
          </div>
          <BarreSelection n={n} toutes={tout && !ids.size}
            toutSelectionner={() => setSelection({ tout: true, ids: new Set() })}
            vider={() => setSelection({ tout: false, ids: new Set() })}
            supprimer={{
              title: `Supprimer ${pluriel(n, 'mail')}`, 'aria-haspopup': 'dialog',
              'aria-expanded': confirmation === 'supprimer',
              onClick: () => setConfirmation('supprimer'),
            }}>
            <ActionOnglet cle="etiqueter" icone={ICONES.tag}
              title={`Étiqueter ${pluriel(n, 'mail')}`}>
              Étiqueter
            </ActionOnglet>
          </BarreSelection>
          {confirmation === 'supprimer' && (
            <Confirmer question={`Supprimer ${pluriel(n, 'mail')} ?`} detail={n > 1 ? "Ils sont effacés d'Ovrane, sans retour possible." : "Il est effacé d'Ovrane, sans retour possible."}
              action="Supprimer" occupe={occupe} onAnnuler={() => setConfirmation(null)} onConfirmer={() => void supprimer()} />
          )}
          <div className="defile" ref={defile} onScroll={mesurer}>
            {premiere > 0 && <div className="espaceur" aria-hidden="true" style={{ height: premiere * hauteur + titresAvant(premiere) * hJour }} />}
            {rangs.map((i) => {
              const m = ligneDe(i);
              // Une tranche pas encore arrivée : des lignes vides de même hauteur
              if (!m) return <div key={`attente-${i}`} className="ligne-m attente" aria-hidden="true" style={{ height: hauteur }} />;
              const sortant = m.sens === 'sortant';
              const nom = nomAffiche(sortant ? m.destinataire : m.expediteur);
              const jour = jourDe(m.recu_le, maintenant);
              const ouverte = onglet === 'fil' && objet === m.message_id;
              return (
                <Fragment key={`${i}|${m.message_id}`}>
                  {jours.has(i) && <div className="jour-m">{jours.get(i)}</div>}
                  <div data-rang={i} role="button" aria-label={`${nom || '—'} : ${m.sujet || '(sans objet)'}`}
                    className={`ligne-m${coche(m.message_id) ? ' coche' : ''}${ouverte ? ' ouverte' : ''}${m.lu ? '' : ' non-lu'}`}
                    {...ouvrable('fil', m.message_id, () => ouvrir('fil', m.message_id))}>
                    <button type="button" role="checkbox" aria-checked={coche(m.message_id)} className="hexa" style={teinte(m.tags[0])} title="Sélectionner"
                      aria-label={`Sélectionner le mail de ${nom || '—'}`} onClick={(e) => {
                        e.stopPropagation();
                        cocher(m.message_id, !coche(m.message_id));
                      }}>
                      <span className="h-ini">{initialesDe(m.entreprise || nom || '?')}</span>{ICONES.coche}
                    </button>
                    <span className="m-qui">
                      <span className="m-de" title={sortant ? m.destinataire : m.expediteur}>{sortant && <span className="vers">à </span>}{nom || '—'}</span>
                      {m.entreprise_siren ? (
                        <button type="button" className="m-ent" aria-haspopup="dialog" data-ouvre="fiche-entreprise" data-objet={m.entreprise_siren} title="Voir la fiche de l'entreprise"
                          onClick={(e) => {
                            e.stopPropagation();
                            ouvrir('fiche-entreprise', m.entreprise_siren!);
                          }}>{m.entreprise || 'la fiche'}</button>
                      ) : <span className="m-ent">{m.entreprise || adresseSeule(sortant ? m.destinataire : m.expediteur).split('@')[1] || '—'}</span>}
                    </span>
                    <span className="m-objet" title={m.sujet}>{m.sujet || '(sans objet)'}</span>
                    <span className="m-marques">
                      {m.reponse ? <span className="brouillon" title="Une réponse est rédigée : elle attend d'être relue dans le fil.">Brouillon</span>
                        : m.reponse_erreur && <span className="brouillon echec" title={m.reponse_erreur}>Échec</span>}
                      {m.pieces_jointes.length > 0 && <span className="m-pj" title={m.pieces_jointes.map((p) => p.nom).join(', ')}>{ICONES.trombone}<b>{m.pieces_jointes.length}</b></span>}
                    </span>
                    <span className="m-pied">
                      <span className="m-nat">{m.tags.map((t) => <Nature key={t} tag={t} />)}</span>
                      <span className="m-sous">{m.sous_tags?.map((s) => <SousTag key={s} cle={s} />)}</span>
                    </span>
                    <time className="m-date" dateTime={m.recu_le}>{jour === 'Aujourd’hui' || jour === 'Hier' ? heure(dateUtc(m.recu_le)) : jourMois(m.recu_le)}</time>
                  </div>
                </Fragment>
              );
            })}
            {derniere < total && <div className="espaceur" aria-hidden="true" style={{ height: (total - derniere) * hauteur + (jours.size - titresAvant(derniere)) * hJour }} />}
            {lue && !total && <p className="vide-m">{nFiltres || etiquette || recherche ? 'Aucun mail sous ces filtres.' : 'Aucun mail pour l’instant.'}</p>}
          </div>
        </div>
        {avis}
      </Fenetre>
      <PanneauDePage admin={admin} n={n} choix={choix} dire={dire} relire={recharger} remonter={remonter} nomEntreprise={nomEntreprise}
        filtres={ongletFiltres} ecoute={!!boite?.ecoute} etape={boite?.etape ?? ''} total={resume?.total ?? 0} apresVidage={() => { setSelection({ tout: false, ids: new Set() }); remonter(); }} />
    </>
  );
}

type ProprietesPanneau = {
  admin: boolean; n: number; choix: Record<string, unknown>; dire: Dire; relire: () => void;
  remonter: () => void; nomEntreprise: (siren: string | null) => string; ecoute: boolean; etape: string; total: number; apresVidage: () => void;
  filtres: Onglet;
};

// Les onglets du courrier ; les autres sont les outils de la boîte
const COURRIER = ['fil', 'etiqueter', 'fiche-offre', 'fiche-entreprise'];

// Panneau : fils et fiches, puis étiquetage ou outils selon l'onglet ouvert.
function PanneauDePage({ admin, n, choix, dire, relire, remonter, nomEntreprise, ecoute, etape, total, apresVidage, filtres }: ProprietesPanneau) {
  const { onglet, ouvrir, estOuvert, fermer } = usePanneau();
  const voirFiche = useCallback((s: string) => ouvrir('fiche-entreprise', s), [ouvrir]);
  const voirOffre = useCallback((c: string) => ouvrir('fiche-offre', c), [ouvrir]);
  // Fiches lues : leur pastille reprend l'hexagone de leur étape
  const lues = useFicheEntreprise(useShallow((s) => Object.fromEntries(Object.entries(s.fiches).map(([k, f]) => [k, f.donnees?.e]))));
  const etiqueter = useOngletEtiqueter({ n, selection: choix, dire, relire, fermer });
  const ecrire = useOngletEcrire({ dire, apres: () => { fermer(); remonter(); relire(); } });
  const executer = useOngletExecuter({ actif: admin && estOuvert('executer'), fermer, dire });
  const reglages = useOngletReglages({ actif: estOuvert('reglages') || estOuvert('admin'), dire, boite: {
    ecoute, etape, total, relire, apresVidage,
  } });
  const elements = {
    fil: (id: string) => ongletFil(id, { dire, relire, voirFiche, voirOffre, fermer, nomEntreprise }),
    'fiche-offre': (c: string) => ongletFicheOffre(c, { ouvrirEntreprise: voirFiche }),
    'fiche-entreprise': (s: string) => {
      const e = lues[s];
      return { ...ongletFicheEntreprise(s, { ouvrirOffre: voirOffre }),
        pastille: e && { initiales: initialesDe(e.nom), classe: ETATS.find((x) => x.code === e.etat)?.classe ?? 'f-col' } };
    },
  };
  // Courrier ou outils selon le panneau ; l'autre camp s'il est ouvert ailleurs
  const courrier = !!onglet && COURRIER.includes(onglet);
  const onglets = [
    ...(n && (courrier || estOuvert('etiqueter')) ? [etiqueter] : []),
    ...(admin && (!courrier || estOuvert('executer')) ? [executer] : []),
    ...(!courrier || estOuvert('ecrire') ? [ecrire] : []),
    ...(admin && (!courrier || estOuvert('admin')) ? [reglages.admin] : []),
    ...(!courrier || estOuvert('reglages') ? [reglages.onglet] : []),
    ...(estOuvert('filtres') ? [filtres] : []),
  ];
  return <Panneau elements={elements} onglets={onglets} />;
}
