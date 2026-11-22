'use client';

import './reglages.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appeler, televerser } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Fenetre } from '../../dock/Dock';
import { Confirmer, MarqueAdmin } from '../../dock/Panneau';

import { NOM_LAPIS, type ProprietesPage } from '../liste';
import { FENETRES_REGLAGES, useApparenceReglages } from './apparence';
import { ReglagesLogiciel } from './logiciel';
import { useModeLogiciel } from '@/features/logiciel/contexte';
import { useEchap, useGeste } from '../commun';
import { FONDS } from '../documents/commun';
import { COULEURS_NATURE, GenererRegles, MOTS_ETIQUETTES, NATURES } from '../mails/panneaux';
import { AUDIT, COLLECTE, PARSER, REGLAGES, prochainePage } from '../entreprises';
import { CorpsReglages, PiedReglages, useReglages } from '../collecte/fiches';
import { useOngletReglages as useReglagesRadar } from '../lapis';
import { useFormParametres } from './useFormParametres';
import { TitreGroupe } from '../../elements/Menu';
import { Action } from '../../elements/Action';
import { Champ, Interrupteur, SectionFiche } from '../../elements/Champ';
import { ICONES } from '../../elements/icones';
import { SaisieSecrete } from '../../elements/Champ';
import { useAvis } from '../../elements/Avis';
import { avecAbsent, message, optionsModele } from '../../elements/format';
import { CorpsGroupes, PiedGroupe, Rubrique } from '../../elements/Groupes';
import { PageDock } from '../../activite/PageDock';

type Parametres = Record<string, unknown> & { modeles: { nom: string; modele?: string }[] };
type Sorte = 'inter' | 'nombre' | 'texte' | 'liste' | 'secret' | 'choix' | 'modele' | 'texte_long' | 'couleurs' | 'mots';
type Champ = { cle: string; libelle: string; sorte: Sorte; aide?: string; admin?: boolean; choix?: [string, string][]; vide?: string; min?: number; max?: number };
type Section = { titre: string; champs: Champ[]; admin?: boolean; pieces?: boolean };
type Groupe = { cle: string; titre: string; aide?: string; admin?: boolean; sections?: Section[] };
type Piece = { nom: string; taille: number };
type Confirmation = { sorte: 'piece'; nom: string } | null;

