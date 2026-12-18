'use client';

import './fiche-offre.css';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useUIStore } from '@/lib/uiStore';
import { appeler, RACINE, televerser } from '../api';
import { usePanneau } from '../dock/Dock';
import { type Onglet } from '../dock/Panneau';
import { aOublier, repris, useGarder } from '../stockage';
import { Action } from '../elements/Action';
import { ChampListe, LibelleValeur, SectionFiche } from '../elements/Champ';
import { AvisBref, type Avis } from '../elements/Avis';
import { dateUtc, dollars, dureeOuTiret, jourEtHeure, jourMoisIso, libelleSource, lienSur, message, MOTIFS, nomFichier, nomProfil } from '../elements/format';
import { ICONES } from '../elements/icones';
import { NOM_LAPIS } from '../pages/liste';
import { Menu, useMenu } from '../elements/Menu';
import { Outdated } from '../elements/Outdated';
import { AjoutCompetence, comparable, initialesDe, type DemandeAjout } from './FicheEntreprise';
import { LienIllusion } from './LienIllusion';

// Ce que rend /offres/{cle}/dossier : offre, candidature, courrier et suites
type Offre = {
  cle: string; titre: string; entreprise_brute: string; entreprise_siren: string | null; site_entreprise: string | null;
  lieu: string; dept: string; contrat: string; source: string; url: string; apply_url: string; publiee_le: string;
  rattachement: string; vue_le: string; etape: string; langue: string; metiers: string[];
  fermee_le?: string | null;
};
type Envoi = {
  id: number; statut: string; date: string; profil_candidature: string; profil_recherche: string; cv: string; lettre_txt: string;
  lettre_pdf: string; competences_manquantes: string[]; competences_ajoutees: string[]; competences_implicites: string[];
  competences_retenues: string[]; gestes: number; aboutis: number; fin: string; motif: string; preparation: string;
  cv_non_demande?: boolean;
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
export type { DemandeAjout };

// Les étapes d'une offre, sous leur nom et leur teinte
export const ETAPES: Record<string, { nom: string; classe: string }> = {
  A_POSTULER: { nom: 'En file', classe: 'file' }, A_LA_MAIN: { nom: 'À faire à la main', classe: 'main' }, SOCLE: { nom: 'Socle', classe: 'file' },
  ENVOYEE: { nom: 'Envoyée', classe: 'env' }, INADAPTEE: { nom: 'Inadaptée', classe: 'inad' }, ECHEC: { nom: 'Échec', classe: 'ech' },
  ECARTEE: { nom: 'Écartée', classe: 'eca' },
};
const RAISONS: Record<string, string> = {
  rattachee: 'Rattachée', creee: "Créée depuis l'offre", inconnue: 'Employeur introuvable dans Sirene',
  a_identifier: 'Employeur pas encore recherché', intermediaire: 'Pas un employeur', hors_cible: 'Hors cible',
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
// Les onglets de la fiche, dans l'ordre où elle se lit ; Admin à l'admin seul
const ONGLETS_FICHE = [['annonce', 'Annonce'], ['candidature', 'Candidature'], ['suivi', 'Suivi'], ['details', 'Détails'], ['admin', 'Admin']] as const;
type OngletFiche = (typeof ONGLETS_FICHE)[number][0];
// Les lignes à montrer : une valeur vide ou un tiret les retire
const remplies = (lignes: Record<string, React.ReactNode>) => Object.entries(lignes).filter(([, valeur]) => valeur && valeur !== '—');
// Les quatre pas d'une candidature, chacun dans sa teinte
const PAS = [['Trouvée', 'file'], ['Envoyée', 'env'], ['Réponse', 'arep'], ['Entretien', 'entretien']] as const;

// Où en est l'offre : son nom, sa teinte et le pas atteint du parcours
function etatDe(d: Dossier) {
  const o = d.offre, s = d.suivi, etape = ETAPES[o.etape] ?? { nom: o.etape, classe: 'file' };
  const tags = new Set(d.mails.flatMap((m) => m.tags));
  if (d.candidature?.statut === 'POSTULEE' && s) {
    if (s.cle === 'refus') return { nom: s.libelle, teinte: 'refus', rang: 2 };
    if (POSITIVES.some((t) => tags.has(t))) return tags.has('rendez_vous') ? { nom: s.libelle, teinte: 'entretien', rang: 3 } : { nom: s.libelle, teinte: 'arep', rang: 2 };
    return { nom: s.libelle, teinte: s.cle.startsWith('relancee') ? 'relancee' : 'env', rang: 1 };
  }
  const tente = ['A_LA_MAIN', 'ECHEC', 'INADAPTEE', 'ENVOYEE'].includes(o.etape);
  return { nom: s && tente && o.etape !== 'ECHEC' && o.etape !== 'INADAPTEE' ? s.libelle : etape.nom, teinte: etape.classe, rang: tente ? 1 : 0 };
}

// Une offre a changé dans une fiche : les pages qui la listent se relisent
export const OFFRE_CHANGEE = 'illusion:offre-changee';
const prevenirPages = (cle: string) => window.dispatchEvent(new CustomEvent(OFFRE_CHANGEE, { detail: cle }));

// Les dossiers lus, partagés par le titre et le corps de la fiche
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
// Une compétence ajoutée : le dossier se relit, les pages qui le listent aussi
const rafraichir = async (cle: string) => {
  await charger(cle);
  prevenirPages(cle);
};

// Le titre de l'onglet : « Product Designer H/F · Sewan » une fois le dossier lu
function TitreFiche({ cle }: { cle: string | null }) {
  const o = useDossier(cle)?.dossier?.offre;
  return <>{[o?.titre, o?.entreprise_brute].filter(Boolean).join(' · ') || 'Offre'}</>;
}

// Contrat de la fiche d'offre : onglet `fiche-offre` à mettre au Panneau
export function ongletFicheOffre(
  cle: string | null,
  options: { ouvrirEntreprise?: (siren: string) => void; ajouterAuProfil?: (demande: DemandeAjout) => void } = {},
): Onglet {
  const lu = cle ? dossiers.get(cle)?.dossier : undefined;
  return {
    cle: 'fiche-offre',
    titre: <TitreFiche cle={cle} />,
    label: 'Fiche offre',
    corps: cle ? <CorpsFiche cle={cle} ouvrirEntreprise={options.ouvrirEntreprise} ajouterAuProfil={options.ajouterAuProfil} /> : <p className="texte-f">Aucune offre choisie.</p>,
    pastille: lu && { initiales: initialesDe(lu.offre.entreprise_brute || lu.offre.titre || '?'), classe: `o-${etatDe(lu).teinte}` },
  };
}

// Lien fléché vers une page d'Illusion : profil de CV ou recherche
function Vers({ vers, titre, children }: { vers: string; titre: string; children?: React.ReactNode }) {
  return <LienIllusion vers={vers} className="lien d vers-fo" title={titre} aria-label={children ? undefined : titre}>{children}{ICONES.sortie}</LienIllusion>;
}

type Agir = (nom: string, geste: () => Promise<string>) => Promise<void>;
// Une ligne du suivi : sa date, son texte, sa teinte et son mail s'il en a un
type Evenement = { quand: string; date: string; texte: string; teinte: string; mail?: Courrier };

function CorpsFiche({ cle, ouvrirEntreprise, ajouterAuProfil }: {
  cle: string; ouvrirEntreprise?: (siren: string) => void; ajouterAuProfil?: (demande: DemandeAjout) => void;
}) {
  const lu = useDossier(cle);
  const { ouvrir } = usePanneau();
  const [avis, setAvis] = useState<Avis>(null);
  const [occupe, setOccupe] = useState('');
  const [ajout, setAjout] = useState<DemandeAjout | null>(null);
  // L'onglet choisi vaut pour toutes les fiches, le temps de la session
  const [onglet, setOnglet] = useState(() => repris<OngletFiche>('fiche-offre:onglet', 'annonce'));
  useGarder('fiche-offre', { onglet });
  const id = useId();
  // Admin reste à l'admin : un onglet retiré ou d'avant revient à l'annonce
  const admin = useUIStore((s) => !!s.compteIllusion?.admin);
  const onglets = ONGLETS_FICHE.filter(([c]) => admin || c !== 'admin');
  const ouvert = onglets.some(([c]) => c === onglet) ? onglet : 'annonce';
  // Chaque offre ouverte relit son dossier : une autre page a pu le changer
  useEffect(() => {
    void charger(cle);
  }, [cle]);

  if (!lu?.dossier) return <p className="texte-f" role={lu?.erreur ? 'alert' : undefined} aria-busy={!lu?.erreur || undefined}>{lu?.erreur ?? 'Lecture du dossier…'}</p>;
  const d = lu.dossier, o = d.offre, envoi = d.candidature;
  if (ajout?.cle === cle) return <AjoutCompetence demande={ajout} apres={() => rafraichir(cle)} fini={(texte) => { setAjout(null); setAvis(texte ? { texte } : null); }} />;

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
  const etat = etatDe(d);
  const demander = (competence: string) => {
    const demande = { cle, competence, profil: nomFichier(envoi?.profil_candidature) };
    if (ajouterAuProfil) ajouterAuProfil(demande);
    else setAjout(demande);
  };
  const chercherContacts = () => agir('lapis', async () => {
    const r = await poster('/lapis/contacts', { offre_cle: cle });
    return r.lancee ? `${NOM_LAPIS} cherche des contacts chez cet employeur : ils apparaîtront ici.` : `Une passe de ${NOM_LAPIS} tourne déjà.`;
  });
  const preparer = (candidature: number) => agir('preparer', async () => {
    await poster(`/candidatures/${candidature}/preparation`);
    return "Préparation de l'entretien rédigée.";
  });
  // Précédente ou suivante : la ligne voisine dans la liste à l'écran
  const voisine = (pas: number) => {
    const lignes = [...document.querySelectorAll<HTMLElement>('[data-ouvre="fiche-offre"][data-objet]')].filter((l) => !l.closest('[data-fen^=panneau]'));
    const i = lignes.findIndex((l) => l.dataset.objet === cle);
    const l = i < 0 ? undefined : lignes[i + pas];
    if (!l?.dataset.objet) return;
    l.scrollIntoView({ block: 'nearest' });
    ouvrir('fiche-offre', l.dataset.objet);
  };
  const envoyee = envoi?.statut === 'POSTULEE';
  const enFile = o.etape === 'A_POSTULER' || o.etape === 'SOCLE';
  const depuis = d.suivi && !enFile ? (d.suivi.jours === 0 ? "aujourd'hui" : d.suivi.jours === 1 ? 'depuis 1 jour' : `depuis ${d.suivi.jours} jours`) : '';
  const lien = lienSur(o.apply_url || o.url);
  const vueSur = d.mesures?.origine.vue_sur ?? [];
  const retenues = envoi?.competences_retenues ?? [], manquantes = envoi?.competences_manquantes ?? [], implicites = envoi?.competences_implicites ?? [];
  const modifiable = !!d.attribution?.modifiable;

  // Un seul geste selon l'étape : postuler, puis préparer l'entretien ; la relance vit dans Mails
  const geste = envoyee ? (etat.teinte === 'arep' || etat.teinte === 'entretien') && (
    <Action className="fo-geste fort" icone={ICONES.crayon} disabled={occupe === 'preparer'} onClick={() => preparer(envoi.id)}>
      {occupe === 'preparer' ? 'Rédaction en cours…' : envoi.preparation ? 'Refaire la préparation' : "Préparer l'entretien"}
    </Action>
  ) : lien ? (
    <a className="action fo-geste fort" href={lien} target="_blank" rel="noopener noreferrer"><span className="ico">{ICONES.envoyer}</span>Postuler</a>
  ) : <Action className="fo-geste fort" icone={ICONES.envoyer} disabled>Postuler</Action>;
  // À côté : écarter de la file, ou le geste propre à l'étape
  const second = enFile ? (
    <Action className="fo-geste ecarter" icone={ICONES.ecarter} disabled={!!occupe} title="Sort l'offre de la file sans y postuler. Elle n'y reviendra pas."
      onClick={() => agir('ecarter', async () => (await poster(`/candidatures/${encodeURIComponent(cle)}/ignorer`), 'Offre écartée de la file.'))}>Écarter</Action>
  ) : envoi?.statut === 'A_LA_MAIN' ? (
    <Action className="fo-geste" icone={ICONES.valider} disabled={!!occupe} title="Une fois la vérification humaine faite et la candidature envoyée par vous, l'offre passe en « Envoyée »."
      onClick={() => agir('finie', async () => (await poster(`/candidatures/${encodeURIComponent(cle)}/finie`), 'Candidature comptée envoyée.'))}>Marquer envoyée</Action>
  ) : envoi && ['ECHEC', 'INADAPTEE', 'IGNOREE'].includes(envoi.statut) ? (
    <Action className="fo-geste" icone={ICONES.reprendre} disabled={!!occupe} title="Efface cette ligne : l'offre repart dans la file et sera rejouée."
      onClick={() => agir('rendre', async () => (await poster(`/candidatures/${encodeURIComponent(cle)}/rendre`), 'Offre rendue à la file : elle sera rejouée au prochain lot.'))}>Rendre à la file</Action>
  ) : null;

  const profil = remplies({
    ...(!modifiable && envoi ? {
      'Profil de CV': nomProfil(envoi.profil_candidature) && <Vers vers={`profil?fiche=${encodeURIComponent(nomProfil(envoi.profil_candidature))}`} titre="Ouvrir le profil de CV">{nomProfil(envoi.profil_candidature)}</Vers>,
      Recherche: envoi.profil_recherche && <Vers vers={`recherche?profil=${encodeURIComponent(envoi.profil_recherche)}`} titre="Ouvrir la recherche">{envoi.profil_recherche}</Vers>,
    } : {}),
    [envoyee ? 'Envoyée le' : 'Tentée le']: envoi && jourEtHeure(envoi.date),
    Envoi: envoyee && d.suivi && (d.suivi.origine === 'manuelle' ? 'À la main' : 'Par Illusion'),
    Relances: d.suivi?.relances,
    Motif: envoi && !envoyee && envoi.motif && (MOTIFS[envoi.motif] ?? envoi.motif),
  });
  const details = remplies({
    "Adresse de l'offre": lienSur(o.url) && <a className="lien d" href={lienSur(o.url)} target="_blank" rel="noopener noreferrer">{hote(o.url)}</a>,
    'Page de dépôt': lienSur(o.apply_url) && <a className="lien d" href={lienSur(o.apply_url)} target="_blank" rel="noopener noreferrer">{court(o.apply_url)}</a>,
    Source: o.source && <span className="d">{libelleSource(o.source)}</span>,
    'Vue aussi sur': vueSur.length > 0 && <span className="d">{vueSur.map(libelleSource).join(', ')}</span>,
    'Détectée le': d.mesures?.origine.detectee_le && <span className="d">{jourEtHeure(d.mesures.origine.detectee_le)}</span>,
    Langue: o.langue && o.langue !== '-' && <span className="d">{o.langue.toUpperCase()}</span>,
    [o.metiers.length > 1 ? 'Métiers' : 'Métier']: o.metiers.length > 0 && <span className="d">{o.metiers.join(', ')}</span>,
    'Fiche entreprise': o.rattachement && <span className="d">{RAISONS[o.rattachement] ?? o.rattachement}</span>,
  });
  const technique = remplies({
    'Clé de dédoublonnage': <span className="d mono">{o.cle}</span>,
    SIREN: o.entreprise_siren && <span className="d">{o.entreprise_siren.replace(/(\d{3})(?=\d)/g, '$1 ')}</span>,
    "Site de l'entreprise": lienSur(o.site_entreprise) && <a className="lien d" href={lienSur(o.site_entreprise)} target="_blank" rel="noopener noreferrer">{hote(o.site_entreprise!)}</a>,
    'Vue par la veille': o.vue_le && <span className="d">{jourEtHeure(o.vue_le)}</span>,
    Gestes: envoi?.gestes && <span className="d">{envoi.aboutis} aboutis sur {envoi.gestes}</span>,
    Fin: envoi?.fin && <span className="d">{envoi.fin}</span>,
  });
  // Le suivi, du plus récent : publication, veille, envoi, courrier
  const evenements = [
    o.publiee_le && { quand: o.publiee_le, date: jourMoisIso(o.publiee_le), texte: `Publiée sur ${libelleSource(o.source)}`, teinte: 'neutre' },
    o.vue_le && { quand: o.vue_le, date: jourEtHeure(o.vue_le), texte: 'Trouvée par la veille', teinte: 'file' },
    envoi && { quand: envoi.date, date: jourEtHeure(envoi.date), teinte: ETAPES[o.etape]?.classe ?? 'file',
      texte: envoyee ? `Candidature envoyée${d.suivi?.origine === 'manuelle' ? ' à la main' : ''}` : `${ETAPES[o.etape]?.nom ?? envoi.statut}${envoi.fin ? ` : ${envoi.fin}` : ''}` },
    ...d.mails.map((m) => ({ quand: m.recu_le, date: jourMoisIso(dateUtc(m.recu_le).toISOString()), texte: m.sens === 'sortant' ? 'Mail envoyé' : 'Mail reçu', mail: m,
      teinte: m.tags.includes('refus') ? 'refus' : m.tags.includes('rendez_vous') ? 'entretien' : POSITIVES.some((t) => m.tags.includes(t)) ? 'arep' : 'neutre' })),
  ].filter((e): e is Evenement => !!e).sort((a, b) => dateUtc(b.quand).getTime() - dateUtc(a.quand).getTime());

  const vues: Record<OngletFiche, React.ReactNode> = {
    annonce: (
      <>
        {d.annonce ? <p className="texte-f annonce-f">{d.annonce}</p> : <p className="texte-f">Texte non relevé</p>}
        {d.annonce && d.annonce_a_relire && <p className="note-fo">Texte peut-être coupé</p>}
        {(lienSur(o.url) || (o.entreprise_siren && ouvrirEntreprise)) && (
          <div className="liens-fo">
            {lienSur(o.url) && <a className="action" href={lienSur(o.url)} target="_blank" rel="noopener noreferrer"><span className="ico">{ICONES.sortie}</span>Page de l&apos;offre</a>}
            {o.entreprise_siren && ouvrirEntreprise && (
              <Action icone={ICONES.immeuble} aria-haspopup="dialog" data-ouvre="fiche-entreprise" data-objet={o.entreprise_siren} onClick={() => ouvrirEntreprise(o.entreprise_siren!)}>Fiche entreprise</Action>
            )}
          </div>
        )}
      </>
    ),
    candidature: (
      <>
        {(envoi || enFile) && (
          <SectionFiche titre="Pièces jointes">
            <ul className="pieces-fo">
              {envoi ? (
                <>
                  <Piece envoi={envoi} nature="cv" nom={envoi.cv} envoyee={envoyee} occupe={occupe === 'cv'} agir={agir} />
                  <Piece envoi={envoi} nature="lettre" nom={envoi.lettre_pdf || envoi.lettre_txt} envoyee={envoyee} occupe={occupe === 'lettre'} agir={agir} />
                </>
              ) : (['CV', 'Lettre'] as const).map((n) => (
                <li key={n} className="attente"><span className="ico-fo">{n === 'CV' ? ICONES.offre : ICONES.enveloppe}</span><span className="nom-fo"><span className="p-nom">{n}</span><span className="p-det">À créer</span></span></li>
              ))}
            </ul>
          </SectionFiche>
        )}
        {(modifiable || profil.length > 0 || retenues.length + manquantes.length + implicites.length > 0) && (
          <SectionFiche titre="Profil">
            {modifiable && <Profils cle={cle} attribution={d.attribution!} agir={agir} />}
            {profil.length > 0 && <ul className="liste-f rangs-fo">{profil.map(([libelle, valeur]) => <LibelleValeur key={libelle} as="li" libelle={libelle}>{typeof valeur === 'object' ? valeur : <span className="d">{valeur}</span>}</LibelleValeur>)}</ul>}
            {retenues.length + manquantes.length + implicites.length > 0 && (
              <span className="puces comp-fo" aria-label="Compétences">
                {retenues.map((c) => <span key={c} className="puce cv" title="Sur le CV envoyé">{c}</span>)}
                {manquantes.map((c) => envoi?.competences_ajoutees.includes(c) ? (
                  <span key={c} className="puce ajoutee" title="Manquante sur cette candidature-là, ajoutée au profil depuis : les suivantes la trouveront.">{c} ✓</span>
                ) : (
                  <span key={c} className="puce manque" title="Absente du CV">{c}<button type="button" aria-haspopup="dialog" title={`Ajouter « ${c} » à ${nomProfil(envoi?.profil_candidature) || 'un profil'}`}
                    aria-label={`Ajouter « ${c} » à ${nomProfil(envoi?.profil_candidature) || 'un profil'}`} onClick={() => demander(c)}>+</button></span>
                ))}
                {implicites.map((c) => <span key={c} className="puce implicite" title="Sous-entendue par l'annonce">{c}</span>)}
              </span>
            )}
          </SectionFiche>
        )}
        {d.saisies.length > 0 && (
          <SectionFiche titre={<>Champs remplis<span className="compteur">{d.saisies.length}</span></>}>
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
        {!envoi && !enFile && !modifiable && !d.saisies.length && <p className="texte-f">Aucune candidature</p>}
      </>
    ),
    suivi: (
      <>
        <ol className="histo-fe">
          {evenements.map(({ quand, date, texte, teinte, mail }, n) => (
            <li key={n} className={`o-${teinte}`}>
              <time dateTime={quand}>{date}</time>
              <span>{texte}</span>
              {mail && (
                <span className="mail-fo">
                  {ICONES.enveloppe}
                  <span title={mail.sujet}>{mail.expediteur.replace(/^.*<(.+)>.*$/, '$1') || '(sans expéditeur)'}</span>
                  <MenuMail mail={mail} cle={cle} occupe={!!occupe} ranger={(offre, texte) => agir(offre ? 'rattacher' : 'detacher', async () => {
                    const r = await poster('/mails/fil/offre', { message_id: mail.message_id, offre_cle: offre });
                    return texte(Number(r.mails));
                  })} />
                </span>
              )}
            </li>
          ))}
        </ol>
        {envoyee && (
          <SectionFiche titre="Préparation de l'entretien">
            {envoi.preparation ? <Preparation texte={envoi.preparation} candidature={envoi.id} setAvis={setAvis} /> : <p className="texte-f">Aucune préparation</p>}
            {etat.teinte !== 'arep' && etat.teinte !== 'entretien' && (
              <Action icone={ICONES.crayon} disabled={occupe === 'preparer'} onClick={() => preparer(envoi.id)}>
                {occupe === 'preparer' ? 'Rédaction en cours…' : envoi.preparation ? 'Refaire la préparation' : 'Préparer'}
              </Action>
            )}
          </SectionFiche>
        )}
      </>
    ),
    details: (
      <>
        {details.length > 0 && <ul className="liste-f rangs-fo">{details.map(([libelle, valeur]) => <LibelleValeur key={libelle} as="li" libelle={libelle}>{valeur}</LibelleValeur>)}</ul>}
        <div className="section-f contacts-fo">
          <div className="tete-fo">
            <h3>Contacts{d.contacts.length > 0 && <span className="compteur">{d.contacts.length}</span>}</h3>
            <Action className="chercher-fo" icone={ICONES.contacts} disabled={occupe === 'lapis'} onClick={chercherContacts}>Chercher des contacts</Action>
          </div>
          {d.contacts.length ? (
            <ul className="contacts-l">
              {d.contacts.map((c) => (
                <li key={c.profil_url}>
                  <span className="hexa o-neutre" aria-hidden="true">{initialesDe(c.nom || '?')}</span>
                  <span className="c-txt"><span className="c-nom">{c.nom}</span><span className="c-titre">{c.titre}</span></span>
                  {lienSur(c.profil_url) && <a className="f-btn" href={lienSur(c.profil_url)} target="_blank" rel="noopener noreferrer" title="Profil" aria-label={`Profil de ${c.nom}`}>{ICONES.sortie}</a>}
                </li>
              ))}
            </ul>
          ) : <p className="texte-f">{o.entreprise_brute ? `Aucun contact chez ${o.entreprise_brute}` : 'Aucun contact'}</p>}
        </div>
      </>
    ),
    admin: (
      <>
        <ul className="liste-f rangs-fo">{technique.map(([libelle, valeur]) => <LibelleValeur key={libelle} as="li" libelle={libelle}>{valeur}</LibelleValeur>)}</ul>
        {d.mesures && <BlocMesures m={d.mesures} />}
      </>
    ),
  };

  return (
    <div className="fiche-offre">
      <div className={`fe-tete fo-tete o-${etat.teinte}`}>
        <div className="fe-titre">
          <h3 title={o.titre}>{o.titre || 'Offre sans intitulé'}</h3>
          <div className="fe-meta">
            {o.entreprise_brute && (o.entreprise_siren && ouvrirEntreprise ? (
              <button type="button" className="lien ent-fo" aria-haspopup="dialog" data-ouvre="fiche-entreprise" data-objet={o.entreprise_siren} onClick={() => ouvrirEntreprise(o.entreprise_siren!)}>{o.entreprise_brute}</button>
            ) : <span className="ent-fo">{o.entreprise_brute}</span>)}
            <span className="eo" title={depuis ? `${etat.nom}, ${depuis}` : undefined}>{etat.nom}</span>
          </div>
        </div>
        <div className="fe-nav">
          <button type="button" className="f-btn fe-haut" title="Précédente" aria-label="Offre précédente" onClick={() => voisine(-1)}>{ICONES.suite}</button>
          <button type="button" className="f-btn" title="Suivante" aria-label="Offre suivante" onClick={() => voisine(1)}>{ICONES.suite}</button>
        </div>
      </div>
      {avis && <AvisBref {...avis} classe="avis-fiche" />}
      <div className="cote-fo">
        <dl className="faits-fo">
          <div><dt className="lib-champ">Lieu</dt><dd>{[o.lieu, o.dept && `(${o.dept})`].filter(Boolean).join(' ') || '—'}</dd></div>
          <div><dt className="lib-champ">Contrat</dt><dd>{o.contrat || '—'}</dd></div>
          <div><dt className="lib-champ">Source</dt><dd>{libelleSource(o.source)}</dd></div>
          <div>
            <dt className="lib-champ">Publiée</dt>
            <dd>{jourMoisIso(o.publiee_le)}<Outdated fermee={o.fermee_le} /></dd>
          </div>
        </dl>
        <ol className="pas-fo" aria-label="Parcours">
          {PAS.map(([libelle, teinte], k) => (
            <li key={libelle} aria-current={k === etat.rang ? 'step' : undefined}
              className={`o-${k === etat.rang ? etat.teinte : teinte}${k < etat.rang ? ' fait' : k === etat.rang ? ' ici' : ''}${etat.teinte === 'refus' && k === 3 ? ' clos' : ''}`}>{libelle}</li>
          ))}
        </ol>
        {(geste || second) && <div className="gestes-fo">{geste}{second}</div>}
      </div>
      <div className="onglets-fe" role="tablist" aria-label="Sections de la fiche">
        {onglets.map(([c, nom]) => (
          <button key={c} type="button" role="tab" id={`${id}-${c}`} aria-selected={c === ouvert} aria-controls={`${id}-${c}-vue`} className="onglet-fe" onClick={() => setOnglet(c)}>
            {nom}{c === 'suivi' && <b>{evenements.length}</b>}
          </button>
        ))}
      </div>
      {onglets.map(([c]) => (
        <div key={c} className="vue-fe" role="tabpanel" id={`${id}-${c}-vue`} aria-labelledby={`${id}-${c}`} hidden={c !== ouvert}>{vues[c]}</div>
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
    <div className="grille-2">
      <ChampListe id={`recherche-${cle}`} value={attribution.profil_recherche} onChange={(e) => changer('profil_recherche', e.target.value)}
        libelle={<>Recherche{attribution.profil_recherche && <Vers vers={`recherche?profil=${encodeURIComponent(attribution.profil_recherche)}`} titre="Ouvrir la recherche" />}</>}>
        {attribution.choix.map((c) => <option key={c.recherche} value={c.recherche}>{c.recherche || '— aucun —'}</option>)}
      </ChampListe>
      <ChampListe id={`cv-${cle}`} value={choisi} title="« Automatique » : la rotation du profil de recherche choisit, celui qui a le moins servi." onChange={(e) => changer('profil_cv', e.target.value)}
        libelle={<>Profil de CV{attribution.profil_cv && <Vers vers={`profil?fiche=${encodeURIComponent(nomProfil(attribution.profil_cv))}`} titre="Ouvrir le profil de CV" />}</>}>
        <option value="">{attribution.cv_auto && attribution.profil_cv ? `Automatique · ${nomProfil(attribution.profil_cv)}` : 'Automatique'}</option>
        {tous.map((c) => <option key={c} value={c}>{nomProfil(c)}</option>)}
      </ChampListe>
    </div>
  );
}

// Une pièce du dossier : vue en aperçu, remplaçable par un fichier du poste
function Piece({ envoi, nature, nom, envoyee, occupe, agir }: { envoi: Envoi; nature: 'cv' | 'lettre'; nom: string; envoyee: boolean; occupe: boolean; agir: Agir }) {
  const choix = useRef<HTMLInputElement>(null);
  const remplacer = (fichier: File) => agir(nature, async () => {
    const lu = await televerser(fichier);
    await appeler(`/candidatures/${envoi.id}/piece`, { methode: 'POST', corps: { nature, ...lu } });
    return `${nature === 'cv' ? 'CV remplacé' : 'Lettre remplacée'} par ${lu.nom}.`;
  });
  const sorte = nature === 'cv' ? 'CV' : 'Lettre';
  return (
    <li className={nom ? undefined : 'attente'}>
      <span className="ico-fo">{nature === 'cv' ? ICONES.offre : ICONES.enveloppe}</span>
      <span className="nom-fo">
        <span className="p-nom" title={nom || undefined}>{nom || (nature === 'cv' ? 'CV non joint' : 'Lettre non jointe')}</span>
        <span className="p-det">{sorte}{nature === 'cv' && envoi.cv_non_demande ? " · Aucun CV n'a été demandé (Easy Apply)"
          : nom && envoyee && ` · ${nature === 'cv' ? 'envoyé' : 'envoyée'} le ${jourEtHeure(envoi.date)}`}</span>
      </span>
      {nom && <a className="f-btn" href={`${RACINE}/productions/${envoi.id}/${nature}`} target="_blank" rel="noopener noreferrer" title="Voir" aria-label={`Voir ${nom}`}>{ICONES.oeil}</a>}
      <button type="button" className="f-btn" disabled={occupe} title="Envoyer un autre fichier de votre poste : il entre dans la base, l'ancien en part."
        aria-label={`${nom ? 'Changer' : 'Choisir'} ${nature === 'cv' ? 'le CV' : 'la lettre'}`} onClick={() => choix.current?.click()}>{ICONES.reprendre}</button>
      <input ref={choix} type="file" hidden accept={nature === 'cv' ? '.pdf' : '.pdf,.txt'} aria-label={nature === 'cv' ? 'CV à déposer' : 'Lettre à déposer'}
        onChange={(e) => {
          const fichier = e.target.files?.[0];
          e.target.value = '';
          if (fichier) void remplacer(fichier);
        }} />
    </li>
  );
}

// Mesures en tuiles, puis coûts et appels ; sans mesure, rien
function BlocMesures({ m }: { m: Mesures }) {
  const x = m.mesures;
  const fabrication = [x.cv_s && `CV ${Math.round(x.cv_s)} s`, x.lettre_s && `lettre ${Math.round(x.lettre_s)} s`].filter(Boolean).join(', ');
  if (!x.site && !m.couts.length && !m.appels.length) return null;
  const tuiles = x.site ? [
    [dureeOuTiret(x.duree_s), 'Durée'], [String(x.tours ?? 0), 'Tours du modèle'], [String(x.jade ?? 0), 'Appels JADE'],
    [String(x.gestes ?? 0), `Gestes, ${x.rejoues ?? 0} rejoués`], [String(x.remplis ?? 0), `Champs, ${x.remplis_ia ?? 0} par l'IA`], [dollars(m.cout_total), 'Coût'],
  ] : [];
  return (
    <SectionFiche titre="Mesures">
      {tuiles.length > 0 && <div className="mesures-fo">{tuiles.map(([v, l]) => <div key={l}><b>{v}</b><span title={l}>{l}</span></div>)}</div>}
      {x.site && (
        <ul className="liste-f rangs-fo">
          <LibelleValeur as="li" libelle="Site" d>{x.site}{x.reglage && ` · workflow ${x.reglage}`}</LibelleValeur>
          {x.conversation != null && <LibelleValeur as="li" libelle="Conversés" d>{x.conversation} %</LibelleValeur>}
          {fabrication && <LibelleValeur as="li" libelle="Fabrication" d>{fabrication}</LibelleValeur>}
        </ul>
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

// Une offre candidatée où un fil peut se ranger, telle que /mails/offres la rend
type Rattachable = { cle: string; titre: string; entreprise: string };

// Les trois points d'un mail du suivi : son fil se détache, ou va sur une autre offre
function MenuMail({ mail, cle, occupe, ranger }: {
  mail: Courrier; cle: string; occupe: boolean; ranger: (offre: string, texte: (n: number) => string) => Promise<void>;
}) {
  const { ouvert, setOuvert, fermer, hote } = useMenu(true);
  const [choix, setChoix] = useState(false);
  const [offres, setOffres] = useState<Rattachable[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!choix || offres) return;
    appeler<Rattachable[]>('/mails/offres').then(setOffres).catch(() => setOffres([]));
  }, [choix, offres]);
  const aller = (offre: string, texte: (n: number) => string) => {
    fermer();
    void ranger(offre, texte);
  };
  const vise = comparable(q);
  const trouvees = (offres ?? []).filter((o) => o.cle !== cle && comparable(`${o.entreprise} ${o.titre}`).includes(vise));
  return (
    <div ref={hote} className={`menu-hote mail-menu${ouvert ? ' ouvert' : ''}`}>
      <button type="button" className="f-btn" title="Plus" aria-label={`Plus : mail de ${mail.expediteur}`} aria-haspopup="menu" aria-expanded={ouvert} disabled={occupe}
        onClick={() => {
          setChoix(false);
          setOuvert((o) => !o);
        }}>{ICONES.points}</button>
      {ouvert && (
        <Menu role="menu" aria-label="Fil du mail">
          {choix ? (
            <>
              <label className="mm-recherche">
                {ICONES.loupe}
                <input type="search" autoFocus maxLength={120} placeholder="Entreprise, poste…" aria-label="Chercher une offre" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              <div className="menu-liste" role="listbox" aria-label="Offres">
                {offres === null ? <p className="mm-vide">Lecture des offres…</p> : trouvees.length ? trouvees.slice(0, 60).map((o) => (
                  <button key={o.cle} type="button" role="option" aria-selected={false} className="menu-option mm-offre"
                    onClick={() => aller(o.cle, (n) => `${n} mail(s) du fil rattaché(s) à « ${o.titre || o.entreprise || 'cette offre'} ».`)}>
                    <span>{o.entreprise || '—'}</span><small>{o.titre || '(sans intitulé)'}</small>
                  </button>
                )) : <p className="mm-vide">Aucune offre</p>}
              </div>
            </>
          ) : (
            <div className="menu-liste">
              <button type="button" role="menuitem" className="menu-option" onClick={() => aller('', (n) => `${n} mail(s) du fil détaché(s) de l'offre.`)}>{ICONES.ecarter}<span>Détacher</span></button>
              <button type="button" role="menuitem" className="menu-option" aria-haspopup="listbox" onClick={() => setChoix(true)}>{ICONES.rattacher}<span>Rattacher…</span></button>
            </div>
          )}
        </Menu>
      )}
    </div>
  );
}

// Onglet « Ajouter « X » », ouvert à côté de la fiche
export function ongletAjoutCompetence(demande: DemandeAjout | null, fini: (texte?: string) => void): Onglet {
  return {
    cle: 'ajout-competence',
    titre: demande ? `Ajouter « ${demande.competence} »` : 'Ajouter une compétence',
    label: demande ? `Ajouter « ${demande.competence} »` : 'Ajouter une compétence',
    corps: demande ? <AjoutCompetence key={`${demande.cle}-${demande.competence}`} demande={demande} apres={() => rafraichir(demande.cle)} fini={fini} />
      : <p className="texte-f">Aucune compétence choisie.</p>,
  };
}
