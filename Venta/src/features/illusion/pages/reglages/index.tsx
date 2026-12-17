'use client';

import './reglages.css';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appeler, televerser } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Fenetre } from '../../dock/Dock';
import { Confirmer, MarqueAdmin } from '../../dock/Panneau';

import { NOM_LAPIS, type ProprietesPage } from '../liste';
import { FENETRES_REGLAGES, useApparenceReglages } from './apparence';
import { ReglagesLogiciel } from './logiciel';
import { ReglagesCompte } from '../compte';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import { useEchap, useGeste } from '../commun';
import { FONDS } from '../documents/commun';
import { COULEURS_NATURE, GenererRegles, HORS_LIGNE, MOTS_ETIQUETTES, NATURES, envoiFini, etatEnvoi, lireBoite, useBoite, useSuiviEnvoi, type Envoi } from '../mails/panneaux';
import { AUDIT, COLLECTE, PARSER, REGLAGES, prochainePage } from '../entreprises';
import { CorpsReglages, useReglages } from '../collecte/fiches';
import { useOngletReglages as useReglagesRadar } from '../lapis';
import { egal, useFormParametres } from './useFormParametres';
import { Action } from '../../elements/Action';
import { Champ, Interrupteur, SectionFiche, LIMITES } from '../../elements/Champ';
import { ICONES } from '../../elements/icones';
import { SaisieSecrete } from '../../elements/Champ';
import { useAvis, type Dire } from '../../elements/Avis';
import { avecAbsent, jourMois, message, optionsModele } from '../../elements/format';
import { CadreReglages, type GroupeSommaire } from '../../elements/Groupes';
import { PageDock } from '../../activite/PageDock';

type Parametres = Record<string, unknown> & { modeles: { nom: string; modele?: string }[] };
type Sorte = 'inter' | 'nombre' | 'texte' | 'liste' | 'secret' | 'choix' | 'modele' | 'texte_long' | 'couleurs' | 'mots';
type Champ = { cle: string; libelle: string; sorte: Sorte; aide?: string; admin?: boolean; choix?: [string, string][]; vide?: string; min?: number; max?: number; placeholder?: string };
type Section = { titre: string; champs: Champ[]; admin?: boolean; pieces?: boolean; boite?: boolean };
type Groupe = { cle: string; titre: string; aide?: string; admin?: boolean; sections?: Section[] };
type Piece = { nom: string; taille: number };
type Confirmation = { sorte: 'piece'; nom: string } | null;

const poids = (o: number) => (o < 1024 ? `${o} o` : `${(o / 1024).toFixed(1).replace('.', ',')} Ko`);
// Ce qui est à l'admin passe après le reste, partout dans les réglages
const adminEnBas = (a: { admin?: boolean }, b: { admin?: boolean }) => Number(!!a.admin) - Number(!!b.admin);

// Un changement part seul, frappe posée ; fenêtre fermée avant, il part aussitôt
function useEnvoiPose(envoyer: (() => void) | null) {
  const attente = useRef<(() => void) | null>(null);
  useEffect(() => {
    attente.current = envoyer;
    if (!envoyer) return;
    const minuteur = window.setTimeout(() => {
      attente.current = null;
      envoyer();
    }, 800);
    return () => window.clearTimeout(minuteur);
  }, [envoyer]);
  useEffect(() => {
    const a = attente;
    return () => a.current?.();
  }, []);
}
// Radar enregistre seul ; ici, ni galerie à relire ni passe à suivre
const rien = () => {};
const sansSuite = async () => {};

