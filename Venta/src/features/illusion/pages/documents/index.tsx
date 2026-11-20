'use client';

import './documents.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { appeler, telecharger } from '../../api';
import { aOublier, ecrireBrouillon, lireBrouillon, repris, useGarder } from '../../stockage';

import { useSondage } from '../../activite/sondage';
import { Fenetre, usePanneau } from '../../dock/Dock';
import { Confirmer } from '../../dock/Panneau';
import type { ProprietesPage } from '../liste';
import { ApercuPage, RELAIS, useAvis } from './commun';
import { PanneauDocuments } from './panneaux';

import { Action } from '../../elements/Action';
import { Case } from '../../elements/Case';
import { ICONES } from '../../elements/icones';
import { ActionSupprimer } from '../../elements/Action';
import { message, quand, sansJson } from '../../elements/format';
import { ActionOnglet, useOuvreur } from '../../elements/Groupes';
import { MenuFiltre } from '../../elements/Menu';
import { ChampRecherche } from '../../elements/ChampRecherche';
import { PageDock } from '../../activite/PageDock';

// Une pièce de la galerie telle que /productions la rend
export type Production = {
  candidature: number; offre: string; poste: string; entreprise: string; date: string; profil: string; profil_chemin: string;
  statut: string; url: string; offre_reelle: boolean; essai: boolean; manquantes: string[]; ajoutees: string[]; implicites: string[];
  retenues: string[]; reponse: string; liens_suivis: boolean; clics: number; nature: 'cv' | 'lettre'; fabrication_s: number;
  apercu: boolean; nom: string; format: string; octets: number;
  fond_mode?: string; fond_structure?: string; fond_accent?: string; fond_secondaire?: string; fond_famille?: string; fond_photo?: string;
};
type Lot = { lignes: Production[]; suivant: number; fini: boolean };
type Options = { profil: string[]; fond_mode: string[] };
export type Filtres = { profil: string; fond_mode: string; depuis: string; essai: string; q?: string };
export type Genre = 'cv' | 'lettre' | 'spontanes';
// Ce que montre la galerie : un genre, ou tous à la fois
export type TypeGalerie = 'tous' | Genre;
const TYPES: { cle: TypeGalerie; libelle: string }[] = [{ cle: 'tous', libelle: 'Tous' }, { cle: 'cv', libelle: 'CV' }, { cle: 'lettre', libelle: 'Lettres' }, { cle: 'spontanes', libelle: 'CV spontanés' }];
export type Modele = { nom: string; destination: string; profil: string; poste: string; competences: string[]; constructeur: boolean; fond: string; palette: string[]; cv: string };
export type Parametres = {
  constructeur_fond: string; constructeur_palette: string[]; constructeur_modele: string; constructeur_prompt_lettre: string;
  constructeur_notes_lettre: string; cv_spontanes: Modele[]; modeles: { nom: string; modele?: string }[];
};
type Argument = { cle: string; choix: string[]; valeur: unknown };
export type EtatAtelier = { en_cours: boolean; ok: boolean | null; erreur: string; depuis_s: number; duree_s: number };
export type NomAtelier = 'constructeur' | 'lettre';
export type Formulaire = { offre: string; entreprise: string; poste: string; profil: string; palette: string[]; langue: string; deja_postule: boolean; essai: boolean; silencieux: boolean };

export const VIDES: Filtres = { profil: '', fond_mode: '', depuis: '', essai: '', q: '' };
const TRANCHE = 40;
const FORMULAIRE_VIDE: Formulaire = { offre: '', entreprise: '', poste: '', profil: '', palette: [], langue: 'fr', deja_postule: false, essai: false, silencieux: true };
// Le CV et la lettre partagent tous leurs champs, sauf la palette et la langue
const communs = (f: Partial<Formulaire>) => Object.fromEntries(Object.entries(f).filter(([c]) => c !== 'palette' && c !== 'langue')) as Partial<Formulaire>;
export const MODELE_VIDE = { nom: '', destination: '', profil: '', poste: '', competences: [], constructeur: true, fond: '', palette: [], cv: '', original: '' };
const clePiece = (p: Production) => `${p.candidature}:${p.nature}`;

