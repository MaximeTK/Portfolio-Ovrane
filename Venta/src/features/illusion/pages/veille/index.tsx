'use client';

import '../offres/offres.css';
import './veille.css';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { appeler } from '../../api';
import { Menu, OptionMenu } from '../../elements/Menu';

import { Fenetre, usePanneau } from '../../dock/Dock';
import { AuPied, Panneau, type Onglet } from '../../dock/Panneau';
import type { ProprietesPage } from '../liste';
import { surEntree, useEtatVeille, useGestesStock, useParametresVeille, useProfilsVeille, type Cycle, type Jobboard, type Parametres } from '../offres/commun';
import { useEchap, useLecture } from '../commun';
import { useSondage } from '../../activite/sondage';
import { Action } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { ouvrable } from '../../elements/Case';
import { Champ, Interrupteur, ChampSaisie, ChampListe, OptionsModele, SectionFiche, LIMITES } from '../../elements/Champ';
import { ActionOnglet } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { PLATEFORMES, dateUtc, heure, jourMoisIso, libelleSource, message } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';
import { Classement } from './classement';

// Clés de chaque plateforme, valables pour toutes les veilles.
type Champ = { cle: string; libelle: string; nombre?: boolean };
const CLES: Record<string, Champ[]> = {
  france_travail: [{ cle: 'veille_ft_id', libelle: 'Identifiant' }, { cle: 'veille_ft_secret', libelle: 'Secret' }],
  adzuna: [{ cle: 'veille_adzuna_id', libelle: 'app_id' }, { cle: 'veille_adzuna_key', libelle: 'app_key' }],
  jooble: [{ cle: 'veille_jooble_key', libelle: "Clé d'API" }],
  ats: [{ cle: 'veille_ats_par_cycle', libelle: 'Boards par cycle', nombre: true }],
};
const AIDE_ATS = "Un appel rend tout le board d'une entreprise, et un board inchangé répond 304 : le coût se compte en entreprises, pas en offres. 0 : source éteinte.";

// Le voyant d'une source : ce que le dernier cycle en a obtenu
function voyant(nom: string, cycle: Cycle): [string, string] {
  const source = cycle.sources?.find((s) => s.nom === nom);
  const passage = cycle.passages?.find((p) => p.source === nom);
  if (!source && !passage) return ['muette', 'jamais interrogée'];
  if (source?.active === false) return ['muette', 'désactivée'];
  if (source?.prete === false) return ['jaune', `clés manquantes : ${(source.manquantes ?? []).join(', ')}`];
  if (source?.bloquee) return ['jaune', source.bloquee];
  if (!passage) return ['rouge', 'aucune réponse au dernier cycle'];
  // Rien à faire n'est pas rien obtenu : les boards lisent « nos offres ».
  if (passage.sans_objet) return ['muette', passage.erreur || 'rien à interroger'];
  if (passage.erreur) return ['jaune', passage.erreur];
  if (!passage.statut) return ['rouge', 'aucune réponse au dernier cycle'];
  if (passage.statut >= 400) return ['jaune', `réponse HTTP ${passage.statut}`];
  if (!passage.vues) {
    const derniere = cycle.dernieres_offres?.[nom];
    return ['violette', derniere ? `aucune offre depuis le ${jourMoisIso(derniere)}` : 'a répondu, aucune offre encore vue'];
  }
  const lues = passage.lues ?? 0;
  return ['verte', `HTTP ${passage.statut} · ${lues} retenue${lues > 1 ? 's' : ''}`];
}

function etatCles(nom: string, p: Parametres | null) {
  const champs = CLES[nom] ?? [];
  if (!champs.length) return 'sans clé';
  if (champs[0].nombre) return `${p?.veille_ats_par_cycle ?? 0} boards par cycle`;
  const posees = champs.filter((c) => p?.[c.cle] === true);
  if (posees.length === champs.length) return champs.length > 1 ? 'clés enregistrées' : 'clé enregistrée';
  if (!posees.length) return champs.length > 1 ? 'clés non renseignées' : 'clé non renseignée';
  return `${posees.map((c) => c.libelle).join(', ')} seule`;
}