// Réglages par page, dans l'ordre de l'en-tête ; modèles et serveur à l'admin.
const GROUPES: Groupe[] = [
  // Ceux de la page Entreprises, tous à l'admin, rendus par ses composants
  { cle: 'entreprises', titre: 'Entreprises', admin: true },
  { cle: 'candidatures', titre: 'Offres',
    aide: "La candidature remplit le formulaire d'une offre dans un navigateur piloté, joint le CV et la lettre, puis soumet. Une offre hors du profil est écartée sans qu'on y postule.",
    sections: [
      { titre: 'Candidatures', champs: [
        { cle: 'candidature_par_lot', libelle: 'Candidatures par lancement', sorte: 'nombre', min: 1, max: 100, aide: 'Chacune ouvre un onglet. Écoute armée, la file se complète toute seule.' },
        { cle: 'candidature_paralleles', libelle: 'Candidatures en même temps', sorte: 'nombre', min: 1, aide: '1 au minimum, pas de maximum : la limite est celle de la machine et du fournisseur.' },
        { cle: 'candidature_timeout_secondes', libelle: 'Timeout (s)', sorte: 'nombre', min: 60 },
        { cle: 'candidature_inscription', libelle: "Créer un compte si l'ATS l'exige", sorte: 'inter', aide: "Coupé, la candidature s'arrête devant l'écran d'inscription : le dossier reste à finir à la main." },
        { cle: 'candidature_probables', libelle: 'Improviser les réponses hors fiche', sorte: 'inter' },
        { cle: 'candidature_rejeu', libelle: 'Rejouer le chemin appris', sorte: 'inter', aide: 'Clics, dépôt et réponses déjà connues partent sans le modèle. Coupé, le modèle pilote tout et rien n’est appris.' },
        { cle: 'creer_fiches', libelle: 'Créer la fiche entreprise', sorte: 'inter', aide: "Une candidature envoyée fabrique la fiche de l'employeur, puis le parser part dessus." },
      ] },
      { titre: 'Inscriptions', champs: [
        { cle: 'inscription_adresse', libelle: 'Adresse des comptes créés', sorte: 'choix',
          choix: [['ovrane', 'Mon adresse Ovrane'], ['personnelle', 'Mon adresse personnelle']] },
        { cle: 'inscription_adresse_personnelle', libelle: 'Adresse personnelle', sorte: 'texte', placeholder: 'Celle du profil' },
        { cle: 'inscription_mot_de_passe', libelle: 'Mot de passe des comptes créés', sorte: 'choix',
          choix: [['genere', 'Généré par Ovrane pour chaque site'], ['fourni', 'Le mien, gardé dans Ovrane']] },
      ] },
      { titre: 'Serveur', admin: true, champs: [
        { cle: 'candidature_soumettre', libelle: 'Envoyer les candidatures', sorte: 'inter', admin: true },
        { cle: 'candidature_tours', libelle: 'Tours de modèle', sorte: 'nombre', admin: true, min: 1, max: 100, aide: 'Tours de modèle avant abandon sur un formulaire.' },
        { cle: 'guichets', libelle: 'Guichets du serveur', sorte: 'nombre', admin: true, min: 1, aide: 'Candidatures menées en même temps sur le serveur, tous comptes confondus.' },
        { cle: 'candidatures_par_jour', libelle: 'Candidatures par jour et par compte', sorte: 'nombre', admin: true, min: 0, aide: '0 : sans limite.' },
        { cle: 'depense_par_jour', libelle: 'Dépense en modèles par jour et par compte ($)', sorte: 'nombre', admin: true, min: 0 },
        { cle: 'plafond_depense', libelle: 'Plafond de dépense', sorte: 'inter', admin: true },
        { cle: 'candidature_modele', libelle: 'Modèle', sorte: 'modele', admin: true, vide: 'Aucun' },
        { cle: 'jade_modele', libelle: 'Modèle de JADE', sorte: 'modele', admin: true, vide: 'Celui de la candidature', aide: "JADE juge l'offre et répond aux questions du formulaire." },
      ] },
    ] },
  // L'éditeur des recherches de Radar, enregistré à chaque changement
  { cle: 'radar', titre: NOM_LAPIS },
  { cle: 'documents', titre: 'Documents',
    aide: 'Ce qui vaut pour tous les CV et toutes les lettres de ce compte. Laissé vide, le constructeur décide : le tirage fait que deux CV ne se ressemblent pas.',
    sections: [
      { titre: 'CV', champs: [
        { cle: 'constructeur_fond', libelle: 'Fond imposé', sorte: 'choix', choix: FONDS.map((f): [string, string] => [f, f || 'Aléatoire']), aide: '« Aléatoire » : un tirage différent à chaque CV.' },
        { cle: 'constructeur_palette', libelle: 'Palette imposée', sorte: 'couleurs', aide: "Quatre couleurs au plus. Vide : la palette vient de l'identité de l'entreprise." },
      ] },
      { titre: 'Lettre', pieces: true, champs: [
        { cle: 'constructeur_modele', libelle: 'Modèle', sorte: 'modele', admin: true, vide: 'Aucun : le gabarit', aide: 'Celui qui rédige les lettres.' },
        { cle: 'constructeur_prompt_lettre', libelle: 'Prompt de la lettre', sorte: 'texte_long', aide: "Vide : la lettre est assemblée par le gabarit, qui ne sait pas lire l'annonce." },
        { cle: 'constructeur_notes_lettre', libelle: 'Vos notes (PROJETS)', sorte: 'texte_long', aide: 'Pour chaque projet : le contexte, les choix techniques, les difficultés, les chiffres, les liens vérifiables.' },
      ] },
      { titre: 'Liens suivis', champs: [
        { cle: 'liens_suivis', libelle: 'Suivre les liens des CV', sorte: 'inter', aide: "Les liens LinkedIn, GitHub et portfolio de chaque CV et lettre passent par le portfolio avec un jeton propre à l'offre : le clic d'un recruteur se compte, et le portfolio se présente selon la candidature. À n'activer qu'une fois Ovrane déployé avec ses routes « redirectgithub » et « redirectportfolio », et la base partagée renseignée. Les CV déjà envoyés gardent leurs liens." },
        { cle: 'ovrane_url', libelle: 'Adresse du portfolio', sorte: 'texte', aide: 'Celle que portent les liens des CV.' },
      ] },
    ] },
  // Le seul réglage des appels est à l'admin : le groupe aussi
  { cle: 'appels', titre: 'Appels', admin: true,
    sections: [{ titre: 'RUBY', champs: [
      { cle: 'ruby_modele', libelle: "Modèle de l'analyse", sorte: 'modele', admin: true, vide: 'Aucun : celui des mails' },
    ] }] },
  { cle: 'mails', titre: 'Mails',
    sections: [
      { titre: "Boîte d'envoi", boite: true, champs: [
        { cle: 'boite_adresse', libelle: 'Adresse', sorte: 'texte', placeholder: 'vous@exemple.fr' },
        { cle: 'boite_webmail', libelle: 'Messagerie web', sorte: 'texte', placeholder: 'https://mail.exemple.fr/' },
        { cle: 'boite_cci', libelle: "Copie cachée à l'adresse principale", sorte: 'inter' },
      ] },
      { titre: 'Réponses', champs: [
        { cle: 'mail_timeout_secondes', libelle: 'Timeout (s)', sorte: 'nombre', min: 30 },
        { cle: 'mail_reponses', libelle: 'Rédiger les réponses', sorte: 'inter', aide: "Demandes d'informations et refus d'une adresse qui lit ses réponses : le brouillon attend d'être relu dans le fil, il ne part pas tout seul. Désactivé : étiquetage seul, sans tokens." },
        { cle: 'mail_modele', libelle: 'Modèle', sorte: 'modele', admin: true, aide: 'Celui qui tranche les mails que les règles laissent et rédige les brouillons.' },
        { cle: 'mail_signature', libelle: 'Signature', sorte: 'texte', aide: 'Reprise à la fin des brouillons rédigés. Vide : aucune.' },
        { cle: 'mail_relance_jours', libelle: 'Relancer après (jours)', sorte: 'nombre', min: 0, aide: 'Une candidature restée sans nouvelles N jours reçoit un brouillon de relance, deux au plus, jamais vers un no-reply. 0 : aucune relance.' },
        { cle: 'mail_preparation', libelle: 'Préparer les entretiens', sorte: 'inter', aide: "Un mail qui propose un rendez-vous fait rédiger la préparation de l'entretien, à lire dans la fiche de l'offre." },
      ] },
      { titre: 'Tri par mots-clés', champs: [
        { cle: 'mail_mots_etiquettes', libelle: 'Tri par mots-clés', sorte: 'mots', aide: "Un mot lu dans l'objet ou le corps d'un mail reçu lui pose ce tag d'office, sans appeler le modèle." },
      ] },
      { titre: 'Envoi', admin: true, champs: [
        { cle: 'boite_plafond_heure', libelle: 'Envois par heure et par compte', sorte: 'nombre', admin: true, min: 1 },
        { cle: 'boite_plafond_jour', libelle: 'Envois par jour et par compte', sorte: 'nombre', admin: true, min: 1 },
      ] },
      { titre: 'Proton Bridge', admin: true, champs: [
        { cle: 'mail_bridge', libelle: 'Lire et envoyer par Proton Bridge', sorte: 'inter', admin: true },
        { cle: 'mail_adresse', libelle: 'Identifiant du Bridge', sorte: 'texte', admin: true, placeholder: 'vous@proton.me' },
        { cle: 'mail_candidat', libelle: 'Adresse des candidatures', sorte: 'texte', admin: true, placeholder: 'Celle du Bridge' },
        { cle: 'mail_secret', libelle: 'Mot de passe du Bridge', sorte: 'secret', admin: true },
        { cle: 'mail_imap_hote', libelle: 'Hôte IMAP', sorte: 'texte', admin: true, placeholder: '127.0.0.1' },
        { cle: 'mail_imap_port', libelle: 'Port IMAP', sorte: 'nombre', admin: true, min: 1 },
        { cle: 'mail_smtp_hote', libelle: 'Hôte SMTP', sorte: 'texte', admin: true, placeholder: '127.0.0.1' },
        { cle: 'mail_smtp_port', libelle: 'Port SMTP', sorte: 'nombre', admin: true, min: 1 },
        { cle: 'mail_dossier', libelle: 'Dossier relevé', sorte: 'texte', admin: true, placeholder: 'INBOX' },
        { cle: 'mail_dossier_envoyes', libelle: 'Dossier des envoyés', sorte: 'texte', admin: true, placeholder: 'Trouvé seul' },
        { cle: 'mail_fenetre_jours', libelle: 'Relève des derniers jours', sorte: 'nombre', admin: true, min: 1 },
        { cle: 'mail_synchro_boite', libelle: 'Tags synchronisés avec Proton', sorte: 'inter', admin: true },
        { cle: 'mail_supprimer_inutiles', libelle: 'Inutiles à la corbeille chaque jour', sorte: 'inter', admin: true },
      ] },
    ] },
];

