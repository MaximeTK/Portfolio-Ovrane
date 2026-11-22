'use client';

import './fiche-offre.css';
import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useUIStore } from '@/lib/uiStore';
import { appeler, RACINE, televerser } from '../api';
import type { Onglet } from '../dock/Panneau';
import { aOublier, repris, useGarder } from '../stockage';
import { Action } from '../elements/Action';
import { Champ, ChampListe, SectionFiche } from '../elements/Champ';
import { LibelleValeur } from '../elements/Champ';
import { AvisBref, type Avis } from '../elements/Avis';
import { dateUtc, dollars, dureeOuTiret, jourEtHeure, jourMoisIso, libelleSource, lienSur, message, MOTIFS, nomFichier, nomProfil } from '../elements/format';
import { ICONES } from '../elements/icones';
import { NOM_LAPIS } from '../pages/liste';

// Ce que rend /offres/{cle}/dossier : offre, candidature, courrier et suites
type Offre = {
  cle: string; titre: string; entreprise_brute: string; entreprise_siren: string | null; site_entreprise: string | null;
  lieu: string; dept: string; contrat: string; source: string; url: string; apply_url: string; publiee_le: string;
  rattachement: string; vue_le: string; etape: string; langue: string; metiers: string[];
};
type Envoi = {
  id: number; statut: string; date: string; profil_candidature: string; profil_recherche: string; cv: string; lettre_txt: string;
  lettre_pdf: string; competences_manquantes: string[]; competences_ajoutees: string[]; competences_implicites: string[];
  competences_retenues: string[]; gestes: number; aboutis: number; fin: string; motif: string; preparation: string;
};
type Suivi = { cle: string; couleur: string; libelle: string; jours: number; relances: number; origine: string };
type Courrier = { message_id: string; sens: string; recu_le: string; expediteur: string; sujet: string; tags: string[] };
export type Saisie = { question?: string; valeur?: string; source?: { sorte?: string; donnee?: string }; signalement?: string; site?: string; ligne?: string; page?: string };
type Attribution = { modifiable: boolean; profil_recherche: string; profil_cv: string; cv_auto: boolean; choix: { recherche: string; cvs: string[] }[] };
type Mesures = {
  origine: { source: string; vue_sur: string[]; detectee_le: string | null };
  mesures: { site?: string; reglage?: string; duree_s?: number; tours?: number; jade?: number; gestes?: number; rejoues?: number; conversation?: number | null; remplis?: number; remplis_ia?: number; cv_s?: number; lettre_s?: number };
  couts: { poste: string; modeles: string[]; appels: number; cout: number }[];
  cout_total: number;
  appels: { debut: string; duree_s: number; analyse: boolean }[];
};
type Dossier = {
  offre: Offre; candidature: Envoi | null; suivi: Suivi | null; mails: Courrier[]; saisies: Saisie[]; attribution: Attribution | null;
  mesures: Mesures | null; contacts: { profil_url: string; nom: string; titre: string }[]; annonce: string; annonce_a_relire: boolean;
};
export type DemandeAjout = { cle: string; competence: string; profil: string };

// Les étapes d'une offre, sous leur nom et leur trait de couleur
export const ETAPES: Record<string, { nom: string; classe: string }> = {
  A_POSTULER: { nom: 'À postuler', classe: '' }, A_LA_MAIN: { nom: 'À faire à la main', classe: 'main' }, SOCLE: { nom: 'Socle', classe: '' },
  ENVOYEE: { nom: 'Envoyée', classe: 'env' }, INADAPTEE: { nom: 'Inadaptée', classe: 'inad' }, ECHEC: { nom: 'Échec', classe: 'ech' },
  ECARTEE: { nom: 'Écartée', classe: 'eca' },
};
const RAISONS: Record<string, string> = {
  rattachee: 'rattachée à une fiche', creee: "fiche créée depuis l'offre", inconnue: 'employeur introuvable dans Sirene',
  a_identifier: 'employeur pas encore recherché', intermediaire: 'pas un employeur', hors_cible: 'hors cible',
};
// D'où vient une valeur saisie
export const SOURCES_SAISIE: Record<string, string> = {
  exacte: 'de la fiche', deduite: 'déduite', inventee: 'inventée', offre: "propre à l'offre", cv: "CV de l'offre", lettre: "lettre de l'offre",
  fixe: 'case', coffre: 'coffre', modele: "écrite par l'IA", non_declaree: 'non déclarée',
};
// Une valeur signalable : ni une pièce jointe ni un mot de passe
export const signalable = (s: Saisie) => !!s.ligne && !['cv', 'lettre', 'coffre'].includes(s.source?.sorte ?? '');
// Part en attente de vérification ; rend le message à montrer
export async function envoyerSignalement(s: Saisie) {
  await appeler('/signalements', { methode: 'POST', corps: { site: s.site ?? '', ligne: s.ligne ?? '', page: s.page ?? '', question: s.question ?? '', source: s.source ?? {} } });
  return 'Signalement envoyé : il sera vérifié avant toute correction.';
}
// Le nom lisible de chaque poste de dépense, tel que les services le consignent
export const POSTES: Record<string, string> = {
  navigation: 'Candidature', jade: 'JADE (jugement)', lettre: 'Lettre', etiquettes: 'Tri des intitulés', tri: 'Tri des intitulés',
  metiers: 'Métiers des offres', etiquette: 'Mails', reponse: 'Réponses aux mails', relance: 'Relances', preparation: "Préparation d'entretien",
  appel: "Analyse d'appel", transcription: 'Transcription des appels', cv_spontane: 'Choix du CV spontané', relations: 'Fiches des relations', lapis: 'LAPIS',
};
// Dans la fiche, la candidature précise qu'elle compte la navigation
const POSTES_FICHE: Record<string, string> = { ...POSTES, navigation: 'Candidature (navigation)' };
const POSITIVES = ['proposition', 'rendez_vous', 'prise_information'];
const hote = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};
const court = (u: string) => {
  try {
    const chemin = new URL(u).pathname.replace(/\/$/, '');
    return hote(u) + (chemin.length <= 24 ? chemin : '');
  } catch {
    return u;
  }
};
// Les cinq onglets de la fiche, dans l'ordre où elle se lit
const ONGLETS_FICHE = [['apercu', 'Aperçu'], ['documents', 'Documents'], ['echanges', 'Échanges'], ['annonce', 'Annonce'], ['details', 'Détails']] as const;
type OngletFiche = (typeof ONGLETS_FICHE)[number][0];
// Les lignes à montrer : une valeur vide ou un tiret les retire
const remplies = (lignes: Record<string, React.ReactNode>) => Object.entries(lignes).filter(([, valeur]) => valeur && valeur !== '—');