// Demande d'un compte : la page d'offres d'une fiche, pour la veille globale
type Demande = { siren: string; nom: string; url: string; statut: 'en_attente' | 'acceptee' | 'refusee'; demandeurs?: number };

export default function PageVeille(_: ProprietesPage) {
  return (
    <PageDock id="veille" principal="veille" panneau="plateforme">
      <Veille />
    </PageDock>
  );
}

function Veille() {
  const { onglet, objet, ouvrir, fermer } = usePanneau();
  const { dire, vue: avis } = useAvis();
  const [etat, relire] = useEtatVeille(dire);
  const gestes = useGestesStock(etat, relire, dire, () => {});
  // L'onglet « Nouveau jobboard », de « Ajouter un jobboard » jusqu'à l'ajout
  const [ajoutJb, setAjoutJb] = useState(false);

  // Le panneau s'ouvre sur France Travail : le dock ne pose que la sorte
  useEffect(() => {
    if (onglet === 'plateforme' && objet === null) ouvrir('plateforme', 'france_travail');
  }, [onglet, objet, ouvrir]);

  const { parametres, enregistrer, relire: relireParametres } = useParametresVeille('veille', dire);
  const veilles = useProfilsVeille(parametres, enregistrer);
  const reglages = useReglages(parametres, enregistrer);

  const { confirmer, fermerVider } = gestes;
  useEchap((e) => {
    if ((e.target as Element | null)?.closest?.('.confirmer')) return;
    if (confirmer) fermerVider();
    else if (onglet) fermer();
  });

  const basculer = async () => {
    const armee = etat?.rotation_armee;
    try {
      await appeler(armee ? '/veille/arreter' : '/veille/cycle', { methode: 'POST' });
      dire(armee ? 'Veille arrêtée — la passe en cours est interrompue.' : `Veille démarrée : une passe part, puis une toutes les ${etat?.rotation_minutes ?? 15} min.`);
    } catch (e) {
      dire(message(e), true);
    }
    relire();
    window.setTimeout(relire, 1500);
  };
  const recolter = async () => {
    try {
      const r = await appeler<{ lancee: boolean; occupee_par?: string }>('/briques/jobboards/lancer', { methode: 'POST' });
      dire(r.lancee ? 'Récolte des jobboards lancée : le journal la suit.' : `Récolte refusée : ${r.occupee_par || 'jobboards'} tourne déjà.`, !r.lancee);
    } catch (e) {
      dire(message(e), true);
    }
  };
  const basculerJobboard = (rang: number, actif: boolean) => enregistrer({ jobboards: (parametres?.jobboards ?? []).map((j, i) => (i === rang ? { ...j, actif } : j)) });
  // Demandes des comptes : en attente d'abord, puis les dernières tranchées
  const demandes = useLecture<{ demandes: Demande[] }>('veille', 'demandes', '/veille/demandes');
  useSondage(demandes.relire, 10000);
  const trancher = async (d: Demande, choix: 'accepter' | 'refuser') => {
    try {
      await appeler(`/veille/demandes/${d.siren}/${choix}`, { methode: 'POST' });
      dire(choix === 'accepter' ? `${d.nom} rejoint la veille globale.` : `Demande de ${d.nom} refusée.`);
      // Acceptée, sa page d'offres rejoint les jobboards : la liste se relit
      if (choix === 'accepter') relireParametres();
    } catch (e) {
      dire(message(e), true);
    }
    demandes.relire();
  };
  const listeDemandes = demandes.lu?.demandes ?? [];
  const enAttente = listeDemandes.filter((d) => d.statut === 'en_attente').length;

  const cycle = etat?.cycle ?? {};
  const date = cycle.date ? dateUtc(cycle.date) : null;
  const retenues = (cycle.passages ?? []).reduce((n, p) => n + (p.lues ?? 0), 0);
  const prochain = etat?.prochain_dans != null ? heure(new Date(Date.now() + etat.prochain_dans * 1000)) : '';
  const enCours = !!etat?.en_cours;
  const ecoute = enCours || !!etat?.rotation_armee;
  const jobboards = parametres?.jobboards ?? [];

  // Les formulaires posent leurs boutons dans le pied : le pied rendu est vide
  const onglets: Onglet[] = [
    // L'admin a son onglet, comme dans Offres : gestes sur le stock et modèle
    { cle: 'admin', titre: 'Admin', label: 'Administration de la page Veille', admin: true, groupe: 'reglages', pied: reglages.admin.pied, corps: (
      <>
        {gestes.barre}
        <div className="section-f">
          <div className="gestes-admin" role="group" aria-label="Gestes sur le stock">
            <Action icone={ICONES.tag} title={gestes.titreTri} onClick={gestes.etiquettes}>{gestes.libelleTri}</Action>
            <Action icone={ICONES.vider} title="Efface le stock d'offres. Les fiches entreprises restent." aria-haspopup="dialog" aria-expanded={confirmer} onClick={gestes.ouvrirVider}>Vider les offres</Action>
          </div>
        </div>
        {reglages.admin.corps}
      </>
    ) },
    { cle: 'reglages', titre: 'Réglages · Veille', label: 'Réglages · Veille', groupe: 'reglages', corps: reglages.corps, pied: reglages.pied },
    ...(ajoutJb ? [{ cle: 'ajout-jobboard', titre: 'Nouveau jobboard', label: 'Nouveau jobboard',
      corps: <EditionJobboard origine={null} liste={jobboards} enregistrer={enregistrer} ajoute={() => setAjoutJb(false)} />, pied: true }] : []),
    { cle: 'veilles', titre: 'Veilles', label: 'Profils de veille', groupe: 'veilles', corps: veilles.corps, pied: veilles.pied },
  ];
  // Une plateforme par son nom, un jobboard par son adresse ; saisie par fenêtre.
  const elements = {
    plateforme: (nom: string): Onglet => ({
      cle: 'plateforme', titre: libelleSource(nom), label: `Plateforme · ${libelleSource(nom)}`,
      corps: <Plateforme nom={nom} parametres={parametres} cycle={cycle} enregistrer={enregistrer} />, pied: !!CLES[nom]?.length,
    }),
    jobboard: (url: string): Onglet => {
      const j = jobboards.find((x) => x.url === url);
      if (!j) return { cle: 'jobboard', titre: 'Jobboard', corps: <p className="texte-f">{parametres ? `${url} n'est plus dans la liste.` : 'Lecture des jobboards…'}</p> };
      const titre = `Jobboard · ${j.nom || j.url.replace(/^https?:\/\/(www\.)?/i, '')}`;
      return { cle: 'jobboard', titre, label: titre, corps: <EditionJobboard origine={j} liste={jobboards} enregistrer={enregistrer} />, pied: true };
    },
  };

  return (
    <>
      <Fenetre id="veille" as="div" className="tableau" aria-label="Veille" titrePrise="Glisser pour détacher la veille">
        <div className="outils">
          <span className="filtre etat-v">
            <span>
              <span className="lib">Veille</span>
              <span className={`onde${ecoute ? ' on' : ''}`}>
                <span className={`barres${enCours ? ' vivant' : ''}`} aria-hidden="true"><i /><i /><i /><i /></span>
                {enCours ? `en cours${etat?.etape ? ` · ${etat.etape}` : ''}` : ecoute ? 'en écoute' : "à l'arrêt"}
              </span>
            </span>
            {etat && (
              <span className="d">
                {etat.rotation_minutes ? `toutes les ${etat.rotation_minutes} min` : 'à la demande'}{prochain && <span className="prochain"> · prochain cycle {prochain}</span>}
              </span>
            )}
          </span>
          <span className="espace" />
          <div className="actions" role="group" aria-label="Actions">
            <ActionOnglet cle="veilles" className="repli-1" icone={ICONES.veilles} title="Profils de veille">Profils de veille
            </ActionOnglet>
            <Action plein iconeApres={etat?.rotation_armee ? ICONES.arret : ICONES.marche} txt title="Démarrer / Arrêter la veille" disabled={!etat} onClick={basculer}>
              {etat?.rotation_armee ? 'Arrêter la veille' : 'Démarrer la veille'}
            </Action>
            <ActionOnglet cle="reglages" txt={false} icone={ICONES.reglages} title="Réglages" aria-label="Réglages" />
          </div>
        </div>
        <div className="veille-corps">
          {cycle.ok === false && (
            <div className="bandeau-echec" role="status">
              <p><b>Dernier cycle en échec</b> : {cycle.erreur || 'sans motif'}{date && <span className="d"> · {heure(date)}</span>}</p>
              {cycle.journal && (
                <details className="sortie">
                  <summary>Sortie de la brique{ICONES.chevron}</summary>
                  <pre>{cycle.journal}</pre>
                </details>
              )}
            </div>
          )}
          <section className="bloc-v" aria-label="Plateformes">
            <div className="bloc-tete">
              <h3 className="etiquette">Plateformes</h3>
              <span className="compteur">{Object.keys(PLATEFORMES).length} sources{date ? ` · dernier cycle ${heure(date)} · ${retenues} offres` : ' · aucun cycle encore'}</span>
            </div>
            <div className="grille-pf">
              {Object.keys(PLATEFORMES).map((nom) => {
                const [teinte, motif] = voyant(nom, cycle);
                const passage = cycle.passages?.find((p) => p.source === nom);
                const muet = teinte === 'muette' || motif.startsWith('clés manquantes');
                return (
                  <button
                    key={nom} type="button" aria-haspopup="dialog" aria-expanded={onglet === 'plateforme' && objet === nom} data-ouvre="plateforme" data-objet={nom}
                    className={`choix carte-pf${onglet === 'plateforme' && objet === nom ? ' actif' : ''}`}
                    onClick={() => ouvrir('plateforme', nom)}
                  >
                    <span className="pf-tete"><i className={`voyant v-${teinte}`} title={motif} /><span className="pf-nom">{libelleSource(nom)}</span><b className="pf-nb">{muet ? '—' : passage?.lues ?? 0}</b></span>
                    <span className="pf-motif">{motif}</span>
                    <span className="pf-cles">{etatCles(nom, parametres)}</span>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="bloc-v" aria-label="Demandes">
            <div className="bloc-tete">
              <h3 className="etiquette">Demandes</h3>
              <span className="compteur">{enAttente} en attente</span>
            </div>
            <ul className="demandes-l">
              {listeDemandes.map((d) => (
                <li key={d.siren} className={d.statut === 'en_attente' ? undefined : 'tranchee'}>
                  <b title={d.nom}>{d.nom || d.siren}</b>
                  <span className="d" title={d.url}>{d.url.replace(/^https?:\/\/(www\.)?/i, '')}</span>
                  <span>{d.statut === 'en_attente' ? `${d.demandeurs ?? 1} compte${(d.demandeurs ?? 1) > 1 ? 's' : ''}` : d.statut === 'acceptee' ? 'acceptée' : 'refusée'}</span>
                  {d.statut === 'en_attente' ? (
                    <span className="actions">
                      <Action icone={ICONES.valider} onClick={() => trancher(d, 'accepter')}>Accepter</Action>
                      <Action icone={ICONES.croix} onClick={() => trancher(d, 'refuser')}>Refuser</Action>
                    </span>
                  ) : <span />}
                </li>
              ))}
              {!listeDemandes.length && <li className="vide">{demandes.erreur || 'Aucune demande.'}</li>}
            </ul>
          </section>
          <section className="bloc-v" aria-label="Jobboards fouillés">
            <div className="bloc-tete">
              <h3 className="etiquette">Jobboards fouillés</h3>
              <div className="actions">
                <Action allume={onglet === 'ajout-jobboard'} icone={ICONES.plus_pages} aria-haspopup="dialog" onClick={() => {
                  setAjoutJb(true);
                  ouvrir('ajout-jobboard');
                }}>Ajouter un jobboard</Action>
                <Action icone={ICONES.fleche_pages} title="Fouille maintenant les jobboards enregistrés, avec les recherches des profils actifs." onClick={recolter}>Récolter maintenant</Action>
              </div>
            </div>
            <ul className="jobboards-l">
              {jobboards.map((j, i) => (
                <li
                  key={`${j.url}-${i}`} className={`${j.actif ? '' : 'eteint'}${onglet === 'jobboard' && objet === j.url ? ' actif' : ''}`}
                  aria-label={`Jobboard ${j.nom || j.url} : ouvrir`} {...ouvrable('jobboard', j.url, () => ouvrir('jobboard', j.url))}
                >
                  <b>{j.nom || 'Sans nom'}{j.siren && <span className="tag-f">fiche</span>}
                    {j.illusion === false && <span className="tag-f" title={`Ajouté depuis Ma veille par ${j.utilisateurs?.join(', ')}`}>{j.utilisateurs?.length ?? 0} compte{(j.utilisateurs?.length ?? 0) > 1 ? 's' : ''}</span>}</b>
                  <span className="d" title={j.url}>{j.url.replace(/^https?:\/\/(www\.)?/i, '')}</span>
                  <span>{j.veille ? 'pendant la veille' : 'cycle des jobboards'}</span>
                  <label className="inter" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={j.actif} aria-label={`Récolter ${j.nom || j.url}`} onChange={(e) => basculerJobboard(i, e.target.checked)} />
                  </label>
                </li>
              ))}
              {!jobboards.length && <li className="vide">Aucun jobboard : ajoutez-en un, ou suivez la page d&apos;offres d&apos;une fiche.</li>}
            </ul>
          </section>
          <Classement dire={dire} />
        </div>
        {avis}
      </Fenetre>
      <Panneau elements={elements} onglets={onglets} />
    </>
  );
}

// Plateforme : voyant, clés jamais réaffichées, ou nombre de boards.
function Plateforme({ nom, parametres, cycle, enregistrer }: { nom: string; parametres: Parametres | null; cycle: Cycle; enregistrer: (m: Partial<Parametres>) => Promise<boolean> }) {
  const id = useId();
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const [effaces, setEffaces] = useState<string[]>([]);
  useEffect(() => {
    setSaisies({});
    setEffaces([]);
  }, [parametres]);
  const champs = CLES[nom] ?? [];
  const [teinte, motif] = voyant(nom, cycle);
  const modifs: Partial<Parametres> = Object.fromEntries(champs.flatMap((c): [string, string | number][] => {
    if (c.nombre) return saisies[c.cle] !== undefined && saisies[c.cle] !== String(parametres?.[c.cle] ?? '') ? [[c.cle, parseInt(saisies[c.cle], 10) || 0]] : [];
    return saisies[c.cle] ? [[c.cle, saisies[c.cle]]] : effaces.includes(c.cle) ? [[c.cle, '']] : [];
  }));
  const change = Object.keys(modifs).length > 0;
  const sauver = () => change && enregistrer(modifs);
  const secret = champs.length > 1 ? 'Clés' : 'Clé';
  return (
    <div onKeyDown={surEntree(sauver, 'input')}>
      <div className="voyant-l"><i className={`voyant v-${teinte}`} /><span>{motif}</span>{cycle.date && <span className="d">dernier cycle {heure(dateUtc(cycle.date))}</span>}</div>
      {champs.length ? (
        <div className="section-f">
          <div className={champs.length > 1 ? 'grille-2' : undefined}>
            {champs.map((c) => {
              const enregistree = parametres?.[c.cle] === true;
              const efface = effaces.includes(c.cle);
              return (
                <Champ pour={`${id}-${c.cle}`} libelle={c.libelle} key={c.cle}>
                  {c.nombre ? (
                    <input id={`${id}-${c.cle}`} className="saisie" type="number" min={0} value={saisies[c.cle] ?? String(parametres?.[c.cle] ?? '')} onChange={(e) => setSaisies((s) => ({ ...s, [c.cle]: e.target.value }))} />
                  ) : (
                    <span className="secret">
                      <input
                        id={`${id}-${c.cle}`} className="saisie" type="password" autoComplete="new-password" value={saisies[c.cle] ?? ''}
                        placeholder={efface ? "effacée à l'enregistrement" : enregistree ? 'enregistrée' : 'non renseignée'}
                        title={enregistree ? 'Enregistrée au coffre : tapez une valeur pour la remplacer.' : undefined}
                        onChange={(e) => setSaisies((s) => ({ ...s, [c.cle]: e.target.value }))}
                      />
                      {enregistree && !efface && !saisies[c.cle] && (
                        <button type="button" className="lien-d" title="Retire ce secret du coffre à l'enregistrement." onClick={() => setEffaces((x) => [...x, c.cle])}>Effacer</button>
                      )}
                    </span>
                  )}
                </Champ>
              );
            })}
          </div>
          <p className="aide-champ">{champs[0].nombre ? AIDE_ATS : `${secret} de l'API ${libelleSource(nom)}, une fois pour toutes les veilles ; sans ${champs.length > 1 ? 'elles' : 'elle'}, la source ne tourne pas.`}</p>
        </div>
      ) : (
        <p className="texte-f">{libelleSource(nom)} se lit sans clé : chaque profil de veille dit s&apos;il l&apos;interroge.</p>
      )}
      <AuPied><Action plein className="enregistrer" disabled={!change} onClick={sauver}>Enregistrer</Action></AuPied>
    </div>
  );
}

// Réglages globaux de la veille et du cycle des jobboards
type Form = { departements: string[]; veille_periode_minutes: string; veille_timeout_secondes: string; veille_socle_avant: string; veille_tri_modele: string; jobboards_heure: string; jobboards_periode_heures: string };
const NOMBRES = ['veille_periode_minutes', 'veille_timeout_secondes', 'jobboards_periode_heures'] as const;
const formDe = (p: Parametres | null): Form => ({
  departements: p?.departements ?? [], veille_periode_minutes: String(p?.veille_periode_minutes ?? ''), veille_timeout_secondes: String(p?.veille_timeout_secondes ?? ''),
  veille_socle_avant: p?.veille_socle_avant ?? '', veille_tri_modele: p?.veille_tri_modele ?? '', jobboards_heure: p?.jobboards_heure ?? '',
  jobboards_periode_heures: String(p?.jobboards_periode_heures ?? ''),
});
const lireForm = (f: Form): Partial<Parametres> => ({
  departements: f.departements, veille_socle_avant: f.veille_socle_avant, veille_tri_modele: f.veille_tri_modele, jobboards_heure: f.jobboards_heure,
  ...Object.fromEntries(NOMBRES.map((n) => [n, parseInt(f[n], 10) || 0])),
});

function useReglages(parametres: Parametres | null, enregistrer: (m: Partial<Parametres>) => Promise<boolean>) {
  const [form, setForm] = useState<Form>(() => formDe(parametres));
  const reprendre = useCallback(() => setForm(formDe(parametres)), [parametres]);
  useEffect(() => reprendre(), [reprendre]);
  // Le modèle des étiquettes se règle dans l'onglet Admin ; chacun envoie les siens
  const { veille_tri_modele: modele, ...saisi } = lireForm(form);
  const { veille_tri_modele: modeleLu, ...lu } = lireForm(formDe(parametres));
  const change = JSON.stringify(saisi) !== JSON.stringify(lu);
  const changeModele = modele !== modeleLu;
  const sauver = () => change && enregistrer(saisi);
  const champ = (c: keyof Omit<Form, 'departements'>) => ({ value: form[c], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [c]: e.target.value })) });
  const modeles = parametres?.modeles ?? [];
  const cycle = parseInt(form.jobboards_periode_heures, 10) || 0;
  const corps = (
    <div onKeyDown={surEntree(sauver, 'input:not([type=search])')}>
      <div className="section-f">
        <Champ pour="ve-dep" titre="Ceux des profils de recherche qui n'en donnent pas ; vide : toute la France." libelle="Départements">
          <Catalogue id="ve-dep" codes={form.departements} changer={(departements) => setForm((f) => ({ ...f, departements }))} />
        </Champ>
        <div className="grille-2 bas">
          <ChampSaisie id="ve-rot" titre="Un cycle toutes les N minutes tant que le serveur tourne : il mène chaque veille active, l'une après l'autre. 0 : uniquement à la demande." libelle="Rotation automatique (min)" type="number" min={0} {...champ('veille_periode_minutes')} />
          <ChampSaisie id="ve-to" libelle="Timeout (s)" type="number" min={60} {...champ('veille_timeout_secondes')} />
          <ChampSaisie id="ve-socle" titre="Une offre publiée avant cette date entre en base et reste consultable, mais ne va jamais dans la file. Vide : tout ce qui arrive est postulable." libelle="Écouter à partir du" type="date" {...champ('veille_socle_avant')} />
        </div>
      </div>
      <SectionFiche titre="Jobboards">
        <div className="grille-2 bas">
          <ChampSaisie id="ve-h" libelle="Départ du cycle des jobboards" type="time" {...champ('jobboards_heure')} />
          <ChampSaisie id="ve-cy" libelle="Cycle (heures)" type="number" min={0} {...champ('jobboards_periode_heures')} />
        </div>
        <p className="aide-champ">{cycle ? `À l'heure locale du PC : le cycle part à ${form.jobboards_heure || '—'} puis toutes les ${cycle} h, écoute armée.` : 'Cycle coupé : seulement par « Récolter maintenant ».'}</p>
      </SectionFiche>
    </div>
  );
  const pied = (
    <>
      <Action className="gauche" disabled={!change} onClick={reprendre}>Annuler</Action>
      <Action plein className="enregistrer" disabled={!change} onClick={sauver}>Enregistrer</Action>
    </>
  );
  const admin = {
    corps: (
      <SectionFiche titre="Serveur">
        <ChampListe id="ve-mod" titre="Il pose en coulisse la famille de métier de chaque recherche et de chaque offre de la liste globale, puis juge si un intitulé correspond à une recherche." libelle="Étiquettes — modèle" {...champ('veille_tri_modele')}>
          <OptionsModele modeles={modeles} vide="Aucun" valeur={form.veille_tri_modele} />
        </ChampListe>
      </SectionFiche>
    ),
    pied: (
      <>
        <Action className="gauche" disabled={!changeModele} onClick={() => setForm((f) => ({ ...f, veille_tri_modele: modeleLu ?? '' }))}>Annuler</Action>
        <Action plein className="enregistrer" disabled={!changeModele} onClick={() => void enregistrer({ veille_tri_modele: modele })}>Enregistrer</Action>
      </>
    ),
  };
  return { corps, pied, admin };
}

// Sélecteur de catalogue : départements en puces, recherche dans le même champ.
function Catalogue({ id, codes, changer }: { id: string; codes: string[]; changer: (codes: string[]) => void }) {
  type Entree = { code: string; libelle: string };
  const [libelles, setLibelles] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [trouves, setTrouves] = useState<Entree[]>([]);
  const manquants = codes.filter((c) => !(c in libelles)).join(',');
  useEffect(() => {
    if (!manquants) return;
    appeler<Entree[]>(`/catalogues/departements?codes=${encodeURIComponent(manquants)}`)
      .then((l) => setLibelles((x) => ({ ...x, ...Object.fromEntries(manquants.split(',').map((c) => [c, ''])), ...Object.fromEntries(l.map((e) => [e.code, e.libelle])) })))
      .catch(() => setLibelles((x) => ({ ...x, ...Object.fromEntries(manquants.split(',').map((c) => [c, ''])) })));
  }, [manquants]);
  const minuteur = useRef(0);
  useEffect(() => {
    window.clearTimeout(minuteur.current);
    if (!q.trim()) {
      setTrouves([]);
      return;
    }
    minuteur.current = window.setTimeout(() => {
      appeler<Entree[]>(`/catalogues/departements?q=${encodeURIComponent(q)}&limite=8`).then(setTrouves, () => setTrouves([]));
    }, 200);
  }, [q]);
  const prendre = (e: Entree) => {
    setLibelles((x) => ({ ...x, [e.code]: e.libelle }));
    if (!codes.includes(e.code)) changer([...codes, e.code]);
    setQ('');
  };
  return (
    <div className="catalogue-hote">
      <div className="catalogue">
        {codes.map((c) => (
          <span key={c} className="puce"><b>{c}</b>{libelles[c]}<button type="button" aria-label={`Retirer ${libelles[c] || c}`} onClick={() => changer(codes.filter((x) => x !== c))}>{ICONES.croix}</button></span>
        ))}
        <input
          id={id} type="search" role="combobox" placeholder="Ajouter…" autoComplete="off" maxLength={LIMITES.ligne} value={q} aria-autocomplete="list" aria-expanded={trouves.length > 0} aria-controls={`${id}-liste`}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && trouves[0]) {
              e.preventDefault();
              prendre(trouves[0]);
            } else if (e.key === 'Escape' && q) {
              e.preventDefault();
              setQ('');
            }
          }}
        />
      </div>
      {trouves.length > 0 && (
        <Menu id={`${id}-liste`} role="listbox" aria-label="Départements trouvés">
          {trouves.map((e) => (
            <OptionMenu key={e.code} actif={codes.includes(e.code)} onClick={() => prendre(e)}>
              <b>{e.code}</b>{e.libelle}
            </OptionMenu>
          ))}
        </Menu>
      )}
    </div>
  );
}

