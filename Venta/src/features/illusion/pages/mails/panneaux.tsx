'use client';

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { INDISPONIBLE } from '@/lib/messages';
import { appeler, ErreurIllusion, RACINE, telecharger, televerser } from '../../api';
import { useSondage } from '../../activite/sondage';
import { usePanneau } from '../../dock/Dock';
import { AuPied, Confirmer, MarqueAdmin, type Onglet } from '../../dock/Panneau';
import { initialesDe } from '../../partage/FicheEntreprise';
import { LienIllusion } from '../../partage/LienIllusion';
import { aOublier, creerAbonnes, repris, useGarder } from '../../stockage';
import { useGeste, useParametresOuverts, duree } from '../commun';
import { Action } from '../../elements/Action';
import type { Dire } from '../../elements/Avis';
import { Champ, Interrupteur, ChampSaisie, ChampZone, ChampListe, LibelleValeur, OptionsModele, SectionFiche, LIMITES } from '../../elements/Champ';
import { ActionOnglet } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { jourMois, message, parVirgules, quand } from '../../elements/format';

type PieceJointe = { nom: string; type: string; taille: number; telechargeable: boolean };
// Un mail tel que /mails et /mails/fil le rendent
export type MailLu = {
  message_id: string; sens: string; recu_le: string; expediteur: string; destinataire: string; sujet: string; corps: string;
  fil: string; lu: boolean; pieces_jointes: PieceJointe[]; tags: string[]; a_html: boolean; entreprise_siren: string | null;
  offre_cle: string | null; rattachement: string; reponse: string; reponse_erreur: string; a_repondre?: boolean; repondable?: boolean;
  // Dans le fil : la réponse part dans le fil de la boîte, ou en nouveau « Re: »
  reponse_par?: 'fil' | 'nouveau' | '';
  // Dans la liste seule : le nom de l'entreprise et les sous-tags de la page
  entreprise?: string; sous_tags?: string[];
};

// Libellés des tags, aux noms et aux teintes des tuiles de Statistiques
export const NATURES: Record<string, string> = {
  candidature_recue: 'Candidature reçue', refus: 'Refus', proposition: 'Proposition', rendez_vous: 'Entretien proposé',
  prise_information: "Demande d'information", inscription: 'Inscription', relance: 'Relance', accuse_reception: 'Accusé',
  absence_bureau: 'Absence du bureau', rebond: 'Rebond (adresse morte)', inutile: 'Inutile', hors_sujet: 'Hors sujet',
  question_recruteur: 'Question du recruteur', indetermine: 'Indéterminé',
};
export const COULEURS_NATURE: Record<string, string> = {
  refus: 'var(--c-refus)', rebond: 'var(--c-echec)', proposition: 'var(--c-entretien)', rendez_vous: 'var(--c-entretien)',
  candidature_recue: 'var(--c-envoi)', inscription: 'var(--c-offres)', prise_information: 'var(--c-reponse)',
  question_recruteur: 'var(--c-reponse)', relance: 'var(--c-relance)',
};
// Sous-tags : comment la candidature est partie, et où en est l'échange
export const SOUS_TAGS: Record<string, [string, string, string]> = {
  illusion: ['Par Illusion', 'Candidature envoyée par Illusion', 'var(--c-envoi)'],
  main: ['À la main', 'Candidature envoyée à la main', 'var(--c-envoi)'],
  reponse_relance: ['Réponse à une relance', 'Première réponse après une relance', 'var(--c-relance)'],
  a_repondre: ['À répondre', "L'employeur attend une réponse", 'var(--c-reponse)'],
};
export const RATTACHEMENTS: Record<string, string> = {
  ats: 'identifiant ATS lu dans le mail — le plus sûr', domaine: "domaine de l'expéditeur reconnu",
  nom: "nom de l'entreprise dans l'expéditeur ou l'objet", envoi: "écrit d'ici : il porte le rattachement du fil",
  manuel: 'rangé à la main : ni la relève ni « Rattacher » n\'y reviennent', inconnu: 'aucun rapprochement : ni ATS, ni domaine, ni nom connus',
};
// Le rattachement en un mot, son explication en infobulle
const RATTACHE: Record<string, string> = { ats: 'ATS', domaine: 'Domaine', nom: 'Nom', envoi: 'Envoi', manuel: 'Manuel', inconnu: '—' };
// La teinte d'un hexagone ou d'un trait : celle de la nature, neutre sinon
export const teinte = (tag?: string) => ({ '--t': (tag && COULEURS_NATURE[tag]) || 'var(--neutre)' }) as React.CSSProperties;
// Les natures qu'on pose à la main, en plus de celles que la brique trouve
const NATURES_POSABLES = ['candidature_recue', 'refus', 'proposition', 'rendez_vous', 'prise_information', 'inscription', 'relance', 'inutile'];
// L'ordre de ETIQUETTES_PAR_MOTS (app/services/mails.py)
export const MOTS_ETIQUETTES = ['candidature_recue', 'refus', 'proposition', 'rendez_vous', 'prise_information', 'inscription',
  'relance', 'absence_bureau', 'rebond', 'inutile', 'hors_sujet', 'question_recruteur'];
// Le relais refuse plus de 21 Mo : 15 Mo de fichiers en base64.
const PLAFOND_PIECES = 15 * 1024 * 1024;
const SANS_BOITE = "Aucune boîte d'envoi : renseignez-la dans Réglages › Mails";
export const HORS_LIGNE = 'Ovrane hors ligne : ouvrez le logiciel Ovrane';

export const adresseSeule = (brut: string) => ((/<([^>]+)>/.exec(brut ?? '')?.[1] ?? brut ?? '').trim());
export const nomAffiche = (brut: string) => (brut ?? '').trim().split('<')[0].trim().replace(/^"|"$/g, '') || adresseSeule(brut);
const poids = (octets: number) => (!octets ? '' : octets < 1024 ? `${octets} o` : octets < 1048576 ? `${Math.round(octets / 1024)} Ko` : `${(octets / 1048576).toFixed(1)} Mo`);
export const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;


// Un tag : la pastille carrée de sa couleur, puis son nom
export function Nature({ tag }: { tag: string }) {
  return <span className="nat" style={{ '--n': COULEURS_NATURE[tag] ?? 'rgb(var(--encre) / .5)' } as React.CSSProperties}>{NATURES[tag] ?? tag}</span>;
}

// Un sous-tag : plus discret, sa teinte en liseré
export function SousTag({ cle }: { cle: string }) {
  const [nom, , teinte] = SOUS_TAGS[cle] ?? [cle, cle, 'rgb(var(--encre) / .5)'];
  return <span className="sous-tag" style={{ '--n': teinte } as React.CSSProperties}>{nom}</span>;
}

type PieceEnvoi = { nom: string; contenu: string; taille: number };
type Depart = { destinataire: string; sujet: string; corps: string; repond_a: string };

// Un envoi par la boîte de la personne, tel que /mails/envois le rend
export type Envoi = {
  id: string; etat: string; etape: string; tache: string; strategie: string; destinataire: string;
  motif: string; erreur: string; repond_a: string; maj_le: string;
};
const FINAUX = ['envoye', 'echec', 'annule', 'pret_sans_envoi', 'connectee'];
// Ceux où l'envoi agit : relu toutes les 1,5 s, sinon toutes les 3 s
const VIFS = ['en_cours', 'pret', 'envoi'];
// Avant le clic d'envoi, la personne peut encore l'annuler
const ANNULABLES = ['en_file', 'en_cours', 'connexion', 'verification', 'compte', 'pret'];
export const envoiFini = (e: Envoi | null) => !e || FINAUX.includes(e.etat);
const ETATS_ENVOI: Record<string, string> = {
  en_file: 'En file', en_cours: 'En cours…', connexion: 'Connexion attendue', verification: 'Vérification attendue',
  compte: 'Autre boîte ouverte', pret: 'Prêt', envoi: 'Envoi…', envoye: 'Envoyé', incertain: 'Envoi incertain',
  echec: 'Échec', annule: 'Annulé', pret_sans_envoi: 'Prêt, non envoyé', connectee: 'Connectée',
};
const MOTIFS_ENVOI: Record<string, string> = {
  ovrane: 'Ovrane hors ligne', ovrane_a_mettre_a_jour: 'Ovrane à mettre à jour', connexion: 'connexion non faite',
  destinataire: 'destinataire refusé', piece_refusee: 'pièce refusée', clic: "clic d'envoi sans effet",
  navigateur: 'navigateur indisponible', verification: 'vérification non faite', compte: 'autre boîte ouverte',
  boite: 'messagerie injoignable', pieces_en_trop: 'pièces en trop sur la rédaction', autre: 'autre erreur',
};
// L'état en clair : l'étape en cours, ou le motif d'un échec
export const etatEnvoi = (e: Envoi) => (e.etat === 'echec' && e.motif ? `Échec : ${MOTIFS_ENVOI[e.motif] ?? e.motif}`
  : (e.etat === 'en_cours' && e.etape) || ETATS_ENVOI[e.etat] || e.etat);