// Une offre a changé dans une fiche : les pages qui la listent se relisent
export const OFFRE_CHANGEE = 'illusion:offre-changee';
const prevenirPages = (cle: string) => window.dispatchEvent(new CustomEvent(OFFRE_CHANGEE, { detail: cle }));

// Les dossiers lus, partagés par le titre, le corps et le pied de la fiche
const dossiers = new Map<string, { dossier?: Dossier; erreur?: string }>();
aOublier(() => dossiers.clear());
const abonnes = new Set<() => void>();
const abonner = (f: () => void) => {
  abonnes.add(f);
  return () => {
    abonnes.delete(f);
  };
};
async function charger(cle: string) {
  try {
    dossiers.set(cle, { dossier: await appeler<Dossier>(`/offres/${encodeURIComponent(cle)}/dossier`) });
  } catch (e) {
    dossiers.set(cle, { ...dossiers.get(cle), erreur: message(e) });
  }
  abonnes.forEach((f) => f());
}
const useDossier = (cle: string | null) => useSyncExternalStore(abonner, () => (cle ? dossiers.get(cle) : undefined), () => undefined);

// Le titre de l'onglet : « Fiche · ALTEN » une fois le dossier lu
function TitreFiche({ cle }: { cle: string | null }) {
  const nom = useDossier(cle)?.dossier?.offre.entreprise_brute;
  return <>{nom ? `Fiche · ${nom}` : 'Fiche'}</>;
}

// Contrat de la fiche d'offre : onglet `fiche-offre` à mettre au Panneau
export function ongletFicheOffre(
  cle: string | null,
  options: { ouvrirEntreprise?: (siren: string) => void; ajouterAuProfil?: (demande: DemandeAjout) => void } = {},
): Onglet {
  return {
    cle: 'fiche-offre',
    titre: <TitreFiche cle={cle} />,
    label: 'Fiche offre',
    corps: cle ? <CorpsFiche cle={cle} ouvrirEntreprise={options.ouvrirEntreprise} ajouterAuProfil={options.ajouterAuProfil} /> : <p className="texte-f">Aucune offre choisie.</p>,
    pied: cle ? <PiedFiche cle={cle} ouvrirEntreprise={options.ouvrirEntreprise} /> : undefined,
  };
}

function PiedFiche({ cle, ouvrirEntreprise }: { cle: string; ouvrirEntreprise?: (siren: string) => void }) {
  const d = useDossier(cle)?.dossier;
  if (!d) return null;
  const o = d.offre, lien = lienSur(o.apply_url || o.url);
  // « Postuler » n'a plus de sens sur une offre déposée : l'annonce se revoit
  const deposee = d.candidature && d.candidature.statut !== 'PRETE';
  return (
    <>
      {o.entreprise_siren && ouvrirEntreprise && (
        <Action className="gauche" aria-haspopup="dialog" data-ouvre="fiche-entreprise" data-objet={o.entreprise_siren} onClick={() => ouvrirEntreprise(o.entreprise_siren!)}>Voir la fiche entreprise</Action>
      )}
      {lien && (
        <a className="action plein" href={lien} target="_blank" rel="noopener noreferrer">
          {deposee ? "Page de l'offre" : 'Postuler'}
          <span className="ico">{ICONES.fleche}</span>
        </a>
      )}
    </>
  );
}

type Agir = (nom: string, geste: () => Promise<string>) => Promise<void>;