// Pièces lues par clé, pour qu'une fenêtre retrouve la sienne
const PIECES = new Map<string, Production>();
aOublier(() => PIECES.clear());

function useDocuments(admin: boolean) {
  const { dire, vue: avis } = useAvis();
  // Le lu et le choisi restent d'une visite à l'autre et se relisent derrière
  const [genre, setGenre] = useState(() => repris<TypeGalerie>('documents:genre', 'cv'));
  // Le document à créer se choisit dans son onglet, sans changer la galerie
  const [creation, setCreation] = useState<Genre>(genre === 'tous' ? 'cv' : genre);
  const [filtres, setFiltres] = useState<Filtres>(() => {
    // Poste et entreprise passent par la recherche : un ancien choix gardé s'efface
    const { poste: _poste, entreprise: _entreprise, ...lus } = repris<Filtres & { poste?: string; entreprise?: string }>('documents:filtres', VIDES);
    return { ...VIDES, ...lus };
  });
  const [lot, setLot] = useState(() => repris<Lot | null>('documents:lot', null));
  const [total, setTotal] = useState(() => repris<{ cv: number; lettre: number } | null>('documents:total', null));
  const [options, setOptions] = useState(() => repris<Options>('documents:options', { profil: [], fond_mode: [] }));
  const [parametres, setParametres] = useState(() => repris<Parametres | null>('documents:parametres', null));
  const [profils, setProfils] = useState(() => repris<string[]>('documents:profils', []));
  const [etats, setEtats] = useState(() => repris<Record<NomAtelier, EtatAtelier | null>>('documents:etats', { constructeur: null, lettre: null }));
  useGarder('documents', { genre, filtres, lot, total, options, parametres, profils, etats });
  // Sélection : `tout` coché, `ids` en sont les exceptions ; sinon les pièces cochées
  const [selection, setSelection] = useState<{ tout: boolean; ids: Set<string> }>(() => ({ tout: false, ids: new Set() }));
  const [formulaires, setFormulaires] = useState<Record<NomAtelier, Formulaire>>({ constructeur: FORMULAIRE_VIDE, lettre: FORMULAIRE_VIDE });
  // Rang du modèle vierge : chaque « Créer document » en repart d'un neuf
  const [vierge, setVierge] = useState(0);
  const chargement = useRef(false);
  const generation = useRef(0);
  const telechargerApres = useRef(false);
  const enCours = useRef<Record<NomAtelier, boolean>>({ constructeur: false, lettre: false });

  const requete = useCallback((f: Filtres) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)), []);

  // Tranche suivante à partir de `depuis` ; sans lui, la galerie repart de zéro
  const charger = useCallback(async (g: TypeGalerie, f: Filtres, depuis: Lot | null, lignes = TRANCHE) => {
    if (g === 'spontanes' || (chargement.current && depuis)) return null;
    const n = depuis ? generation.current : ++generation.current;
    chargement.current = true;
    try {
      const params = requete(f);
      params.set('genre', g === 'tous' ? '' : g);
      params.set('depart', String(depuis?.suivant ?? 0));
      params.set('taille', String(lignes));
      const lu = await appeler<Lot>(`/productions?${params}`);
      if (n !== generation.current) return null;
      lu.lignes.forEach((p) => PIECES.set(clePiece(p), p));
      const suite = { lignes: [...(depuis?.lignes ?? []), ...lu.lignes], suivant: lu.suivant, fini: lu.fini !== false };
      setLot(suite);
      return suite;
    } catch (e) {
      if (n === generation.current) dire(message(e), true);
      return null;
    } finally {
      if (n === generation.current) chargement.current = false;
    }
  }, [requete, dire]);

  // `lignes` à 0 vide la galerie ; sinon elle se relit, 200 lignes au plus
  const relireTout = useCallback(async (g: TypeGalerie, f: Filtres, lignes = 0) => {
    setSelection({ tout: false, ids: new Set() });
    if (g === 'spontanes') return;
    if (!lignes) setLot(null);
    await Promise.all([
      charger(g, f, null, Math.min(200, Math.max(TRANCHE, lignes))),
      appeler<{ cv: number; lettre: number }>(`/vues/documents/compte?${requete(f)}`).then(setTotal).catch((e) => dire(message(e), true)),
      appeler<Options>('/productions/filtres').then(setOptions).catch((e) => dire(message(e), true)),
    ]);
  }, [requete, charger, dire]);
  // Au montage, la galerie gardée se relit, sauf autre genre ou filtres
  const precedent = useRef({ genre, filtres, lignes: lot ? lot.suivant || TRANCHE : 0 });
  useEffect(() => {
    const meme = precedent.current.genre === genre && precedent.current.filtres === filtres;
    precedent.current = { ...precedent.current, genre, filtres };
    void relireTout(genre, filtres, meme ? precedent.current.lignes : 0);
  }, [genre, filtres, relireTout]);
  const relire = useRef(() => relireTout(genre, filtres));
  useEffect(() => {
    relire.current = () => relireTout(genre, filtres);
  });

  useEffect(() => {
    appeler<Parametres>('/parametres').then(setParametres).catch((e) => dire(message(e), true));
    appeler<{ nom: string; arguments: Argument[]; etat: EtatAtelier }[]>('/atelier').then((briques) => {
      const depart = (nom: NomAtelier): Formulaire => {
        const args = briques.find((b) => b.nom === nom)?.arguments ?? [];
        const lus = Object.fromEntries(args.filter((a) => a.cle in FORMULAIRE_VIDE && a.valeur !== undefined).map((a) => [a.cle, a.valeur]));
        // La saisie d'un formulaire de fabrication reste d'une visite à l'autre
        return { ...FORMULAIRE_VIDE, ...lus, ...lireBrouillon<Formulaire>(`documents:${nom}`) } as Formulaire;
      };
      const etat = (nom: NomAtelier) => briques.find((b) => b.nom === nom)?.etat ?? null;
      setProfils(briques.find((b) => b.nom === 'constructeur')?.arguments.find((a) => a.cle === 'profil')?.choix ?? []);
      const cv = depart('constructeur');
      setFormulaires({ constructeur: cv, lettre: { ...depart('lettre'), ...communs(cv) } });
      enCours.current = { constructeur: !!etat('constructeur')?.en_cours, lettre: !!etat('lettre')?.en_cours };
      setEtats({ constructeur: etat('constructeur'), lettre: etat('lettre') });
    }).catch((e) => dire(message(e), true));
  }, [dire]);

  const changerFormulaire = useCallback((nom: NomAtelier, champs: Partial<Formulaire>) => setFormulaires((fs) => {
    const neufs = { constructeur: { ...fs.constructeur, ...communs(champs) }, lettre: { ...fs.lettre, ...communs(champs) } };
    neufs[nom] = { ...fs[nom], ...champs };
    ecrireBrouillon('documents:constructeur', neufs.constructeur);
    ecrireBrouillon('documents:lettre', neufs.lettre);
    return neufs;
  }), []);

  // Lancement manuel relu toutes les 1,5 s ; fini, il entre dans la galerie
  const lireEtat = useCallback(async (nom: NomAtelier) => {
    let etat: EtatAtelier;
    try {
      etat = await appeler<EtatAtelier>(`/atelier/${nom}`);
    } catch {
      return;
    }
    setEtats((e) => ({ ...e, [nom]: etat }));
    if (!enCours.current[nom] || etat.en_cours) return;
    enCours.current[nom] = false;
    if (nom === 'constructeur' && telechargerApres.current) {
      telechargerApres.current = false;
      if (etat.ok) telecharger(`/atelier/${nom}/fichier`).catch((e) => dire(message(e), true));
    } else if (etat.ok) void relire.current();
  }, [dire]);
  useSondage(() => lireEtat('constructeur'), 1500, !!etats.constructeur?.en_cours);
  useSondage(() => lireEtat('lettre'), 1500, !!etats.lettre?.en_cours);

  const executer = useCallback(async (nom: NomAtelier, variante?: { transparent: boolean; essai: boolean }) => {
    try {
      if (etats[nom]?.en_cours) {
        if (variante) return dire(`Brique ${nom} déjà lancée : attendez-la, ou arrêtez-la.`, true);
        const r = await appeler<{ arretee: boolean }>(`/atelier/${nom}/arreter`, { methode: 'POST' });
        return dire(r.arretee ? "Brique arrêtée — ce qu'elle avait déjà fait reste." : 'Aucun lancement en cours.', !r.arretee);
      }
      const f = formulaires[nom];
      // Les réglages de la brique partent avec le lancement
      const valeurs: Record<string, unknown> = {
        profil: f.profil, offre: f.offre.trim(), poste: f.poste.trim(), entreprise: f.entreprise.trim(), deja_postule: f.deja_postule,
        essai: admin && !f.deja_postule && f.essai, silencieux: f.silencieux,
        ...(nom === 'constructeur'
          ? { palette: f.palette, fond: parametres?.constructeur_fond ?? '' }
          : { langue: f.langue, prompt_lettre: parametres?.constructeur_prompt_lettre ?? '', notes: parametres?.constructeur_notes_lettre ?? '' }),
        ...variante,
      };
      const r = await appeler<{ lancee: boolean; etat: EtatAtelier }>(`/atelier/${nom}`, { methode: 'POST', corps: { valeurs } });
      if (r.lancee) {
        enCours.current[nom] = true;
        telechargerApres.current = !!variante?.transparent;
        setEtats((e) => ({ ...e, [nom]: r.etat }));
      }
      const piece = nom === 'constructeur' ? 'le CV' : 'la lettre';
      dire(!r.lancee ? `Brique ${nom} déjà lancée depuis ici : attendez-la, ou arrêtez-la.`
        : variante ? 'Export lancé — le fichier se téléchargera à la fin.'
          : valeurs.essai ? `Essai lancé — ${piece} paraîtra sous l'étiquette « essai », rien n'est engagé.`
            : `Lancé — ${piece} entrera dans la galerie à la fin.`, !r.lancee);
    } catch (e) {
      dire(message(e), true);
    }
  }, [etats, formulaires, parametres, admin, dire]);

  // Des pièces nommées, ou « tout » avec `sauf` : le serveur relit les filtres
  const supprimer = useCallback(async (pieces: Production[], sauf?: Production[]) => {
    try {
      const vers = (p: Production) => ({ candidature: p.candidature, nature: p.nature });
      const corps = sauf ? { tout: true, genre: genre === 'tous' ? '' : genre, filtres, sauf: sauf.map(vers) } : { pieces: pieces.map(vers) };
      const r = await appeler<{ fichiers: number }>('/productions/supprimer', { methode: 'POST', corps });
      dire(`${r.fichiers} pièce(s) supprimée(s).`);
      pieces.forEach((p) => PIECES.delete(clePiece(p)));
      // Relecture sans retenir la fiche qui supprime : sa fenêtre se ferme
      void relire.current();
      return true;
    } catch (e) {
      dire(message(e), true);
      return false;
    }
  }, [dire, genre, filtres]);

  // Compétence ajoutée : les pièces de l'offre la montrent sans relire
  const marquerAjoutee = useCallback((offre: string, competence: string) => {
    PIECES.forEach((p, cle) => {
      if (p.offre === offre && !p.ajoutees.includes(competence)) PIECES.set(cle, { ...p, ajoutees: [...p.ajoutees, competence] });
    });
    setLot((l) => l && { ...l, lignes: l.lignes.map((p) => PIECES.get(clePiece(p)) ?? p) });
  }, []);

  const enregistrer = useCallback(async (modifs: Partial<Parametres>, texte = 'Réglages enregistrés — les prochains lancements les reprennent.') => {
    try {
      setParametres(await appeler<Parametres>('/parametres', { methode: 'PUT', corps: modifs }));
      if (texte) dire(texte);
      return true;
    } catch (e) {
      dire(`Enregistrement refusé : ${message(e)}`, true);
      return false;
    }
  }, [dire]);

  // Filtres actifs : Type hors de « Tous », ceux des pièces hors spontanés
  const nFiltres = genre === 'spontanes' ? 0 : [filtres.profil, filtres.fond_mode, filtres.depuis, filtres.essai].filter(Boolean).length;

  return {
    admin, dire, avis, genre, setGenre, creation, setCreation, filtres, setFiltres, nFiltres, lot, total, options, selection, setSelection, piece: (cle: string) => PIECES.get(cle),
    marquerAjoutee, parametres, setParametres, profils, etats, formulaires, changerFormulaire, executer, vierge, viderModele: () => setVierge((n) => n + 1),
    charger, supprimer, enregistrer,
  };
}
export type Documents = ReturnType<typeof useDocuments>;

