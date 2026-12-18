'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { appeler, telecharger } from '../../api';
import { usePanneau, useVues } from '../../dock/Dock';
import { AuPied, Confirmer, MarqueAdmin, Panneau, type Elements, type Onglet } from '../../dock/Panneau';
import { initialesDe } from '../../partage/FicheEntreprise';
import { ongletAjoutCompetence, ongletFicheOffre, type DemandeAjout } from '../../partage/FicheOffre';
import { ApercuPage, Couleurs, FONDS, ListeFichiers, RELAIS, court, poids, useFichiers, type Fichier } from './commun';
import { MODELE_VIDE, VIDES, clePiece, etatPiece, type Documents, type Filtres, type Formulaire, type Genre, type Modele, type NomAtelier, type Parametres, type Production } from './index';
import { duree, useEnvoiPose } from '../commun';
import { Action } from '../../elements/Action';
import { Champ, Interrupteur, ChampSaisie, ChampListe, ChampZone, SectionFiche, LibelleValeur, LIMITES } from '../../elements/Champ';
import { ChoixCherche } from '../../elements/Menu';
import { ICONES } from '../../elements/icones';
import { message, nomFichier, quand, sansJson } from '../../elements/format';

const LANGUES = ['fr', 'en', 'de', 'es', 'it', 'pt', 'nl'];
const STATUTS: Record<string, string> = {
  POSTULEE: 'Envoyée', PRETE: 'Prête, pas encore déposée', A_LA_MAIN: 'À faire à la main', ECHEC: 'Échec', INADAPTEE: 'Inadaptée',
  IGNOREE: 'Écartée', EN_COURS: 'En cours',
};
const REPONSES: Record<string, string> = { positive: 'réponse positive', refus: 'refus', reponse: 'réponse reçue' };
// Ce que « Créer document » propose, un par genre de la galerie
const CREABLES: [Genre, string][] = [['cv', 'CV'], ['lettre', 'Lettre'], ['spontanes', 'Modèle de CV spontané']];
// Les choix de la fenêtre Filtres : ce que montre la galerie, et les essais
const ESSAIS = [{ cle: '', libelle: 'Tous' }, { cle: 'non', libelle: 'Sans les essais' }, { cle: 'oui', libelle: 'Essais seuls' }];
const hexa = (v?: string) => /^#[0-9a-f]{3,8}$/i.test(v ?? '');