function CorpsFiche({ cle, ouvrirEntreprise, ajouterAuProfil }: {
  cle: string; ouvrirEntreprise?: (siren: string) => void; ajouterAuProfil?: (demande: DemandeAjout) => void;
}) {
  const lu = useDossier(cle);
  const [avis, setAvis] = useState<Avis>(null);
  const [occupe, setOccupe] = useState('');
  const [ajout, setAjout] = useState<DemandeAjout | null>(null);
  // L'onglet choisi vaut pour toutes les fiches, le temps de la session
  const [onglet, setOnglet] = useState(() => repris<OngletFiche>('fiche-offre:onglet', 'apercu'));
  useGarder('fiche-offre', { onglet });
  const id = useId();
  // Détails reste à l'admin : un onglet retiré revient à l'aperçu
  const admin = useUIStore((s) => !!s.compteIllusion?.admin);
  const onglets = ONGLETS_FICHE.filter(([c]) => admin || c !== 'details');
  const ouvert = admin || onglet !== 'details' ? onglet : 'apercu';
  // Chaque offre ouverte relit son dossier : une autre page a pu le changer
  useEffect(() => {
    void charger(cle);
  }, [cle]);

  if (!lu?.dossier) return <p className="texte-f" role={lu?.erreur ? 'alert' : undefined} aria-busy={!lu?.erreur || undefined}>{lu?.erreur ?? 'Lecture du dossier…'}</p>;
  const d = lu.dossier, o = d.offre, envoi = d.candidature;
  if (ajout?.cle === cle) return <AjoutCompetence demande={ajout} fini={(texte) => { setAjout(null); setAvis(texte ? { texte } : null); }} />;

  // Un geste sur l'offre : son message, puis le dossier et les listes relus
  const agir: Agir = async (nom, geste) => {
    setOccupe(nom);
    try {
      setAvis({ texte: await geste() });
      prevenirPages(cle);
    } catch (e) {
      setAvis({ texte: message(e), erreur: true });
    } finally {
      setOccupe('');
      await charger(cle);
    }
  };
  const poster = (chemin: string, corps?: unknown) => appeler<Record<string, unknown>>(chemin, { methode: 'POST', corps });
  const tags = new Set(d.mails.flatMap((m) => m.tags));
  const reponse = POSITIVES.some((t) => tags.has(t)) ? { nom: 'Réponse positive', classe: 't-envoi' }
    : tags.has('refus') ? { nom: 'Refus', classe: 'refus' } : tags.size ? { nom: 'Réponse reçue', classe: 't-rep' } : null;
  const etape = ETAPES[o.etape] ?? { nom: o.etape, classe: '' };
  const demander = (competence: string) => {
    const demande = { cle, competence, profil: nomFichier(envoi?.profil_candidature) };
    if (ajouterAuProfil) ajouterAuProfil(demande);
    else setAjout(demande);
  };
  // Contacts et préparation se lancent de l'Aperçu comme des Échanges
  const chercherContacts = () => agir('lapis', async () => {
    const r = await poster('/lapis/contacts', { offre_cle: cle });
    return r.lancee ? `${NOM_LAPIS} cherche des contacts chez cet employeur : ils apparaîtront ici.` : `Une passe de ${NOM_LAPIS} tourne déjà.`;
  });
  const preparer = (candidature: number) => agir('preparer', async () => {
    await poster(`/candidatures/${candidature}/preparation`);
    return "Préparation de l'entretien rédigée.";
  });
  // Le suivi d'un dossier sorti de la file ; l'étape nomme mieux un échec
  const suivi = o.etape === 'A_POSTULER' || o.etape === 'SOCLE' ? null : d.suivi;
  const statut = suivi && !['ECHEC', 'INADAPTEE', 'ECARTEE'].includes(o.etape) ? suivi.libelle : etape.nom;
  const depuis = suivi && (suivi.jours === 0 ? "aujourd'hui" : suivi.jours === 1 ? '1 jour' : `${suivi.jours} jours`);
  const envoyee = envoi?.statut === 'POSTULEE';
  const vueSur = d.mesures?.origine.vue_sur ?? [];
  const retenues = envoi?.competences_retenues ?? [], manquantes = envoi?.competences_manquantes ?? [], implicites = envoi?.competences_implicites ?? [];
  const champs = remplies({
    [envoyee ? 'Envoyée le' : 'Tentée le']: envoi && jourEtHeure(envoi.date),
    Envoi: envoyee && d.suivi && (d.suivi.origine === 'manuelle' ? 'À la main' : 'Par Illusion'),
    [o.metiers.length > 1 ? 'Métiers' : 'Métier']: o.metiers.join(', '),
    'Publiée le': jourMoisIso(o.publiee_le),
    Lieu: [o.lieu, o.dept && `(${o.dept})`].filter(Boolean).join(' '),
    Contrat: o.contrat,
    Langue: o.langue !== '-' && o.langue.toUpperCase(),
    'Profil de CV': nomProfil(envoi?.profil_candidature),
    'Profil de recherche': envoi?.profil_recherche,
    Relances: d.suivi?.relances,
    Motif: envoi && !envoyee && envoi.motif && (MOTIFS[envoi.motif] ?? envoi.motif),
  });
  const details = remplies({
    'Clé de dédoublonnage': <span className="mono">{o.cle}</span>,
    SIREN: o.entreprise_siren?.replace(/(\d{3})(?=\d)/g, '$1 '),
    "Site de l'entreprise": lienSur(o.site_entreprise) && <a className="lien" href={lienSur(o.site_entreprise)} target="_blank" rel="noopener noreferrer">{hote(o.site_entreprise!)}</a>,
    Source: o.source && <>{libelleSource(o.source)}{vueSur.length > 0 && <span className="d"> · vue aussi sur {vueSur.map(libelleSource).join(', ')}</span>}</>,
    Rattachement: RAISONS[o.rattachement] ?? o.rattachement,
    'Vue par la veille': jourEtHeure(o.vue_le),
    'Détectée le': jourEtHeure(d.mesures?.origine.detectee_le),
    Gestes: envoi?.gestes && `${envoi.aboutis} aboutis sur ${envoi.gestes}`,
    Fin: envoi?.fin,
  });
  // Le CV et la lettre du dossier, dans l'Aperçu comme dans Documents
  const documents = envoi && (
    <SectionFiche titre="Documents envoyés" className="docs-fo">
      <ul className="pieces-fo">
        <Piece envoi={envoi} nature="cv" nom={envoi.cv} occupe={occupe === 'cv'} agir={agir} />
        <Piece envoi={envoi} nature="lettre" nom={envoi.lettre_pdf || envoi.lettre_txt} occupe={occupe === 'lettre'} agir={agir} />
      </ul>
    </SectionFiche>
  );
  const vues: Record<OngletFiche, React.ReactNode> = {
    apercu: (
      <>
        {champs.length > 0 && (
          <div className="grille-fiche">
            {champs.map(([libelle, valeur]) => <LibelleValeur key={libelle} libelle={libelle}><span>{valeur}</span></LibelleValeur>)}
          </div>
        )}
        {documents}
        <div className="actions-fo">
          {(o.etape === 'A_POSTULER' || o.etape === 'SOCLE') && (
            <Action icone={ICONES.vider} disabled={!!occupe} title="Sort l'offre de la file sans y postuler. Elle n'y reviendra pas."
              onClick={() => agir('ecarter', async () => (await poster(`/candidatures/${encodeURIComponent(cle)}/ignorer`), 'Offre écartée de la file.'))}>Écarter</Action>
          )}
          {envoi?.statut === 'A_LA_MAIN' && (
            <Action icone={ICONES.valider} disabled={!!occupe} title="Une fois la vérification humaine faite et la candidature envoyée par vous, l'offre passe en « Envoyée »."
              onClick={() => agir('finie', async () => (await poster(`/candidatures/${encodeURIComponent(cle)}/finie`), 'Candidature comptée envoyée.'))}>Marquer envoyée</Action>
          )}
          {envoi && ['ECHEC', 'INADAPTEE', 'IGNOREE'].includes(envoi.statut) && (
            <Action icone={ICONES.reprendre} disabled={!!occupe} title="Efface cette ligne : l'offre repart dans la file et sera rejouée."
              onClick={() => agir('rendre', async () => (await poster(`/candidatures/${encodeURIComponent(cle)}/rendre`), 'Offre rendue à la file : elle sera rejouée au prochain lot.'))}>Rendre à la file</Action>
          )}
          <Action icone={ICONES.contacts} disabled={occupe === 'lapis'} onClick={chercherContacts}>Chercher des contacts</Action>
          {envoi?.statut === 'POSTULEE' && (
            <Action icone={ICONES.crayon} disabled={occupe === 'preparer'} onClick={() => preparer(envoi.id)}>
              {occupe === 'preparer' ? 'Rédaction en cours…' : envoi.preparation ? 'Refaire la préparation' : "Préparer l'entretien"}
            </Action>
          )}
        </div>
        {d.attribution?.modifiable && <Profils cle={cle} attribution={d.attribution} agir={agir} />}
      </>
    ),
    documents: documents || retenues.length || manquantes.length || implicites.length || d.saisies.length ? (
      <>
        {documents}
        {retenues.length + manquantes.length + implicites.length > 0 && (
          <SectionFiche titre="Compétences" className="competences-fo">
            <div className="grille-fiche">
              {retenues.length > 0 && <LibelleValeur libelle="Retenues"><span className="puces">{retenues.map((c) => <span key={c} className="puce">{c}</span>)}</span></LibelleValeur>}
              {manquantes.length > 0 && (
                <LibelleValeur libelle="Manquantes">
                  <span className="puces">
                    {manquantes.map((c) => envoi?.competences_ajoutees.includes(c) ? (
                      <span key={c} className="puce ajoutee" title="Manquante sur cette candidature-là, ajoutée au profil depuis : les suivantes la trouveront.">{c} ✓</span>
                    ) : (
                      <span key={c} className="puce manque">{c}<button type="button" aria-haspopup="dialog" title={`Ajouter « ${c} » au profil`} aria-label={`Ajouter « ${c} » au profil`} onClick={() => demander(c)}>+</button></span>
                    ))}
                  </span>
                </LibelleValeur>
              )}
              {implicites.length > 0 && <LibelleValeur libelle="Sous-entendues"><span className="puces">{implicites.map((c) => <span key={c} className="puce implicite">{c}</span>)}</span></LibelleValeur>}
            </div>
          </SectionFiche>
        )}
        {d.saisies.length > 0 && (
          <SectionFiche titre={<>Ce qui a été saisi<span className="compteur">{d.saisies.length}</span></>}>
            <ul className="liste-f saisies-f">
              {d.saisies.map((s, n) => (
                <li key={n}>
                  {s.question && <span className="q">{s.question}</span>}
                  <span className="v">{s.valeur}</span>
                  <span className="d">{SOURCES_SAISIE[s.source?.sorte ?? ''] ?? s.source?.sorte}{s.source?.donnee && ` · ${s.source.donnee}`}</span>
                  {s.signalement === 'valide' ? <span className="refus">signalée fausse</span>
                    : s.signalement === 'en_attente' ? <span className="d">signalée, en attente</span>
                      : signalable(s) && (
                        <button type="button" className="lien-d" disabled={!!occupe} onClick={() => agir('signaler', () => envoyerSignalement(s))}>Signaler</button>
                      )}
                </li>
              ))}
            </ul>
          </SectionFiche>
        )}
      </>
    ) : <p className="texte-f">Aucun document</p>,
    echanges: (
      <>
        <SectionFiche titre={<>Courrier{d.mails.length > 0 && <span className="compteur">{d.mails.length}</span>}{reponse && <span className={`reponse-fo ${reponse.classe}`}>{reponse.nom}</span>}</>}>
          {d.mails.length ? (
            <ul className="liste-f">
              {d.mails.map((m) => (
                <li key={m.message_id}>
                  <span className="sujet">{m.sens === 'sortant' ? '↗ ' : ''}{m.sujet || '(sans objet)'}</span>
                  <span className="d">{m.expediteur && `${m.expediteur.replace(/^.*<(.+)>.*$/, '$1')} · `}{jourMoisIso(dateUtc(m.recu_le).toISOString())}</span>
                  <button type="button" className="lien-d" disabled={!!occupe} title="Sort tout ce fil de l'offre ; ni la relève ni « Rattacher » ne l'y remettront."
                    onClick={() => agir('detacher', async () => {
                      const r = await poster('/mails/fil/offre', { message_id: m.message_id, offre_cle: '' });
                      return `${r.mails} mail(s) du fil détaché(s) de l'offre.`;
                    })}>Détacher</button>
                </li>
              ))}
            </ul>
          ) : <p className="texte-f">Aucun mail</p>}
        </SectionFiche>
        <SectionFiche titre={<>Contacts LinkedIn{d.contacts.length > 0 && <span className="compteur">{d.contacts.length}</span>}</>}>
          {d.contacts.length ? (
            <ul className="liste-f">{d.contacts.map((c) => (
              <li key={c.profil_url}>{lienSur(c.profil_url) ? <a className="lien" href={lienSur(c.profil_url)} target="_blank" rel="noopener noreferrer">{c.nom}</a> : c.nom}<span className="d">{c.titre}</span></li>
            ))}</ul>
          ) : <p className="texte-f">{o.entreprise_brute ? `Aucun contact chez ${o.entreprise_brute}` : 'Aucun contact'}</p>}
          <Action icone={ICONES.contacts} disabled={occupe === 'lapis'} onClick={chercherContacts}>Chercher des contacts</Action>
        </SectionFiche>
        {envoi?.statut === 'POSTULEE' && (
          <SectionFiche titre="Préparation de l'entretien">
            {envoi.preparation ? <Preparation texte={envoi.preparation} candidature={envoi.id} setAvis={setAvis} /> : <p className="texte-f">Aucune préparation</p>}
            <Action icone={ICONES.crayon} disabled={occupe === 'preparer'} onClick={() => preparer(envoi.id)}>
              {occupe === 'preparer' ? 'Rédaction en cours…' : envoi.preparation ? 'Refaire la préparation' : 'Préparer'}
            </Action>
          </SectionFiche>
        )}
      </>
    ),
    annonce: (
      <>
        {(lienSur(o.url) || lienSur(o.apply_url)) && (
          <div className="grille-fiche">
            {lienSur(o.url) && <LibelleValeur libelle="Annonce"><a className="lien" href={lienSur(o.url)} target="_blank" rel="noopener noreferrer">{hote(o.url)}</a></LibelleValeur>}
            {lienSur(o.apply_url) && <LibelleValeur libelle="Candidater"><a className="lien" href={lienSur(o.apply_url)} target="_blank" rel="noopener noreferrer">{court(o.apply_url)}</a></LibelleValeur>}
          </div>
        )}
        {d.annonce ? (
          <div>
            {d.annonce_a_relire && <p className="texte-f d">Texte peut-être coupé</p>}
            <p className="texte-f annonce-f">{d.annonce}</p>
          </div>
        ) : <p className="texte-f">Texte non relevé</p>}
      </>
    ),
    details: (
      <>
        <dl className="def">
          {details.map(([libelle, valeur]) => <Fragment key={libelle}><dt className="lib-champ">{libelle}</dt><dd>{valeur}</dd></Fragment>)}
        </dl>
        {d.mesures && <BlocMesures m={d.mesures} />}
      </>
    ),
  };

  return (
    <div className="fiche-offre">
      <div className="f-tete">
        {avis && <AvisBref {...avis} classe="avis-fiche" />}
        <h3>{o.titre || 'Offre sans intitulé'}</h3>
        <p className="f-meta">
          {o.entreprise_brute && (o.entreprise_siren && ouvrirEntreprise ? (
            <button type="button" className="lien" aria-haspopup="dialog" data-ouvre="fiche-entreprise" data-objet={o.entreprise_siren} onClick={() => ouvrirEntreprise(o.entreprise_siren!)}>{o.entreprise_brute}</button>
          ) : <span className="ent-fo">{o.entreprise_brute}</span>)}
          <span className={`statut-fo${suivi ? ` s-${suivi.couleur}` : ''}`}>{statut}{depuis && ` · ${depuis}`}</span>
        </p>
      </div>
      <div className="onglets-fo" role="tablist" aria-label="Sections de la fiche">
        {onglets.map(([c, nom]) => (
          <button key={c} type="button" role="tab" id={`${id}-${c}`} aria-selected={c === ouvert} aria-controls={`${id}-${c}-vue`} className="onglet-fo" onClick={() => setOnglet(c)}>{nom}</button>
        ))}
      </div>
      {onglets.map(([c]) => (
        <div key={c} className="vue-fo" role="tabpanel" id={`${id}-${c}-vue`} aria-labelledby={`${id}-${c}`} hidden={c !== ouvert}>{vues[c]}</div>
      ))}
    </div>
  );
}