const VIERGE: Jobboard = { url: '', nom: '', actif: true, veille: false, siren: '' };

// Jobboard à ajouter (`origine` nulle) ou modifier : adresse, nom, cycle.
function EditionJobboard({ origine, liste, enregistrer, ajoute }: { origine: Jobboard | null; liste: Jobboard[]; enregistrer: (m: Partial<Parametres>) => Promise<boolean>; ajoute?: () => void }) {
  const { ouvrir, fermer } = usePanneau();
  const id = useId();
  const cle = JSON.stringify(origine ?? VIERGE);
  const [form, setForm] = useState<Jobboard>(() => JSON.parse(cle));
  useEffect(() => setForm(JSON.parse(cle)), [cle]);
  const rang = origine ? liste.indexOf(origine) : -1;
  const change = JSON.stringify(form) !== cle;
  const sauver = async () => {
    if (!change || !form.url.trim()) return;
    const propre = { ...form, url: form.url.trim(), nom: form.nom.trim() };
    if (!(await enregistrer({ jobboards: origine ? liste.map((j, i) => (i === rang ? propre : j)) : [...liste, propre] }))) return;
    ajoute?.();
    // Le jobboard se suit par son adresse : une nouvelle déplace sa fenêtre.
    if (propre.url !== origine?.url) ouvrir('jobboard', propre.url);
  };
  const retirer = async () => {
    if (await enregistrer({ jobboards: liste.filter((_, i) => i !== rang) })) fermer();
  };
  return (
    <div className="section-f" onKeyDown={surEntree(sauver, 'input:not([type=checkbox])')}>
      <ChampSaisie id={`${id}-url`} libelle="URL" type="url" required placeholder="https://…/offres" value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} />
      <ChampSaisie id={`${id}-nom`} libelle="Nom" placeholder={form.siren ? 'fiche' : 'Nom'} value={form.nom} onChange={(e) => setForm((f) => ({ ...f, nom: e.target.value }))} />
      <Interrupteur libelle="Pendant la veille" title="Coché : récolté à chaque cycle de veille (un jobboard comme JobTeaser). Décoché : par le cycle des jobboards, à son heure (la page carrières d'un employeur)." checked={form.veille} onChange={(e) => setForm((f) => ({ ...f, veille: e.target.checked }))} />
      <Interrupteur libelle="Récolté" title="Décoché, le jobboard reste dans la liste sans être fouillé." checked={form.actif} onChange={(e) => setForm((f) => ({ ...f, actif: e.target.checked }))} />
      <p className="aide-champ">Chaque recherche des profils actifs y est menée, navigateur piloté ; la première récolte apprend la recette du site avec le modèle, les suivantes la rejouent sans lui.</p>
      <AuPied>
          {origine && <Action className="gauche" rouge icone={ICONES.vider} onClick={retirer}>Retirer</Action>}
          <Action plein className="enregistrer" disabled={!change || !form.url.trim()} onClick={sauver}>Enregistrer</Action>
      </AuPied>
    </div>
  );
}