// L'envoi suivi jusqu'à son état final, que reçoit `auFinal` une seule fois
export function useSuiviEnvoi(auFinal: (e: Envoi) => void) {
  const [suivi, setSuivi] = useState<Envoi | null>(null);
  const vu = useRef<Envoi | null>(null);
  const final = useRef(auFinal);
  useEffect(() => {
    final.current = auFinal;
  });
  // `libre` : seulement si aucun envoi n'est encore en cours
  const prendre = useCallback((neuf: Envoi | null, libre = false) => {
    const avant = vu.current;
    if (libre && !envoiFini(avant)) return;
    // Une lecture dépassée par un geste plus récent ne compte plus
    if (neuf && avant?.id === neuf.id && avant.maj_le > neuf.maj_le) return;
    vu.current = neuf;
    setSuivi(neuf);
    if (neuf && FINAUX.includes(neuf.etat) && !(avant?.id === neuf.id && avant.etat === neuf.etat)) final.current(neuf);
  }, []);
  // Un envoi fini s'oublie quand son formulaire repart à zéro
  const oublier = useCallback(() => {
    if (envoiFini(vu.current)) prendre(null);
  }, [prendre]);
  useSondage(async () => {
    const id = vu.current?.id;
    if (!id || envoiFini(vu.current)) return;
    try {
      const neuf = await appeler<Envoi>(`/mails/envois/${encodeURIComponent(id)}`, { signal: null });
      if (vu.current?.id === id) prendre(neuf);
    } catch (e) {
      // Effacé du serveur : plus rien à suivre
      if (e instanceof ErreurIllusion && e.statut === 404 && vu.current?.id === id) prendre(null);
    }
  }, VIFS.includes(suivi?.etat ?? '') ? 1500 : 3000, !envoiFini(suivi), suivi?.id);
  return { suivi, prendre, oublier };
}

// La boîte d'envoi, telle que /mails/boite la rend
export type Boite = { adresse: string; fournisseur: string; ovrane: { connecte: boolean }; vue_le: string | null };
// Partagée par les formulaires et les réglages, relue au plus toutes les 4 s
let boiteLue: Boite | null = null;
let boiteLueLe = 0;
const lecteursBoite = creerAbonnes();
aOublier(() => {
  boiteLue = null;
  boiteLueLe = 0;
});
export async function lireBoite(force = false) {
  if (!force && Date.now() - boiteLueLe < 4000) return;
  boiteLueLe = Date.now();
  try {
    boiteLue = await appeler<Boite>('/mails/boite', { signal: null });
    lecteursBoite.prevenir();
  } catch {
    // Illisible : l'état d'avant reste, la lecture suivante réessaie
    boiteLueLe = 0;
  }
}
export function useBoite(actif = true) {
  useSondage(lireBoite, 5000, actif);
  return useSyncExternalStore(lecteursBoite.abonner, () => boiteLue, () => null);
}

// Un doublon répond 409 avec l'envoi hors de `detail`, qu'appeler ne garde pas
async function demanderEnvoi(chemin: string, corps?: Record<string, unknown>): Promise<{ envoi?: Envoi; doublon?: string }> {
  let r: Response;
  try {
    r = await fetch(`${RACINE}${chemin}`, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      ...(corps && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }),
    });
  } catch {
    throw new ErreurIllusion(INDISPONIBLE, 0);
  }
  const lu = await r.json().catch(() => null);
  if (r.ok) return { envoi: lu?.envoi };
  if (r.status === 409 && lu?.envoi) return { envoi: lu.envoi, doublon: typeof lu.detail === 'string' ? lu.detail : '' };
  const d = lu?.detail ?? lu?.error;
  throw new ErreurIllusion(typeof d === 'string' && d ? d
    : Array.isArray(d) ? d.map((x) => [(x?.loc ?? []).filter((l: unknown) => l !== 'body').join('.'), x?.msg].filter(Boolean).join(' : ')).join(' ; ')
      : `Erreur ${r.status}`, r.status);
}