export default function PageDocuments({ compte }: ProprietesPage) {
  const d = useDocuments(compte.admin);
  return (
    <PageDock id="documents" principal="galerie" fenetres={{ galerie: { mini: [470, 300] } }} panneau={null}>
      <Galerie d={d} />
      <PanneauDocuments d={d} />
    </PageDock>
  );
}

// Colonnes selon la largeur ; la hauteur suit la page A4, la suite défile
// 170 px : plus de pièces à l'écran ; la bande fait 42 px sous la page
const LARGEUR_MIN = 170, ECART = 14, BANDE = 42;
function useGrille(galerie: React.RefObject<HTMLDivElement | null>) {
  const [grille, setGrille] = useState({ cols: 6, haut: 300 });
  useLayoutEffect(() => {
    const el = galerie.current;
    if (!el) return;
    const poser = () => {
      const s = getComputedStyle(el);
      const l = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      const cols = Math.max(1, Math.floor((l + ECART) / (LARGEUR_MIN + ECART)));
      el.style.setProperty('--cols', String(cols));
      // Une rangée : la page A4 entière à la largeur d'une colonne, puis sa bande
      const haut = ((l - ECART * (cols - 1)) / cols) * 297 / 210 + BANDE;
      el.style.setProperty('--haut', `${haut}px`);
      setGrille((g) => (g.cols === cols && g.haut === haut ? g : { cols, haut }));
    };
    poser();
    const obs = new ResizeObserver(poser);
    obs.observe(el);
    return () => obs.disconnect();
  }, [galerie]);
  return grille;
}

