'use client';

import '../pages/collecte/fiche-entreprise.css';
import { useEffect, useId, useState } from 'react';
import { create } from 'zustand';
import { appeler, lireCompte } from '../api';
import { usePanneau } from '../dock/Dock';
import { Confirmer, MarqueAdmin, type Onglet } from '../dock/Panneau';
import { aOublier } from '../stockage';
import { Action } from '../elements/Action';
import { jourMois, lienSur, message, quand } from '../elements/format';
import { ICONES, TRAIT as TRAIT_ICONES } from '../elements/icones';
import { ChampSaisie, Interrupteur, LibelleValeur, SectionFiche } from '../elements/Champ';
import { dureeAvis } from '../elements/Avis';

// L'étape d'une fiche : son nom et la couleur de son trait
export const ETATS: { code: string; libelle: string; classe: string }[] = [
  { code: 'COLLECTEE', libelle: 'Collecter', classe: '' },
  { code: 'TRAITEE', libelle: 'Parser', classe: 'f-par' },
  { code: 'AUDITEE', libelle: 'Audit', classe: 'f-aud' },
  { code: 'COMPLETEE', libelle: 'Compléter', classe: 'f-comp' },
  { code: 'ECARTEE', libelle: 'Écarter', classe: 'eca' },
];
export const libelleEtat = (code: string) => ETATS.find((e) => e.code === code)?.libelle ?? code;