// Profil de recherche et de CV : deux listes tant que rien n'est envoyé
function Profils({ cle, attribution, agir }: { cle: string; attribution: Attribution; agir: Agir }) {
  const cvs = attribution.choix.find((c) => c.recherche === attribution.profil_recherche)?.cvs ?? [];
  const choisi = attribution.cv_auto ? '' : attribution.profil_cv;
  const tous = choisi && !cvs.includes(choisi) ? [choisi, ...cvs] : cvs;
  const changer = (champ: 'profil_recherche' | 'profil_cv', valeur: string) => agir('profils', async () => {
    const r = await appeler<{ note?: string }>(`/offres/${encodeURIComponent(cle)}/attribution`, { methode: 'PUT', corps: { [champ]: valeur } });
    return r.note ? `Profils enregistrés : ${r.note}.` : 'Profils enregistrés : la prochaine candidature les prendra.';
  });
  return (
    <SectionFiche titre="Profils">
      <div className="grille-2">
        <ChampListe id={`recherche-${cle}`} libelle="Profil de recherche" value={attribution.profil_recherche} onChange={(e) => changer('profil_recherche', e.target.value)}>
            {attribution.choix.map((c) => <option key={c.recherche} value={c.recherche}>{c.recherche || '— aucun —'}</option>)}
          </ChampListe>
        <ChampListe id={`cv-${cle}`} libelle="Profil de CV" value={choisi} title="« Automatique » : la rotation du profil de recherche choisit, celui qui a le moins servi." onChange={(e) => changer('profil_cv', e.target.value)}>
            <option value="">{attribution.cv_auto && attribution.profil_cv ? `Automatique · ${nomProfil(attribution.profil_cv)}` : 'Automatique'}</option>
            {tous.map((c) => <option key={c} value={c}>{nomProfil(c)}</option>)}
          </ChampListe>
      </div>
    </SectionFiche>
  );
}