// La rangée d'outils se replie par paliers tant qu'elle déborde
function useRepli(outils: React.RefObject<HTMLDivElement | null>) {
  const ajuster = useCallback(() => {
    const el = outils.current;
    if (!el) return;
    let n = 0;
    el.dataset.repli = '0';
    while (n < 3 && el.scrollWidth > el.clientWidth + 1) el.dataset.repli = String(++n);
  }, [outils]);
  useLayoutEffect(ajuster);
  useLayoutEffect(() => {
    const el = outils.current;
    if (!el) return;
    const obs = new ResizeObserver(ajuster);
    obs.observe(el);
    return () => obs.disconnect();
  }, [outils, ajuster]);
}

function Galerie({ d }: { d: Documents }) {
  const { onglet, objet, ouvrir, estOuvert } = usePanneau();
  const ouvreur = useOuvreur();
  const [confirmer, setConfirmer] = useState(false);
  const galerie = useRef<HTMLDivElement>(null);
  const outils = useRef<HTMLDivElement>(null);
  const grille = useGrille(galerie);
  useRepli(outils);
  const { genre, filtres, lot, selection, charger } = d;
  const pieces = lot?.lignes ?? [];
  // La recherche part 300 ms après la dernière frappe, sur toutes les pièces
  const { setFiltres } = d;
  const [saisie, setSaisie] = useState(filtres.q ?? '');
  useEffect(() => setSaisie(filtres.q ?? ''), [filtres.q]);
  useEffect(() => {
    if (saisie === (filtres.q ?? '')) return;
    const minuteur = setTimeout(() => setFiltres({ ...filtres, q: saisie }), 300);
    return () => clearTimeout(minuteur);
  }, [saisie, filtres, setFiltres]);
  const modeles = d.parametres?.cv_spontanes ?? [];
  // Les modèles se cherchent ici ; les filtres des pièces les écartent de « Tous »
  const cherche = (filtres.q ?? '').trim().toLowerCase();
  const modelesVus = modeles.filter((m) => !cherche || [m.nom, m.destination, m.poste, m.profil].some((v) => (v ?? '').toLowerCase().includes(cherche)));
  const filtresPieces = !!(filtres.profil || filtres.fond_mode || filtres.depuis || filtres.essai);
  const modelesMontres = genre === 'spontanes' || (genre === 'tous' && !filtresPieces) ? modelesVus : [];
  const totaux = d.total ? (genre === 'tous' ? d.total.cv + d.total.lettre : d.total[genre === 'lettre' ? 'lettre' : 'cv']) : 0;
  const total = Math.max(totaux, pieces.length);

  // « Tout » ne charge rien : on retient les décochées, le compte en découle
  const { tout, ids } = selection;
  const cochee = (k: string) => tout !== ids.has(k);
  const nChoisies = tout ? Math.max(0, total - ids.size) : ids.size;
  const cocher = (k: string, oui: boolean) => {
    const suite = new Set(ids);
    if (oui !== tout) suite.add(k);
    else suite.delete(k);
    d.setSelection({ tout, ids: suite });
  };
  const choisies = tout ? [] : pieces.filter((p) => ids.has(clePiece(p)));
  const liees = choisies.filter((p) => p.offre_reelle).length;
  const supprimer = async () => {
    const fait = tout ? await d.supprimer([], pieces.filter((p) => ids.has(clePiece(p)))) : await d.supprimer(choisies);
    if (fait) setConfirmer(false);
  };

  // Défilement virtuel : seules les rangées proches de l'écran existent
  const pas = grille.haut + ECART;
  const [vue, setVue] = useState({ haut: 0, rangee: 0 });
  const mesurer = useCallback(() => {
    const el = galerie.current;
    if (!el) return;
    // Un rendu par rangée franchie, pas un par pixel défilé
    const rangee = Math.floor(el.scrollTop / pas), haut = el.clientHeight;
    setVue((v) => (v.rangee === rangee && v.haut === haut ? v : { haut, rangee }));
  }, [pas]);
  useLayoutEffect(() => {
    const el = galerie.current;
    if (!el) return;
    mesurer();
    const obs = new ResizeObserver(mesurer);
    obs.observe(el);
    return () => obs.disconnect();
  }, [mesurer]);
  // Suggestions : entreprises, postes et profils lus, puis les modèles
  const suggestions = [...new Set([...pieces.flatMap((p) => [p.entreprise, p.poste, sansJson(p.profil)]), ...modeles.map((m) => m.nom)].filter(Boolean))];
  const elements: ({ modele: Modele } | { piece: Production })[] = [
    ...modelesMontres.map((m) => ({ modele: m })), ...(genre === 'spontanes' ? [] : pieces.map((p) => ({ piece: p }))),
  ];
  const rangees = Math.ceil(elements.length / grille.cols);
  const premiere = Math.max(0, vue.rangee - 2);
  const derniere = Math.min(rangees, vue.rangee + Math.ceil(vue.haut / pas) + 3);
  // Près de la fin de ce qui est lu, la tranche suivante part seule
  useEffect(() => {
    if (lot && !lot.fini && derniere >= rangees - 2) void charger(genre, filtres, lot);
  }, [derniere, rangees, lot, genre, filtres, charger]);

  return (
    <Fenetre id="galerie" as="div" className="docs-galerie" aria-label="Galerie des documents" titrePrise="Glisser pour détacher la galerie">
      <div ref={outils} className="outils" data-repli="0">
        {genre !== 'spontanes' && (
          <label className="action tout" title="Tout sélectionner">
            <Case aria-label="Tout sélectionner" checked={tout && !ids.size} onChange={(e) => d.setSelection({ tout: e.target.checked, ids: new Set() })} />
          </label>
        )}
        <MenuFiltre lib="Type" titre="Type de document" valeur={TYPES.find((t) => t.cle === genre)?.libelle ?? 'Tous'} actif={genre !== 'tous'}
          courant={genre} choisir={(v) => d.setGenre(v as TypeGalerie)} choix={TYPES.map((t) => ({ cle: t.cle, libelle: t.libelle }))} />
        <label className="recherche" title="Rechercher dans les documents">
          {ICONES.loupe}
          <ChampRecherche section="documents" suggestions={suggestions} valeur={saisie} changer={setSaisie} placeholder="Offre, entreprise, profil…" aria-label="Rechercher dans les documents" />
        </label>
        <span className="espace" />
        <div className="actions" role="group" aria-label="Actions">
          {nChoisies > 0 && (
            <ActionSupprimer n={nChoisies} onClick={() => setConfirmer(true)} />
          )}
          <ActionOnglet cle="filtres" icone={ICONES.filtres} title="Filtrer les documents : profil, fond, date, essais">
            {d.nFiltres ? `Filtres · ${d.nFiltres}` : 'Filtres'}
          </ActionOnglet>
          <Action allume={estOuvert('creer-document')} plein iconeApres={ICONES.plus_pages} txt aria-haspopup="dialog" {...ouvreur('creer-document', () => {
            // Ouvert d'ici, l'onglet propose le genre que montre la galerie
            d.setCreation(genre === 'tous' ? 'cv' : genre);
            if (genre === 'spontanes') d.viderModele();
          })}>
            Créer document
          </Action>
          <ActionOnglet cle="reglages" txt={false} icone={ICONES.reglages} title="Réglages" aria-label="Réglages" />
        </div>
      </div>
      {confirmer && nChoisies > 0 && (
        <Confirmer question={`Supprimer ${nChoisies} pièce${nChoisies > 1 ? 's' : ''} ?`} action="Supprimer"
          detail={tout ? 'Les fichiers partent ; une candidature déjà envoyée reste.'
            : liees ? `${liees} liée${liees > 1 ? 's' : ''} à une offre : le fichier part, la candidature envoyée reste.` : "Bâties sans annonce : rien d'autre n'en dépend."}
          onAnnuler={() => setConfirmer(false)} onConfirmer={supprimer} />
      )}
      <div ref={galerie} className="galerie" onScroll={mesurer}>
        <div className="grille-g" style={{ paddingTop: premiere * pas, paddingBottom: (rangees - derniere) * pas }}>
          {elements.slice(premiere * grille.cols, derniere * grille.cols).map((e) => ('modele' in e ? (
            <VignetteModele key={`m ${e.modele.nom}`} m={e.modele} ouverte={onglet === 'spontane' && objet === e.modele.nom} ouvrir={() => ouvrir('spontane', e.modele.nom)} />
          ) : (
            <Vignette key={clePiece(e.piece)} p={e.piece} cochee={cochee(clePiece(e.piece))} ouverte={onglet === 'fiche' && objet === clePiece(e.piece)}
              cocher={(c) => cocher(clePiece(e.piece), c)}
              ouvrir={() => ouvrir('fiche', clePiece(e.piece))} />
          )))}
          {/* Fin de ce qui est lu, la suite pas encore là : une mini icône le dit */}
          {genre !== 'spontanes' && lot && !lot.fini && derniere >= rangees && (
            <span className="suite-g barres vivant charge-apercu" role="status" aria-label="D'autres documents restent à charger"><i /><i /><i /><i /></span>
          )}
          {genre === 'spontanes' && !modelesMontres.length && (
            <p className="vide-g">{!d.parametres ? 'Chargement…' : modeles.length ? 'Aucun modèle à cette recherche.' : 'Aucun modèle encore : « Créer document », puis « Bâtir le CV ».'}</p>
          )}
          {genre !== 'spontanes' && !pieces.length && !modelesMontres.length && (
            <p className="vide-g">{lot ? `${genre === 'lettre' ? 'Aucune lettre' : genre === 'tous' ? 'Aucun document' : 'Aucun CV'} à ces filtres.` : 'Chargement…'}</p>
          )}
        </div>
      </div>
      {d.avis}
    </Fenetre>
  );
}