const TRAIT = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
export const CANAUX: { nom: string; icone: React.ReactNode }[] = [
  { nom: 'Mail', icone: <svg {...TRAIT}><rect x="3" y="5" width="18" height="14" /><path d="m3 7 9 6 9-6" /></svg> },
  { nom: 'Tél', icone: <svg {...TRAIT}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg> },
  { nom: 'Spontanée', icone: <svg {...TRAIT}><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4z" /></svg> },
  { nom: 'Jobboard', icone: <svg {...TRAIT}><rect x="3" y="7" width="18" height="13" /><path d="M9 7V4h6v3M3 13h18" /></svg> },
];
export const FLECHE = <span className="ico">{ICONES.fleche_pages}</span>;
// Écarter : la boîte où la fiche est rangée
const ECARTER = <svg {...TRAIT_ICONES}><path d="M3 4h18v5H3zM5 9v11h14V9M10 13h4" /></svg>;

export function Marques({ tags }: { tags: string[] }) {
  return (
    <span className="marques" aria-label={`Canaux : ${tags.length ? tags.join(', ') : 'aucun'}`}>
      {CANAUX.map((c) => (
        <i key={c.nom} className={tags.includes(c.nom) ? 'on' : undefined} title={`${c.nom} : ${tags.includes(c.nom) ? 'oui' : 'non'}`}>{c.icone}</i>
      ))}
    </span>
  );
}

export function Etape({ etat }: { etat: string }) {
  const e = ETATS.find((x) => x.code === etat);
  return <span className={`eo${e?.classe ? ' ' + e.classe : ''}`}>{e?.libelle ?? etat}</span>;
}

export const sansProtocole = (url?: string | null) => (url ?? '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');


type Detail = {
  siren: string; nom: string; secteur: string | null; localisation: string | null; effectif: string | null; dirigeant: string | null;
  site: string | null; email: string | null; telephone: string | null; formulaire_url: string | null; offres_url: string | null;
  tags: string[]; etat: string; mx_valide: boolean | null; notes: string | null; audit_brut_le: string | null; audit_net_le: string | null;
};
type BlocObjet = { titre: string; detail: string; texte: string; lignes: string[]; sources: string[] };
type Section = { titre: string; type: string; valeur: string | string[] | BlocObjet[] | null; identite?: boolean };
type Bloc = { brique: string; lancee: boolean; ok: boolean | null; resume: string; sections: Section[]; commande: string };
type Historique = {
  etats: { date: string; etat_precedent: string | null; etat_nouveau: string; declencheur: string }[];
  evenements: { date: string; type: string; description: string }[];
};
type Offre = { cle: string; titre: string; lieu: string; contrat: string; publiee_le: string; url: string; apply_url: string };
type Donnees = { e: Detail; historique: Historique; blocs: Bloc[]; offres: Offre[]; jobboard: boolean };
type AuditEnBase = { quand: string; prealable: boolean; resume: string };

// Question en attente d'accord : outils de la page, sinon tête de la fiche
export type Question = { question: string; detail?: React.ReactNode; action: string; faire: (fermer: () => void) => Promise<void>; siren?: string };
// Audit existant : « Déjà audité » propose de relancer ; `retour` : origine
type Deja = AuditEnBase & { siren: string; nom: string; retour: string; lancer: () => Promise<void> };

// Une fiche lue : plusieurs fenêtres en montrent côte à côte, chacune la sienne
type Lue = { donnees: Donnees | null; erreur: string; avis: { texte: string; erreur: boolean } | null; notes: string };
type EtatFiche = {
  // Par siren
  fiches: Record<string, Lue>;
  question: Question | null;
  deja: Deja | null;
  // Pages qui posent les questions de la fiche dans leur rangée d'outils
  hotes: number;
  // Change à chaque geste qui modifie une fiche : les tableaux se relisent
  version: number;
};

export const useFicheEntreprise = create<EtatFiche>(() => ({ fiches: {}, question: null, deja: null, hotes: 0, version: 0 }));
const poser = useFicheEntreprise.setState;
aOublier(() => poser({ fiches: {}, question: null, deja: null }));
const VIDE: Lue = { donnees: null, erreur: '', avis: null, notes: '' };
const poserFiche = (siren: string, f: Partial<Lue>) => poser((s) => ({ fiches: { ...s.fiches, [siren]: { ...(s.fiches[siren] ?? VIDE), ...f } } }));
const useLue = (siren: string | null) => useFicheEntreprise((s) => (siren ? s.fiches[siren] : undefined)) ?? VIDE;

const minuteursAvis = new Map<string, ReturnType<typeof setTimeout>>();
function dire(siren: string, texte: string, erreur = false) {
  poserFiche(siren, { avis: { texte, erreur } });
  clearTimeout(minuteursAvis.get(siren));
  minuteursAvis.set(siren, setTimeout(() => poserFiche(siren, { avis: null }), dureeAvis(erreur)));
}

async function charger(siren: string) {
  poserFiche(siren, { erreur: '' });
  try {
    const [e, historique, blocs, offres, parametres] = await Promise.all([
      appeler<Detail>(`/entreprises/${siren}`),
      appeler<Historique>(`/entreprises/${siren}/historique`),
      appeler<Bloc[]>(`/entreprises/${siren}/fiche`),
      appeler<Offre[]>(`/entreprises/${siren}/offres`),
      appeler<{ jobboards?: { siren?: string }[] }>('/parametres'),
    ]);
    poserFiche(siren, { donnees: { e, historique, blocs, offres, jobboard: (parametres.jobboards ?? []).some((j) => j.siren === siren) }, notes: e.notes ?? '', erreur: '' });
  } catch (erreur) {
    poserFiche(siren, { erreur: message(erreur) });
  }
}

// Un geste sur la fiche : son message, puis la fiche et les tableaux relus
async function geste(siren: string, faire: () => Promise<string>) {
  try {
    dire(siren, await faire());
    poser((s) => ({ version: s.version + 1 }));
    await charger(siren);
  } catch (erreur) {
    dire(siren, message(erreur), true);
  }
}

const NOMS_PHASES: Record<string, string> = { parser: 'Le parser', audit: "L'analyse du brut", 'audit-complet': "L'audit complet" };

async function lancerPhase(siren: string, brique: string) {
  try {
    const r = await appeler<{ lancee: boolean }>(`/entreprises/${siren}/briques/${brique}`, { methode: 'POST' });
    dire(siren, r.lancee ? `${NOMS_PHASES[brique]} lancé sur cette fiche — le résultat apparaît ici une fois terminé.` : `${NOMS_PHASES[brique]} déjà en cours.`, !r.lancee);
  } catch (erreur) {
    dire(siren, message(erreur), true);
  }
}

// Un audit coûte : s'il en existe un, la question passe par « Déjà audité »
async function nouvelAudit(e: Detail, ouvrir: (cle: string) => void, dejaEnOnglet: boolean) {
  try {
    const vu = await appeler<{ base: AuditEnBase | null }>('/atelier/audit/fiche', { methode: 'POST', corps: { siren: e.siren, nom: e.nom, url: e.site ?? '' } });
    if (!vu.base) return lancerPhase(e.siren, 'audit-complet');
    poser({ deja: { ...vu.base, siren: e.siren, nom: e.nom, retour: 'fiche-entreprise', lancer: () => lancerPhase(e.siren, 'audit-complet') } });
    if (dejaEnOnglet) ouvrir('deja-audit');
  } catch (erreur) {
    dire(e.siren, message(erreur), true);
  }
}

async function demanderSuppression(e: Detail) {
  try {
    const c = await appeler<{ offres: number; candidatures: number; dossiers: number; transitions: number; mails: number }>(`/entreprises/${e.siren}/suppression/apercu`);
    const parts = ([[c.offres, 'offre(s)'], [c.candidatures, 'candidature(s)'], [c.dossiers, 'CV et lettre(s)'], [c.transitions, "ligne(s) d'historique qui te sont propres"]] as const)
      .filter(([n]) => n).map(([n, quoi]) => `${n} ${quoi}`);
    poser({ question: {
      siren: e.siren,
      question: `Supprimer ${e.nom} ?`,
      detail: `${parts.length ? `Partent avec elle : ${parts.join(', ')}.` : "Elle n'a rien produit à effacer."} La fiche commune, son audit et son journal restent.${c.mails ? ` ${c.mails} mail(s) restent dans la boîte, détachés.` : ''}`,
      action: 'Supprimer',
      faire: async (fermer) => {
        try {
          await appeler(`/entreprises/${e.siren}`, { methode: 'DELETE' });
          // Sa fenêtre se ferme, la fiche est oubliée
          fermer();
          poser((s) => {
            const fiches = { ...s.fiches };
            delete fiches[e.siren];
            return { version: s.version + 1, fiches };
          });
        } catch (erreur) {
          dire(e.siren, message(erreur), true);
        }
      },
    } });
  } catch (erreur) {
    dire(e.siren, message(erreur), true);
  }
}

// Compte connecté, lu une fois : gestes d'administration au compte du serveur
let compteLu: Promise<boolean> | null = null;
function useAdmin() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    compteLu ??= lireCompte().then((c) => !!c?.admin).catch(() => false);
    let vivant = true;
    compteLu.then((a) => vivant && setAdmin(a));
    return () => {
      vivant = false;
    };
  }, []);
  return admin;
}

