'use client';

import './documents.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { appeler, telecharger } from '../../api';
import { aOublier, ecrireBrouillon, lireBrouillon, repris, useGarder } from '../../stockage';

import { useSondage } from '../../activite/sondage';
import { Fenetre, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { BoutonFermer, Confirmer } from '../../dock/Panneau';
import type { ProprietesPage } from '../liste';
import { ApercuPage, RELAIS, useAvis } from './commun';
import { PanneauDocuments } from './panneaux';

import { Action } from '../../elements/Action';
import { BarreOutils } from '../../elements/BarreOutils';
import { ICONES } from '../../elements/icones';
import { jourMois, message, quand, sansJson } from '../../elements/format';
import { ActionOnglet, useOuvreur } from '../../elements/Groupes';
import { Menu, MenuFiltre, useMenu } from '../../elements/Menu';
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
// Séparer par : la clé des parties ; « Aucun » rend une seule grille
export type Separation = 'date' | 'entreprise' | 'poste' | 'statut' | 'type' | 'aucun';
const SEPARATIONS: { cle: Separation; libelle: string }[] = [{ cle: 'date', libelle: 'Date' }, { cle: 'entreprise', libelle: 'Entreprise' },
  { cle: 'poste', libelle: 'Poste' }, { cle: 'statut', libelle: 'Statut' }, { cle: 'type', libelle: 'Type' }, { cle: 'aucun', libelle: 'Aucun' }];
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
export const clePiece = (p: Production) => `${p.candidature}:${p.nature}`;
// Ce qu'une pièce a donné, en néon : la réponse d'abord, sinon l'envoi
const ENVOIS: Record<string, [string, string]> = {
  POSTULEE: ['Envoyée', 'ep-envoi'], PRETE: ['Prête', 'ep-afaire'], A_LA_MAIN: ['À la main', 'ep-afaire'], ECHEC: ['Échec', 'ep-echec'],
  INADAPTEE: ['Inadaptée', 'ep-neutre'], IGNOREE: ['Écartée', 'ep-neutre'], EN_COURS: ['En cours', 'ep-essai'],
};
const REPONSES: Record<string, [string, string]> = { reponse: ['Réponse reçue', 'ep-reponse'], positive: ['Réponse positive', 'ep-entretien'], refus: ['Refus', 'ep-refus'] };
export const etatPiece = (p: Production): [string, string] => (p.essai ? ['Essai', 'ep-essai'] : REPONSES[p.reponse] ?? ENVOIS[p.statut] ?? [p.statut || '—', 'ep-neutre']);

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
  // Séparer par et l'ordre ; par date, le serveur lit les plus anciennes
  const [separer, setSeparer] = useState(() => repris<Separation>('documents:separer', 'date'));
  const [inverse, setInverse] = useState(() => repris<boolean>('documents:inverse', false));
  const ordre = (separer === 'date' || separer === 'aucun') && inverse ? 'asc' : 'desc';
  useGarder('documents', { genre, filtres, lot, total, options, parametres, profils, etats, separer, inverse });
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
      params.set('ordre', ordre);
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
  }, [requete, dire, ordre]);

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
    separer, setSeparer, inverse, setInverse,
    marquerAjoutee, parametres, setParametres, profils, etats, formulaires, changerFormulaire, executer, vierge, viderModele: () => setVierge((n) => n + 1),
    charger, supprimer, enregistrer,
  };
}
export type Documents = ReturnType<typeof useDocuments>;

const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
// Téléphone : la fiche prend toute la largeur, la galerie revient à sa fermeture
const ARBRE: ArbreDepart = (zone, style, { ecart }) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  return { dir: 'row', enfants: [{ id: 'galerie' }, { id: 'panneau' }], parts: window.matchMedia(TEL).matches ? [0, zone.w] : [Math.max(zone.w - lp - ecart, 470), lp] };
};

export default function PageDocuments({ compte }: ProprietesPage) {
  const d = useDocuments(compte.admin);
  // Sans minimum sur téléphone : la galerie s'efface derrière la fiche ouverte
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  return (
    <PageDock id="documents" principal="galerie" arbre={ARBRE} fenetres={{ galerie: { mini: [tel ? 0 : 470, 300] } }} panneau={null}>
      <Galerie d={d} />
      <PanneauDocuments d={d} />
    </PageDock>
  );
}