const poids = (o: number) => (o < 1024 ? `${o} o` : `${(o / 1024).toFixed(1).replace('.', ',')} Ko`);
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
        { cle: 'candidature_rejeu', libelle: 'Rejouer le chemin appris', sorte: 'inter', aide: 'Clics, dépôt et réponses déjà connues partent sans le modèle. Coupé, le modèle pilote tout et rien n’est appris.' },
        { cle: 'creer_fiches', libelle: 'Créer la fiche entreprise', sorte: 'inter', aide: "Une candidature envoyée fabrique la fiche de l'employeur, puis le parser part dessus." },
      ] },
      { titre: 'Serveur', admin: true, champs: [
        { cle: 'candidature_tours', libelle: 'Tours de modèle', sorte: 'nombre', admin: true, min: 1, max: 100, aide: 'Tours de modèle avant abandon sur un formulaire.' },
        { cle: 'guichets', libelle: 'Guichets du serveur', sorte: 'nombre', admin: true, min: 1, aide: 'Candidatures menées en même temps sur le serveur, tous comptes confondus.' },
        { cle: 'candidatures_par_jour', libelle: 'Candidatures par jour et par compte', sorte: 'nombre', admin: true, min: 0, aide: '0 : sans limite.' },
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
  { cle: 'appels', titre: 'Appels',
    aide: "Les appels transcrits en direct par AssemblyAI, chaque voix séparée, puis analysés. AssemblyAI facture à la durée de la session ; seul le texte est gardé, jamais l'audio.",
    sections: [{ titre: 'RUBY', champs: [
      { cle: 'ruby_cle', libelle: 'Clé AssemblyAI', sorte: 'secret', aide: 'Sur assemblyai.com : 50 $ offerts à l’inscription.' },
      { cle: 'ruby_modele_parole', libelle: 'Modèle de transcription', sorte: 'choix', choix: [['universal-streaming-multilingual', 'Multilingual · 0,15 $/h'], ['universal-3-6-pro', '3.6 Pro · 0,45 $/h']],
        aide: 'Multilingual : français, anglais, espagnol, allemand, italien, portugais. 3.6 Pro : plus précis sur un haut-parleur de téléphone. Séparer les voix ajoute 0,12 $/h.' },
      { cle: 'ruby_modele', libelle: "Modèle de l'analyse", sorte: 'modele', admin: true, vide: 'Aucun : celui des mails' },
    ] }] },
  { cle: 'mails', titre: 'Mails',
    sections: [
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
    ] },
];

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
  const { lus, valeurs, poser: poserValeur, changes, corps, secret, reprendre } = useFormParametres({ depart, champs: champsVus, surErreur });
  const groupes = GROUPES.filter((x) => admin || !x.admin);
  // Le groupe Logiciel n'existe que dans la fenêtre du logiciel Ovrane
  const logiciel = useModeLogiciel();
  // Le groupe du lien, sinon celui de la dernière visite ; inconnu, le premier
  const [groupe, setGroupe] = useState(() => {
    const c = voulu ?? repris('reglages:groupe', '');
    return c === 'apparence' || (logiciel && c === 'logiciel') || groupes.some((x) => x.cle === c) ? c : groupes[0].cle;
  });
  const [pieces, setPieces] = useState(() => repris<Piece[] | null>('reglages:pieces', null));
  useGarder('reglages', { lus, groupe, pieces });
  const [renomme, setRenomme] = useState<{ nom: string; nouveau: string } | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const { occupe, geste } = useGeste((t) => dire(`Enregistrement refusé : ${t}`, true));
  const fichiers = useRef<HTMLInputElement>(null);

  const lirePieces = useCallback(() => {
    appeler<Piece[]>('/pieces-lettre').then(setPieces).catch((e) => dire(message(e), true));
  }, [dire]);
  useEffect(() => {
    if (groupe === 'documents') lirePieces();
  }, [groupe, lirePieces]);

  // Entreprises et Radar : leurs réglages, avec les composants de leur page
  const entreprises = useReglages('entreprises', REGLAGES, dire);
  const radar = useReglagesRadar({ actif: groupe === 'radar', fermer: rien, dire, relire: sansSuite, suivre: sansSuite });
  const [curseur, setCurseur] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (admin && groupe === 'entreprises') appeler<Record<string, number>>('/pipeline/curseur-collecte').then(setCurseur).catch((e) => dire(message(e), true));
  }, [admin, groupe, dire]);

  // Échap ferme la confirmation
  useEchap(() => {
    if (confirmation) setConfirmation(null);
  });

  const libelles = changes.map((c) => c.libelle);

  const enregistrer = () => {
    const envoi = corps();
    if (!Object.keys(envoi).length) return;
    return geste(async () => {
      const r = await appeler<Parametres & { rejeu_bannis?: { ecartees?: number }; rejeu_mails?: number }>('/parametres', { methode: 'PUT', corps: envoi });
      reprendre(r);
      // Mots bannis rejoués sur le stock : on le dit, sinon des offres disparaissent.
      const bannis = r.rejeu_bannis?.ecartees ? ` — mots bannis rejoués : ${r.rejeu_bannis.ecartees} offre(s) sortie(s) de la file` : '';
      // Mots-clés des tags rejoués sur la boîte : des mails changent de tag.
      const mails = r.rejeu_mails ? ` — ${r.rejeu_mails} mail(s) réétiqueté(s) par mots-clés` : '';
      dire(`Réglages enregistrés${bannis + mails || ' — les lots les reprennent aussitôt'}.`);
    });
  };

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

  const controle = (c: Champ) => {
    const marque = c.admin && <MarqueAdmin />;
    const poser = (v: unknown) => poserValeur(c.cle, v);
    const v = valeurs[c.cle];
    const id = `rg-${c.cle}`;
    if (c.sorte === 'inter') {
      return <Interrupteur key={c.cle} libelle={<>{c.libelle}{marque}</>} title={c.aide} checked={!!v} onChange={(e) => poser(e.target.checked)} />;
    }
    if (c.sorte === 'nombre') {
      return (
        <label key={c.cle} className="reglage-n" title={c.aide}><span>{c.libelle}{marque}</span>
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
                <input id={`${id}-${t}`} className="saisie" placeholder="mots séparés par des virgules" value={Array.isArray(x) ? x.join(', ') : String(x ?? '')}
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
      saisie = <textarea id={id} className="saisie" rows={3} value={String(v ?? '')} onChange={(e) => poser(e.target.value)} />;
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
      saisie = <input id={id} className="saisie" type="text" value={c.sorte === 'liste' && Array.isArray(v) ? v.join(', ') : String(v ?? '')} onChange={(e) => poser(e.target.value)} />;
    }
    return (
      <Champ key={c.cle} pour={id} groupe={c.sorte === 'couleurs'} titre={c.sorte === 'couleurs' ? undefined : c.aide} libelle={<>{c.libelle}{c.sorte !== 'couleurs' && marque}</>}
        aide={c.sorte === 'liste' || c.sorte === 'texte_long' || c.sorte === 'couleurs' ? c.aide : undefined}>
        {saisie}
      </Champ>
    );
  };

  const piecesLettre = (
    <Champ groupe libelle="Fichiers de renfort" aide="Fichiers texte joints aux notes de chaque lettre : un carnet de projet, un README, des chiffres. Chacun est titré de son nom pour que le modèle cite sa source." className="pieces">
      <ul className="liste-f fichiers">
        {pieces === null && <li className="d">Lecture des pièces…</li>}
        {pieces?.length === 0 && <li className="d">Aucun fichier.</li>}
        {pieces?.map((p) => (
          <li key={p.nom}>
            {renomme?.nom === p.nom ? (
              <input className="saisie" autoFocus aria-label={`Nouveau nom de ${p.nom}`} value={renomme.nouveau} onChange={(e) => setRenomme({ nom: p.nom, nouveau: e.target.value })}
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
    </Champ>
  );

  // Apparence et Logiciel, des groupes de la grande fenêtre hors du serveur
  const g = GROUPES.find((x) => x.cle === groupe) ?? (groupe === 'logiciel' ? { cle: 'logiciel', titre: 'Logiciel' } : { cle: 'apparence', titre: 'Apparence' });
  const apparence = useApparenceReglages({ actif: groupe === 'apparence', dire });

  return (
    <Fenetre id="reglages" className="reglages-page" titrePrise="Glisser pour détacher les réglages">
      <div className="outils">
        <TitreGroupe titre={g.titre} />
      </div>
      {confirmation?.sorte === 'piece' && (
        <Confirmer question={`Supprimer ${confirmation.nom} ?`} detail="Il ne servira plus, et la suppression ne se défait pas." action="Supprimer"
          onAnnuler={() => setConfirmation(null)} onConfirmer={() => {
            const nom = confirmation.nom;
            setConfirmation(null);
            void pieceGeste(() => appeler(`/pieces-lettre/${encodeURIComponent(nom)}`, { methode: 'DELETE' }), `${nom} supprimé.`);
          }} />
      )}
      <CorpsGroupes nav={<>
          <Rubrique actif={groupe === 'apparence'} onClick={() => setGroupe('apparence')}>Apparence</Rubrique>
          {logiciel && <Rubrique actif={groupe === 'logiciel'} onClick={() => setGroupe('logiciel')}>Logiciel</Rubrique>}
          {groupes.map((x) => <BoutonGroupe key={x.cle} g={x} courant={groupe} choisir={setGroupe} />)}
      </>}>
        <div className="groupe-contenu">
          {groupe === 'apparence' ? <div className="defile">{apparence.corps}</div> : groupe === 'logiciel' ? (
            <div className="defile"><ReglagesLogiciel dire={dire} /></div>
          ) : groupe === 'entreprises' ? (
            <div className="defile">
              <div className="form-colonnes">
                <div className="colonne-f"><SectionFiche titre={<>Collecte Sirene<MarqueAdmin /></>}><CorpsReglages champs={COLLECTE} r={entreprises} aide={prochainePage(curseur)} /></SectionFiche></div>
                <div className="colonne-f"><SectionFiche titre={<>Parser<MarqueAdmin /></>}><CorpsReglages champs={PARSER} r={entreprises} /></SectionFiche></div>
                <div className="colonne-f"><SectionFiche titre={<>Audit<MarqueAdmin /></>}><CorpsReglages champs={AUDIT} r={entreprises} /></SectionFiche></div>
              </div>
            </div>
          ) : groupe === 'radar' ? (
            <div className="defile">
              <div className="form-colonnes">
                <div className="colonne-f"><SectionFiche titre="Recherches">{radar.onglet.corps}</SectionFiche></div>
                {admin && <div className="colonne-f">{radar.admin.corps}</div>}
              </div>
            </div>
          ) : !lus ? <p className="aide-groupe">Lecture des réglages…</p> : (
            <div className="defile">
              {g.aide && <p className="aide-groupe">{g.aide}</p>}
              <div className="form-colonnes">
                {groupe === 'mails' && !!lus.adresses_facade && <GenererRegles dire={dire} />}
                {(g.sections ?? []).filter((s) => admin || !s.admin).map((s) => (
                  <div key={s.titre} className="colonne-f">
                    <SectionFiche titre={<>{s.titre}{s.admin && <MarqueAdmin />}</>}>
                      {s.champs.filter((c) => admin || !c.admin).map(controle)}
                      {s.pieces && piecesLettre}
                    </SectionFiche>
                  </div>
                ))}
              </div>
            </div>
          )}
          {groupe === 'apparence' ? (
            <footer className="f-pied">{apparence.pied}</footer>
          ) : groupe === 'entreprises' ? (
            <footer className="f-pied"><PiedReglages r={entreprises} /></footer>
          ) : groupe !== 'radar' && groupe !== 'logiciel' && (
            <PiedGroupe libelles={libelles} disabled={!libelles.length || occupe} onClick={() => enregistrer()} />
          )}
        </div>
      </CorpsGroupes>
      {vue}
    </Fenetre>
  );
}

function BoutonGroupe({ g, courant, choisir }: { g: Groupe; courant: string; choisir: (c: string) => void }) {
  return <Rubrique actif={g.cle === courant} onClick={() => choisir(g.cle)}>{g.titre}</Rubrique>;
}