function TitreFiche({ siren }: { siren: string | null }) {
  const nom = useLue(siren).donnees?.e.nom;
  return <>{nom ? `Entreprise · ${nom}` : 'Entreprise'}</>;
}

// Une question de fiche confirmée, en rangée de page ou en tête de fiche
export function ConfirmerQuestion({ question, fermer }: { question: Question; fermer: () => void }) {
  return (
    <Confirmer question={question.question} detail={question.detail} action={question.action}
      onAnnuler={() => poser({ question: null })}
      onConfirmer={async () => {
        await question.faire(fermer);
        poser({ question: null });
      }} />
  );
}

// Questions de la fiche en tête de celle qui les pose, sans page qui les prenne
function QuestionEnTete({ siren }: { siren: string }) {
  const question = useFicheEntreprise((s) => s.question);
  const hotes = useFicheEntreprise((s) => s.hotes);
  const { fermer } = usePanneau();
  if (!question || hotes > 0 || (question.siren && question.siren !== siren)) return null;
  return <ConfirmerQuestion question={question} fermer={fermer} />;
}

function Lien({ url }: { url: string | null }) {
  const href = lienSur(url);
  if (!url) return <span className="d">—</span>;
  return href ? <a className="d lien" href={href} target="_blank" rel="noopener noreferrer" title={url}>{sansProtocole(url)}</a> : <span className="d">{url}</span>;
}