// Cartes façon Drive : 236 px au moins, en-tête et pied fixes, aperçu en 4 : 3
const CARTE_MIN = 236;
const CARTES = { large: { ecart: 14, tete: 48, pied: 40, marge: 10 }, compact: { ecart: 10, tete: 42, pied: 34, marge: 8 } };
// Parties : leur en-tête, l'air sous lui, l'écart entre deux parties
const TETE_PARTIE = 44, SOUS_TETE = 10, ENTRE_PARTIES = 16;
function useGrille(galerie: React.RefObject<HTMLDivElement | null>) {
  const [grille, setGrille] = useState({ cols: 4, carte: 320, ecart: 14 });
  useLayoutEffect(() => {
    const el = galerie.current;
    if (!el) return;
    const poser = () => {
      const s = getComputedStyle(el);
      const l = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      const compact = l < 520, c = CARTES[compact ? 'compact' : 'large'];
      const cols = compact ? 2 : Math.max(1, Math.floor((l + c.ecart) / (CARTE_MIN + c.ecart)));
      // La carte : en-tête, aperçu en 4 : 3 dans ses marges, pied et bords
      const carte = Math.round(c.tete + c.pied + 2 + ((l - c.ecart * (cols - 1)) / cols - 2 * c.marge) * 0.75);
      el.toggleAttribute('data-compact', compact);
      el.style.setProperty('--cols', String(cols));
      el.style.setProperty('--carte', `${carte}px`);
      setGrille((g) => (g.cols === cols && g.carte === carte && g.ecart === c.ecart ? g : { cols, carte, ecart: c.ecart }));
    };
    poser();
    const obs = new ResizeObserver(poser);
    obs.observe(el);
    return () => obs.disconnect();
  }, [galerie]);
  return grille;
}

const nombre = (n: number) => n.toLocaleString('fr-FR');
// Le jour d'une pièce : « Aujourd'hui », « Hier », sinon en toutes lettres
const jourDe = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const nomDuJour = (cle: string): [string, string] => {
  if (!cle) return ['Sans date', ''];
  const [a, m, j] = cle.split('-').map(Number), d = new Date(a, m - 1, j), auj = new Date();
  const ecart = Math.round((new Date(auj.getFullYear(), auj.getMonth(), auj.getDate()).getTime() - d.getTime()) / 86_400_000);
  const long = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(a === auj.getFullYear() ? {} : { year: 'numeric' }) });
  if (ecart === 0) return ["Aujourd'hui", long];
  if (ecart === 1) return ['Hier', long];
  return [long[0].toUpperCase() + long.slice(1), ''];
};
const CLES_PARTIE: Record<Exclude<Separation, 'aucun'>, (p: Production) => string> = {
  date: (p) => jourDe(p.date), entreprise: (p) => p.entreprise || '—', poste: (p) => p.poste || '(sans intitulé)',
  statut: (p) => etatPiece(p)[0], type: (p) => (p.nature === 'cv' ? 'CV' : 'Lettres'),
};
type Tuile = { modele: Modele } | { piece: Production };
type Partie = { cle: string; lib: string; sous: string; classe: string; titre: boolean; elements: Tuile[] };
// Plus récents ou plus anciens d'abord : deux flèches opposées
const ICONE_ORDRE = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" /></svg>;