// Éléments, puis sous-fenêtres en onglets ; ajout de compétence avec objet
export function PanneauDocuments({ d }: { d: Documents }) {
  const { onglet, ouvrir, estOuvert } = usePanneau();
  const ouverts = useVues().vues[0].objets;
  // L'ajout d'une compétence, et l'élément où revenir ensuite
  const [demande, setDemande] = useState<{ ajout: DemandeAjout; sorte: string; objet: string } | null>(null);
  // Panneau refermé, sans fenêtre en plus qui le montre : l'ajout s'oublie
  const oublie = onglet === null && !estOuvert('ajout-competence');
  useEffect(() => {
    if (oublie) setDemande(null);
  }, [oublie]);
  const ajouter = (ajout: DemandeAjout, sorte: string, objet: string) => {
    setDemande({ ajout, sorte, objet });
    ouvrir('ajout-competence');
  };
  const elements: Elements = {
    fiche: (cle) => {
      const p = d.piece(cle);
      return p ? {
        cle: 'fiche', titre: `${p.nature === 'cv' ? 'CV' : 'Lettre'} · ${court(p.entreprise || '—', 14)}`, label: `Fiche de fabrication · ${p.entreprise || '—'}`,
        corps: <FichePiece p={p} d={d} ajouter={(dm) => ajouter(dm, 'fiche', cle)} />,
        pastille: { initiales: initialesDe(p.entreprise || p.poste || '—'), classe: etatPiece(p)[1] },
      } : null;
    },
    'fiche-offre': (c) => ongletFicheOffre(c, { ajouterAuProfil: (dm) => ajouter(dm, 'fiche-offre', c) }),
    // Un modèle renommé garde sa fenêtre : la fiche ne disparaît pas sans nom
    spontane: (nom) => {
      const m = d.parametres?.cv_spontanes?.find((x) => x.nom === nom);
      const classe = m?.cv ? 'ep-envoi' : 'ep-neutre';
      return {
        cle: 'spontane', titre: `Modèle ${court(nom, 14)}`, label: `Modèle de CV spontané · ${nom}`,
        pastille: { initiales: initialesDe(nom), classe },
        corps: (
          <div className="docs-fiche">
            <TeteFiche sorte="spontane" objet={nom} classe={classe} titre={nom}
              sous={<><span className="df-ent">Modèle spontané</span><span className={`eo ${classe}`}>{m?.cv ? 'Bâti' : 'À bâtir'}</span></>} />
            <div className="df-corps">
              {d.parametres ? <FicheModele depart={m} d={d} enregistre={(n) => n !== nom && ouvrir('spontane', n)} /> : <p className="texte-f" aria-busy>Lecture du modèle…</p>}
            </div>
          </div>
        ),
        pied: !!d.parametres,
      };
    },
  };
  const cv = useOngletFabrication(d, 'constructeur');
  const lettre = useOngletFabrication(d, 'lettre');
  const reglages = useOngletReglages(d, estOuvert('reglages'), estOuvert('admin'));
  // Poste et profil, communs aux trois documents, tenus par les deux formulaires
  const f = d.formulaires.constructeur;
  // Un seul onglet pour créer : le document choisi en tête, son formulaire dessous
  const fabrique = d.creation === 'cv' ? cv : d.creation === 'lettre' ? lettre : {
    corps: <FicheModele key={d.vierge} depart={MODELE_VIDE} commun={{ profil: f.profil, poste: f.poste }} d={d} enregistre={(nom) => { d.viderModele(); ouvrir('spontane', nom); }} />, pied: true,
  };
  const creer: Onglet = {
    cle: 'creer-document', titre: 'Créer document', groupe: 'creer',
    corps: (
      <>
        <ChampListe id="creer-genre" libelle="Document" value={d.creation} onChange={(e) => d.setCreation(e.target.value as Genre)}>
          {CREABLES.map(([g, nom]) => <option key={g} value={g}>{nom}</option>)}
        </ChampListe>
        <ChampSaisie id="creer-poste" titre="Repris en tête du CV. Vide : celui du profil." libelle="Poste visé" value={f.poste} onChange={(e) => d.changerFormulaire('constructeur', { poste: e.target.value })} />
        <ChampListe id="creer-profil" libelle="Profil du candidat" value={f.profil} required onChange={(e) => d.changerFormulaire('constructeur', { profil: e.target.value })}>
          <option value="">— choisir un profil —</option>
          {d.profils.map((p) => <option key={p} value={p}>{sansJson(p)}</option>)}
        </ChampListe>
        {fabrique.corps}
      </>
    ),
    pied: fabrique.pied,
  };
  // Un filtre par ligne ; ceux des pièces grisés sous CV spontanés
  const { genre, filtres, options } = d;
  const spontanes = genre === 'spontanes';
  const filtrer = (cle: keyof Filtres, valeur: string) => d.setFiltres({ ...filtres, [cle]: valeur });
  // « Tous », puis chaque valeur, la choisie même disparue
  const liste = (cle: 'profil' | 'fond_mode', libelle: string) => (
    <ChoixCherche id={`filtre-${cle}`} libelle={libelle} valeur={filtres[cle]} disabled={spontanes} choisir={(v) => filtrer(cle, v)}
      options={[{ valeur: '', nom: 'Tous' }, ...[...new Set([...options[cle], ...(filtres[cle] ? [filtres[cle]] : [])])].map((v) => ({ valeur: v, nom: cle === 'profil' ? sansJson(v) : v }))]} />
  );
  const ongletFiltres: Onglet = {
    cle: 'filtres', titre: 'Filtres', label: 'Filtres des documents', groupe: 'filtres',
    corps: (
      <div className="docs-f section-f">
        {liste('profil', 'Profil')}
        {liste('fond_mode', 'Fond')}
        <ChampSaisie id="filtre-depuis" libelle="Depuis" type="date" value={filtres.depuis} disabled={spontanes} onChange={(e) => filtrer('depuis', e.target.value)} />
        <ChoixCherche id="filtre-essai" libelle="Essais" valeur={filtres.essai} disabled={spontanes} choisir={(v) => filtrer('essai', v)}
          options={ESSAIS.map((o) => ({ valeur: o.cle, nom: o.libelle }))} />
      </div>
    ),
    // Chaque filtre revient à « Tous » ; la recherche de la rangée reste
    pied: (
      <Action disabled={!d.nFiltres} title={d.nFiltres ? undefined : 'Aucun filtre posé'} onClick={() => d.setFiltres({ ...VIDES, q: filtres.q })}>
        Tout voir
      </Action>
    ),
  };
  const objets =Object.keys(elements).filter((c) => ouverts[c] !== undefined && elements[c](ouverts[c])).length + (demande ? 1 : 0);
  // Deux objets ouverts : un onglet de geste ne reste que s'il est ouvert
  const peu = objets <= 1;
  const voulu = (o: Onglet, montre: boolean) => (montre || estOuvert(o.cle) ? [o] : []);
  const onglets: Onglet[] = [
    ...(demande ? [ongletAjoutCompetence(demande.ajout, (texte) => {
      setDemande(null);
      if (texte) {
        d.dire(texte);
        // La puce change de camp sous les yeux : « manquante ici, ajoutée depuis »
        d.marquerAjoutee(demande.ajout.cle, demande.ajout.competence);
      }
      ouvrir(demande.sorte, demande.objet);
    })] : []),
    // L'onglet Filtres n'est là que tant qu'il est ouvert, comme dans Offres
    ...voulu(ongletFiltres, false),
    ...voulu(creer, peu),
    ...(d.admin ? voulu(reglages.admin, peu) : []),
    ...voulu(reglages.onglet, peu),
  ];
  return <Panneau elements={elements} onglets={onglets} />;
}