// Formulaire d'envoi de Répondre et Nouveau message, suivi jusqu'à sa fin.
function useEnvoi({ id, cle, depart, actif, dire, apres }: {
  id: string; cle: string; depart: Depart; actif: boolean; dire: Dire; apres: () => void;
}) {
  const [destinataire, setDestinataire] = useState(depart.destinataire);
  const [sujet, setSujet] = useState(depart.sujet);
  const [corps, setCorps] = useState(depart.corps);
  const [liste, setListe] = useState<PieceEnvoi[]>([]);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const { occupe: agit, geste: gesteSuivi } = useGeste((t) => dire(t, true));
  const pieces = useRef<PieceEnvoi[]>([]);
  const attente = useRef(0);
  const lecture = useRef<Promise<void>>(Promise.resolve());
  const fichiers = useRef<HTMLInputElement>(null);
  // Tirée au premier envoi du formulaire : la même clé rend le même envoi
  const cleEnvoi = useRef('');
  // Le doublon déjà parti, et s'il vient d'une reprise ou d'un envoi
  const [doublon, setDoublon] = useState<{ detail: string; reprise: boolean } | null>(null);
  // L'envoi incertain dont la question a été remise à plus tard
  const [plusTard, setPlusTard] = useState('');
  const boite = useBoite(actif);
  const { suivi, prendre, oublier } = useSuiviEnvoi((e) => {
    // Fini : un nouvel envoi tirera une nouvelle clé
    cleEnvoi.current = '';
    if (e.etat !== 'envoye') return;
    dire(`Envoyé à ${e.destinataire}${e.strategie === 'nouveau_re' ? ', en nouveau message : le fil est introuvable dans la boîte' : ''}.`);
    apres();
  });
  const { destinataire: d0, sujet: s0, corps: c0, repond_a: r0 } = depart;
  // Un autre fil, un brouillon réécrit ou un envoi remet le formulaire à zéro.
  useEffect(() => {
    setDestinataire(d0);
    setSujet(s0);
    setCorps(c0);
    pieces.current = [];
    setListe([]);
    cleEnvoi.current = '';
    oublier();
  }, [cle, d0, s0, c0, oublier]);
  // Un envoi en cours pour ce mail reprend son suivi, page rechargée comprise
  useEffect(() => {
    if (!r0) return;
    let vivant = true;
    appeler<{ envois: Envoi[] }>('/mails/envois?actifs=1', { signal: null })
      .then((r) => {
        const e = r.envois?.find((x) => x.repond_a === r0 && x.tache !== 'connexion');
        if (vivant && e) prendre(e, true);
      })
      .catch(() => undefined);
    return () => {
      vivant = false;
    };
  }, [r0, prendre]);
  const poser = (p: PieceEnvoi[]) => {
    pieces.current = p;
    setListe(p);
  };
  // Au-delà de 15 Mo de fichiers le relais refuserait : on le dit tout de suite.
  const joindre = (choisis: File[]) => {
    let total = pieces.current.reduce((s, p) => s + p.taille, 0) + attente.current;
    const retenus: File[] = [], refuses: string[] = [];
    for (const f of choisis) {
      if (total + f.size > PLAFOND_PIECES) refuses.push(f.name);
      else {
        total += f.size;
        retenus.push(f);
      }
    }
    if (refuses.length) dire(`${refuses.join(', ')} : pas joint${refuses.length > 1 ? 's' : ''}, les pièces dépasseraient 15 Mo au total, au-delà de ce que le relais accepte.`, true);
    attente.current += retenus.reduce((s, f) => s + f.size, 0);
    lecture.current = lecture.current.then(async () => {
      for (const f of retenus) {
        try {
          poser([...pieces.current, { ...(await televerser(f)), taille: f.size }]);
        } catch (e) {
          dire(message(e), true);
        } finally {
          attente.current -= f.size;
        }
      }
    });
  };
  const enCours = !envoiFini(suivi);
  // Sans boîte d'envoi ni Ovrane, rien ne peut partir : la raison en infobulle
  const raison = !boite ? '' : !boite.adresse ? SANS_BOITE : !boite.ovrane.connecte ? HORS_LIGNE : '';
  // Doublon déjà parti : la personne tranche ; sinon l'envoi existant se suit
  const trancher = (r: { envoi?: Envoi; doublon?: string }, reprise: boolean) => {
    if (r.doublon !== undefined && r.envoi?.etat === 'envoye') setDoublon({ detail: r.doublon || 'Un mail identique est parti il y a moins de 24 h.', reprise });
    else if (r.envoi) {
      if (r.doublon) dire(r.doublon);
      prendre(r.envoi);
    }
  };
  // L'envoi attend la lecture des fichiers pour ne pas partir sans ses pièces.
  const envoyer = (forcer: boolean) => {
    if (occupe || enCours) return;
    return geste(async () => {
      await lecture.current;
      if (!corps.trim()) {
        dire('Le message est vide.', true);
        return;
      }
      cleEnvoi.current ||= crypto.randomUUID();
      trancher(await demanderEnvoi('/mails/envoyer', {
        destinataire: destinataire.trim(), sujet: sujet.trim(), corps, repond_a: depart.repond_a,
        pieces: pieces.current.map(({ nom, contenu }) => ({ nom, contenu })), cle: cleEnvoi.current, forcer,
      }), false);
    }, () => lireBoite(true));
  };
  // Annuler, ou dire si l'envoi incertain est parti
  const agir = (quoi: string, corpsGeste?: unknown) => {
    if (!suivi) return;
    return gesteSuivi(async () => {
      prendre((await appeler<{ envoi: Envoi }>(`/mails/envois/${encodeURIComponent(suivi.id)}/${quoi}`, { methode: 'POST', corps: corpsGeste })).envoi);
    });
  };
  // Un échec repris peut buter sur un mail identique déjà parti, comme l'envoi
  const reprendre = (forcer: boolean) => {
    if (!suivi) return;
    return gesteSuivi(async () => {
      trancher(await demanderEnvoi(`/mails/envois/${encodeURIComponent(suivi.id)}/reprendre`, forcer ? { forcer } : undefined), true);
    });
  };
  const champs = (
    <form id={id} onSubmit={(e) => {
      e.preventDefault();
      void envoyer(false);
    }}>
      <div className="grille-2 dest-objet">
        <ChampSaisie id={`${id}-dest`} libelle="Destinataire" type="email" required placeholder="rh@exemple.fr" value={destinataire} onChange={(e) => setDestinataire(e.target.value)} />
        <ChampSaisie id={`${id}-objet`} libelle="Objet" value={sujet} onChange={(e) => setSujet(e.target.value)} />
      </div>
      <ChampZone id={`${id}-message`} libelle="Message" rows={9} maxLength={LIMITES.note} value={corps} onChange={(e) => setCorps(e.target.value)} />
      {liste.length > 0 && (
        <p className="pieces">
          {liste.map((p, rang) => (
            <span key={`${rang}-${p.nom}`} className="piece" title={p.nom}>{ICONES.trombone}{p.nom}<small>{poids(p.taille)}</small>
              <button type="button" className="retirer" aria-label={`Retirer ${p.nom}`} onClick={() => poser(pieces.current.filter((_, i) => i !== rang))}>×</button></span>
          ))}
        </p>
      )}
      <input ref={fichiers} type="file" multiple hidden onChange={(e) => {
        joindre([...(e.target.files ?? [])]);
        e.target.value = '';
      }} />
    </form>
  );
  const boutonJoindre = <Action className="gauche" icone={ICONES.trombone} onClick={() => fichiers.current?.click()}>Joindre un fichier</Action>;
  // Au pied : où en est l'envoi, ce qu'on peut y faire, puis Envoyer
  const montre = suivi && suivi.etat !== 'envoye' ? suivi : null;
  const boutonEnvoyer = (
    <>
      {montre && (
        <span className={`lancement${montre.etat === 'echec' ? ' echec' : enCours ? ' en-cours' : ''}`} role="status" title={montre.erreur || undefined}>{etatEnvoi(montre)}</span>
      )}
      {montre && ANNULABLES.includes(montre.etat) && <Action disabled={agit} onClick={() => void agir('annuler')}>Annuler</Action>}
      {montre?.etat === 'echec' && <Action icone={ICONES.reprendre} disabled={agit} onClick={() => void reprendre(false)}>Reprendre</Action>}
      {montre?.etat === 'incertain' && plusTard === montre.id && <Action disabled={agit} onClick={() => setPlusTard('')}>Est-il parti ?</Action>}
      <Action plein iconeApres={ICONES.fleche_pages} type="submit" form={id} disabled={occupe || enCours || !!raison} title={raison || undefined}>{occupe ? 'Envoi…' : 'Envoyer'}</Action>
    </>
  );
  // Doublon de moins de 24 h, ou envoi incertain : la personne tranche
  const questions = (
    <>
      {doublon && (
        <Confirmer question="Renvoyer ce mail ?" detail={doublon.detail} action="Renvoyer" onAnnuler={() => setDoublon(null)}
          onConfirmer={() => {
            setDoublon(null);
            void (doublon.reprise ? reprendre(true) : envoyer(true));
          }} />
      )}
      {montre?.etat === 'incertain' && plusTard !== montre.id && (
        <Confirmer question="Le mail est-il parti ?" detail="Ovrane n'en a pas vu la preuve : regardez le dossier Envoyés de votre boîte." annuler="Plus tard"
          action="Il est parti" occupe={agit} onAnnuler={() => setPlusTard(montre.id)} onConfirmer={() => agir('confirmer', { parti: true })}>
          <Action disabled={agit} onClick={() => void agir('confirmer', { parti: false })}>Il n&apos;est pas parti</Action>
        </Confirmer>
      )}
    </>
  );
  return { champs, boite, joindre: boutonJoindre, envoyer: boutonEnvoyer, questions, pied: <>{boutonJoindre}{boutonEnvoyer}{questions}</> };
}

// Corps lu en texte et posé en srcdoc d'un cadre inerte, jamais injecté.
function CorpsHtml({ id, sujet }: { id: string; sujet: string }) {
  const [html, setHtml] = useState('');
  useEffect(() => {
    let vivant = true;
    appeler<string>(`/mails/html?mail=${encodeURIComponent(id)}`)
      .then((t) => vivant && setHtml(String(t)))
      .catch((e) => vivant && setHtml(`<p style="font:13px system-ui">${message(e).replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</p>`));
    return () => {
      vivant = false;
    };
  }, [id]);
  return <iframe className="corps-html" title={sujet || 'Mail'} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={html} />;
}

