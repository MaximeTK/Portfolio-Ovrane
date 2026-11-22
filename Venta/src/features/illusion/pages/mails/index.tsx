'use client';

import './mails.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { useSondage } from '../../activite/sondage';

import { Fenetre, LARGEUR_ACTIVITE, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { ECART } from '../../dock/moteur';
import { Confirmer, Panneau, type Onglet } from '../../dock/Panneau';
import { ongletFicheEntreprise } from '../../partage/FicheEntreprise';
import { ongletFicheOffre } from '../../partage/FicheOffre';
import type { ProprietesPage } from '../liste';
import { NATURES, Nature, RATTACHEMENTS, SOUS_TAGS, SousTag, adresseSeule, nomAffiche, ongletFil, useOngletEcrire, useOngletEtiqueter, useOngletExecuter, useOngletReglages, type MailLu, pluriel } from './panneaux';
import { useEchap, useGeste } from '../commun';
import { Case } from '../../elements/Case';
import { ChampSaisie, Interrupteur } from '../../elements/Champ';
import { ChampRecherche } from '../../elements/ChampRecherche';
import { ICONES } from '../../elements/icones';
import { ouvrable } from '../../elements/Case';
import { ActionSupprimer } from '../../elements/Action';
import { useAvis, type Dire } from '../../elements/Avis';
import { ActionOnglet } from '../../elements/Groupes';
import { ChoixCherche, MenuFiltre } from '../../elements/Menu';
import { message, optionsGroupe, quand } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

// Ce que /mails rend : la première tranche, ses décomptes, l'état de l'écoute
// `adresse` : la demande qui a rendu la tranche, gardée avec elle
type EtatBoite = {
  ecoute: boolean; etape: string; total_filtre: number; mails: MailLu[]; facades: boolean; adresse?: string;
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
// L'offre : liée (fiche de poste) ou à rattacher ; la taille d'un fil
const OFFRES: [string, string][] = [['', 'Toutes'], ['liee', 'Liées à la fiche de poste'], ['sans', 'À rattacher à une offre']];
const FILS: [string, string][] = [['', 'Toutes'], ['1', 'Un message'], ['2-3', '2 ou 3 messages'], ['4+', '4 messages ou plus']];
// Le sens d'un mail, choisi par le menu de la barre
const SENS: [string, string][] = [['', 'Tous'], ['sortant', 'Envoyés'], ['entrant', 'Reçus']];
// Lignes lues par demande au défilement ; lignes rendues au-delà de l'écran
const TRANCHE = 50;
const MARGE = 8;
// Panneau ouvert : la liste se range sur 440 px, le panneau prend le reste
const arbreMails: ArbreDepart = (zone) => {
  const reste = zone.w - LARGEUR_ACTIVITE - 2 * ECART;
  return { dir: 'row', enfants: [{ id: 'activite' }, { id: 'boite' }, { id: 'panneau' }], parts: [LARGEUR_ACTIVITE, 440, reste - 440] };
};

// Une case vide par colonne : un colspan créerait des colonnes fantômes
function Cases({ n }: { n: number }) {
  return <>{Array.from({ length: n }, (_, i) => <td key={i} />)}</>;
}

export default function PageMails({ compte }: ProprietesPage) {
  return (
    <PageDock id="mails" principal="boite" panneau={null} arbre={arbreMails} fenetres={{ boite: { mini: [360, 220] } }}>
      <Boite admin={compte.admin} />
    </PageDock>
  );
}

function Boite({ admin }: { admin: boolean }) {
  const { onglet, objet, ouvrir, fermer } = usePanneau();
  const { dire, vue: avis } = useAvis('avis-boite', true);
  // Sélection : `tout` coché, `ids` en sont les exceptions ; sinon les cochés
  const [selection, setSelection] = useState<{ tout: boolean; ids: Set<string> }>(() => ({ tout: false, ids: new Set() }));
  const [confirmation, setConfirmation] = useState<'supprimer' | null>(null);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  // Boîte lue et filtres gardés d'une visite à l'autre, relus derrière
  const [filtres, setFiltres] = useState(() => ({ ...VIDES, ...repris<Partial<Filtres>>('mails:filtres', {}) }));
  const [boite, setBoite] = useState(() => repris<EtatBoite | null>('mails:etat', null));
  useGarder('mails', { filtres, etat: boite });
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

  // Hauteur réelle d'une ligne, mesurée au rendu
  const [hauteur, setHauteur] = useState(36);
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
  // Remesurée quand des lignes arrivent ou que la liste passe en trois lignes
  useLayoutEffect(() => {
    const h = defile.current?.querySelector('tbody tr[data-rang]')?.getBoundingClientRect().height;
    if (h && Math.abs(h - hauteur) > 0.5) setHauteur(h);
  }, [hauteur, lue, tranches, ecran.large]);
  const premiere = Math.min(total, Math.max(0, ecran.rang - MARGE));
  const derniere = Math.min(total, ecran.rang + Math.ceil(ecran.haut / hauteur) + MARGE);
  const t0 = Math.floor(premiere / TRANCHE), t1 = Math.floor(Math.max(premiere, derniere - 1) / TRANCHE);
  const ligneDe = (i: number) => (i < TRANCHE ? lue?.mails[i] : tranches[Math.floor(i / TRANCHE)]?.[i % TRANCHE]);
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
  const ouvrirFil = (id: string) => ouvrir('fil', id);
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

  // Une liste par filtre : « Toutes » et son total, puis chaque valeur comptée
  const resume = boite?.resume;
  // Suggestions de la recherche : qui écrit, à qui, et les objets lus
  const suggestions = [...new Set([...(resume?.expediteurs ?? []).map((e) => nomAffiche(e.valeur)),
    ...(lue?.mails ?? []).flatMap((m) => [nomAffiche(m.destinataire), m.sujet])].filter(Boolean))];
  // La date compte pour un filtre, ses deux bornes ensemble
  const nFiltres = [etiquette, du || au, piece, offre, brouillon, fil, de, entreprise].filter(Boolean).length;
  const changerFiltres = (modifs: Partial<Filtres>) => setFiltres((f) => ({ ...f, ...modifs }));
  const fixes = (valeurs: [string, string][]) => valeurs.map(([valeur, nom]) => ({ valeur, nom }));
  // Un expéditeur : son nom, puis son adresse quand elle diffère
  const auteur = (v: string) => (nomAffiche(v) === adresseSeule(v) ? v : `${nomAffiche(v)} · ${adresseSeule(v)}`);
  const ongletFiltres: Onglet = {
    cle: 'filtres', titre: 'Filtres', label: 'Filtres des mails', groupe: 'filtres',
    corps: (
      <div className="section-f">
        <div className="grille-2">
          <ChampSaisie id="filtre-du" libelle="Du" type="date" value={du} max={au || undefined} onChange={(e) => changerFiltres({ du: e.target.value })} />
          <ChampSaisie id="filtre-au" libelle="Au" type="date" value={au} min={du || undefined} onChange={(e) => changerFiltres({ au: e.target.value })} />
        </div>
        <ChoixCherche id="filtre-nature" libelle="Nature" valeur={etiquette} choisir={(v) => changerFiltres({ etiquette: v })}
          options={[{ valeur: '', nom: 'Toutes', n: resume?.totaux?.natures ?? 0 }, ...optionsGroupe(resume?.par_etiquette, etiquette, (v) => NATURES[v] ?? v)
            .filter((o) => o.valeur !== 'envoi_manuel').map((o) => ({ valeur: o.valeur, nom: o.nom, n: o.compte }))]} />
        <ChoixCherche id="filtre-de" libelle="De" libre valeur={de} choisir={(v) => changerFiltres({ de: v })}
          options={[{ valeur: '', nom: 'Tous' }, ...(resume?.expediteurs ?? []).map((e) => ({ valeur: e.valeur, nom: auteur(e.valeur), n: e.n }))]} />
        <ChoixCherche id="filtre-entreprise" libelle="Entreprise" libre valeur={entreprise} choisir={(v) => changerFiltres({ entreprise: v })}
          options={[{ valeur: '', nom: 'Toutes' }, ...(resume?.entreprises ?? []).map((e) => ({ valeur: e.valeur, nom: e.nom, n: e.n }))]} />
        <ChoixCherche id="filtre-offre" libelle="Offre" valeur={offre} choisir={(v) => changerFiltres({ offre: v })} options={fixes(OFFRES)} />
        <ChoixCherche id="filtre-fil" libelle="Taille de la conversation" valeur={fil} choisir={(v) => changerFiltres({ fil: v })} options={fixes(FILS)} />
        <Interrupteur libelle="Contient une pièce jointe" checked={!!piece} onChange={(e) => changerFiltres({ piece: e.target.checked ? '1' : '' })} />
        <Interrupteur libelle="Brouillon rédigé" checked={!!brouillon} onChange={(e) => changerFiltres({ brouillon: e.target.checked ? '1' : '' })} />
      </div>
    ),
  };

  return (
    <>
      <Fenetre id="boite" as="main" className="tableau boite" aria-label="Mails" titrePrise="Glisser pour détacher la boîte">
        <div className="outils">
          <MenuFiltre titre="Sens des mails" valeur={SENS.find(([v]) => v === sens)?.[1] ?? 'Tous'} actif={!!sens}
            courant={sens} choisir={(v) => changerFiltres({ sens: v })} choix={SENS.map(([cle, libelle]) => ({ cle, libelle }))} />
          <label className="recherche" title="Rechercher dans la boîte">
            {ICONES.loupe}
            <ChampRecherche section="mails" suggestions={suggestions} valeur={saisie} changer={setSaisie} placeholder="Expéditeur, destinataire, objet…" aria-label="Rechercher dans la boîte" />
          </label>
          <span className="espace" />
          <div className="actions" role="group" aria-label="Actions">
            {n > 0 && (
              <ActionOnglet cle="etiqueter" icone={ICONES.tag} title={`Étiqueter ${pluriel(n, 'mail')}`}>Étiqueter
              </ActionOnglet>
            )}
            <ActionSupprimer n={n} title={`Supprimer ${pluriel(n, 'mail')}`} aria-haspopup="dialog" aria-expanded={confirmation === 'supprimer'} disabled={!n} onClick={() => setConfirmation('supprimer')} />
            <ActionOnglet cle="filtres" icone={ICONES.filtres} title="Filtrer les mails : date, nature, auteur, entreprise, offre, fil, pièce jointe, brouillon">
              {nFiltres ? `Filtres · ${nFiltres}` : 'Filtres'}
            </ActionOnglet>
            <ActionOnglet cle="ecrire" allume={false} txt={false} plein iconeApres={ICONES.plus_pages}>
              Écrire
            </ActionOnglet>
            <ActionOnglet cle="reglages" txt={false} icone={ICONES.reglages} title="Réglages" aria-label="Réglages" />
          </div>
        </div>
        {confirmation === 'supprimer' && (
          <Confirmer question={`Supprimer ${pluriel(n, 'mail')} ?`} detail={n > 1 ? "Ils sont effacés d'Ovrane, sans retour possible." : "Il est effacé d'Ovrane, sans retour possible."}
            action="Supprimer" occupe={occupe} onAnnuler={() => setConfirmation(null)} onConfirmer={() => void supprimer()} />
        )}
        <div className="defile" ref={defile} onScroll={mesurer}>
          <table>
            <thead>
              <tr>
                <th><Case aria-label="Tout sélectionner" checked={tout && !ids.size} onChange={(e) => setSelection({ tout: e.target.checked, ids: new Set() })} /></th>
                <th aria-label="Sens" /><th>Date</th><th>De</th><th>Objet</th><th>PJ</th><th>Nature</th><th>Sur</th><th>Brouillon</th><th>Mail</th>
              </tr>
            </thead>
            <tbody>
              {premiere > 0 && <tr className="espaceur" aria-hidden="true" style={{ height: premiere * hauteur }}><Cases n={10} /></tr>}
              {rangs.map((i) => {
                const m = ligneDe(i);
                // Une tranche pas encore arrivée : des lignes vides de même hauteur
                if (!m) return <tr key={`attente-${i}`} className="attente" aria-hidden="true" style={{ height: hauteur }}><Cases n={10} /></tr>;
                const sortant = m.sens === 'sortant';
                const nom = sortant ? adresseSeule(m.destinataire) : nomAffiche(m.expediteur);
                const ouverte = onglet === 'fil' && objet === m.message_id;
                const fleche = sortant ? <span className="sens envoye" title="Envoyé — d'ici ou à la main">↗</span> : <span className="sens recu" title="Reçu">↘</span>;
                const pj = m.pieces_jointes.length > 0 && <span className="pj" title={m.pieces_jointes.map((p) => p.nom).join(', ')}>{ICONES.trombone}{m.pieces_jointes.length}</span>;
                return (
                  <tr key={`${i}|${m.message_id}`} data-rang={i} className={`${coche(m.message_id) ? 'coche' : ''}${ouverte ? ' ouverte' : ''}`} {...ouvrable('fil', m.message_id, () => ouvrirFil(m.message_id))}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <Case aria-label={`Sélectionner le mail de ${nom || '—'}`} checked={coche(m.message_id)} onChange={(e) => cocher(m.message_id, e.target.checked)} />
                    </td>
                    <td>{fleche}</td>
                    <td className="d">{quand(m.recu_le)}</td>
                    <td title={sortant ? m.destinataire : m.expediteur}>{sortant && <span className="vers">à</span>}{nom || '—'}</td>
                    <td className={m.lu ? 'd' : 'non-lu'} title={m.sujet}>{m.sujet || '(sans objet)'}</td>
                    <td>{pj}</td>
                    <td title={[...m.tags.map((t) => NATURES[t] ?? t), ...(m.sous_tags ?? []).map((s) => SOUS_TAGS[s]?.[1] ?? s)].join(', ') || 'non classé'}>
                      {m.tags.length ? m.tags.map((t) => <Nature key={t} tag={t} />) : <span className="vide-c">—</span>}
                      {m.sous_tags?.map((s) => <SousTag key={s} cle={s} />)}
                    </td>
                    <td className="sur" onClick={(e) => e.stopPropagation()}>
                      {m.entreprise_siren || m.offre_cle ? (
                        <>
                          {/* L'entreprise par son nom : sa fiche si elle en a une */}
                          {m.entreprise_siren
                            ? <button type="button" aria-haspopup="dialog" data-ouvre="fiche-entreprise" data-objet={m.entreprise_siren} onClick={() => ouvrir('fiche-entreprise', m.entreprise_siren!)}>{m.entreprise || 'la fiche'}</button>
                            : m.entreprise && <span title={m.entreprise}>{m.entreprise}</span>}
                          {(m.entreprise_siren || m.entreprise) && m.offre_cle && ' · '}
                          {m.offre_cle && <button type="button" aria-haspopup="dialog" data-ouvre="fiche-offre" data-objet={m.offre_cle} onClick={() => ouvrir('fiche-offre', m.offre_cle!)}>l&apos;offre</button>}
                        </>
                      ) : <span className="vide-c" title={RATTACHEMENTS[m.rattachement] ?? ''}>—</span>}
                    </td>
                    {m.reponse ? <td className="brouillon redige" title="Une réponse est rédigée : elle attend d'être relue dans le fil.">rédigé</td>
                      : m.reponse_erreur ? <td className="brouillon echec" title={m.reponse_erreur}>échec</td>
                        : <td><span className="vide-c">—</span></td>}
                    {/* Liste étroite : le mail sur trois lignes, les autres cases cachées */}
                    <td className="compacte">
                      <span>{fleche}<b>{m.entreprise || nom || '—'}</b><time>{quand(m.recu_le)}</time></span>
                      <span className={m.lu ? 'd' : 'non-lu'}>{m.sujet || '(sans objet)'}</span>
                      <span>
                        {m.tags.map((t) => <Nature key={t} tag={t} />)}
                        {m.sous_tags?.map((s) => <SousTag key={s} cle={s} />)}
                        {pj}
                        {m.reponse ? <span className="brouillon redige">rédigé</span> : m.reponse_erreur && <span className="brouillon echec">échec</span>}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {derniere < total && <tr className="espaceur" aria-hidden="true" style={{ height: (total - derniere) * hauteur }}><Cases n={10} /></tr>}
              {lue && !total && (
                <tr className="vide-f"><td colSpan={9}>{nFiltres || sens || recherche ? 'Aucun mail sous ces filtres.'
                  : 'Aucun mail pour l’instant.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {avis}
      </Fenetre>
      <PanneauDePage admin={admin} allume={!!boite?.facades} n={n} choix={choix} filtres={ongletFiltres} dire={dire} relire={recharger} remonter={remonter}
        ecoute={!!boite?.ecoute} etape={boite?.etape ?? ''} total={resume?.total ?? 0} apresVidage={() => { setSelection({ tout: false, ids: new Set() }); remonter(); }} />
    </>
  );
}

type ProprietesPanneau = {
  admin: boolean; allume: boolean; n: number; choix: Record<string, unknown>; filtres: Onglet; dire: Dire; relire: () => void;
  remonter: () => void; ecoute: boolean; etape: string; total: number; apresVidage: () => void;
};

// Les onglets du courrier ; les autres sont les outils de la boîte
const COURRIER = ['fil', 'etiqueter', 'fiche-offre', 'fiche-entreprise'];

// Panneau : fils et fiches, puis étiquetage ou outils selon l'onglet ouvert.
function PanneauDePage({ admin, allume, n, choix, filtres, dire, relire, remonter, ecoute, etape, total, apresVidage }: ProprietesPanneau) {
  const { onglet, ouvrir, estOuvert, fermer } = usePanneau();
  const voirFiche = useCallback((s: string) => ouvrir('fiche-entreprise', s), [ouvrir]);
  const voirOffre = useCallback((c: string) => ouvrir('fiche-offre', c), [ouvrir]);
  const etiqueter = useOngletEtiqueter({ n, selection: choix, dire, relire, fermer });
  const ecrire = useOngletEcrire({ allume, dire, apres: () => { fermer(); remonter(); relire(); } });
  const executer = useOngletExecuter({ actif: admin && estOuvert('executer'), fermer, dire });
  const reglages = useOngletReglages({ actif: estOuvert('reglages') || estOuvert('admin'), fermer, dire, boite: {
    ecoute, etape, total, relire, apresVidage,
  } });
  const elements = {
    fil: (id: string) => ongletFil(id, { dire, relire, voirFiche, voirOffre, fermer }),
    'fiche-offre': (c: string) => ongletFicheOffre(c, { ouvrirEntreprise: voirFiche }),
    'fiche-entreprise': (s: string) => ongletFicheEntreprise(s, { ouvrirOffre: voirOffre }),
  };
  // Courrier ou outils selon le panneau ; l'autre camp s'il est ouvert ailleurs
  const courrier = !!onglet && COURRIER.includes(onglet);
  const onglets = [
    ...(n && (courrier || estOuvert('etiqueter')) ? [etiqueter] : []),
    ...(admin && (!courrier || estOuvert('executer')) ? [executer] : []),
    ...(estOuvert('filtres') ? [filtres] : []),
    ...(!courrier || estOuvert('ecrire') ? [ecrire] : []),
    ...(admin && (!courrier || estOuvert('admin')) ? [reglages.admin] : []),
    ...(!courrier || estOuvert('reglages') ? [reglages.onglet] : []),
  ];
  return <Panneau elements={elements} onglets={onglets} />;
}