// Une pièce du dossier : vue en aperçu, remplaçable par un fichier du poste
function Piece({ envoi, nature, nom, occupe, agir }: { envoi: Envoi; nature: 'cv' | 'lettre'; nom: string; occupe: boolean; agir: Agir }) {
  const choix = useRef<HTMLInputElement>(null);
  const remplacer = (fichier: File) => agir(nature, async () => {
    const lu = await televerser(fichier);
    await appeler(`/candidatures/${envoi.id}/piece`, { methode: 'POST', corps: { nature, ...lu } });
    return `${nature === 'cv' ? 'CV remplacé' : 'Lettre remplacée'} par ${lu.nom}.`;
  });
  return (
    <li>
      {ICONES.offre}
      <span className="nom-fo">
        <span className="lib-champ">{nature === 'cv' ? 'CV' : 'Lettre'}</span>
        {nom ? (
          <a className="lien" href={`${RACINE}/productions/${envoi.id}/${nature}`} target="_blank" rel="noopener noreferrer" title={nom}>{nom}</a>
        ) : nature === 'lettre' && <span className="d">non jointe</span>}
      </span>
      <button type="button" className="lien-d" disabled={occupe} title="Envoyer un autre fichier de votre poste : il entre dans la base, l'ancien en part."
        onClick={() => choix.current?.click()}>{nom ? 'Changer' : 'Choisir'}</button>
      <input ref={choix} type="file" hidden accept={nature === 'cv' ? '.pdf' : '.pdf,.txt'} aria-label={nature === 'cv' ? 'CV à déposer' : 'Lettre à déposer'}
        onChange={(e) => {
          const fichier = e.target.files?.[0];
          e.target.value = '';
          if (fichier) void remplacer(fichier);
        }} />
    </li>
  );
}