// Vignette d'une pièce ; la carte ouvre sa fiche
function Vignette({ p, cochee, ouverte, cocher, ouvrir }: { p: Production; cochee: boolean; ouverte: boolean; cocher: (c: boolean) => void; ouvrir: () => void }) {
  const lien = `${RELAIS}/productions/${p.candidature}/${p.nature}`;
  const titre = `${p.poste || '(sans intitulé)'} · ${p.entreprise || '—'}`;
  const sansApercu = <div className={`page${p.nature === 'lettre' ? ' lettre' : ''}`} style={{ ['--t' as string]: p.fond_accent || '#6E8FFE' }}><span className="format">{p.format || '?'}</span></div>;
  return (
    <article className={`choix vignette${ouverte ? ' ouverte' : ''}`} aria-label={titre}>
      <button type="button" className="v-ouvrir" aria-label={`Ouvrir la fiche de fabrication : ${titre}`} data-ouvre="fiche" data-objet={clePiece(p)} onClick={ouvrir} />
      <div className="v-apercu">
        {p.apercu ? <ApercuPage src={`${lien}/apercu?v=${encodeURIComponent(p.nom || p.date)}`} repli={sansApercu} /> : sansApercu}
      </div>
      {/* Pleine page : la case, le poste et l'entreprise, l'œil, dans une bande en bas */}
      <div className="v-bande">
        <Case checked={cochee} aria-label={`Choisir ${titre}`} onChange={(e) => cocher(e.target.checked)} />
        <div className="v-texte" title={`${p.poste || '(sans intitulé)'} · ${p.entreprise || '—'} · ${quand(p.date)} · profil ${sansJson(p.profil) || '—'}`}>
          <strong>{p.poste || '(sans intitulé)'}</strong>
          <span>{p.entreprise || '—'}
            {p.essai && <span className="essai" title="Essai de mise en page : aucune fiche d'employeur n'a été créée, rien n'est entré dans la file à postuler, et les comptes de compétences l'ignorent.">essai</span>}</span>
        </div>
        <a href={lien} target="_blank" rel="noopener noreferrer" className="v-oeil" title="Ouvrir le fichier" aria-label={`Ouvrir le fichier ${p.nom}`}>{ICONES.oeil}</a>
      </div>
    </article>
  );
}