// En-tête d'une fiche : titre et sous-titre, voisines, croix
function TeteFiche({ sorte, objet, classe, titre, sous }: { sorte: string; objet: string; classe: string; titre: string; sous: React.ReactNode }) {
  const { ouvrir } = usePanneau();
  // Précédente ou suivante : la vignette voisine dans la galerie montrée
  const voisine = (pas: number) => {
    const vignettes = [...document.querySelectorAll<HTMLElement>('[data-fen=galerie] [data-ouvre][data-objet]')];
    const i = vignettes.findIndex((v) => v.dataset.ouvre === sorte && v.dataset.objet === objet);
    const v = i < 0 ? undefined : vignettes[i + pas];
    if (!v?.dataset.ouvre || !v.dataset.objet) return;
    v.scrollIntoView({ block: 'nearest' });
    ouvrir(v.dataset.ouvre, v.dataset.objet);
  };
  return (
    <div className={`fe-tete ${classe}`}>
      <div className="fe-titre">
        <h3 title={titre}>{titre}</h3>
        <div className="fe-meta">{sous}</div>
      </div>
      <div className="fe-nav">
        <button type="button" className="f-btn fe-haut" title="Précédente" aria-label="Fiche précédente" onClick={() => voisine(-1)}>{ICONES.suite}</button>
        <button type="button" className="f-btn" title="Suivante" aria-label="Fiche suivante" onClick={() => voisine(1)}>{ICONES.suite}</button>
      </div>
    </div>
  );
}