// Mesures de la candidature, coûts et appels ; rien de mesuré, rien de rendu
function BlocMesures({ m }: { m: Mesures }) {
  const x = m.mesures;
  const fabrication = [x.cv_s && `CV ${Math.round(x.cv_s)} s`, x.lettre_s && `lettre ${Math.round(x.lettre_s)} s`].filter(Boolean).join(', ');
  if (!x.site && !m.couts.length && !m.appels.length) return null;
  return (
    <SectionFiche titre={<>Mesures{(m.couts.length > 0 || m.appels.length > 0) && <span className="compteur">{dollars(m.cout_total)}</span>}</>}>
      {x.site && (
        <dl className="def">
          <dt className="lib-champ">Candidature</dt><dd>{x.duree_s ? `${dureeOuTiret(x.duree_s)} sur ` : ''}{x.site}{x.reglage && <span className="d"> workflow : {x.reglage}</span>}</dd>
          <dt className="lib-champ">Modèle</dt><dd>{x.tours} tour(s), JADE {x.jade} appel(s)</dd>
          <dt className="lib-champ">Gestes</dt><dd>{x.gestes}, dont {x.rejoues} rejoué(s) sans l&apos;IA{x.conversation != null && <span className="d"> {x.conversation} % conversés</span>}</dd>
          <dt className="lib-champ">Infos utilisées</dt><dd>{x.remplis} champ(s) remplis, dont {x.remplis_ia} par l&apos;IA</dd>
          {fabrication && <><dt className="lib-champ">Fabrication</dt><dd>{fabrication}</dd></>}
        </dl>
      )}
      {m.couts.length > 0 && (
        <ul className="liste-f">{m.couts.map((p) => (
          <li key={p.poste}>{POSTES_FICHE[p.poste] ?? p.poste}<span className="d">{p.appels} appel(s) · {dollars(p.cout)}</span></li>
        ))}</ul>
      )}
      {m.appels.length > 0 && <p className="texte-f">Appels : {m.appels.map((a) => {
        const precisions = [a.duree_s ? dureeOuTiret(a.duree_s) : '', a.analyse ? 'analysé' : ''].filter(Boolean).join(', ');
        return `${jourEtHeure(a.debut)}${precisions ? ` (${precisions})` : ''}`;
      }).join(', ')}.</p>}
    </SectionFiche>
  );
}