function SectionAudit({ section }: { section: Section }) {
  const v = section.valeur;
  return (
    <section>
      <h4>{section.titre}</h4>
      {typeof v === 'string' && <p>{v}</p>}
      {section.type === 'liste' && Array.isArray(v) && <p>{(v as string[]).join(' · ')}</p>}
      {section.type === 'blocs' && Array.isArray(v) && (v as BlocObjet[]).map((b, i) => (
        <p key={i}>
          {b.titre && <b>{b.titre}</b>}{b.detail && <small> {b.detail}</small>}{b.titre && (b.texte || b.lignes.length > 0) && ' — '}
          {b.texte}{b.lignes.length > 0 && <small> {b.lignes.join(' · ')}</small>}
          {b.sources.map((s, n) => lienSur(s) && <a key={s} className="lien-f" href={lienSur(s)} target="_blank" rel="noopener noreferrer"> source{b.sources.length > 1 ? ` ${n + 1}` : ''}</a>)}
        </p>
      ))}
    </section>
  );
}

const CHAMPS_CORRIGES: { cle: keyof Detail; libelle: string; exemple?: string }[] = [
  { cle: 'nom', libelle: 'Nom' }, { cle: 'secteur', libelle: 'Secteur' }, { cle: 'localisation', libelle: 'Localisation' },
  { cle: 'effectif', libelle: 'Effectif', exemple: '50 - 99' }, { cle: 'dirigeant', libelle: 'Dirigeant' },
  { cle: 'site', libelle: 'Site', exemple: 'https://…' }, { cle: 'email', libelle: 'Email' }, { cle: 'telephone', libelle: 'Téléphone' },
  { cle: 'formulaire_url', libelle: 'Formulaire de candidature', exemple: 'https://…' }, { cle: 'offres_url', libelle: 'Page « nos offres »', exemple: 'https://…' },
];
const saisiesDe = (e: Detail) => Object.fromEntries(CHAMPS_CORRIGES.map((c) => [c.cle, String(e[c.cle] ?? '')]));

function Corriger({ e }: { e: Detail }) {
  const [saisis, setSaisis] = useState(() => saisiesDe(e));
  useEffect(() => setSaisis(saisiesDe(e)), [e]);
  const id = useId();
  const enregistrer = () => {
    // Seul ce qui a changé part ; un champ vidé efface la valeur
    const change = Object.fromEntries(CHAMPS_CORRIGES.filter((c) => saisis[c.cle].trim() !== String(e[c.cle] ?? '')).map((c) => [c.cle, saisis[c.cle].trim()]));
    if (!Object.keys(change).length) return dire(e.siren, "Rien n'a changé.");
    geste(e.siren, async () => {
      await appeler(`/entreprises/${e.siren}`, { methode: 'PATCH', corps: change });
      return `Fiche corrigée : ${Object.keys(change).join(', ')}.`;
    });
  };
  return (
    <details className="section-f cmd">
      <summary className="lib-champ">Corriger la fiche</summary>
      <div className="grille-2">
        {CHAMPS_CORRIGES.map((c) => (
          <ChampSaisie id={`${id}-${c.cle}`} libelle={c.libelle} key={c.cle} type="text" value={saisis[c.cle]} placeholder={c.exemple} onChange={(ev) => setSaisis((s) => ({ ...s, [c.cle]: ev.target.value }))} onKeyDown={(ev) => ev.key === 'Enter' && enregistrer()} />
        ))}
      </div>
      <div className="geste-f"><Action onClick={enregistrer}>Enregistrer la fiche</Action></div>
    </details>
  );
}

const VUES = [['infos', 'Infos'], ['offres', 'Offres'], ['histo', 'Historique']] as const;