// Fiche d'une pièce, une par fenêtre : ses gestes sous l'en-tête
function FichePiece({ p, d, ajouter }: { p: Production; d: Documents; ajouter: (dm: DemandeAjout) => void }) {
  const { ouvrir, fermer } = usePanneau();
  const [confirmer, setConfirmer] = useState(false);
  const lien = `${RELAIS}/productions/${p.candidature}/${p.nature}`;
  const [etat, classe] = etatPiece(p);
  const exporter = () => {
    const nom: NomAtelier = p.nature === 'cv' ? 'constructeur' : 'lettre';
    const couleurs = [p.fond_accent, p.fond_secondaire].filter((c): c is string => /^#[0-9a-f]{6}$/i.test(c ?? ''));
    const repris: Partial<Formulaire> = {
      ...(d.profils.includes(p.profil) ? { profil: p.profil } : {}), ...(p.offre_reelle && p.url ? { offre: p.url } : {}),
      ...(p.poste ? { poste: p.poste } : {}), ...(p.entreprise ? { entreprise: p.entreprise } : {}),
      ...(nom === 'constructeur' && couleurs.length ? { palette: couleurs } : {}),
    };
    const n = Object.keys(repris).length;
    if (!n) return d.dire('Rien à reprendre : cette pièce ne porte aucun paramètre réutilisable.', true);
    d.changerFormulaire(nom, repris);
    d.dire(`${n} paramètre(s) repris dans « Créer document » — il ne reste qu'à relancer.`);
    d.setCreation(nom === 'constructeur' ? 'cv' : 'lettre');
    ouvrir('creer-document');
  };
  const supprimer = async () => {
    // La fiche supprime sa pièce, pas la sélection de la galerie
    if (await d.supprimer([p])) fermer();
  };
  // Le tirage, deux par rangée : fond, structure, accent, secondaire, police, photo
  const tirage = ([['fond_mode', 'Fond'], ['fond_structure', 'Structure'], ['fond_accent', 'Accent'], ['fond_secondaire', 'Secondaire'], ['fond_famille', 'Police'], ['fond_photo', 'Photo']] as const)
    .filter(([c]) => p[c]);
  const ligne = ([c, lib]: (typeof tirage)[number]) => (
    <LibelleValeur key={c} as="li" libelle={lib}>{c === 'fond_photo' ? <span className="d">{p[c] === 'True' ? 'oui' : 'non'}</span>
        : hexa(p[c]) ? <span className="d mono"><i className="pastille petite" style={{ background: p[c] }} />{p[c]}</span> : <span className="d">{p[c]}</span>}</LibelleValeur>
  );
  const donne = `${STATUTS[p.statut] ?? p.statut}${p.statut === 'POSTULEE' && !p.reponse ? ' · pas encore de réponse' : ''}`;
  const puces = (liste: string[], classe = '') => (liste.length ? <div className="puces">{liste.map((c) => <span key={c} className={`puce${classe}`}>{c}</span>)}</div> : <span className="aide-champ">—</span>);
  return (
    <div className="docs-fiche">
      {confirmer && (
        <Confirmer question={p.nature === 'cv' ? 'Supprimer ce CV ?' : 'Supprimer cette lettre ?'} action="Supprimer"
          detail={p.offre_reelle ? 'Le fichier part, la candidature envoyée reste.' : "Bâti sans annonce : rien d'autre n'en dépend."}
          onAnnuler={() => setConfirmer(false)} onConfirmer={supprimer} />
      )}
      <TeteFiche sorte="fiche" objet={clePiece(p)} classe={classe} titre={p.poste || '(sans intitulé)'}
        sous={<><span className="df-ent">{p.entreprise || '—'}</span><span className={`eo ${classe}`}>{etat}</span></>} />
      <div className="df-actions">
        <Action plein icone={ICONES.telecharger} onClick={() => telecharger(`/productions/${p.candidature}/${p.nature}`).catch((e) => d.dire(message(e), true))}>Télécharger</Action>
        <Action rouge icone={ICONES.supprimer} aria-haspopup="dialog" onClick={() => setConfirmer(true)}>Supprimer</Action>
      </div>
      <div className="df-corps docs-f">
        <div className="df-apercu">
          {p.apercu ? (
            <a href={lien} target="_blank" rel="noopener noreferrer" className="grande" title="Ouvrir le fichier">
              <ApercuPage src={`${lien}/apercu?v=${encodeURIComponent(p.nom || p.date)}`} alt={`Aperçu ${p.nature === 'cv' ? 'du CV' : 'de la lettre'}`} />
            </a>
          ) : (
            <div className={`page grande${p.nature === 'lettre' ? ' lettre' : ''}`} style={{ ['--t' as string]: p.fond_accent || '#6E8FFE' }} role="img"
              aria-label="Pas d'aperçu : cette pièce est antérieure à la capture faite à l'export."><span className="format">{p.format || '?'}</span></div>
          )}
        </div>
        <SectionFiche titre="Pièce">
          <ul className="liste-f">
            <LibelleValeur as="li" libelle="Fichier"><span className="d mono" title={p.nom}>{p.nom}</span></LibelleValeur>
            {p.octets > 0 && <LibelleValeur as="li" libelle="Taille" d>{poids(p.octets)}</LibelleValeur>}
            <LibelleValeur as="li" libelle="Offre">{p.offre_reelle
              ? <button type="button" className="d lien" aria-haspopup="dialog" data-ouvre="fiche-offre" data-objet={p.offre} onClick={() => ouvrir('fiche-offre', p.offre)}>Voir la fiche de poste</button>
              : <span className="d">aucune annonce : bâti sans lien</span>}</LibelleValeur>
            <LibelleValeur as="li" libelle="Profil"><span className="d mono">{nomFichier(p.profil_chemin || p.profil) || '—'}</span></LibelleValeur>
            <LibelleValeur as="li" libelle="Fabriquée le" d>{quand(p.date)}{p.fabrication_s ? ` · en ${Math.round(p.fabrication_s)} s` : ''}</LibelleValeur>
            <LibelleValeur as="li" libelle="Ce qu&apos;elle a donné" d>{p.essai ? 'Essai de mise en page' : donne}
              {p.reponse && <> · <span className="t-rep">{REPONSES[p.reponse] ?? p.reponse}</span></>}{p.liens_suivis ? ` · ${p.clics} clic(s) sur ses liens` : ''}</LibelleValeur>
          </ul>
        </SectionFiche>
        <div className="section-f">
          <div className="df-cap">
            <h3>Mise en page</h3>
            <Action icone={ICONES.exporter} txt title="Reprend le profil, l'offre et la palette de cette pièce dans « Créer document »" onClick={exporter}>Exporter les paramètres</Action>
          </div>
          {tirage.length > 0 && <ul className="liste-f df-mise">{tirage.map(ligne)}</ul>}
        </div>
        {(p.retenues.length > 0 || p.manquantes.length > 0 || p.implicites.length > 0) && (
          <SectionFiche titre="Compétences">
            <div className="df-comp">
              <span className="lib-champ">Retenues</span>
              {puces(p.retenues)}
              <span className="lib-champ">Manquantes</span>
              {p.manquantes.length ? (
                <div className="puces">{p.manquantes.map((c) => (p.ajoutees.includes(c)
                  ? <span key={c} className="puce ajoutee" title="Manquante sur cette candidature-là, ajoutée au profil depuis : les suivantes la trouveront.">{c}<b>✓</b></span>
                  : <button key={c} type="button" className="puce" title={`Ajouter « ${c} » au profil`} aria-haspopup="dialog"
                    onClick={() => ajouter({ cle: p.offre, competence: c, profil: p.profil })}>{c}<b>+</b></button>))}</div>
              ) : <span className="aide-champ">—</span>}
              <span className="lib-champ">Sous-entendues</span>
              {puces(p.implicites, ' implicite')}
            </div>
          </SectionFiche>
        )}
      </div>
    </div>
  );
}

// Atelier de la brique : champs, Exécuter devenu Arrêter, état du lancement
function useOngletFabrication(d: Documents, nom: NomAtelier): Pick<Onglet, 'corps' | 'pied'> {
  const f = d.formulaires[nom];
  const etat = d.etats[nom];
  const changer = (champs: Partial<Formulaire>) => d.changerFormulaire(nom, champs);
  const cv = nom === 'constructeur';
  const motif = f.profil ? '' : 'Profil du candidat est obligatoire';
  const lancer = () => {
    if (!etat?.en_cours && motif) return d.dire(`Impossible de lancer : ${motif}.`, true);
    void d.executer(nom);
  };
  const id = (c: string) => `${nom}-${c}`;
  const bascule = (c: 'deja_postule' | 'essai' | 'silencieux', libelle: string, aide: string, admin = false, inactif = false) => (
    <Interrupteur className={inactif ? 'inactif' : undefined} title={aide} libelle={<>{libelle}{admin && <MarqueAdmin />}</>} checked={f[c]} disabled={inactif} onChange={(e) => changer({ [c]: e.target.checked } as Partial<Formulaire>)} />
  );
  const options = (
    <>
      {bascule('deja_postule', 'Candidature manuelle', "Coché : vous avez postulé vous-même — l'offre sort de la file, la fiche entreprise est créée si elle manque. Décoché : même chose, mais l'offre rejoint ce qu'il reste à postuler.")}
      {d.admin && bascule('essai', 'Mode test', "Coché : rien n'est engagé. Le fichier paraît dans la galerie sous l'étiquette « essai » ; aucune fiche d'employeur, rien dans la file à postuler. Grisé tant que « Candidature manuelle » est coché.", true, f.deja_postule)}
      {d.admin && bascule('silencieux', 'Débogage', "Coché, la brique détaille tout ce qu'elle fait. Décoché, elle n'imprime que l'essentiel.", true)}
    </>
  );
  const badge = !etat || (!etat.en_cours && etat.ok == null) ? null
    : etat.en_cours ? <p className="etat-l cours" role="status"><span className="carre cours" />en cours · {duree(etat.depuis_s)}</p>
      : etat.ok ? <p className="etat-l" role="status"><span className="carre finie" />terminée en {duree(etat.duree_s)}</p>
        : <p className="etat-l echec" role="alert">en échec — {etat.erreur || 'voir le journal du serveur'}</p>;
  return {
    corps: (
      <form className="docs-f" aria-label={cv ? 'Créer un CV' : 'Créer une lettre'} onSubmit={(e) => { e.preventDefault(); lancer(); }}>
        {/* Les champs communs d'abord, à la même place pour le CV et la lettre */}
        <div className="section-f">
          <ChampSaisie id={id('url')} titre="L'annonce est ouverte et lue : elle donne l'intitulé, l'employeur et les compétences qui taillent le dossier. Vide : le dossier vaut pour lui-même." libelle="URL de l&apos;offre" type="url" placeholder="https://…/offre/12345" value={f.offre} onChange={(e) => changer({ offre: e.target.value })} />
          <ChampSaisie id={id('ent')} titre="Sert à nommer les fichiers ; n'apparaît pas sur le CV." libelle="Entreprise" value={f.entreprise} onChange={(e) => changer({ entreprise: e.target.value })} />
        </div>
        <SectionFiche titre="Options">
          {options}
          {cv ? (
            <Champ groupe libelle="Palette du fond" aide="Vide : celles de l&apos;identité de l&apos;entreprise.">
              <Couleurs valeurs={f.palette} changer={(palette) => changer({ palette })} libelle="Palette du fond" /></Champ>
          ) : (
            <ChampListe id={id('langue')} titre="Celle de l'offre : le corps, l'objet, la date et la formule s'y écrivent." libelle="Langue de la lettre" value={f.langue} onChange={(e) => changer({ langue: e.target.value })}>
                {LANGUES.map((l) => <option key={l} value={l}>{l}</option>)}
              </ChampListe>
          )}
        </SectionFiche>
        {badge}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    ),
    pied: (
      <>
        {cv && (
          <Action icone={ICONES.image} disabled={!!etat?.en_cours} title="Le même CV, mis en page pareil, sans son fond : le texte seul, en PNG transparent à 300 ppp. Rien n'entre en base ; le fichier se télécharge à la fin." onClick={() => (motif ? d.dire(`Impossible de lancer : ${motif}.`, true) : void d.executer(nom, { transparent: true, essai: true }))}>PNG transparent
          </Action>
        )}
        <Action plein iconeApres={etat?.en_cours ? ICONES.arret : ICONES.fleche} disabled={!etat?.en_cours && !!motif} title={!etat?.en_cours && motif ? `Impossible de lancer : ${motif}.` : undefined} onClick={lancer}>
          {etat?.en_cours ? 'Arrêter' : 'Exécuter'}
        </Action>
      </>
    ),
  };
}

// Le réglage du serveur derrière chaque champ du brouillon
const CHAMPS_DOCUMENTS = {
  fond: 'constructeur_fond', palette: 'constructeur_palette', modele: 'constructeur_modele',
  prompt: 'constructeur_prompt_lettre', notes: 'constructeur_notes_lettre' } as const;

// Réglages de tous les CV et lettres ; les renforts partent aussitôt
function useOngletReglages(d: Documents, actif: boolean, actifAdmin: boolean): { onglet: Onglet; admin: Onglet } {
  const p = d.parametres;
  const depart = () => ({ fond: p?.constructeur_fond ?? '', palette: p?.constructeur_palette ?? [], modele: p?.constructeur_modele ?? '',
    prompt: p?.constructeur_prompt_lettre ?? '', notes: p?.constructeur_notes_lettre ?? '' });
  const [brouillon, setBrouillon] = useState(depart);
  const [aSupprimer, setASupprimer] = useState<Fichier | null>(null);
  const pieces = useFichiers('/pieces-lettre', d.dire, actif, 'documents');
  const envoye = useRef<ReturnType<typeof depart> | null>(null);
  useEffect(() => {
    const parti = envoye.current;
    envoye.current = null;
    if (!actif && !actifAdmin) return;
    // Le brouillon repart des réglages ; ce qui a changé depuis l'envoi reste
    const lu = depart();
    setBrouillon((b) => (parti ? { ...lu, ...Object.fromEntries(Object.entries(b)
      .filter(([k, v]) => v !== parti[k as keyof typeof b])) } : lu));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actif, actifAdmin, p]);
  // Chaque changement s'enregistre seul, sans avis
  const lu = depart();
  const modifs = Object.fromEntries(Object.entries(CHAMPS_DOCUMENTS)
    .map(([k, c]) => [c, brouillon[k as keyof typeof lu], lu[k as keyof typeof lu]] as const)
    .filter(([, v, l]) => JSON.stringify(v) !== JSON.stringify(l)).map(([c, v]) => [c, v]));
  useEnvoiPose(p && Object.keys(modifs).length ? JSON.stringify(modifs) : '', () => {
    envoye.current = brouillon;
    void d.enregistrer(modifs, '');
  });
  const modeles = p?.modeles ?? [];
  const onglet: Onglet = {
    cle: 'reglages', groupe: 'reglages',
    titre: 'Réglages · Documents',
    label: 'Réglages · Documents',
    corps: (
      <div className="docs-f">
        <SectionFiche titre="CV">
          <div className="grille-2">
            <ChampListe id="rg-fond" titre="Reprend le fond imposé à tous les CV : vide, un tirage différent à chaque CV." libelle="Fond" value={brouillon.fond} onChange={(e) => setBrouillon({ ...brouillon, fond: e.target.value })}>
                {FONDS.map((f) => <option key={f} value={f}>{f || 'Défaut'}</option>)}
              </ChampListe>
            <Champ groupe libelle="Palette imposée">
              <Couleurs valeurs={brouillon.palette} changer={(palette) => setBrouillon({ ...brouillon, palette })} libelle="Palette imposée" /></Champ>
          </div>
        </SectionFiche>
        <SectionFiche titre="Lettre">
          <div className="grille-2">
            <ChampZone id="rg-prompt" titre="Ce que le modèle doit écrire, et comment. Vide : la lettre est assemblée par le gabarit, sans réseau ni jeton." libelle="Prompt de la lettre" rows={3} maxLength={LIMITES.consigne} value={brouillon.prompt} onChange={(e) => setBrouillon({ ...brouillon, prompt: e.target.value })} />
            <ChampZone id="rg-notes" titre="Remises au modèle sous PROJETS : pour chaque projet, le contexte, la difficulté, la décision prise, ce que ça a donné." libelle="Vos notes (PROJETS)" rows={3} maxLength={LIMITES.consigne} value={brouillon.notes} onChange={(e) => setBrouillon({ ...brouillon, notes: e.target.value })} />
          </div>
          <Champ titre="Fichiers texte joints aux notes de chaque lettre — un carnet de projet, un README, des chiffres. Rangés sous votre compte ; chacun est titré de son nom pour que le modèle cite sa source." groupe libelle="Fichiers de renfort">
            {aSupprimer && (
              <Confirmer question={`Supprimer ${aSupprimer.nom} ?`} detail={`${poids(aSupprimer.taille)} · il ne sera plus joint aux lettres.`} action="Supprimer"
                onAnnuler={() => setASupprimer(null)} onConfirmer={() => {
                  void pieces.supprimer(aSupprimer.nom);
                  setASupprimer(null);
                }} />
            )}
            <ListeFichiers route="/pieces-lettre" accept=".md,.txt,.json,.csv,text/*" compact sorte="Fichier de renfort" portee="propre à votre compte"
              gestion={pieces} aSupprimer={setASupprimer} vise={aSupprimer?.nom} />
          </Champ>
        </SectionFiche>
      </div>
    ),
  };
  // L'admin a son onglet, comme dans Offres : le modèle de la lettre
  return {
    onglet,
    admin: {
      cle: 'admin', titre: 'Admin', label: 'Administration de la page Documents', admin: true, groupe: 'reglages',
      corps: (
        <div className="docs-f">
          <SectionFiche titre="Serveur">
            <ChampListe id="rg-modele" titre="Celui qui rédige les lettres. Vide : aucune rédaction, le gabarit suffit." libelle="Modèle de la lettre" value={brouillon.modele} onChange={(e) => setBrouillon({ ...brouillon, modele: e.target.value })}>
              {modeles.map((m) => <option key={m.nom} value={m.nom}>{m.modele && m.modele !== m.nom ? `${m.nom} · ${m.modele}` : m.nom}</option>)}
              <option value="">— aucun : le gabarit —</option>
            </ChampListe>
          </SectionFiche>
        </div>
      ),
    },
  };
}

// Modèle de CV spontané, un par fenêtre, vierge dans « Créer document »
function FicheModele({ depart, commun, d, enregistre }: { depart?: Modele; commun?: { profil: string; poste: string }; d: Documents; enregistre: (nom: string) => void }) {
  const { fermer } = usePanneau();
  const [m, setM] = useState<(Modele & { original: string }) | null>(() => (depart ? { ...depart, ...commun, original: depart.nom } : null));
  // Le modèle tel que lu ou enregistré en dernier
  const [vu, setVu] = useState(() => JSON.stringify(m));
  const [rubriques, setRubriques] = useState<[string, string[]][] | null>(null);
  const [confirmer, setConfirmer] = useState(false);
  const [batit, setBatit] = useState(false);
  const base = useId();
  const profil = m?.profil ?? '';
  useEffect(() => {
    if (!profil) return setRubriques([]);
    let vivant = true;
    setRubriques(null);
    // Compétences lues comme le Constructeur : par rubrique, liste ou texte
    appeler<{ contenu: string }>(`/profils-candidature/${encodeURIComponent(profil)}`).then((r) => {
      const lues = Object.entries((JSON.parse(r.contenu)?.competences ?? {}) as Record<string, string | string[]>)
        .map(([rub, l]): [string, string[]] => [rub, (typeof l === 'string' ? l.split(',') : l ?? []).map((c) => String(c).trim()).filter(Boolean)])
        .filter(([, l]) => l.length);
      if (vivant) setRubriques(lues);
    }).catch((e) => {
      if (vivant) setRubriques([]);
      d.dire(`Compétences du profil illisibles : ${message(e)}`, true);
    });
    return () => {
      vivant = false;
    };
    // Relues quand le profil choisi change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profil]);
  const profilCommun = commun?.profil;
  const posteCommun = commun?.poste;
  // En création, le profil et le poste sont ceux de « Créer document »
  useEffect(() => {
    if (profilCommun === undefined || posteCommun === undefined) return;
    // Un autre profil n'a plus les mêmes compétences : la sélection repart de zéro
    setM((v) => v && { ...v, poste: posteCommun, ...(v.profil === profilCommun ? {} : { profil: profilCommun, competences: [] }) });
  }, [profilCommun, posteCommun]);
  // Modèle supprimé ailleurs ou introuvable : la fenêtre le dit
  if (!m || (m.original && !d.parametres?.cv_spontanes?.some((x) => x.nom === m.original))) return <p className="texte-f">Ce modèle n&apos;existe plus.</p>;
  const changer = (champs: Partial<Modele>) => setM({ ...m, ...champs });
  const choisies = new Set(m.competences.map((c) => c.toLowerCase()));
  const enregistrer = async (avis = true) => {
    const nom = m.nom.trim();
    if (!nom) {
      d.dire("Donnez un nom au modèle avant de l'enregistrer.", true);
      return null;
    }
    const { original, ...modele } = { ...m, nom, destination: m.destination.trim(), poste: m.poste.trim() };
    const liste = [...(d.parametres?.cv_spontanes ?? [])];
    const rang = liste.findIndex((x) => x.nom === original);
    if (rang >= 0) liste[rang] = modele;
    else liste.push(modele);
    if (!await d.enregistrer({ cv_spontanes: liste }, avis ? `Modèle « ${nom} » enregistré.` : '')) return null;
    const garde = { ...modele, original: nom };
    setM(garde);
    setVu(JSON.stringify(garde));
    return nom;
  };
  const sauver = async () => {
    const nom = await enregistrer();
    if (nom) enregistre(nom);
  };
  const batir = async () => {
    // La saisie part d'abord : le serveur bâtit le modèle tel qu'à l'écran
    const nom = await enregistrer(false);
    if (!nom) return;
    setBatit(true);
    try {
      const bati = await appeler<Modele>(`/cv-spontanes/${encodeURIComponent(nom)}/batir`, { methode: 'POST' });
      d.setParametres(await appeler<Parametres>('/parametres'));
      const garde = { ...bati, original: bati.nom };
      setM(garde);
      setVu(JSON.stringify(garde));
      d.dire(`CV spontané « ${bati.nom} » bâti.`);
      // Il ne change de fenêtre qu'une fois bâti, pour garder « Mise en page… »
      enregistre(bati.nom);
    } catch (e) {
      d.dire(message(e), true);
    }
    setBatit(false);
  };
  const reprendre = () => {
    const f = d.formulaires.constructeur;
    changer({ constructeur: false, fond: d.parametres?.constructeur_fond ?? '', palette: f.palette.length ? f.palette : d.parametres?.constructeur_palette ?? [],
      ...(d.profils.includes(f.profil) ? { profil: f.profil } : {}), ...(f.poste ? { poste: f.poste } : {}) });
    d.dire('Paramètres du Constructeur repris : ils ne valent plus que pour ce modèle. Enregistrez-le pour les garder.');
  };
  const envoyer = async () => {
    d.changerFormulaire('constructeur', { ...(d.profils.includes(m.profil) ? { profil: m.profil } : {}), poste: m.poste, ...(m.constructeur ? {} : { palette: m.palette }) });
    // Le fond du Constructeur est un réglage du compte, pour tous ses CV
    const fond = !m.constructeur && m.fond !== (d.parametres?.constructeur_fond ?? '');
    if (fond && !await d.enregistrer({ constructeur_fond: m.fond }, '')) return;
    d.dire(`Profil, poste${m.constructeur ? '' : ' et palette'} envoyés au Constructeur${fond ? `, et son fond réglé sur « ${m.fond || 'tiré au sort'} »` : ''}.`);
  };
  const supprimer = async () => {
    if (await d.enregistrer({ cv_spontanes: (d.parametres?.cv_spontanes ?? []).filter((x) => x.nom !== m.original) }, `Modèle « ${m.original} » supprimé.`)) fermer();
  };
  const id = (c: string) => `${base}-${c}`;
  const champNom = <ChampSaisie id={id('nom')} libelle="Nom" placeholder="ESN" value={m.nom} onChange={(e) => changer({ nom: e.target.value })} />;
  const miseEnPage = (
    <Champ groupe libelle="Mise en page">
      <div><Interrupteur libelle="celle du Constructeur" title={`Cochée : le fond et la palette réglés pour le Constructeur au moment de bâtir — aujourd'hui ${d.parametres?.constructeur_fond || 'fond tiré au sort'} —, sans rien recopier.`} checked={m.constructeur} onChange={(e) => changer({ constructeur: e.target.checked })} /></div></Champ>
  );
  return (
    <>
      {confirmer && (
        <Confirmer question={`Supprimer le modèle « ${m.original} » ?`} detail="Son PDF bâti n'est plus proposé aux candidatures spontanées." action="Supprimer"
          onAnnuler={() => setConfirmer(false)} onConfirmer={() => void supprimer()} />
      )}
      <form className="docs-f" aria-label="Modèle de CV spontané" onSubmit={(e) => { e.preventDefault(); void sauver(); }}>
        <div className="section-f">
          {/* En création, le poste et le profil sont au-dessus, communs aux trois documents */}
          {commun ? champNom : (
            <div className="grille-2">
              {champNom}
              <ChampSaisie id={id('poste')} libelle="Poste en tête du CV" placeholder="Vide : celui du profil" value={m.poste} onChange={(e) => changer({ poste: e.target.value })} />
            </div>
          )}
          <ChampZone id={id('dest')} titre="Ce que l'IA lit pour choisir ce CV face à un employeur." libelle="Destiné à" className="saisie court" rows={2} maxLength={500} placeholder="ESN et cabinets de conseil qui placent des consultants chez leurs clients" value={m.destination} onChange={(e) => changer({ destination: e.target.value })} />
          {commun ? miseEnPage : (
            <div className="grille-2">
              <ChampListe id={id('profil')} libelle="Profil mis en page" value={m.profil} onChange={(e) => changer({ profil: e.target.value, competences: [] })}>
                  <option value="">— choisir un profil —</option>
                  {[...new Set([...d.profils, ...(m.profil ? [m.profil] : [])])].map((p) => <option key={p} value={p}>{sansJson(p)}</option>)}
                </ChampListe>
              {miseEnPage}
            </div>
          )}
          {!m.constructeur && (
            <div className="grille-2">
              <ChampListe id={id('fond')} libelle="Fond" value={m.fond} onChange={(e) => changer({ fond: e.target.value })}>
                  {FONDS.map((f) => <option key={f} value={f}>{f || 'Tiré au sort'}</option>)}
                </ChampListe>
              <Champ groupe libelle="Palette"><Couleurs valeurs={m.palette} changer={(palette) => changer({ palette })} libelle="Palette du modèle" /></Champ>
            </div>
          )}
          <div className="gestes">
            <Action icone={ICONES.reprendre} title="Recopie dans ce modèle le profil et le poste du CV de « Créer document », son fond et sa palette : ils ne valent plus que pour ce modèle." onClick={reprendre}>Reprendre du Constructeur</Action>
            <Action icone={ICONES.envoyer} title="Recopie dans le CV de « Créer document » le profil, le poste et la palette de ce modèle. Son fond devient celui de tous vos CV." onClick={() => void envoyer()}>Envoyer au Constructeur</Action>
          </div>
        </div>
        <SectionFiche titre="Compétences">
          <p className="lib-champ lib-bloc">Mises en avant, en tête du CV <span className="compteur">{m.competences.length}</span></p>
          {m.competences.length ? (
            <div className="puces">{m.competences.map((c) => (
              <button key={c} type="button" className="puce" title="Retirer" aria-label={`Retirer ${c}`} onClick={() => changer({ competences: m.competences.filter((x) => x !== c) })}>{c}<b>−</b></button>
            ))}</div>
          ) : <p className="aide-champ">Aucune : le CV garde l&apos;ordre du profil.</p>}
          <p className="lib-champ lib-bloc profil-c">Compétences du profil</p>
          {!m.profil ? <p className="aide-champ">Choisissez le profil : ses compétences s&apos;affichent ici.</p>
            : rubriques === null ? <p className="aide-champ">Lecture du profil…</p>
              : !rubriques.length ? <p className="aide-champ">Ce profil ne déclare aucune compétence.</p>
                : rubriques.map(([rub, noms]) => (
                  <div key={rub} className="rubrique"><span className="lib-r" title={rub}>{rub}</span>
                    <div className="puces">{noms.map((c) => (choisies.has(c.toLowerCase())
                      ? <button key={c} type="button" className="puce actif" title="Ne plus la mettre en avant" onClick={() => changer({ competences: m.competences.filter((x) => x.toLowerCase() !== c.toLowerCase()) })}>{c}<b>−</b></button>
                      : <button key={c} type="button" className="puce" title="La mettre en avant" onClick={() => changer({ competences: [...m.competences, c] })}>{c}<b>+</b></button>))}</div>
                  </div>
                ))}
        </SectionFiche>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
      <AuPied>
        {m.original && <Action className="gauche" rouge icone={ICONES.supprimer} onClick={() => setConfirmer(true)}>Supprimer</Action>}
        <Action className="enregistrer" disabled={JSON.stringify(m) === vu} onClick={() => void sauver()}>Enregistrer</Action>
        <Action plein iconeApres={ICONES.fleche} disabled={batit} onClick={() => void batir()}>
          {batit ? 'Mise en page…' : m.cv ? 'Rebâtir le CV' : 'Bâtir le CV'}
        </Action>
      </AuPied>
    </>
  );
}