// Vignette d'un modèle spontané, « à bâtir » tant que sa page manque
function VignetteModele({ m, ouverte, ouvrir }: { m: Modele; ouverte: boolean; ouvrir: () => void }) {
  const lien = `${RELAIS}/cv-spontanes/${encodeURIComponent(m.nom)}`;
  return (
    <article className={`choix vignette modele${ouverte ? ' ouverte' : ''}`} aria-label={`Modèle ${m.nom}`}>
      <button type="button" className="v-ouvrir" aria-label={`Ouvrir le modèle ${m.nom}`} data-ouvre="spontane" data-objet={m.nom} onClick={ouvrir} />
      <div className="v-apercu">
        {m.cv ? <ApercuPage src={`${lien}/apercu?v=${encodeURIComponent(m.cv)}`} /> : <div className="page a-batir"><span className="format">à bâtir</span></div>}
      </div>
      <div className="v-bande">
        <div className="v-texte">
          <strong title={m.nom}>{m.nom}</strong>
          <span title={`${m.destination || '—'} · ${m.poste || 'poste du profil'} · ${sansJson(m.profil) || '—'}`}>{m.destination || '—'}
            <span className="etat-m">{m.cv ? 'bâti' : 'à bâtir'}</span></span>
        </div>
        {m.cv && <a href={`${lien}/fichier`} target="_blank" rel="noopener noreferrer" className="v-oeil" title="Ouvrir le PDF" aria-label={`Ouvrir le PDF de ${m.nom}`}>{ICONES.oeil}</a>}
      </div>
    </article>
  );
}