function Galerie({ d }: { d: Documents }) {
  const { onglet, objet, ouvrir, estOuvert } = usePanneau();
  const ouvreur = useOuvreur();
  const [confirmer, setConfirmer] = useState(false);
  // Une pièce à supprimer depuis ses trois points
  const [aEffacer, setAEffacer] = useState<Production | null>(null);
  const [replies, setReplies] = useState<Set<string>>(() => new Set());
  const galerie = useRef<HTMLDivElement>(null);
  const grille = useGrille(galerie);
  const { genre, filtres, lot, selection, charger, separer, inverse } = d;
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
  // Chaque type compte ce qu'il montrerait : sans filtre, « Tous » a les modèles
  const comptes: Record<TypeGalerie, number | undefined> = {
    tous: d.total ? d.total.cv + d.total.lettre + (filtresPieces ? 0 : modelesVus.length) : undefined,
    cv: d.total?.cv, lettre: d.total?.lettre, spontanes: d.parametres ? modelesVus.length : undefined,
  };

  // « Tout » ne charge rien : on retient les décochées, le compte en découle
  const { tout, ids } = selection;
  const cochee = (k: string) => tout !== ids.has(k);
  const nChoisies = tout ? Math.max(0, total - ids.size) : ids.size;
  const toutes = tout && !ids.size;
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

  // Les parties : les modèles d'abord, puis les pièces par la clé choisie
  const chrono = separer === 'date' || separer === 'aucun';
  const titres = separer !== 'aucun' && genre !== 'spontanes';
  const parties: Partie[] = [];
  if (modelesMontres.length) parties.push({ cle: '§modeles', lib: 'CV spontanés', sous: '', classe: '', titre: titres, elements: modelesMontres.map((m) => ({ modele: m })) });
  if (genre !== 'spontanes' && separer === 'aucun') {
    if (!parties.length) parties.push({ cle: '§tout', lib: '', sous: '', classe: '', titre: false, elements: [] });
    parties[0].elements.push(...pieces.map((p) => ({ piece: p })));
  } else if (genre !== 'spontanes' && separer !== 'aucun') {
    const cle = CLES_PARTIE[separer], groupes = new Map<string, Partie>();
    for (const p of pieces) {
      const k = cle(p);
      let g = groupes.get(k);
      if (!g) {
        const [lib, sous] = separer === 'date' ? nomDuJour(k) : [k, ''];
        g = { cle: k, lib, sous, classe: separer === 'statut' ? etatPiece(p)[1] : '', titre: true, elements: [] };
        groupes.set(k, g);
      }
      g.elements.push({ piece: p });
    }
    // Par date, l'ordre du serveur ; sinon les parties de A à Z, ou de Z à A
    const suite = [...groupes.values()];
    if (!chrono) suite.sort((a, b) => a.lib.localeCompare(b.lib, 'fr') * (inverse ? -1 : 1));
    parties.push(...suite);
  }
  const ordreLib = chrono ? (inverse ? 'Plus anciens' : 'Plus récents') : (inverse ? 'Z → A' : 'A → Z');
  const basculerPartie = (cle: string) => setReplies((r) => {
    const n = new Set(r);
    if (n.has(cle)) n.delete(cle);
    else n.add(cle);
    return n;
  });

  // Défilement virtuel : seules les parties et rangées proches de l'écran existent
  const pas = grille.carte + grille.ecart;
  const [vue, setVue] = useState({ haut: 0, top: 0 });
  const mesurer = useCallback(() => {
    const el = galerie.current;
    if (!el) return;
    // Un rendu par 120 px défilés, pas un par pixel
    const top = Math.floor(el.scrollTop / 120) * 120, haut = el.clientHeight;
    setVue((v) => (v.top === top && v.haut === haut ? v : { haut, top }));
  }, []);
  useLayoutEffect(() => {
    const el = galerie.current;
    if (!el) return;
    mesurer();
    const obs = new ResizeObserver(mesurer);
    obs.observe(el);
    return () => obs.disconnect();
  }, [mesurer]);
  let y = 0;
  const places = parties.map((p, i) => {
    const ouvert = !p.titre || !replies.has(p.cle), rangees = Math.ceil(p.elements.length / grille.cols);
    const ecart = i ? ENTRE_PARTIES : 0, tete = p.titre ? TETE_PARTIE + (ouvert ? SOUS_TETE : 0) : 0, debut = y;
    y += ecart + tete + (ouvert && rangees ? rangees * pas - grille.ecart : 0);
    return { ...p, ouvert, rangees, ecart, tete, debut, fin: y };
  });
  // Ce qui existe : un écran au-dessus de la vue et un au-dessous
  const haut0 = vue.top - vue.haut, bas0 = vue.top + 2 * vue.haut;
  const montrees = places.filter((p) => p.fin >= haut0 && p.debut <= bas0);
  const avant = montrees.length ? montrees[0].debut : 0, apres = montrees.length ? y - montrees[montrees.length - 1].fin : 0;
  // Par date, la suite se lit près de la fin ; sinon tout se lit, pour trier
  const finProche = bas0 >= y - 2 * pas;
  useEffect(() => {
    if (lot && !lot.fini && (!chrono || finProche)) void charger(genre, filtres, lot, chrono ? undefined : 200);
  }, [lot, chrono, finProche, genre, filtres, charger]);
  // Suggestions : entreprises, postes et profils lus, puis les modèles
  const suggestions = [...new Set([...pieces.flatMap((p) => [p.entreprise, p.poste, sansJson(p.profil)]), ...modeles.map((m) => m.nom)].filter(Boolean))];

  return (
    <Fenetre id="galerie" as="div" className="docs-galerie" aria-label="Galerie des documents" titrePrise="Glisser pour détacher la galerie">
      <BarreOutils recherche={{ section: 'documents', suggestions, valeur: saisie, changer: setSaisie, placeholder: 'Offre, entreprise, profil…', 'aria-label': 'Rechercher dans les documents' }}
        ajout={{ libelle: 'Créer document', title: 'Créer document', 'aria-haspopup': 'dialog', 'aria-expanded': estOuvert('creer-document'), ...ouvreur('creer-document', () => {
          // Ouvert d'ici, l'onglet propose le genre que montre la galerie
          d.setCreation(genre === 'tous' ? 'cv' : genre);
          if (genre === 'spontanes') d.viderModele();
        }) }}>
        <ActionOnglet cle="filtres" txt={false} icone={ICONES.filtres} allume={estOuvert('filtres') || d.nFiltres > 0} title="Filtres" aria-label="Filtres" />
        <ActionOnglet cle="reglages" txt={false} icone={ICONES.reglages} title="Réglages" aria-label="Réglages" />
      </BarreOutils>
      <div className="types-d">
        <div className="types-g" role="group" aria-label="Type de document">
          {/* Dans le groupe : à l'étroit, le carré reste à côté de « Tous » */}
          <button type="button" role="checkbox" aria-checked={toutes} className="hexa tout-d" title="Tout sélectionner" aria-label="Tout sélectionner"
            disabled={genre === 'spontanes'} onClick={() => d.setSelection({ tout: !toutes, ids: new Set() })}>{ICONES.coche}</button>
          {TYPES.map((t) => (
            <button key={t.cle} type="button" className={`choix${genre === t.cle ? ' actif' : ''}`} aria-pressed={genre === t.cle} onClick={() => d.setGenre(t.cle)}>
              {t.libelle}{comptes[t.cle] !== undefined && <b>{nombre(comptes[t.cle] ?? 0)}</b>}
            </button>
          ))}
        </div>
        {genre !== 'spontanes' && (
          <>
            <MenuFiltre lib="Séparer par" valeur={SEPARATIONS.find((s) => s.cle === separer)?.libelle} classeHote="separer-d" arreter
              choix={SEPARATIONS.map((s) => ({ cle: s.cle, libelle: s.libelle }))} courant={separer}
              choisir={(c) => {
                d.setSeparer(c as Separation);
                setReplies(new Set());
              }} />
            <button type="button" className="filtre ordre-d" title={ordreLib} aria-label={`Ordre : ${ordreLib}`} onClick={() => d.setInverse(!inverse)}>
              <span>{ordreLib}</span>{ICONE_ORDRE}
            </button>
          </>
        )}
      </div>
      {nChoisies > 0 && (
        <div className="bande-sel" role="group" aria-label="Sélection">
          <span className="bs-n">{nombre(nChoisies)} sélectionnée{nChoisies > 1 ? 's' : ''}</span>
          <Action rouge icone={ICONES.supprimer} aria-haspopup="dialog" onClick={() => setConfirmer(true)}>Supprimer</Action>
          <BoutonFermer titre="Tout désélectionner" onClick={() => d.setSelection({ tout: false, ids: new Set() })} />
        </div>
      )}
      {confirmer && nChoisies > 0 && (
        <Confirmer question={`Supprimer ${nChoisies} pièce${nChoisies > 1 ? 's' : ''} ?`} action="Supprimer"
          detail={tout ? 'Les fichiers partent ; une candidature déjà envoyée reste.'
            : liees ? `${liees} liée${liees > 1 ? 's' : ''} à une offre : le fichier part, la candidature envoyée reste.` : "Bâties sans annonce : rien d'autre n'en dépend."}
          onAnnuler={() => setConfirmer(false)} onConfirmer={supprimer} />
      )}
      {aEffacer && (
        <Confirmer question={`Supprimer ${aEffacer.nom || 'cette pièce'} ?`} action="Supprimer"
          detail={aEffacer.offre_reelle ? 'Le fichier part, la candidature envoyée reste.' : "Bâtie sans annonce : rien d'autre n'en dépend."}
          onAnnuler={() => setAEffacer(null)} onConfirmer={async () => { if (await d.supprimer([aEffacer])) setAEffacer(null); }} />
      )}
      <div ref={galerie} className="galerie" onScroll={mesurer}>
        <div className="parties-g" style={{ paddingTop: avant, paddingBottom: apres }}>
          {montrees.map((p) => {
            const corps = p.debut + p.ecart + p.tete;
            const r0 = Math.max(0, Math.min(p.rangees - 1, Math.floor((haut0 - corps) / pas)));
            const r1 = Math.max(r0 + 1, Math.min(p.rangees, Math.ceil((bas0 - corps) / pas)));
            return (
              <section key={p.cle} className={`partie-g${p.ouvert ? '' : ' replie'}`} style={{ paddingTop: p.ecart }} aria-label={p.titre ? p.lib : undefined}>
                {p.titre && (
                  <button type="button" className="partie-tete" aria-expanded={p.ouvert} onClick={() => basculerPartie(p.cle)}>
                    {ICONES.chevron}{p.classe && <i className={`partie-pt ${p.classe}`} aria-hidden="true" />}
                    <b>{p.lib}</b>{p.sous && <span className="partie-sous">{p.sous}</span>}<span className="partie-n">{nombre(p.elements.length)}</span>
                  </button>
                )}
                {p.ouvert && p.rangees > 0 && (
                  <div className="grille-g" style={{ paddingTop: r0 * pas, paddingBottom: (p.rangees - r1) * pas }}>
                    {p.elements.slice(r0 * grille.cols, r1 * grille.cols).map((e) => ('modele' in e ? (
                      <VignetteModele key={`m ${e.modele.nom}`} m={e.modele} ouverte={onglet === 'spontane' && objet === e.modele.nom} ouvrir={() => ouvrir('spontane', e.modele.nom)} dire={d.dire} />
                    ) : (
                      <Vignette key={clePiece(e.piece)} p={e.piece} cochee={cochee(clePiece(e.piece))} ouverte={onglet === 'fiche' && objet === clePiece(e.piece)}
                        cocher={(c) => cocher(clePiece(e.piece), c)} ouvrir={() => ouvrir('fiche', clePiece(e.piece))} supprimer={() => setAEffacer(e.piece)} dire={d.dire} />
                    )))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
        {/* Fin de ce qui est lu, la suite pas encore là : une mini icône le dit */}
        {genre !== 'spontanes' && lot && !lot.fini && (!chrono || finProche) && (
          <span className="suite-g barres vivant charge-apercu" role="status" aria-label="D'autres documents restent à charger"><i /><i /><i /><i /></span>
        )}
        {genre === 'spontanes' && !modelesMontres.length && (
          <p className="vide-g">{!d.parametres ? 'Chargement…' : modeles.length ? 'Aucun modèle à cette recherche.' : 'Aucun modèle encore : « Créer document », puis « Bâtir le CV ».'}</p>
        )}
        {genre !== 'spontanes' && !pieces.length && !modelesMontres.length && (
          <p className="vide-g">{lot ? `${genre === 'lettre' ? 'Aucune lettre' : genre === 'tous' ? 'Aucun document' : 'Aucun CV'} à ces filtres.` : 'Chargement…'}</p>
        )}
      </div>
      {d.avis}
    </Fenetre>
  );
}

// Les trois points : ouvrir, télécharger, supprimer, dans un menu en verre
function MenuPiece({ titre, ouvrir, telecharger: tirer, supprimer }: { titre: string; ouvrir: () => void; telecharger?: () => void; supprimer?: () => void }) {
  const { ouvert, setOuvert, fermer, hote } = useMenu(true);
  const choisir = (f: () => void) => () => {
    fermer();
    f();
  };
  return (
    <div ref={hote} className={`menu-hote cd-menu${ouvert ? ' ouvert' : ''}`}>
      <button type="button" className="cd-plus" title="Plus" aria-label={`Plus : ${titre}`} aria-haspopup="menu" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>{ICONES.points}</button>
      {ouvert && (
        <Menu role="menu" aria-label={titre}>
          <div className="menu-liste">
            <button type="button" role="menuitem" className="menu-option" onClick={choisir(ouvrir)}>{ICONES.oeil}<span>Ouvrir</span></button>
            {tirer && <button type="button" role="menuitem" className="menu-option" onClick={choisir(tirer)}>{ICONES.telecharger}<span>Télécharger</span></button>}
            {supprimer && <button type="button" role="menuitem" className="menu-option rouge" onClick={choisir(supprimer)}>{ICONES.supprimer}<span>Supprimer</span></button>}
          </div>
        </Menu>
      )}
    </div>
  );
}

// Carte d'une pièce : son badge la coche, un clic ailleurs ouvre sa fiche
function Vignette({ p, cochee, ouverte, cocher, ouvrir, supprimer, dire }: {
  p: Production; cochee: boolean; ouverte: boolean; cocher: (c: boolean) => void; ouvrir: () => void; supprimer: () => void; dire: Documents['dire'];
}) {
  const lien = `${RELAIS}/productions/${p.candidature}/${p.nature}`;
  const titre = `${p.poste || '(sans intitulé)'} · ${p.entreprise || '—'}`;
  const [etat, classe] = etatPiece(p);
  const sansApercu = <div className={`page${p.nature === 'lettre' ? ' lettre' : ''}`} style={{ ['--t' as string]: p.fond_accent || '#6E8FFE' }}><span className="format">{p.format || '?'}</span></div>;
  return (
    <article className={`carte-d${cochee ? ' coche' : ''}${ouverte ? ' ouverte' : ''}`} aria-label={titre}>
      <button type="button" className="v-ouvrir" aria-label={`Ouvrir la fiche de fabrication : ${titre}`} data-ouvre="fiche" data-objet={clePiece(p)} onClick={ouvrir} />
      <div className="cd-tete">
        <button type="button" role="checkbox" aria-checked={cochee} className={`cd-type ${p.nature}`} title="Sélectionner" aria-label={`Sélectionner ${titre}`} onClick={() => cocher(!cochee)}>
          <span>{p.nature === 'cv' ? 'CV' : 'LM'}</span>{ICONES.coche}
        </button>
        <strong className="cd-nom" title={titre}>{p.poste || '(sans intitulé)'}</strong>
        <MenuPiece titre={titre} ouvrir={ouvrir} supprimer={supprimer}
          telecharger={() => { telecharger(`/productions/${p.candidature}/${p.nature}`).catch((e) => dire(message(e), true)); }} />
      </div>
      <div className="cd-apercu">
        {p.apercu ? <ApercuPage src={`${lien}/apercu?v=${encodeURIComponent(p.nom || p.date)}`} repli={sansApercu} /> : sansApercu}
      </div>
      <div className="cd-pied" title={`${titre} · ${quand(p.date)} · profil ${sansJson(p.profil) || '—'}`}>
        <i className={`cd-pt ${classe}`} role="img" aria-label={etat}
          title={p.essai ? "Essai de mise en page : aucune fiche d'employeur n'a été créée, rien n'est entré dans la file à postuler, et les comptes de compétences l'ignorent." : etat} />
        <span className="cd-ent">{p.entreprise || '—'}</span>
        <time dateTime={p.date}>{jourMois(p.date)}</time>
      </div>
    </article>
  );
}

// Carte d'un modèle spontané, « à bâtir » tant que sa page manque
function VignetteModele({ m, ouverte, ouvrir, dire }: { m: Modele; ouverte: boolean; ouvrir: () => void; dire: Documents['dire'] }) {
  const lien = `${RELAIS}/cv-spontanes/${encodeURIComponent(m.nom)}`;
  const classe = m.cv ? 'ep-envoi' : 'ep-neutre';
  return (
    <article className={`carte-d modele${ouverte ? ' ouverte' : ''}`} aria-label={`Modèle ${m.nom}`}>
      <button type="button" className="v-ouvrir" aria-label={`Ouvrir le modèle ${m.nom}`} data-ouvre="spontane" data-objet={m.nom} onClick={ouvrir} />
      <div className="cd-tete">
        <span className="cd-type cv" aria-hidden="true"><span>CV</span></span>
        <strong className="cd-nom" title={m.nom}>{m.nom}</strong>
        <MenuPiece titre={`Modèle ${m.nom}`} ouvrir={ouvrir}
          telecharger={m.cv ? () => { telecharger(`/cv-spontanes/${encodeURIComponent(m.nom)}/fichier`).catch((e) => dire(message(e), true)); } : undefined} />
      </div>
      <div className="cd-apercu">
        {m.cv ? <ApercuPage src={`${lien}/apercu?v=${encodeURIComponent(m.cv)}`} /> : <div className="page a-batir"><span className="format">à bâtir</span></div>}
      </div>
      <div className="cd-pied" title={`${m.nom} · ${m.destination || '—'} · ${m.poste || 'poste du profil'} · ${sansJson(m.profil) || '—'}`}>
        <i className={`cd-pt ${classe}`} role="img" aria-label={m.cv ? 'Bâti' : 'À bâtir'} title={m.cv ? 'Bâti' : 'À bâtir'} />
        <span className="cd-ent">{m.destination || '—'}</span>
      </div>
    </article>
  );
}