// La connexion à la boîte d'envoi : son état, et son ouverture dans Ovrane
function BoiteEnvoi({ dire }: { dire: Dire }) {
  const boite = useBoite();
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const { suivi, prendre } = useSuiviEnvoi((e) => {
    void lireBoite(true);
    if (e.etat === 'echec') dire(etatEnvoi(e), true);
  });
  if (!boite) return null;
  const enCours = !envoiFini(suivi);
  // La personne s'y connecte une fois, dans la fenêtre d'Ovrane : rien ne part
  const ouvrir = () => geste(async () => {
    prendre((await appeler<{ envoi: Envoi }>('/mails/boite/ouvrir', { methode: 'POST' })).envoi);
  }, () => lireBoite(true));
  const raison = !boite.adresse ? "Renseignez d'abord l'adresse de la boîte" : !boite.ovrane.connecte ? HORS_LIGNE : '';
  const etat = suivi && enCours ? etatEnvoi(suivi) : !boite.ovrane.connecte ? 'Ovrane hors ligne'
    : boite.vue_le ? `Connectée le ${jourMois(boite.vue_le)}` : 'Connexion à faire';
  return (
    <SectionFiche titre="Connexion" className="regles-f">
      <ul className="liste-f">
        <li>{boite.fournisseur || 'Messagerie'}<span className="d">{etat}</span></li>
      </ul>
      <Action disabled={occupe || enCours || !!raison} title={raison || undefined} onClick={() => void ouvrir()}>Ouvrir ma boîte</Action>
    </SectionFiche>
  );
}