function CorpsFiche({ siren, ouvrirOffre, dejaEnOnglet }: { siren: string | null; ouvrirOffre?: (cle: string) => void; dejaEnOnglet: boolean }) {
  const { donnees, erreur, avis, notes } = useLue(siren);
  const deja = useFicheEntreprise((s) => s.deja);
  const admin = useAdmin();
  const { ouvrir } = usePanneau();
  const [vue, setVue] = useState<(typeof VUES)[number][0]>('infos');
  const id = useId();
  useEffect(() => {
    if (siren) charger(siren);
  }, [siren]);

  if (!siren) return <p className="texte-f">Aucune entreprise choisie.</p>;
  if (!donnees) return <div className="fiche-ent"><div className="vue-fe"><p className={`avis-f${erreur ? ' erreur' : ''}`} role="status" aria-busy={!erreur || undefined}>{erreur || 'Chargement de la fiche…'}</p></div></div>;
  const { e, blocs, offres, historique } = donnees;
  const parser = blocs.find((b) => b.brique === 'parser');
  const audit = blocs.find((b) => b.brique === 'audit');
  const section = (b: Bloc | undefined, titre: string) => (b?.lancee ? b.sections.find((s) => s.titre === titre) : undefined);
  const activite = section(audit, 'En une phrase')?.valeur as string | null | undefined;
  const autres = ((section(parser, 'Emails')?.valeur as string[] | undefined) ?? []).filter((m) => m !== e.email);
  const couleurs = ((section(parser, 'Couleurs')?.valeur as string[] | undefined) ?? []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  // Un bureau : numéro, ville et adresse ; le siège Sirene n'est qu'un repli
  const lignes = (section(parser, 'Implantations')?.valeur as string[] | undefined) ?? [];
  const lieux = lignes.some((l) => l.startsWith('Siège')) || !e.localisation ? lignes : [`Siège : ${e.localisation}`, ...lignes];
  // « En une phrase » est déjà l'Activité : il ne se répète pas
  const sections = audit?.lancee ? audit.sections.filter((s) => !s.identite && (Array.isArray(s.valeur) ? s.valeur.length : s.valeur)) : [];
  // Un état prend la couleur de son étape, un événement reste neutre
  const chronologie = [
    ...historique.etats.map((h) => ({ date: h.date, classe: ETATS.find((x) => x.code === h.etat_nouveau)?.classe || 'f-col', texte: `${h.etat_precedent ? libelleEtat(h.etat_precedent) : '—'} → ${libelleEtat(h.etat_nouveau)} (${h.declencheur})` })),
    ...historique.evenements.map((v) => ({ date: v.date, classe: 'evt', texte: v.description })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40);
  const nb = <span className={`nb${offres.length ? '' : ' zero'}`}>{offres.length}</span>;
  const mots = e.nom.split(/[\s'’-]+/).filter((m) => m.length > 2);
  const initiales = (mots.length > 1 ? mots[0][0] + mots[1][0] : (mots[0] ?? e.nom).slice(0, 2)).toUpperCase();
  // Précédente ou suivante : la ligne voisine dans la liste montrée à l'écran
  const voisine = (pas: number) => {
    const lignes = [...document.querySelectorAll<HTMLElement>('tr[data-ouvre="fiche-entreprise"][data-objet]')];
    const i = lignes.findIndex((l) => l.dataset.objet === e.siren);
    const l = i < 0 ? undefined : lignes[i + pas];
    if (!l?.dataset.objet) return;
    l.scrollIntoView({ block: 'nearest' });
    ouvrir('fiche-entreprise', l.dataset.objet);
  };
  const vues: Record<(typeof VUES)[number][0], React.ReactNode> = {
    infos: (
      <>
        <div className="grille-fe">
          <ul className="liste-f rangs-fe">
            <LibelleValeur as="li" libelle="Dirigeant" d>{e.dirigeant ?? '—'}</LibelleValeur>
            <LibelleValeur as="li" libelle="Secteur" d>{e.secteur ?? '—'}</LibelleValeur>
            <LibelleValeur as="li" libelle="Effectif" d>{e.effectif ?? '—'}</LibelleValeur>
            <LibelleValeur as="li" libelle="Site"><Lien url={e.site} /></LibelleValeur>
            <LibelleValeur as="li" libelle="Email" d>{e.email ?? '—'}</LibelleValeur>
            <LibelleValeur as="li" libelle="Téléphone" d>{e.telephone ?? '—'}</LibelleValeur>
            <LibelleValeur as="li" libelle="MX valide" d>{e.mx_valide == null ? '—' : e.mx_valide ? 'oui' : 'non'}</LibelleValeur>
            {autres.length > 0 && <LibelleValeur as="li" libelle="Autres emails" d>{autres.join(' · ')}</LibelleValeur>}
            <LibelleValeur as="li" libelle="Formulaire"><Lien url={e.formulaire_url} /></LibelleValeur>
            <LibelleValeur as="li" libelle="Offres" d>
              {lienSur(e.offres_url) ? <a href={lienSur(e.offres_url)} target="_blank" rel="noopener noreferrer" title={`Page d'offres : ${e.offres_url}`}>{nb}</a> : nb}
            </LibelleValeur>
            {(e.offres_url || e.site) && (
              <li>
                <Interrupteur libelle="Récoltée avec les jobboards" className="large" title="Le cycle des jobboards fouille cette page à son heure, avec les recherches des profils actifs, et ses offres rejoignent la file." checked={donnees.jobboard} onChange={(ev) => {
                    const suivi = ev.target.checked;
                    geste(e.siren, async () => {
                      const r = await appeler<{ url: string }>(`/entreprises/${e.siren}/jobboard?suivi=${suivi}`, { methode: 'POST' });
                      return suivi ? `${r.url} rejoint les jobboards : le cycle des jobboards la fouillera.` : 'Fiche retirée des jobboards.';
                    });
                  }} />
              </li>
            )}
            <LibelleValeur as="li" libelle="Implantations"><span className="d pile">{lieux.length ? lieux.map((l) => <span key={l}>{l}</span>) : '—'}</span></LibelleValeur>
            {couleurs.length > 0 && <LibelleValeur as="li" libelle="Couleurs" d><span className="couleurs">{couleurs.map((c) => <i key={c} style={{ background: c }} title={c} />)}</span></LibelleValeur>}
          </ul>
          <div className="cote-fe">
            <div className="canaux-fe" aria-label={`Canaux : ${e.tags.length ? e.tags.join(', ') : 'aucun'}`}>
              {CANAUX.map((c) => (
                <span key={c.nom} className={`canal-fe${e.tags.includes(c.nom) ? ' on' : ''}`}>{c.icone}<span>{c.nom === 'Tél' ? 'Téléphone' : c.nom}</span></span>
              ))}
            </div>
            {activite && <p className="resume-fe">{activite}</p>}
          </div>
        </div>
        <SectionFiche titre="Notes">
          <textarea className="saisie" aria-label="Notes" value={notes} onChange={(ev) => poserFiche(e.siren, { notes: ev.target.value })} />
          <div className="geste-f">
            <Action plein onClick={() => geste(e.siren, async () => {
              await appeler(`/entreprises/${e.siren}/notes`, { methode: 'POST', corps: { notes } });
              return 'Notes enregistrées.';
            })}>Enregistrer les notes{FLECHE}</Action>
          </div>
        </SectionFiche>
        {admin && <Corriger e={e} />}
        {admin && (
          <SectionFiche titre={<>Administration<MarqueAdmin /></>}>
            <div className="geste-f">
              <Action rouge title="Retire l'entreprise de tes fiches : ce qui n'existait que pour toi part avec elle" onClick={() => demanderSuppression(e)}>Supprimer</Action>
              <Action title="Retour à zéro complet (historique conservé)" onClick={() => poser({ question: {
                  siren: e.siren,
                  question: `Remettre ${e.nom} à zéro ?`,
                  detail: "Elle repart en Collecter : site, mail, téléphone et résultats des briques effacés ; l'historique est conservé.",
                  action: 'Reset',
                  faire: () => geste(e.siren, async () => {
                    await appeler(`/entreprises/${e.siren}/reset`, { methode: 'POST' });
                    return 'Fiche remise à zéro.';
                  }),
                } })}>Reset</Action>
            </div>
          </SectionFiche>
        )}
      </>
    ),
    offres: offres.length ? (
      <ul className="liste-f offres-f">
        {offres.map((o) => (
          <li key={o.cle} data-ouvre={ouvrirOffre ? 'fiche-offre' : undefined} data-objet={ouvrirOffre ? o.cle : undefined} onClick={() => ouvrirOffre?.(o.cle)}>
            <span className="o-date">{jourMois(o.publiee_le)}</span>
            <span className="o-titre" title={o.titre}>{ouvrirOffre ? <a href={`#${o.cle}`} onClick={(ev) => ev.preventDefault()}>{o.titre}</a> : o.titre}</span>
            <span className="o-lieu">{[o.lieu, o.contrat].filter(Boolean).join(' · ')}</span>
            {lienSur(o.apply_url || o.url) ? <a className="lien-f" href={lienSur(o.apply_url || o.url)} target="_blank" rel="noopener noreferrer" onClick={(ev) => ev.stopPropagation()}>postuler</a> : <span />}
          </li>
        ))}
      </ul>
    ) : <p className="texte-f">Aucune offre.</p>,
    histo: (
      <>
        {chronologie.length ? (
          <ol className="histo-fe">
            {chronologie.map((c, i) => <li key={i} className={c.classe}><time dateTime={c.date}>{quand(c.date)}</time><span>{c.texte}</span></li>)}
          </ol>
        ) : <p className="texte-f">Aucun événement.</p>}
        {(sections.length > 0 || audit?.ok === false || e.audit_net_le || e.audit_brut_le) && (
          <SectionFiche className="audit-f" titre={e.audit_net_le ? `Audit net du ${jourMois(e.audit_net_le)}` : e.audit_brut_le ? `Audit brut du ${jourMois(e.audit_brut_le)}` : 'Audit'}>
            {audit?.ok === false && <p className="note-f">Audit en échec — {audit.resume}</p>}
            {sections.map((s) => <SectionAudit key={s.titre} section={s} />)}
          </SectionFiche>
        )}
        {admin && parser?.commande && (
          <details className="section-f cmd"><summary className="lib-champ">Commande du parser</summary><code>{parser.commande}</code></details>
        )}
      </>
    ),
  };

  return (
    <div className="fiche-ent">
      <div className={`fe-tete ${ETATS.find((x) => x.code === e.etat)?.classe || 'f-col'}`}>
        <span className="hexa-fe" aria-hidden="true">{initiales}</span>
        <div className="fe-titre">
          <h3 title={e.nom}>{e.nom}</h3>
          <div className="fe-meta"><span className="siren mono">{e.siren}</span><Etape etat={e.etat} /></div>
        </div>
        <div className="fe-nav">
          <button type="button" className="f-btn fe-haut" title="Précédente" aria-label="Entreprise précédente" onClick={() => voisine(-1)}>{ICONES.suite}</button>
          <button type="button" className="f-btn" title="Suivante" aria-label="Entreprise suivante" onClick={() => voisine(1)}>{ICONES.suite}</button>
        </div>
      </div>
      <div className="fe-actions" role="group" aria-label="Gestes de la fiche">
        {admin && <Action txt icone={ICONES.executer} title="Lancer le parser" onClick={() => lancerPhase(e.siren, 'parser')}>Parser</Action>}
        {admin && <Action txt icone={ICONES.loupe} title="Refait la collecte ET l'analyse : un brut neuf et sa mise en forme." onClick={() => nouvelAudit(e, ouvrir, dejaEnOnglet)}>Auditer</Action>}
        {/* L'audit a deux temps : une fiche entre les deux complète le brut */}
        {admin && e.audit_brut_le && !e.audit_net_le && (
          <Action txt icone={ICONES.valider} title="Analyse le brut DÉJÀ collecté, sans le recollecter." onClick={() => lancerPhase(e.siren, 'audit')}>Compléter</Action>
        )}
        {/* Écarter ne regarde que ce compte ; le même bouton le défait */}
        {e.etat === 'ECARTEE' ? (
          <Action txt icone={ICONES.reprendre} onClick={() => geste(e.siren, async () => {
            const r = await appeler<{ etat: string }>(`/entreprises/${e.siren}/integrer`, { methode: 'POST' });
            return `Réintégrée : retour en ${libelleEtat(r.etat)}.`;
          })}>Intégrer</Action>
        ) : (
          <Action txt icone={ECARTER} onClick={() => geste(e.siren, async () => {
            await appeler(`/entreprises/${e.siren}/etat`, { methode: 'POST', corps: { nouvel_etat: 'ECARTEE' } });
            return 'Fiche écartée.';
          })}>Écarter</Action>
        )}
      </div>
      {avis && <p className={`avis-f${avis.erreur ? ' erreur' : ''}`} role="status">{avis.texte}</p>}
      <QuestionEnTete siren={e.siren} />
      {deja && !dejaEnOnglet && deja.siren === e.siren && <div className="question-f"><CorpsDeja /><div className="geste-f"><PiedDeja /></div></div>}
      <div className="onglets-fe" role="tablist" aria-label="Sections de la fiche">
        {VUES.map(([c, nom]) => (
          <button key={c} type="button" role="tab" id={`${id}-${c}`} aria-selected={c === vue} aria-controls={`${id}-${c}-vue`} className="onglet-fe" onClick={() => setVue(c)}>
            {nom}{c === 'offres' && <span className="compteur">{offres.length}</span>}
          </button>
        ))}
      </div>
      {VUES.map(([c]) => (
        <div key={c} className="vue-fe" role="tabpanel" id={`${id}-${c}-vue`} aria-labelledby={`${id}-${c}`} hidden={c !== vue}>{vues[c]}</div>
      ))}
    </div>
  );
}

function CorpsDeja() {
  const deja = useFicheEntreprise((s) => s.deja);
  if (!deja) return <p className="texte-f">Aucun audit à relancer.</p>;
  return (
    <>
      <p className="texte-f"><b>{deja.nom}</b> porte déjà {deja.prealable ? 'une collecte brute' : 'une analyse complète'}, du {jourMois(deja.quand)}.</p>
      <p className="note-f">{deja.resume || '—'}</p>
      <p className="texte-f">Relancer refait l&apos;analyse et la repaie. Lire celle qui existe ne coûte rien.</p>
    </>
  );
}

function PiedDeja() {
  const deja = useFicheEntreprise((s) => s.deja);
  const { ouvrir } = usePanneau();
  if (!deja) return null;
  const quitter = (cle: string, objet?: string) => {
    ouvrir(cle, objet);
    poser({ deja: null });
  };
  return (
    <>
      <Action onClick={() => quitter(deja.retour)}>Annuler</Action>
      <Action onClick={() => quitter('fiche-entreprise', deja.siren)}>Voir l&apos;audit</Action>
      <Action plein onClick={async () => {
        await deja.lancer();
        quitter(deja.retour);
      }}>Lancer quand même{FLECHE}</Action>
    </>
  );
}

// Fiche d'entreprise en onglet ; `dejaEnOnglet` : « Déjà audité » présent
export function ongletFicheEntreprise(siren: string | null, options: { ouvrirOffre?: (cle: string) => void; dejaEnOnglet?: boolean } = {}): Onglet {
  const dejaEnOnglet = !!options.dejaEnOnglet;
  return {
    cle: 'fiche-entreprise',
    titre: <TitreFiche siren={siren} />,
    label: 'Fiche entreprise',
    corps: <CorpsFiche siren={siren} ouvrirOffre={options.ouvrirOffre} dejaEnOnglet={dejaEnOnglet} />,
  };
}

// « Cette entreprise a déjà un audit » ; « Voir l'audit » ouvre sa fiche
export function ongletDejaAudite(): Onglet {
  return { cle: 'deja-audit', titre: 'Déjà audité', label: 'Cette entreprise a déjà un audit', corps: <CorpsDeja />, pied: <PiedDeja /> };
}

// La page qui pose les questions dans ses outils s'annonce par ce crochet
export function useQuestionsFiche() {
  const question = useFicheEntreprise((s) => s.question);
  useEffect(() => {
    poser((s) => ({ hotes: s.hotes + 1 }));
    return () => poser((s) => ({ hotes: s.hotes - 1 }));
  }, []);
  return question;
}