// Diagramme d'une préparation : onglet par interlocuteur, questions cochées
type Noeud = { id: string; question: string; theme?: string; probabilite?: string; reponse?: string; detail?: string; etat?: string; relances?: Noeud[] };
type Arbre = { entretiens: { type: string; questions: Noeud[] }[]; imprevues?: Noeud[]; a_tenir?: string[]; a_poser?: string[] };
const ETAT_SUIVANT: Record<string, string> = { '': 'parcouru', parcouru: 'non', non: '' };
const MARQUES: Record<string, string> = { '': '○', parcouru: '✓', non: '✗' };
const PROBABILITES: Record<string, string> = { haute: 'très probable', moyenne: 'probable', basse: 'possible' };

function lireArbre(texte: string): Arbre | null {
  try {
    const lu = JSON.parse(texte);
    return Array.isArray(lu?.entretiens) ? lu : null;
  } catch {
    return null;
  }
}

function Preparation({ texte, candidature, setAvis }: { texte: string; candidature: number; setAvis: (a: Avis) => void }) {
  const [vue, setVue] = useState(0);
  const [etats, setEtats] = useState<Record<string, string>>({});
  const arbre = lireArbre(texte);
  if (!arbre) return <p className="texte-f annonce-f">{texte}</p>;
  const vues = [...arbre.entretiens.map((e) => ({ titre: e.type, questions: e.questions ?? [] })),
    ...(arbre.imprevues?.length ? [{ titre: 'Posées sans être prévues', questions: arbre.imprevues }] : [])];
  const etat = (n: Noeud) => etats[n.id] ?? n.etat ?? '';
  const compte = (qs: Noeud[]) => {
    const tous = qs.flatMap((q) => [q, ...(q.relances ?? [])]);
    return `${tous.filter((n) => etat(n) === 'parcouru').length}/${tous.length}`;
  };
  const cocher = async (n: Noeud) => {
    const suivant = ETAT_SUIVANT[etat(n)] ?? '';
    try {
      await appeler(`/candidatures/${candidature}/preparation/${encodeURIComponent(n.id)}`, { methode: 'PUT', corps: { etat: suivant } });
      setEtats((e) => ({ ...e, [n.id]: suivant }));
    } catch (e) {
      setAvis({ texte: message(e), erreur: true });
    }
  };
  const ligne = (n: Noeud, relance = false): React.ReactNode => (
    <li key={n.id} className={relance ? 'relance-q' : undefined}>
      <button type="button" className={`noeud-q etat-${etat(n) || 'afaire'}`} title="Cliquer pour cocher : ○ à faire, ✓ parcourue, ✗ non parcourue" onClick={() => void cocher(n)}>
        <span className="marque-q">{MARQUES[etat(n)]}</span>
        <span>{(n.theme || n.probabilite) && <small>{[n.theme, PROBABILITES[n.probabilite ?? '']].filter(Boolean).join(' · ')}</small>}{n.question}</span>
      </button>
      {(n.reponse || n.detail) && <details className="reponse-q"><summary>{n.reponse || 'Réponse préparée'}</summary><p>{n.detail}</p></details>}
      {!relance && (n.relances ?? []).length > 0 && <ul>{(n.relances ?? []).map((r) => ligne(r, true))}</ul>}
    </li>
  );
  return (
    <div className="preparation-f">
      <div className="onglets-q" role="tablist" aria-label="Interlocuteurs">
        {vues.map((v, i) => (
          <button key={v.titre} type="button" role="tab" aria-selected={i === vue} className={`filtre${i === vue ? ' actif' : ''}`} onClick={() => setVue(i)}>
            {v.titre} <span className="compteur">{compte(v.questions)}</span>
          </button>
        ))}
      </div>
      <ul className="questions-q">{(vues[vue]?.questions ?? []).map((q) => ligne(q))}</ul>
      {!!arbre.a_tenir?.length && <><p className="lib-champ">À tenir</p><ul className="liste-q">{arbre.a_tenir.map((x) => <li key={x}>{x}</li>)}</ul></>}
      {!!arbre.a_poser?.length && <><p className="lib-champ">Questions à poser</p><ul className="liste-q">{arbre.a_poser.map((x) => <li key={x}>{x}</li>)}</ul></>}
    </div>
  );
}