export default function PageReglages({ compte, recherche }: ProprietesPage) {
  return (
    <PageDock id="reglages" principal="reglages" panneau={null} fenetres={FENETRES_REGLAGES}>
      <Reglages admin={compte.admin} voulu={new URLSearchParams(recherche).get('groupe')} />
    </PageDock>
  );
}

function Reglages({ admin, voulu }: { admin: boolean; voulu: string | null }) {
  // Réglages, groupe et pièces gardés d'une visite à l'autre.
  const depart = repris<Parametres | null>('reglages:lus', null);
  const { dire, vue } = useAvis('avis', true);
  const surErreur = useCallback((e: string) => {
    if (e) dire(e, true);
  }, [dire]);
  const champsVus = GROUPES.flatMap((g) => (g.sections ?? []).filter((s) => admin || !s.admin).flatMap((s) => s.champs.filter((c) => admin || !c.admin)));
  const { lus, setLus, valeurs, setValeurs, poser: poserValeur, changes, corps, secret } = useFormParametres({ depart, champs: champsVus, surErreur });
  const groupes = GROUPES.filter((x) => admin || !x.admin).sort(adminEnBas);
  // Le groupe Logiciel n'existe que dans la fenêtre du logiciel Ovrane
  const logiciel = useModeLogiciel();
  // Le groupe du lien, sinon celui de la dernière visite ; inconnu, le premier
  const [groupe, setGroupe] = useState(() => {
    const c = voulu ?? repris('reglages:groupe', '');
    return c === 'compte' || c === 'apparence' || (logiciel && c === 'logiciel') || groupes.some((x) => x.cle === c) ? c : groupes[0].cle;
  });
  const [pieces, setPieces] = useState(() => repris<Piece[] | null>('reglages:pieces', null));
  useGarder('reglages', { lus, groupe, pieces });
  const [renomme, setRenomme] = useState<{ nom: string; nouveau: string } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const fichiers = useRef<HTMLInputElement>(null);

  const lirePieces = useCallback(() => {
    appeler<Piece[]>('/pieces-lettre').then(setPieces).catch((e) => dire(message(e), true));
  }, [dire]);
  useEffect(() => {
    if (groupe === 'documents') lirePieces();
  }, [groupe, lirePieces]);

  // Entreprises et Radar : leurs réglages, avec les composants de leur page
  const entreprises = useReglages('entreprises', REGLAGES, dire);
  // Entreprises : le même envoi de lui-même, sans avis quand tout va
  const { change: changeEntreprises, enregistrer: enregistrerEntreprises } = entreprises;
  const cleEntreprises = admin && changeEntreprises ? JSON.stringify(entreprises.valeurs) : '';
  const dernierEntreprises = useRef('');
  useEnvoiPose(useMemo(() => (cleEntreprises ? () => {
    // Le même envoi ne repart pas : un champ réécrit par le serveur ne boucle pas
    if (cleEntreprises === dernierEntreprises.current) return;
    dernierEntreprises.current = cleEntreprises;
    void enregistrerEntreprises(true);
  } : null), [cleEntreprises, enregistrerEntreprises]));
  const radar = useReglagesRadar({ actif: groupe === 'radar', fermer: rien, dire, relire: sansSuite, suivre: sansSuite });
  const [curseur, setCurseur] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (admin && groupe === 'entreprises') appeler<Record<string, number>>('/pipeline/curseur-collecte').then(setCurseur).catch((e) => dire(message(e), true));
  }, [admin, groupe, dire]);

  // Échap ferme la confirmation
  useEchap(() => {
    if (confirmation) setConfirmation(null);
  });

  // Les réglages s'enregistrent d'eux-mêmes ; les envois partent en file
  const file = useRef<Promise<unknown>>(Promise.resolve());
  const dernier = useRef('');
  const enregistrer = useCallback((envoi: Record<string, unknown>, avant: Record<string, unknown>) => {
    file.current = file.current.catch(() => undefined).then(async () => {
      const r = await appeler<Parametres & { rejeu_bannis?: { ecartees?: number }; rejeu_mails?: number }>('/parametres', { methode: 'PUT', corps: envoi });
      setLus(r);
      // La boîte d'envoi a changé : son état et son fournisseur se relisent
      if (Object.keys(envoi).some((k) => k.startsWith('boite_'))) void lireBoite(true);
      // Ce qui a changé pendant l'envoi reste ; le reste prend la forme du serveur
      setValeurs((v) => ({ ...r, ...Object.fromEntries(Object.entries(v).filter(([k, x]) => !egal(x, avant[k]))) }));
      // Mots bannis rejoués sur le stock : on le dit, sinon des offres disparaissent.
      const bannis = r.rejeu_bannis?.ecartees ? ` — mots bannis rejoués : ${r.rejeu_bannis.ecartees} offre(s) sortie(s) de la file` : '';
      // Mots-clés des tags rejoués sur la boîte : des mails changent de tag.
      const mails = r.rejeu_mails ? ` — ${r.rejeu_mails} mail(s) réétiqueté(s) par mots-clés` : '';
      if (bannis || mails) dire(`Réglages enregistrés${bannis + mails}.`);
    }).catch((e) => {
      // Refusé : le même envoi pourra repartir au prochain changement
      dernier.current = '';
      dire(`Enregistrement refusé : ${message(e)}`, true);
    });
  }, [dire, setLus, setValeurs]);
  // Un nombre vide ou hors de ses bornes attend d'être fini pour partir
  const pret = changes.every((c) => c.sorte !== 'nombre' || (valeurs[c.cle] !== '' && Number(valeurs[c.cle]) >= (c.min ?? -Infinity) && Number(valeurs[c.cle]) <= (c.max ?? Infinity)));
  // Une messagerie web tapée fige l'URL ; vidée, la détection la reprend
  const brut = corps();
  const url = 'boite_webmail' in brut ? String(brut.boite_webmail ?? '').trim() : null;
  const envoi = pret && changes.length ? JSON.stringify(url === null ? brut : { ...brut, boite_webmail: url, boite_webmail_auto: !url }) : '';
  useEnvoiPose(useMemo(() => (envoi ? () => {
    // Le même envoi ne repart pas : un champ réécrit par le serveur ne boucle pas
    if (envoi === dernier.current) return;
    dernier.current = envoi;
    enregistrer(JSON.parse(envoi), valeurs);
  } : null), [envoi, valeurs, enregistrer]));

  const pieceGeste = async (geste: () => Promise<unknown>, texte: string) => {
    try {
      await geste();
      dire(texte);
    } catch (e) {
      dire(message(e), true);
    }
    lirePieces();
  };
  const renommer = () => {
    if (!renomme) return;
    const { nom, nouveau } = renomme;
    setRenomme(null);
    if (!nouveau.trim() || nouveau.trim() === nom) return;
    void pieceGeste(() => appeler(`/pieces-lettre/${encodeURIComponent(nom)}/renommer`, { methode: 'POST', corps: { nom: nouveau.trim() } }), `${nom} renommé en ${nouveau.trim()}.`);
  };

  // Section à l'admin : sa marque, pas celle de ses réglages ; l'aide dessous
  const controle = (c: Champ, sectionAdmin?: boolean) => {
    const marque = c.admin && !sectionAdmin && <MarqueAdmin />;
    const poser = (v: unknown) => poserValeur(c.cle, v);
    const v = valeurs[c.cle];
    const id = `rg-${c.cle}`;
    if (c.sorte === 'inter') {
      return <Interrupteur key={c.cle} libelle={<>{c.libelle}{marque}</>} aide={c.aide} checked={!!v} onChange={(e) => poser(e.target.checked)} />;
    }
    if (c.sorte === 'nombre') {
      return (
        <label key={c.cle} className="reglage-n"><span>{c.libelle}{marque}{c.aide && <small className="aide-inter">{c.aide}</small>}</span>
          <input className="saisie" type="number" inputMode="numeric" min={c.min} max={c.max} value={String(v ?? '')} onChange={(e) => poser(e.target.value === '' ? '' : Number(e.target.value))} />
        </label>
      );
    }
    if (c.sorte === 'mots') {
      // Une saisie par tag ; le texte tapé ne redevient liste qu'à l'envoi.
      const mots = (v ?? {}) as Record<string, unknown>;
      return (
        <div key={c.cle} className="mots-f" role="group" aria-label={c.libelle}>
          <p className="aide-champ">{c.aide}</p>
          {MOTS_ETIQUETTES.map((t) => {
            const x = mots[t];
            return (
              <Champ key={t} pour={`${id}-${t}`} libelle={NATURES[t]} style={{ '--n': COULEURS_NATURE[t] } as React.CSSProperties}>
                <input id={`${id}-${t}`} className="saisie" placeholder="mots séparés par des virgules" maxLength={LIMITES.adresse} value={Array.isArray(x) ? x.join(', ') : String(x ?? '')}
                  onChange={(e) => poser({ ...mots, [t]: e.target.value })} />
              </Champ>
            );
          })}
        </div>
      );
    }
    let saisie: React.ReactNode;
    if (c.sorte === 'secret') {
      saisie = <SaisieSecrete id={id} pose={!!v} {...secret(c.cle)} />;
    } else if (c.sorte === 'choix' || c.sorte === 'modele') {
      const options = avecAbsent(c.sorte === 'choix' ? c.choix ?? [] : optionsModele(lus?.modeles ?? [], c.vide ?? 'Aucun'), String(v ?? ''));
      saisie = <select id={id} className="saisie" value={String(v ?? '')} onChange={(e) => poser(e.target.value)}>{options.map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>;
    } else if (c.sorte === 'texte_long') {
      saisie = <textarea id={id} className="saisie" rows={3} maxLength={LIMITES.consigne} value={String(v ?? '')} onChange={(e) => poser(e.target.value)} />;
    } else if (c.sorte === 'couleurs') {
      // Une couleur se choisit sans se taper ; le bouton disparaît au quatrième.
      const couleurs = (Array.isArray(v) ? v : []).map(String).slice(0, 4);
      saisie = (
        <div className="couleurs" id={id}>
          {couleurs.map((coul, n) => (
            <span key={n} className="couleur">
              <input type="color" value={coul} aria-label={`Couleur ${n + 1}`} onChange={(e) => poser(couleurs.map((x, i) => (i === n ? e.target.value : x)))} />
              <button type="button" title="Retirer cette couleur" aria-label={`Retirer la couleur ${n + 1}`} onClick={() => poser(couleurs.filter((_, i) => i !== n))}>×</button>
            </span>
          ))}
          {couleurs.length < 4 && <Action icone={ICONES.plus} onClick={() => poser([...couleurs, '#000091'])}>Couleur</Action>}
        </div>
      );
    } else {
      saisie = <input id={id} className="saisie" type="text" maxLength={LIMITES.adresse} placeholder={c.placeholder} value={c.sorte === 'liste' && Array.isArray(v) ? v.join(', ') : String(v ?? '')} onChange={(e) => poser(e.target.value)} />;
    }
    return (
      <Champ key={c.cle} pour={id} groupe={c.sorte === 'couleurs'} libelle={<>{c.libelle}{c.sorte !== 'couleurs' && marque}</>} aide={c.aide}>
        {saisie}
      </Champ>
    );
  };

  const piecesLettre = (
    <Champ groupe libelle="Fichiers de renfort" aide="Fichiers texte joints aux notes de chaque lettre : un carnet de projet, un README, des chiffres. Chacun est titré de son nom pour que le modèle cite sa source." className="pieces large">
      <div>
        <ul className="liste-f fichiers">
          {pieces === null && <li className="d">Lecture des pièces…</li>}
          {pieces?.length === 0 && <li className="d">Aucun fichier.</li>}
          {pieces?.map((p) => (
            <li key={p.nom}>
              {renomme?.nom === p.nom ? (
                <input className="saisie" autoFocus maxLength={LIMITES.ligne} aria-label={`Nouveau nom de ${p.nom}`} value={renomme.nouveau} onChange={(e) => setRenomme({ nom: p.nom, nouveau: e.target.value })}
                  onBlur={() => setRenomme(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') renommer();
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setRenomme(null);
                    }
                  }} />
              ) : <span className="mono" title={p.nom}>{p.nom}</span>}
              <span className="d">{poids(p.taille)}</span>
              <button type="button" className="mini" title="Renommer" aria-label={`Renommer ${p.nom}`} onClick={() => setRenomme({ nom: p.nom, nouveau: p.nom })}>✎</button>
              <button type="button" className="mini" title="Supprimer" aria-label={`Supprimer ${p.nom}`} onClick={() => setConfirmation({ sorte: 'piece', nom: p.nom })}>×</button>
            </li>
          ))}
        </ul>
        <Action icone={ICONES.televerser} onClick={() => fichiers.current?.click()}>Téléverser…</Action>
        <input ref={fichiers} type="file" accept=".md,.txt,.json,.csv,text/*" multiple hidden aria-label="Fichiers de renfort à téléverser"
          onChange={async (e) => {
            const choisis = [...(e.target.files ?? [])];
            e.target.value = '';
            for (const f of choisis) {
              // Lu en base64 sur le poste, rangé par le serveur dans la base sous ce compte.
              await pieceGeste(async () => appeler('/pieces-lettre', { methode: 'POST', corps: await televerser(f) }), `${f.name} téléversé.`);
            }
          }} />
      </div>
    </Champ>
  );

  // Mon compte, Apparence, Logiciel : groupes hors du serveur d'Illusion
  const g = GROUPES.find((x) => x.cle === groupe) ?? (groupe === 'logiciel' ? { cle: 'logiciel', titre: 'Logiciel' }
    : groupe === 'compte' ? { cle: 'compte', titre: 'Mon compte' } : { cle: 'apparence', titre: 'Apparence' });
  const apparence = useApparenceReglages({ actif: groupe === 'apparence', dire });
  // Compte, apparence et logiciel valent pour tout Ovrane ; puis Illusion
  const parties: [string, GroupeSommaire[]][] = [
    ['Ovrane', [{ cle: 'compte', titre: 'Mon compte' }, { cle: 'apparence', titre: 'Apparence' }, ...(logiciel ? [{ cle: 'logiciel', titre: 'Logiciel' }] : [])]],
    ['Illusion', groupes.map((x) => ({ cle: x.cle, titre: x.titre, admin: x.admin }))],
  ];
  // Tout s'enregistre seul : seule l'apparence garde son retour par défaut
  const pied = groupe === 'apparence' && <footer className="pied">{apparence.pied}</footer>;

  return (
    <Fenetre id="reglages" className="reglages-page" aria-label="Réglages" titrePrise="Glisser pour détacher les réglages">
      {confirmation?.sorte === 'piece' && (
        <Confirmer question={`Supprimer ${confirmation.nom} ?`} detail="Il ne servira plus, et la suppression ne se défait pas." action="Supprimer"
          onAnnuler={() => setConfirmation(null)} onConfirmer={() => {
            const nom = confirmation.nom;
            setConfirmation(null);
            void pieceGeste(() => appeler(`/pieces-lettre/${encodeURIComponent(nom)}`, { methode: 'DELETE' }), `${nom} supprimé.`);
          }} />
      )}
      <CadreReglages parties={parties} groupe={groupe} choisir={setGroupe} ouvert={!!voulu} titre={g.titre} admin={g.admin} aide={g.aide} pied={pied}>
        {groupe === 'compte' ? <ReglagesCompte dire={dire} /> : groupe === 'apparence' ? apparence.corps : groupe === 'logiciel' ? <ReglagesLogiciel dire={dire} /> : groupe === 'entreprises' ? (
          <>
            <SectionFiche titre={<>Collecte Sirene<MarqueAdmin /></>}><CorpsReglages champs={COLLECTE} r={entreprises} aide={prochainePage(curseur)} /></SectionFiche>
            <SectionFiche titre={<>Parser<MarqueAdmin /></>}><CorpsReglages champs={PARSER} r={entreprises} /></SectionFiche>
            <SectionFiche titre={<>Audit<MarqueAdmin /></>}><CorpsReglages champs={AUDIT} r={entreprises} /></SectionFiche>
          </>
        ) : groupe === 'radar' ? (
          <>
            <SectionFiche titre="Recherches">{radar.onglet.corps}</SectionFiche>
            {admin && radar.admin.corps}
          </>
        ) : !lus ? <p className="aide-groupe">Lecture des réglages…</p> : (
          <>
            {(g.sections ?? []).filter((s) => admin || !s.admin).sort(adminEnBas).map((s) => {
              const vus = s.champs.filter((c) => admin || !c.admin);
              return (
                <Fragment key={s.titre}>
                  <SectionFiche titre={<>{s.titre}{s.admin && <MarqueAdmin />}</>}>
                    {vus.filter((c) => !c.admin).map((c) => controle(c, s.admin))}
                    {s.pieces && piecesLettre}
                    {vus.filter((c) => c.admin).map((c) => controle(c, s.admin))}
                  </SectionFiche>
                  {/* Sous la boîte d'envoi : sa connexion, puis l'adresse qui reçoit */}
                  {s.boite && <BoiteEnvoi dire={dire} />}
                  {s.boite && !!lus.adresses_facade && <GenererRegles dire={dire} />}
                </Fragment>
              );
            })}
          </>
        )}
      </CadreReglages>
      {vue}
    </Fenetre>
  );
}