// Initiales d'un nom, dans l'hexagone d'un message
const initiales = (nom: string) => nom.split(/\s+/).filter(Boolean).slice(0, 2).map((mot) => mot.charAt(0).toUpperCase()).join('');
// Le début d'un mail sur une ligne, sous un message replié
const apercu = (texte: string) => texte.replace(/\s+/g, ' ').trim().slice(0, 160);
// Moi pour un mail parti d'ici, sinon le nom de l'expéditeur
const auteurDe = (m: MailLu) => (m.sens === 'sortant' ? 'Moi' : nomAffiche(m.expediteur) || '—');
// Début d'une citation : message d'origine, ou « Le … a écrit : »
const CITATION = /^((-{2,}|_{2,})?\s*(original message|message d'origine|message original)\s*(-{2,}|_{2,})?|(le|on)\s.{0,200}(a écrit|wrote)\s*:)$/i;
// Le mail sans la copie de celui auquel il répond ; un transfert garde tout
const sansCitation = (m: MailLu) => {
  if (/^\s*(tr|fwd?)\s*:/i.test(m.sujet)) return m.corps;
  const lignes = m.corps.split('\n');
  const debut = lignes.findIndex((brute, i) => {
    const ligne = brute.trim(), suite = lignes.slice(i + 1, i + 9).map((x) => x.trim());
    // En-tête d'Outlook : « De : » puis « Envoyé : » quelques lignes plus bas
    return CITATION.test(ligne) || CITATION.test(`${ligne} ${suite[0] ?? ''}`)
      || (/^(de|from)\s*:\s*\S/i.test(ligne) && suite.some((x) => /^(envoyé|sent|date)\s*:/i.test(x)));
  });
  const garde = debut < 0 ? lignes : lignes.slice(0, debut);
  while (garde.length && /^[\s_=*-]*$/.test(garde[garde.length - 1])) garde.pop();
  // Une citation dès la première ligne : rien d'autre à montrer, tout reste
  return garde.length ? garde.join('\n') : m.corps;
};

// Un message du fil : replié, sa tête ; déplié, son corps en texte ou d'origine
function Message({ m, ouvert, vise, objetFil, basculer }: { m: MailLu; ouvert: boolean; vise: boolean; objetFil: string; basculer: () => void }) {
  const sortant = m.sens === 'sortant';
  const [original, setOriginal] = useState(m.a_html && !m.corps.trim());
  const nom = auteurDe(m);
  // Une pièce non gardée, d'un mail parti à la main, se lit sans se télécharger.
  const pieces = m.pieces_jointes.length > 0 && (
    <p className="pieces">
      {m.pieces_jointes.map((p, rang) => {
        const dedans = <>{ICONES.trombone}{p.nom}{p.taille > 0 && <small>{poids(p.taille)}</small>}</>;
        return p.telechargeable === false
          ? <span key={rang} className="piece" title="Jointe depuis le client de messagerie : le fichier n'est pas conservé ici.">{dedans}</span>
          : <button key={rang} type="button" className="piece" title={`Télécharger ${p.nom}`}
              onClick={() => void telecharger(`/mails/piece?mail=${encodeURIComponent(m.message_id)}&index=${rang}`)}>{dedans}</button>;
      })}
    </p>
  );
  return (
    <li className={`msg-m${ouvert ? ' ouvert' : ''}${sortant ? ' sortant' : ''}`} data-vise={vise || undefined}>
      <button type="button" className="msg-tete" aria-expanded={ouvert} onClick={basculer}>
        <span className="hexa msg-av" aria-hidden="true">{initiales(nom)}</span>
        <span className="msg-de">{nom}</span>
        <span className={`msg-sens${sortant ? '' : ' recu'}`} title={sortant ? 'Envoyé' : 'Reçu'}>{ICONES.sortie}</span>
        <time className="msg-date">{quand(m.recu_le)}</time>
        <span className="msg-sous">{ouvert ? (sortant ? `à ${adresseSeule(m.destinataire) || '—'}` : adresseSeule(m.expediteur))
          : apercu(sansCitation(m)) || m.sujet || '(sans objet)'}</span>
      </button>
      {ouvert && (
        <div className="msg-ouvert">
          {(m.sujet !== objetFil || m.a_html) && (
            <div className="msg-objet">
              <p>{m.sujet !== objetFil && (m.sujet || '(sans objet)')}</p>
              {m.a_html && (
                <div className="bascule-fil" role="group" aria-label="Affichage du mail">
                  <button type="button" aria-pressed={!original} onClick={() => setOriginal(false)}>Texte</button>
                  <button type="button" aria-pressed={original} onClick={() => setOriginal(true)}>Original</button>
                </div>
              )}
            </div>
          )}
          {original ? <CorpsHtml id={m.message_id} sujet={m.sujet} /> : <p className="msg-texte">{sansCitation(m)}</p>}
          {pieces}
        </div>
      )}
    </li>
  );
}

type Rattachable = { cle: string; titre: string; entreprise: string; statut: string; date: string };
// `relance` : le mail où la relance de l'offre du fil se rédigerait, vide sinon
type FilLu = { fil?: MailLu[]; relance?: string; offres?: Rattachable[]; erreur?: string };

// Fils lus par identifiant, partagés par les fenêtres qui en montrent un.
const fils = new Map<string, FilLu>();
aOublier(() => fils.clear());
const abonnes = new Set<() => void>();
const abonner = (f: () => void) => {
  abonnes.add(f);
  return () => {
    abonnes.delete(f);
  };
};
const poserFil = (id: string, lu: FilLu) => {
  fils.set(id, { ...fils.get(id), ...lu });
  abonnes.forEach((f) => f());
};
const useFilLu = (id: string) => useSyncExternalStore(abonner, () => fils.get(id), () => undefined);

// Le nom d'une entreprise par son SIREN, tel que la boîte l'a lu
type NomEntreprise = (siren: string | null) => string;
type ProprietesFil = {
  dire: Dire; relire: () => void; voirFiche: (siren: string) => void; voirOffre: (cle: string) => void; fermer: () => void; nomEntreprise: NomEntreprise;
};

// Fil : échange, offre où il est rangé, réponse au dernier mail reçu.
export function ongletFil(id: string, proprietes: ProprietesFil): Onglet {
  return {
    cle: 'fil', titre: <TitreFil id={id} nomEntreprise={proprietes.nomEntreprise} />, label: `Fil · ${fils.get(id)?.fil?.[0]?.sujet || '(sans objet)'}`,
    corps: <CorpsFil id={id} {...proprietes} />, pied: true, pastille: <PastilleFil id={id} nomEntreprise={proprietes.nomEntreprise} />,
  };
}

// Ce qu'un fil lu dit de lui : offre, entreprise, correspondant, nature
function resumeFil(lu: FilLu | undefined, nomEntreprise: NomEntreprise) {
  const fil = lu?.fil ?? [];
  const racine = fil[0];
  if (!racine) return null;
  const dernierRecu = [...fil].reverse().find((m) => m.sens === 'entrant');
  const offre = lu?.offres?.find((o) => o.cle === racine.offre_cle);
  return {
    offre, entreprise: offre?.entreprise || nomEntreprise(racine.entreprise_siren),
    correspondant: nomAffiche(dernierRecu ? dernierRecu.expediteur : racine.destinataire),
    tag: [...fil].reverse().find((m) => m.tags.length)?.tags[0],
  };
}

// Le titre : « Fil · ALTEN » une fois le fil lu
function TitreFil({ id, nomEntreprise }: { id: string; nomEntreprise: NomEntreprise }) {
  const lu = useFilLu(id);
  const r = resumeFil(lu, nomEntreprise);
  return <>{`Fil · ${r?.entreprise || r?.correspondant || lu?.fil?.[0]?.sujet || '…'}`}</>;
}

// L'hexagone du fil dans les onglets ouverts : ses initiales, sa nature
function PastilleFil({ id, nomEntreprise }: { id: string; nomEntreprise: NomEntreprise }) {
  const r = resumeFil(useFilLu(id), nomEntreprise);
  return <span className="co-hexa" style={teinte(r?.tag)} aria-hidden="true">{initialesDe(r?.entreprise || r?.correspondant || '?')}</span>;
}

function CorpsFil({ id, dire, relire, voirFiche, voirOffre, nomEntreprise }: ProprietesFil & { id: string }) {
  const lu = useFilLu(id);
  const [tour, setTour] = useState(0);
  // Messages dépliés : celui ouvert depuis la boîte, puis ceux qu'on ouvre
  const [deplies, setDeplies] = useState(() => new Set([id]));
  const [repondre, setRepondre] = useState(false);
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const { ouvrir } = usePanneau();
  const uid = useId();
  const relireListe = useRef(relire);
  useEffect(() => {
    relireListe.current = relire;
  });
  useEffect(() => {
    let vivant = true;
    if (fils.get(id)?.erreur) poserFil(id, { erreur: '' });
    // Sans la liste des offres, le fil se lit mais ne se range pas d'ici.
    Promise.all([appeler<{ fil: MailLu[]; relance: string }>(`/mails/fil/${encodeURIComponent(id)}`), appeler<Rattachable[]>('/mails/offres').catch(() => [])])
      .then(([f, offres]) => {
        if (!vivant) return;
        poserFil(id, { fil: f.fil, relance: f.relance, offres, erreur: '' });
        // Ouvrir le fil le marque lu : la liste le dit aussitôt
        relireListe.current();
      })
      .catch((e) => vivant && poserFil(id, { erreur: message(e) }));
    return () => {
      vivant = false;
    };
  }, [id, tour]);
  const fil = lu?.fil ?? [];
  const erreur = lu?.erreur ?? '';
  const corps = useRef<HTMLDivElement>(null);
  // Le mail ouvert depuis la boîte se montre, sans faire défiler la page
  useEffect(() => {
    const c = corps.current, el = c?.querySelector('[data-vise]');
    if (!c || !el) return;
    const r = el.getBoundingClientRect(), b = c.getBoundingClientRect();
    if (r.top < b.top || r.top > b.bottom - 120) c.scrollTop += r.top - b.top - 8;
  }, [fil.length]);
  const racine = fil[0], dernier = fil[fil.length - 1];
  // On répond au dernier mail reçu ; un brouillon sur un plus ancien d'abord.
  const dernierRecu = [...fil].reverse().find((m) => m.sens === 'entrant');
  const aRelire = [...fil].reverse().find((m) => m.sens === 'entrant' && m.reponse) ?? dernierRecu;
  // Boîte d'envoi renseignée et expéditeur qui lit ses réponses, dit le serveur
  const repondable = !!aRelire?.repondable;
  const offres = lu?.offres ?? [];
  const envoi = useEnvoi({
    id: `${uid}-envoi`, cle: `${id}|${aRelire?.message_id ?? ''}`, actif: true, dire,
    depart: {
      destinataire: aRelire ? adresseSeule(aRelire.expediteur) : '', corps: aRelire?.reponse ?? '', repond_a: aRelire?.message_id ?? '',
      sujet: aRelire ? (aRelire.sujet?.startsWith('Re: ') ? aRelire.sujet : `Re: ${aRelire.sujet ?? ''}`) : '',
    },
    // Parti, parfois bien après le clic : le fil se relit, sans fermer la fenêtre
    apres: () => {
      setRepondre(false);
      setTour((t) => t + 1);
      relire();
    },
  });
  const rediger = () => {
    if (!dernierRecu) return;
    return geste(async () => {
      const r = await appeler<{ redige: boolean; erreur: string }>(`/mails/brouillon/${encodeURIComponent(dernierRecu.message_id)}`, { methode: 'POST' });
      dire(!r.redige ? "Rien à rédiger : ni demande d'informations, ni refus d'une adresse qui lit ses réponses."
        : r.erreur ? `Brouillon non rédigé : ${r.erreur}` : "Brouillon rédigé : relisez-le, rien n'est parti.", !r.redige || !!r.erreur);
      setTour((t) => t + 1);
    });
  };
  // La relance se rédige en brouillon sur le mail visé, ouvert s'il est d'un autre fil
  const relancer = () => geste(async () => {
    const r = await appeler<{ message_id: string; erreur: string }>(`/mails/relance/${encodeURIComponent(id)}`, { methode: 'POST' });
    dire(r.erreur ? `Relance non rédigée : ${r.erreur}` : "Relance rédigée : relisez-la, rien n'est parti.", !!r.erreur);
    if (fil.some((m) => m.message_id === r.message_id)) setTour((t) => t + 1);
    else ouvrir('fil', r.message_id);
  });
  const ranger = async (cle: string) => {
    try {
      const r = await appeler<{ mails: number }>('/mails/fil/offre', { methode: 'POST', corps: { message_id: id, offre_cle: cle } });
      dire(cle ? `${r.mails} mail(s) du fil rattaché(s) à l'offre choisie.` : `${r.mails} mail(s) du fil détaché(s) : il n'est plus sur aucune offre.`);
      setTour((t) => t + 1);
    } catch (e) {
      dire(message(e), true);
    }
  };
  const connue = offres.some((o) => o.cle === racine?.offre_cle);
  if (erreur) {
    return (
      <>
        <p className="texte-f erreur-f" role="alert">{erreur}</p>
        <Action icone={ICONES.reprendre} onClick={() => setTour((t) => t + 1)}>Relire le fil</Action>
      </>
    );
  }
  if (!racine) return <p className="texte-f" aria-busy>Lecture du fil…</p>;
  const r = resumeFil(lu, nomEntreprise);
  const nom = r?.entreprise || r?.correspondant || '';
  const reponse = aRelire?.reponse ?? '', echec = reponse ? '' : aRelire?.reponse_erreur ?? '';
  // Pourquoi on ne peut pas répondre, ou par où la réponse partira
  const titreRepondre = !repondable ? (envoi.boite?.adresse === '' ? SANS_BOITE : 'Cette adresse ne lit pas les réponses')
    : aRelire?.reponse_par === 'nouveau' ? 'Réponse en nouveau message « Re: »' : aRelire?.reponse_par === 'fil' ? 'Réponse dans le fil de votre boîte' : undefined;
  // Précédent ou suivant : la ligne voisine dans la boîte de cette page
  const voisin = (pas: number) => (e: React.MouseEvent<HTMLElement>) => {
    const lignes = [...(e.currentTarget.closest('[data-page]')?.querySelectorAll<HTMLElement>(':scope > [data-fen=boite] .ligne-m[data-objet]') ?? [])];
    const i = lignes.findIndex((l) => l.dataset.objet === id);
    const l = i < 0 ? undefined : lignes[i + pas];
    if (!l?.dataset.objet) return;
    l.scrollIntoView({ block: 'nearest' });
    ouvrir('fil', l.dataset.objet);
  };
  const basculer = (cle: string) => setDeplies((d) => {
    const s = new Set(d);
    if (!s.delete(cle)) s.add(cle);
    return s;
  });
  return (
    <div className="fil-m">
      <div className="fe-tete" style={teinte(r?.tag)}>
        <div className="fe-titre">
          <h3 title={dernier.sujet}>{dernier.sujet || '(sans objet)'}</h3>
          <div className="fe-meta">
            {nom && <span className="fm-nom">{nom}</span>}
            <span className="fm-nb">{pluriel(fil.length, 'message')}</span>
            {r?.tag && <Nature tag={r.tag} />}
          </div>
        </div>
        <div className="fe-nav">
          <button type="button" className="f-btn fe-haut" title="Précédent" aria-label="Mail précédent" onClick={voisin(-1)}>{ICONES.suite}</button>
          <button type="button" className="f-btn" title="Suivant" aria-label="Mail suivant" onClick={voisin(1)}>{ICONES.suite}</button>
        </div>
      </div>
      {repondre && aRelire ? (
        <div className="fil-corps seul">
          <div className="reponse-m">
            <div className="reponse-tete">
              <h4>Réponse à {nomAffiche(aRelire.expediteur)}</h4>
              {aRelire.reponse ? <span className="badge-m">Brouillon d&apos;Illusion</span>
                : aRelire.reponse_erreur && <span className="badge-m echec" title={aRelire.reponse_erreur}>Brouillon en échec</span>}
              {dernierRecu?.a_repondre && <Action icone={ICONES.reprendre} disabled={occupe} onClick={() => void rediger()}>{occupe ? 'Rédaction…' : 'Réécrire'}</Action>}
            </div>
            {envoi.champs}
          </div>
        </div>
      ) : (
        <div ref={corps} className="fil-corps">
          <ol className="fil-msgs" aria-label="Messages du fil">
            {fil.map((m) => (
              <Message key={m.message_id} m={m} ouvert={deplies.has(m.message_id)} vise={m.message_id === id} objetFil={dernier.sujet} basculer={() => basculer(m.message_id)} />
            ))}
          </ol>
          <div className="fil-cote">
            {(reponse || echec || dernierRecu?.a_repondre) && (
              <section className={`bloc-m brouillon-m${echec ? ' rate' : ''}`} aria-label="Brouillon">
                <div className="bloc-tete">
                  <span className="cap">Brouillon</span>
                  {reponse ? <span className="badge-m">Rédigé</span> : echec && <span className="badge-m echec">Échec</span>}
                  {dernierRecu?.a_repondre && (reponse || echec) && (
                    <button type="button" className="f-btn" title={reponse ? 'Réécrire le brouillon' : 'Rédiger de nouveau'} aria-label={reponse ? 'Réécrire le brouillon' : 'Rédiger de nouveau'}
                      disabled={occupe} onClick={() => void rediger()}>{ICONES.reprendre}</button>
                  )}
                </div>
                {reponse ? <p className="bb-texte">{reponse}</p> : echec ? <p className="bb-erreur">{echec}</p> : (
                  <Action icone={ICONES.reprendre} disabled={occupe} title="Le modèle écrit la réponse au dernier mail reçu ; elle attend ici, rien ne part." onClick={() => void rediger()}>
                    {occupe ? 'Rédaction…' : 'Rédiger le brouillon'}
                  </Action>
                )}
                {reponse && repondable && <Action className="bb-relire" icone={ICONES.envoyer} onClick={() => setRepondre(true)}>Relire et envoyer</Action>}
              </section>
            )}
            <section className="bloc-m" aria-label="Offre du fil">
              <div className="bloc-tete"><span className="cap">Offre du fil</span></div>
              {(racine.offre_cle || racine.entreprise_siren) && (
                <div className="offre-m">
                  <span className="hexa" style={teinte(r?.tag)} aria-hidden="true">{initialesDe(r?.entreprise || r?.offre?.titre || '?')}</span>
                  <span className="om-txt">
                    <span className="om-poste">{r?.offre?.titre || (racine.offre_cle ? 'Offre rattachée' : 'Sans offre')}</span>
                    {r?.entreprise && <span className="om-ent">{r.entreprise}</span>}
                  </span>
                  {racine.entreprise_siren && (
                    <button type="button" className="f-btn" title="Voir la fiche" aria-label="Voir la fiche de l'entreprise" aria-haspopup="dialog" data-ouvre="fiche-entreprise"
                      data-objet={racine.entreprise_siren} onClick={() => voirFiche(racine.entreprise_siren!)}>{ICONES.immeuble}</button>
                  )}
                  {racine.offre_cle && (
                    <button type="button" className="f-btn" title="Voir l'offre" aria-label="Voir la fiche de l'offre" aria-haspopup="dialog" data-ouvre="fiche-offre"
                      data-objet={racine.offre_cle} onClick={() => voirOffre(racine.offre_cle!)}>{ICONES.offre}</button>
                  )}
                </div>
              )}
              <select id={`${uid}-offre`} className="saisie" aria-label="Offre du fil" title="Tout le fil suit : ses mails passent sur l'offre choisie, ou sur aucune."
                value={racine.offre_cle ?? ''} onChange={(e) => void ranger(e.target.value)}>
                <option value="">— aucune (fil détaché) —</option>
                {racine.offre_cle && !connue && <option value={racine.offre_cle}>offre actuelle</option>}
                {offres.map((o) => <option key={o.cle} value={o.cle}>{`${o.entreprise || '—'} — ${o.titre || '(sans intitulé)'} · ${jourMois(o.date)}`}</option>)}
              </select>
              <ul className="liste-f">
                <LibelleValeur as="li" libelle="Rattachement" d><span title={RATTACHEMENTS[racine.rattachement] ?? ''}>{RATTACHE[racine.rattachement] ?? racine.rattachement}</span></LibelleValeur>
                <LibelleValeur as="li" libelle="Dernier message" d>{quand(dernier.recu_le)}</LibelleValeur>
              </ul>
            </section>
          </div>
        </div>
      )}
      {/* Au pied : répondre, ou joindre et envoyer */}
      <AuPied>
        {repondre ? (
          <>
            {envoi.joindre}
            {envoi.envoyer}
            {/* À droite, là où était Répondre : un double clic n'envoie rien */}
            <Action onClick={() => setRepondre(false)}>Revenir au fil</Action>
          </>
        ) : (
          <>
            {lu?.relance && <Action icone={ICONES.reprendre} disabled={occupe} onClick={() => void relancer()}>{occupe ? 'Rédaction…' : 'Relancer'}</Action>}
            {aRelire && <Action plein disabled={!repondable} title={titreRepondre} onClick={() => setRepondre(true)}>Répondre</Action>}
          </>
        )}
      </AuPied>
      {envoi.questions}
    </div>
  );
}

// Étiqueter N mails : des tags posés, retirés ou remplacés sur la sélection
// `selection` : les cochés, ou « tout » sous les filtres sauf les décochés
export function useOngletEtiqueter({ n, selection, dire, relire, fermer }: {
  n: number; selection: Record<string, unknown>; dire: Dire; relire: () => void; fermer: () => void;
}): Onglet {
  const [coches, setCoches] = useState<Set<string>>(() => new Set());
  const [libres, setLibres] = useState('');
  const [mode, setMode] = useState('ajouter');
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const appliquer = (e: React.FormEvent) => {
    e.preventDefault();
    const tags = [...coches, ...libres.split(',').map((t) => t.trim())].filter(Boolean);
    if (!tags.length && mode !== 'remplacer') {
      dire('Aucun tag indiqué.', true);
      return;
    }
    return geste(async () => {
      const r = await appeler<{ touches: number }>('/mails/etiquettes', { methode: 'POST', corps: { ...selection, tags, mode } });
      dire(`${r.touches} mail(s) réétiqueté(s).`);
      setCoches(new Set());
      setLibres('');
      fermer();
      relire();
    });
  };
  return {
    cle: 'etiqueter', titre: 'Étiqueter', groupe: 'etiqueter', label: `Étiqueter ${pluriel(n, 'mail')}`,
    corps: (
      <form id="etiqueter-f" onSubmit={(e) => void appliquer(e)}>
        <div className="tags-f" role="group" aria-label="Tags" title="Les tags servent au classement : un mail peut en porter plusieurs.">
          {NATURES_POSABLES.map((t) => (
            <label key={t} className="choix tag-f">
              <input type="checkbox" className="cache" checked={coches.has(t)} onChange={(e) => {
                const s = new Set(coches);
                if (e.target.checked) s.add(t);
                else s.delete(t);
                setCoches(s);
              }} />
              <Nature tag={t} />
            </label>
          ))}
        </div>
        <ChampSaisie id="tags-libres" libelle="Autres tags" placeholder="urgent, à relancer…" value={libres} onChange={(e) => setLibres(e.target.value)} />
        <Champ groupe libelle="Mode">
          <div className="modes-f" role="radiogroup" aria-label="Mode">
            {[['ajouter', 'Ajouter'], ['retirer', 'Retirer'], ['remplacer', 'Remplacer tout']].map(([v, nom]) => (
              <label key={v} className="choix mode-f"><input type="radio" name="mode-tags" className="cache" checked={mode === v} onChange={() => setMode(v)} />{nom}</label>
            ))}
          </div>
        </Champ>
      </form>
    ),
    pied: (
      <>
        <Action onClick={fermer}>Annuler</Action>
        <Action plein iconeApres={ICONES.fleche_pages} type="submit" form="etiqueter-f" disabled={occupe || !n}>Appliquer</Action>
      </>
    ),
  };
}

// Nouveau message : il part de la messagerie de la personne
export function useOngletEcrire({ dire, apres }: { dire: Dire; apres: () => void }): Onglet {
  const [envois, setEnvois] = useState(0);
  const { onglet, estOuvert } = usePanneau();
  const envoi = useEnvoi({
    id: 'nouveau-envoi', cle: `nouveau-${envois}`, actif: estOuvert('ecrire'), dire, depart: { destinataire: '', sujet: '', corps: '', repond_a: '' },
    apres: () => {
      setEnvois((n) => n + 1);
      // Parti sous les yeux : la fenêtre se ferme ; sinon elle reste où on est
      if (onglet === 'ecrire') apres();
    },
  });
  return {
    cle: 'ecrire', titre: 'Écrire', groupe: 'ecrire', label: 'Nouveau message',
    corps: envoi.champs,
    pied: envoi.pied,
  };
}

// Ce que /adresses/suivi rend : l'adresse principale, la demande de transfert
type Suivi = { adresse: string; confirmation: { de: string; code: string; lien: string } | null };

// L'adresse principale, de réception seule, et le transfert de sa boîte vers elle
export function GenererRegles({ dire }: { dire: Dire }) {
  const [suivi, setSuivi] = useState<Suivi | null>(null);
  const lire = async () => {
    try {
      setSuivi((await appeler<{ suivi: Suivi | null }>('/adresses/suivi', { signal: null })).suivi);
    } catch {
      /* le prochain tour réessaie */
    }
  };
  // La demande de confirmation de la boîte arrive pendant que le groupe est montré
  useSondage(lire, 5000);
  const copier = async (texte: string) => {
    try {
      await navigator.clipboard.writeText(texte);
      dire('Adresse copiée.');
    } catch (e) {
      dire(message(e), true);
    }
  };
  if (!suivi) return null;
  const c = suivi.confirmation;
  return (
    <SectionFiche titre="Adresse Ovrane" className="regles-f">
      <ul className="liste-f">
        <li>Adresse principale<span className="d a-copier">{suivi.adresse}</span></li>
        {c?.code && <li>Code de confirmation<span className="d a-copier">{c.code}</span></li>}
        {c?.lien && <li>Lien de confirmation<span className="d a-copier">{c.lien}</span></li>}
        {c && <li>Reçu de<span className="d">{c.de || '—'}</span></li>}
      </ul>
      <Action icone={ICONES.dupliquer} title="Copier l'adresse principale" onClick={() => void copier(suivi.adresse)}>Copier</Action>
      <ol className="etapes">
        <li>Gmail, « Voir tous les paramètres », « Transfert et POP/IMAP » : ajoutez l&apos;adresse principale, saisissez le code de confirmation, puis « Transférer une copie des messages entrants ».</li>
        <li>Outlook, « Paramètres », « Courrier », « Transfert » : activez le transfert vers l&apos;adresse principale.</li>
        <li>Autre messagerie : une règle qui transfère tous les messages reçus vers l&apos;adresse principale.</li>
      </ol>
    </SectionFiche>
  );
}

// Exécuter (admin) : à la main, par l'atelier en test, sinon le pipeline.
type Argument = { cle: string; libelle: string; type: string; aide: string; valeur: unknown; details: { valeur: string; libelle: string; texte: string }[] };
type Course = { en_cours: boolean; journal: string; ok: boolean | null; erreur: string; depuis_s: number; duree_s: number };

export function useOngletExecuter({ actif, fermer, dire }: { actif: boolean; fermer: () => void; dire: Dire }): Onglet {
  // Brique et lancement gardés d'une visite à l'autre, relus à l'ouverture.
  const [args, setArgs] = useState(() => repris<Argument[] | null>('mails:arguments', null));
  const [valeurs, setValeurs] = useState<Record<string, unknown>>(() => Object.fromEntries((args ?? []).map((a) => [a.cle, a.valeur])));
  const [test, setTest] = useState(true);
  const [course, setCourse] = useState(() => repris<Course | null>('mails:course', null));
  useGarder('mails', { arguments: args, course });
  const [erreur, setErreur] = useState('');
  const lue = useRef(false);
  useEffect(() => {
    if (!actif || lue.current) return;
    lue.current = true;
    appeler<{ nom: string; arguments: Argument[]; etat: Course }[]>('/atelier').then((briques) => {
      const mail = briques.find((b) => b.nom === 'mail');
      if (!mail) throw new Error('Brique Mail absente du serveur.');
      setArgs(mail.arguments);
      setValeurs(Object.fromEntries(mail.arguments.map((a) => [a.cle, a.valeur])));
      setCourse(mail.etat);
    }).catch((e) => {
      // Échouée, la lecture repart à la prochaine ouverture
      lue.current = false;
      setErreur(message(e));
    });
  }, [actif]);
  // Le lancement est suivi toutes les 1,5 s tant qu'il tourne.
  useSondage(async () => {
    try {
      setCourse(await appeler<Course>('/atelier/mail'));
    } catch {
      /* le prochain tour réessaie */
    }
  }, 1500, actif && !!course?.en_cours);
  const lancer = async () => {
    try {
      if (course?.en_cours) {
        const r = await appeler<{ arretee: boolean }>('/atelier/mail/arreter', { methode: 'POST' });
        dire(r.arretee ? "Brique tuée — ce qu'elle avait dit reste affiché." : 'Aucun lancement en cours.', !r.arretee);
      } else if (!test) {
        // Hors test, le pipeline lance la brique : journal, résultat écrit en base.
        const r = await appeler<{ lancee: boolean }>('/briques/mail/lancer', { methode: 'POST' });
        dire(r.lancee ? 'Brique mail lancée par le pipeline — le résultat est écrit en base, suivez le journal.' : 'Brique mail déjà en cours.', !r.lancee);
        return;
      } else {
        const r = await appeler<{ lancee: boolean; etat: Course }>('/atelier/mail', { methode: 'POST', corps: { valeurs } });
        dire(r.lancee ? 'Test lancé — rien ne sera écrit en base.' : 'Brique mail déjà lancée depuis ici : attendez-la, ou arrêtez-la.', !r.lancee);
      }
      setCourse(await appeler<Course>('/atelier/mail'));
    } catch (e) {
      dire(message(e), true);
    }
  };
  const commande = args?.find((a) => a.type === 'commande');
  const booleens = args?.filter((a) => a.type === 'booleen') ?? [];
  const badge = !course || (!course.en_cours && course.ok == null) ? null
    : course.en_cours ? <span className="lancement en-cours">en cours · {duree(course.depuis_s)}</span>
      : course.ok ? <span className="lancement">terminée en {duree(course.duree_s)}</span>
        : <span className="lancement echec">en échec — {course.erreur || 'voir le journal du serveur'}</span>;
  return {
    cle: 'executer', titre: 'Exécuter', admin: true, groupe: 'executer', label: 'Brique Mail · exécuter',
    corps: erreur ? <p className="texte-f erreur-f" role="alert">{erreur}</p> : !args ? <p className="texte-f">Lecture de la brique…</p> : (
      <>
        {commande && (
          <div className="section-f">
            <Champ groupe libelle={<>{commande.libelle}<MarqueAdmin /></>}>
              <div className="commandes-f" role="radiogroup" aria-label={commande.libelle}>
                {commande.details.map((d) => (
                  <label key={d.valeur} className="choix commande-f">
                    <input type="radio" name="commande-mail" className="cache" checked={valeurs[commande.cle] === d.valeur} onChange={() => setValeurs({ ...valeurs, [commande.cle]: d.valeur })} />
                    <code>{d.libelle}</code><span>{d.texte}</span>
                  </label>
                ))}
              </div>
            </Champ>
          </div>
        )}
        <div className="section-f">
          {booleens.map((a) => (
            <Interrupteur key={a.cle} libelle={<>{a.libelle}<MarqueAdmin /></>} title={a.aide || undefined} checked={!!valeurs[a.cle]} onChange={(e) => setValeurs({ ...valeurs, [a.cle]: e.target.checked })} />
          ))}
          <Interrupteur libelle={<>Mode test<MarqueAdmin /></>} checked={test} onChange={(e) => setTest(e.target.checked)}
            title="Coché : la brique tourne, sa sortie s'affiche ici, et RIEN n'est écrit en base. Décoché : le lancement passe par le pipeline et le résultat est conservé." />
        </div>
        {badge && (
          <div className="section-f sortie-brique">
            <p className="meta-f">{badge}</p>
            {course?.journal && <pre className="sortie-f">{course.journal}</pre>}
          </div>
        )}
      </>
    ),
    pied: (
      <>
        <Action onClick={fermer}>Annuler</Action>
        <Action plein iconeApres={ICONES.fleche_pages} disabled={!args} onClick={() => void lancer()}>{course?.en_cours ? 'Arrêter' : 'Exécuter'}</Action>
      </>
    ),
  };
}

// Réglages · Mails : le groupe Mails de la page Réglages, dans sa fenêtre
type ParametresMails = Record<string, unknown> & { modeles: { nom: string; modele?: string }[] };
const DU_COMPTE = ['mail_timeout_secondes', 'mail_reponses', 'mail_signature', 'mail_relance_jours', 'mail_preparation', 'mail_mots_etiquettes'];
const DU_SERVEUR = ['mail_modele'];
// La boîte que mène l'onglet Admin, et ce qu'un vidage remet à zéro
type BoiteAdmin = { ecoute: boolean; etape: string; total: number; relire: () => void; apresVidage: () => void };

export function useOngletReglages({ actif, fermer, dire, boite }: {
  actif: boolean; fermer: () => void; dire: Dire; boite: BoiteAdmin;
}): { onglet: Onglet; admin: Onglet } {
  const [lus, setLus] = useState<ParametresMails | null>(null);
  const [valeurs, setValeurs] = useState<Record<string, unknown>>({});
  const [erreur, setErreur] = useState('');
  const { occupe, geste } = useGeste(setErreur);
  const [vider, setVider] = useState(false);
  const { occupe: agit, geste: gesteBoite } = useGeste((t) => dire(t, true));
  useParametresOuverts<ParametresMails>(actif, (p) => {
    setLus(p);
    setValeurs(p);
  }, setErreur);
  const poser = (cle: string, v: unknown) => setValeurs((x) => ({ ...x, [cle]: v }));
  // Ce qui partira : un nombre vide vaut 0, les mots d'un tag deviennent sa liste
  const envoi = (cle: string): unknown => {
    const v = valeurs[cle];
    if (cle === 'mail_mots_etiquettes') {
      return Object.fromEntries(Object.entries((v ?? {}) as Record<string, unknown>)
        .map(([tag, x]): [string, unknown[]] => [tag, Array.isArray(x) ? x : parVirgules(String(x))]).filter(([, l]) => l.length));
    }
    return v === '' && (cle === 'mail_timeout_secondes' || cle === 'mail_relance_jours') ? 0 : v;
  };
  const changesDe = (liste: string[]) => (lus ? liste.filter((c) => JSON.stringify(envoi(c)) !== JSON.stringify(lus[c])) : []);
  // Chaque formulaire envoie ses champs ; l'autre garde sa saisie
  const reprendre = (liste: string[], de: Record<string, unknown>) => setValeurs((v) => ({ ...v, ...Object.fromEntries(liste.map((c) => [c, de[c]])) }));
  const enregistrer = (liste: string[]) => (e: React.FormEvent) => {
    e.preventDefault();
    const changes = changesDe(liste);
    if (!changes.length) return;
    return geste(async () => {
      const r = await appeler<ParametresMails & { rejeu_mails?: number }>('/parametres', { methode: 'PUT', corps: Object.fromEntries(changes.map((c) => [c, envoi(c)])) });
      setLus(r);
      reprendre(liste, r);
      setErreur('');
      dire(`Réglages des mails enregistrés${r.rejeu_mails ? ` — ${r.rejeu_mails} mail(s) réétiqueté(s) par mots-clés` : ''}.`);
    });
  };
  const etat = (
    <>
      {erreur && <p className="avis-f erreur" role="alert">{erreur}</p>}
      {!lus && !erreur && <p className="texte-f">Lecture des réglages…</p>}
    </>
  );
  const pied = (liste: string[], form: string) => (
    <>
      <Action onClick={() => { if (lus) reprendre(liste, lus); fermer(); }}>Annuler</Action>
      <Action plein className="enregistrer" type="submit" form={form} disabled={!changesDe(liste).length || occupe}>Enregistrer</Action>
    </>
  );
  // Gestes de l'admin sur la boîte : écoute, rattachement, vidage
  const agir = (faire: () => Promise<unknown>) => gesteBoite(faire, () => {
    setVider(false);
    boite.relire();
  });
  const basculerEcoute = () => agir(async () => {
    await appeler(boite.ecoute ? '/mails/ecoute/arreter' : '/mails/ecoute', { methode: 'POST' });
    setTimeout(boite.relire, 1500);
    dire(boite.ecoute ? 'Écoute arrêtée.' : 'Écoute démarrée : la boîte est vérifiée toutes les 10 s, sans fin.');
  });
  const rattacher = () => agir(async () => {
    const r = await appeler<{ reetiquetes: number; recolles: number; erreur: string }>('/mails/rattacher', { methode: 'POST' });
    const bouge = r.reetiquetes || r.recolles;
    dire(r.erreur ? `${r.recolles} mail(s) rattaché(s), tri non repassé : ${r.erreur}`
      : bouge ? `${r.reetiquetes} mail(s) réétiqueté(s), ${r.recolles} rattaché(s).` : 'Rien de plus à trier ni à rattacher.', !!r.erreur || !bouge);
  });
  const viderBoite = () => agir(async () => {
    const r = await appeler<{ efface: number }>('/mails/vider', { methode: 'POST' });
    boite.apresVidage();
    dire(`${r.efface} mail(s) effacé(s).`);
  });
  const nombre = (cle: string, libelle: string, min: number, titre?: string) => (
    <ChampSaisie id={`rm-${cle}`} libelle={libelle} titre={titre} type="number" inputMode="numeric" min={min} value={String(valeurs[cle] ?? '')}
      onChange={(e) => poser(cle, e.target.value === '' ? '' : Number(e.target.value))} />
  );
  const mots = (valeurs.mail_mots_etiquettes ?? {}) as Record<string, unknown>;
  return {
    onglet: {
      cle: 'reglages', titre: 'Réglages · Mails', label: 'Réglages · Mails', groupe: 'reglages',
      corps: (
        <form id="reglages-mails" aria-label="Réglages · Mails" onSubmit={enregistrer(DU_COMPTE)}>
          {etat}
          {lus && (
            <>
              {!!lus.adresses_facade && (
                <div className="section-f">
                  <LienIllusion vers="adresses" className="action" title="Voir, couper ou réactiver l'adresse de chaque site">Adresses par site</LienIllusion>
                </div>
              )}
              {actif && !!lus.adresses_facade && <GenererRegles dire={dire} />}
              <SectionFiche titre="Réponses">
                {nombre('mail_timeout_secondes', 'Timeout (s)', 30)}
                <Interrupteur libelle="Rédiger les réponses" title="Demandes d'informations et refus d'une adresse qui lit ses réponses : le brouillon attend d'être relu dans le fil, il ne part pas tout seul. Désactivé : étiquetage seul, sans tokens."
                  checked={!!valeurs.mail_reponses} onChange={(e) => poser('mail_reponses', e.target.checked)} />
                <ChampSaisie id="rm-signature" libelle="Signature" maxLength={LIMITES.adresse} titre="Reprise à la fin des brouillons rédigés. Vide : aucune." value={String(valeurs.mail_signature ?? '')}
                  onChange={(e) => poser('mail_signature', e.target.value)} />
                {nombre('mail_relance_jours', 'Relancer après (jours)', 0, 'Une candidature restée sans nouvelles N jours reçoit un brouillon de relance, deux au plus, jamais vers un no-reply. 0 : aucune relance.')}
                <Interrupteur libelle="Préparer les entretiens" title="Un mail qui propose un rendez-vous fait rédiger la préparation de l'entretien, à lire dans la fiche de l'offre."
                  checked={!!valeurs.mail_preparation} onChange={(e) => poser('mail_preparation', e.target.checked)} />
              </SectionFiche>
              <SectionFiche titre={<span title="Un mot lu dans l'objet ou le corps d'un mail reçu lui pose ce tag d'office, sans appeler le modèle.">Tri par mots-clés</span>}>
                {MOTS_ETIQUETTES.map((tag) => {
                  const x = mots[tag];
                  return (
                    <Champ key={tag} pour={`rm-mots-${tag}`} libelle={<Nature tag={tag} />}>
                      <input id={`rm-mots-${tag}`} className="saisie" placeholder="mots séparés par des virgules" maxLength={LIMITES.adresse} value={Array.isArray(x) ? x.join(', ') : String(x ?? '')}
                        onChange={(e) => poser('mail_mots_etiquettes', { ...mots, [tag]: e.target.value })} />
                    </Champ>
                  );
                })}
              </SectionFiche>
            </>
          )}
        </form>
      ),
      pied: pied(DU_COMPTE, 'reglages-mails'),
    },
    // L'admin a son onglet, comme dans Offres : gestes sur la boîte et modèle
    admin: {
      cle: 'admin', titre: 'Admin', label: 'Administration de la page Mails', admin: true, groupe: 'reglages',
      corps: (
        <>
          {vider && (
            <Confirmer question="Vider la boîte ?" admin detail={`Ses ${boite.total} mails sont effacés du dashboard, brouillons et fils compris.`} action="Vider"
              occupe={agit} onAnnuler={() => setVider(false)} onConfirmer={() => void viderBoite()} />
          )}
          <div className="section-f">
            <div className="gestes-admin" role="group" aria-label="Gestes sur la boîte">
              <Action disabled={agit} onClick={() => void basculerEcoute()} title={boite.ecoute ? `Écoute en marche${boite.etape ? ` · ${boite.etape}` : ''} : l'arrêter` : "La boîte est vérifiée toutes les 10 s tant que l'écoute tourne : chaque mail arrivé est rangé aussitôt, étiqueté et rattaché à son offre."}>
                <span className={`voyant-ecoute${boite.ecoute ? '' : ' arrete'}`} aria-hidden="true" />
                {boite.ecoute ? "Arrêter l'écoute" : "Démarrer l'écoute"}
              </Action>
              <Action icone={ICONES.rattacher} disabled={agit} onClick={() => void rattacher()} title="Repasser le tri du jour et rejouer le rattachement des mails : un mail arrivé avant sa fiche y retrouve son offre.">Rattacher</Action>
              <Action icone={ICONES.vider_mails} title="Effacer tous les mails du dashboard" aria-haspopup="dialog" aria-expanded={vider} onClick={() => setVider(true)}>Vider</Action>
              <ActionOnglet cle="executer" txt={false} icone={ICONES.executer_mails} title="Lancer la brique Mail à la main">Exécuter</ActionOnglet>
            </div>
          </div>
          <form id="reglages-mails-admin" aria-label="Réglages du serveur" onSubmit={enregistrer(DU_SERVEUR)}>
            {etat}
            {lus && (
              <SectionFiche titre="Serveur">
                <ChampListe id="rm-modele" libelle="Modèle" titre="Celui qui tranche les mails que les règles laissent et rédige les brouillons."
                  value={String(valeurs.mail_modele ?? '')} onChange={(e) => poser('mail_modele', e.target.value)}>
                  <OptionsModele modeles={lus.modeles ?? []} vide="Aucun" valeur={String(valeurs.mail_modele ?? '')} />
                </ChampListe>
              </SectionFiche>
            )}
          </form>
        </>
      ),
      pied: pied(DU_SERVEUR, 'reglages-mails-admin'),
    },
  };
}