// « Ajouter « X » au profil » : rubrique existante ou neuve ; Entrée l'ajoute
function AjoutCompetence({ demande, fini }: { demande: DemandeAjout; fini: (texte?: string) => void }) {
  const [rubriques, setRubriques] = useState<string[] | null>(null);
  const [rubrique, setRubrique] = useState('');
  const [neuve, setNeuve] = useState('');
  const [avis, setAvis] = useState<Avis>(null);
  const [occupe, setOccupe] = useState(false);
  useEffect(() => {
    let vivant = true;
    appeler<{ contenu: string }>(`/profils-candidature/${encodeURIComponent(demande.profil)}`)
      .then((r) => {
        const lues = JSON.parse(r.contenu)?.competences;
        if (vivant) setRubriques(lues && !Array.isArray(lues) && typeof lues === 'object' ? Object.keys(lues) : []);
      })
      .catch((e) => {
        if (vivant) {
          setRubriques([]);
          setAvis({ texte: message(e), erreur: true });
        }
      });
    return () => {
      vivant = false;
    };
  }, [demande.profil]);
  const ajouter = async (e: React.FormEvent) => {
    e.preventDefault();
    const choisie = neuve.trim() || rubrique;
    if (!choisie) return setAvis({ texte: 'Dites dans quelle rubrique la ranger.', erreur: true });
    setOccupe(true);
    try {
      const r = await appeler<{ ajoutee: boolean; competence: string; rubrique: string }>(
        `/profils-candidature/${encodeURIComponent(demande.profil)}/competences`, { methode: 'POST', corps: { competence: demande.competence, rubrique: choisie } });
      await charger(demande.cle);
      prevenirPages(demande.cle);
      fini(r.ajoutee ? `« ${r.competence} » rangée dans ${r.rubrique}.` : `« ${r.competence} » était déjà dans le profil.`);
    } catch (err) {
      setAvis({ texte: message(err), erreur: true });
      setOccupe(false);
    }
  };
  return (
    <form className="ajout-competence" onSubmit={ajouter} aria-label={`Ajouter « ${demande.competence} » au profil`}>
      <h3 className="titre-ajout">Ajouter « {demande.competence} » au profil</h3>
      <p className="texte-f">Dans <span className="mono">{nomProfil(demande.profil)}</span>. Écrite noir sur blanc, elle sera reconnue sur les prochaines annonces qui la demandent, et imprimée sur le CV quand elles la demandent.</p>
      {avis && <AvisBref {...avis} classe="avis-fiche" />}
      <ChampListe id="ajout-rubrique" libelle="Rubrique" value={rubrique} onChange={(e) => setRubrique(e.target.value)} disabled={rubriques === null}>
          <option value="">{rubriques === null ? 'Lecture du profil…' : '— laquelle ?'}</option>
          {(rubriques ?? []).map((r) => <option key={r} value={r}>{r}</option>)}
        </ChampListe>
      <Champ pour="ajout-neuve" libelle="Ou une rubrique neuve">
        <input id="ajout-neuve" className="saisie" maxLength={80} placeholder="IA, DevOps, Données…" value={neuve} onChange={(e) => setNeuve(e.target.value)} />
        <span className="aide-champ">Remplie, elle l&apos;emporte sur la rubrique choisie.</span>
      </Champ>
      <div className="actions-ajout">
        <Action onClick={() => fini()}>Annuler</Action>
        <Action plein iconeApres={ICONES.plus_pages} type="submit" disabled={occupe}>Ajouter</Action>
      </div>
    </form>
  );
}

// Onglet « Ajouter « X » au profil », ouvert à côté de la fiche
export function ongletAjoutCompetence(demande: DemandeAjout | null, fini: (texte?: string) => void): Onglet {
  return {
    cle: 'ajout-competence',
    titre: 'Ajouter au profil',
    label: demande ? `Ajouter « ${demande.competence} » au profil` : 'Ajouter au profil',
    corps: demande ? <AjoutCompetence key={`${demande.cle}-${demande.competence}`} demande={demande} fini={fini} /> : <p className="texte-f">Aucune compétence choisie.</p>,
  };
}
