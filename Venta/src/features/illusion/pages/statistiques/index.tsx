'use client';

import '../metriques/metriques.css';
import './statistiques.css';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Fenetre, usePanneau } from '../../dock/Dock';
import { Panneau, type Onglet } from '../../dock/Panneau';
import { ongletFicheEntreprise } from '../../partage/FicheEntreprise';
import { ongletFicheOffre } from '../../partage/FicheOffre';
import type { ProprietesPage } from '../liste';
import { Carte, ListeFantomes, jours, nombre, pluriel, pourcent, useLignesQuiTiennent, type Fantome } from '../metriques/panneaux';
import { useEchap } from '../commun';
import { MenuFiltre } from '../../elements/Menu';
import { ICONES } from '../../elements/icones';
import { ChampRecherche } from '../../elements/ChampRecherche';
import { jourMoisIso, libelleSource, message } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

// Une offre telle que /metriques/utilisateur la rend, clés vides omises
type Fait = {
  j?: string; p?: string; m?: string[]; f?: 1; s?: string; cv?: string; pr?: string; k?: string[];
  v?: Record<string, string>; t?: string[]; d?: number; ar?: 1; l?: number; lr?: 1;
  src?: string; e?: string; o?: 1; lt?: 1; ats?: string; km?: number; rn?: string;
  dv?: number; da?: number; dl?: number; dlr?: number; jt?: string;
};
type PageStats = { offres: Fait[]; variantes: Record<string, number> };
// Les sortes d'éléments qu'on choisit pour croiser les chiffres
type Sorte = 'cv' | 'pr' | 'poste' | 'metier' | 'competence' | 'reponse' | 'mode' | 'structure' | 'photo' | 'famille'
  | 'publication' | 'src' | 'envoi' | 'lettre' | 'ats' | 'accord' | 'jour_envoi' | 'heure_envoi' | 'jour_reponse'
  | 'heure_reponse';
type Selection = Partial<Record<Sorte, string[]>>;
// Les envois par Illusion ou à la main, les premières réponses par nature
type Comptes = {
  offres: number; envoyees: number; auto: number; main: number; echecs: number; reponses: number;
  natures: Record<string, number>; entretiens: number; refus: number; arep: number; relancees: number;
  relances: number; suivies: number; delais: number[];
};
// Une valeur, ses comptes dans la période et ses trouvées des deux fenêtres
type Ligne = { valeur: string; c: Comptes; avant: number; apres: number };
type Colonne = 'trouvees' | 'tendance' | 'envoyees' | 'reponses' | 'entretiens' | 'candidatures' | 'part';
type Fiche = { cle: string; titre: string; sortes: Sorte[]; carte: Colonne[]; detail: Colonne[]; intro: string; vide: string; mot?: string; d?: string };
// Une courbe : nom, teinte (variable CSS), tirets ou points si teinte partagée
type Courbe = { cle: string; nom: string; teinte: string; trait?: 'tirets' | 'points' };
// Une courbe tracée : une valeur par abscisse, levée là où elle manque
type Trace = Courbe & { valeurs: (number | null)[] };
// Des courbes par jour, ou par heure aujourd'hui : abscisses et valeurs
type Suite = { x: string[]; heures: boolean; v: Record<string, number[]> };
type Graphe = 'courbes' | 'heures-envoi' | 'heures-reponse';
type Calcul = {
  fenetre: number; tete: Comptes; envoyees: number; lignes: Record<Sorte, Ligne[]>; accord: number | null;
  courbes: Suite; grilleEnvois: number[][]; grilleReponses: number[][];
};

const ENVOYEE = 'POSTULEE';
const REPONSES = new Set(['refus', 'proposition', 'rendez_vous', 'prise_information']);
const NATURES: Record<string, string> = {
  candidature_recue: 'Accusé de réception', refus: 'Refus', rendez_vous: 'Entretien proposé', proposition: 'Proposition',
  prise_information: "Demande d'information", sans: 'Sans réponse',
};
const ORDRE_NATURES = Object.keys(NATURES);
const NOMS: Record<Sorte, string> = {
  cv: 'Profil de CV', pr: 'Profil de recherche', poste: 'Poste', metier: 'Métier', competence: 'Compétence', reponse: 'Réponse',
  mode: 'Fond', structure: 'Structure', photo: 'Photo', famille: 'Police', publication: 'Publication', src: 'Source',
  envoi: "Mode d'envoi", lettre: 'Lettre', ats: 'ATS', accord: 'Compétences en commun', jour_envoi: "Jour d'envoi",
  heure_envoi: "Heure d'envoi", jour_reponse: 'Jour de réponse', heure_reponse: 'Heure de réponse',
};
const SORTES = Object.keys(NOMS) as Sorte[];
// Sortes du marché : ce qu'on y trouve monte ou baisse d'une fenêtre à l'autre
const MARCHE = new Set<Sorte>(['pr', 'poste', 'metier', 'publication', 'src']);
const SEMAINE = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
// Les vingt-quatre heures de la journée
const HEURES = Array.from({ length: 24 }, (_, h) => h);
const libelleHeure = (h: number) => `${h} h`;
// Le moment d'un envoi ou d'une première réponse, à l'heure du navigateur
const envoiDe = (f: Fait) => (f.e ? new Date(f.e) : null);
const reponseDe = (f: Fait) => (f.e && f.d != null && f.rn ? new Date(Date.parse(f.e) + f.d * 864e5) : null);
// Un événement daté en jours depuis l'envoi
const apres = (f: Fait, jours?: number) => (f.e && jours != null ? Date.parse(f.e) + jours * 864e5 : null);
// La première réponse d'une nature, à sa date
const premiere = (nature: string) => (f: Fait) => (f.rn === nature ? reponseDe(f)?.getTime() ?? null : null);
// Les courbes d'Évolution aux teintes des tuiles, chaque détail sous son total
const COURBES: (Courbe & { quand: (f: Fait) => number | null })[] = [
  { cle: 'detectees', nom: 'Détectées', teinte: '--c-offres', quand: (f) => (f.jt ? Date.parse(f.jt) : null) },
  { cle: 'envoyees', nom: 'Envoyées', teinte: '--c-envoi', quand: (f) => (f.s === ENVOYEE ? apres(f, 0) : null) },
  { cle: 'auto', nom: 'Par Illusion', teinte: '--c-envoi', trait: 'points', quand: (f) => (f.s === ENVOYEE && !f.o ? apres(f, 0) : null) },
  { cle: 'main', nom: 'À la main', teinte: '--c-envoi', trait: 'tirets', quand: (f) => (f.s === ENVOYEE && f.o ? apres(f, 0) : null) },
  { cle: 'echecs', nom: 'Échecs', teinte: '--c-echec', quand: (f) => (f.s === 'ECHEC' ? apres(f, 0) : null) },
  { cle: 'proposition', nom: 'Proposition', teinte: '--c-entretien', trait: 'points', quand: premiere('proposition') },
  { cle: 'rendez_vous', nom: 'Entretien proposé', teinte: '--c-entretien', trait: 'tirets', quand: premiere('rendez_vous') },
  { cle: 'prise_information', nom: "Demande d'information", teinte: '--c-reponse', trait: 'points', quand: premiere('prise_information') },
  { cle: 'refus', nom: 'Refus', teinte: '--c-refus', quand: premiere('refus') },
  { cle: 'arep', nom: 'À répondre', teinte: '--c-reponse', trait: 'tirets', quand: (f) => apres(f, f.da) },
  { cle: 'relancees', nom: 'Relancées', teinte: '--c-relance', quand: (f) => apres(f, f.dl) },
  { cle: 'suivies', nom: 'Réponses aux relances', teinte: '--c-relance', trait: 'tirets', quand: (f) => apres(f, f.dlr) },
];
// Réponses et winrate selon les compétences en commun, aux couleurs des tuiles
const COURBES_ACCORD: Courbe[] = [
  { cle: 'reponses', nom: 'Réponses', teinte: '--c-reponse' }, { cle: 'winrate', nom: 'Winrate (entretiens)', teinte: '--c-entretien' },
];
// La clé d'une courbe : un trait plein, en tirets ou en points comme son tracé
const cleDe = (t: Courbe) => {
  const [plein, pas] = t.trait === 'points' ? [2, 4] : [4, 7];
  return { background: t.trait ? `repeating-linear-gradient(90deg, var(${t.teinte}) 0 ${plein}px, transparent ${plein}px ${pas}px)` : `var(${t.teinte})` };
};
// Les graphes, avant les cartes : leur détail est leur tableau
const GRAPHES: Record<Graphe, { titre: string; intro: string }> = {
  courbes: { titre: 'Évolution', intro: "Chaque jour, ou chaque heure sur Aujourd'hui : les offres détectées, les envois (par Illusion, à la main), les échecs, les premières réponses par nature, puis les demandes à traiter, relances et réponses aux relances, au moment de chaque événement." },
  'heures-envoi': { titre: 'Envois : jour et heure', intro: "Les candidatures envoyées, par jour de la semaine et heure. Un clic sur une case, un jour ou une heure la croise avec le reste." },
  'heures-reponse': { titre: 'Réponses : jour et heure', intro: "Les premières réponses reçues, par jour de la semaine et heure. Un clic sur une case, un jour ou une heure la croise avec le reste." },
};
const TETES: Record<Colonne, string> = {
  trouvees: 'Trouvées', tendance: 'Tendance', envoyees: 'Envoyées', reponses: 'Réponses', entretiens: 'Entretiens',
  candidatures: 'Candidatures', part: 'Part',
};
// Une carte rend au plus trente lignes : son détail les montre toutes
const CARTE_MAX = 30;
const APPORT: Colonne[] = ['envoyees', 'reponses', 'entretiens'];
const COURS: Colonne[] = ['trouvees', 'tendance', 'envoyees', 'entretiens'];
const COURS_DETAIL: Colonne[] = ['trouvees', 'tendance', 'envoyees', 'reponses', 'entretiens'];
const FICHES: Fiche[] = [
  { cle: 'accord', titre: 'Compétences en commun', sortes: ['accord'], carte: APPORT, detail: APPORT,
    vide: 'Aucune compétence comparée dans la période.',
    intro: "Part des compétences demandées par l'offre que le CV présentait, et ce que chaque tranche a donné." },
  { cle: 'cv', titre: 'Profils de CV', sortes: ['cv'], carte: APPORT, detail: APPORT, mot: 'profil', vide: 'Aucune candidature dans la période.',
    intro: "Ce que chaque profil de CV a donné ; les entretiens sur les envois font le winrate." },
  { cle: 'pr', titre: 'Profils de recherche', sortes: ['pr'], carte: COURS, detail: COURS_DETAIL, mot: 'profil', vide: 'Aucune offre dans la période.',
    intro: "Les offres que chaque profil de recherche a ramenées, puis ce qu'elles ont donné." },
  { cle: 'poste', titre: 'Postes', sortes: ['poste'], carte: COURS, detail: COURS_DETAIL, mot: 'intitulé', vide: 'Aucune offre dans la période.',
    intro: 'Les intitulés détectés, leurs écritures voisines réunies (« H/F », tirets, majuscules).' },
  { cle: 'metier', titre: 'Métiers', sortes: ['metier'], carte: COURS, detail: COURS_DETAIL, mot: 'métier', vide: 'Aucune offre dans la période.',
    intro: "Les familles de métiers que l'IA a posées sur les offres." },
  { cle: 'source', titre: 'Sources', sortes: ['src'], carte: COURS, detail: COURS_DETAIL, mot: 'source', vide: 'Aucune offre dans la période.',
    intro: "Le jobboard ou le site qui a ramené chaque offre, puis ce que ses offres ont donné." },
  { cle: 'envoi', titre: "Mode d'envoi", sortes: ['envoi'], carte: APPORT, detail: APPORT, vide: 'Aucune candidature dans la période.',
    intro: "Comment chaque candidature est partie, par Illusion ou à la main, et ce que chaque mode a donné." },
  { cle: 'lettre', titre: 'Lettre', sortes: ['lettre'], carte: APPORT, detail: APPORT, vide: 'Aucune candidature dans la période.',
    intro: 'Les candidatures envoyées avec ou sans lettre de motivation, et ce que chacune a donné.' },
  { cle: 'ats', titre: 'ATS', sortes: ['ats'], carte: APPORT, detail: APPORT, vide: 'Aucune candidature dans la période.',
    intro: "Par quel ATS chaque candidature est passée, ou par aucun ; « ATS non relevé » quand le site n'a pas été noté." },
  { cle: 'competence', titre: 'Compétences', sortes: ['competence'], carte: APPORT, detail: APPORT, mot: 'compétence',
    vide: 'Aucune compétence notée dans la période.', intro: "Les compétences mises en avant sur le CV, et ce qu'elles ont donné." },
  { cle: 'reponse', titre: 'Réponses', sortes: ['reponse'], carte: ['candidatures', 'part'], detail: ['candidatures', 'part'],
    vide: 'Aucune candidature envoyée dans la période.',
    intro: "Ce que les employeurs ont répondu aux candidatures envoyées ; un accusé de réception n'en est pas une." },
  { cle: 'tirage', titre: 'CV', sortes: ['mode', 'structure', 'photo', 'famille'], carte: APPORT, detail: APPORT, d: 'Fond, structure, photo, police',
    vide: 'Aucun CV tiré dans la période.', intro: 'Ce que le tirage du CV (fond, structure, photo, police) change aux réponses.' },
  { cle: 'publication', titre: 'Publication', sortes: ['publication'], carte: COURS, detail: COURS_DETAIL, d: 'Postes neufs ou republiés',
    vide: 'Aucune offre dans la période.', intro: "Une offre FANTÔME reprend un poste déjà publié dans les 90 jours : répond-il moins qu'un neuf ?" },
];

const RACCOURCIS: [number, string][] = [[1, "Aujourd'hui"], [7, '7 jours'], [30, '30 jours'], [90, '90 jours'], [0, 'Tout']];
const ilYa = (n: number) => new Date(Date.now() - n * 864e5).toLocaleDateString('sv-SE');
// La période demandée ; `fois` 2 y ajoute la fenêtre d'avant, pour la tendance
const requete = (j: number, compte: string, fois = 2) => new URLSearchParams(Object.entries({
  debut: j ? ilYa(fois * j - 1) : '', fin: j ? ilYa(0) : '', compte,
}).filter(([, v]) => v)).toString();

// Le jour de la semaine et l'heure d'un moment
const jourSemaine = (q: Date) => SEMAINE[(q.getDay() + 6) % 7];
const heureDe = (q: Date) => libelleHeure(q.getHours());

// Les valeurs d'une offre pour une sorte ; aucune : elle n'en est pas
function valeurs(f: Fait, s: Sorte): string[] {
  switch (s) {
    case 'cv': return f.cv ? [f.cv] : f.s ? ['—'] : [];
    case 'pr': return [f.pr ?? '—'];
    case 'poste': return f.p ? [f.p] : [];
    case 'metier': return f.m ?? ['—'];
    case 'competence': return f.k ?? [];
    case 'reponse': return f.s !== ENVOYEE ? [] : [...(f.t ?? []), ...(f.t?.some((t) => REPONSES.has(t)) ? [] : ['sans'])];
    case 'publication': return [f.f ? 'FANTÔME' : 'Première publication'];
    case 'src': return f.src ? [f.src] : [];
    case 'envoi': return f.s ? [f.o ? 'À la main' : 'Par Illusion'] : [];
    case 'lettre': return f.s ? [f.lt ? 'Avec lettre' : 'Sans lettre'] : [];
    case 'ats': return f.s ? [f.ats === 'aucun' ? 'Sans ATS' : f.ats ?? 'ATS non relevé'] : [];
    case 'accord': return f.km == null ? [] : [tranche(f.km)];
    case 'jour_envoi': case 'heure_envoi': {
      const q = envoiDe(f);
      return q ? [s === 'jour_envoi' ? jourSemaine(q) : heureDe(q)] : [];
    }
    case 'jour_reponse': case 'heure_reponse': {
      const q = reponseDe(f);
      return q ? [s === 'jour_reponse' ? jourSemaine(q) : heureDe(q)] : [];
    }
    default: return f.v?.[s] ? [f.v[s]] : [];
  }
}

// Une tranche de dix points de compétences en commun, la dernière jusqu'à 100
function tranche(km: number) {
  const b = Math.min(90, Math.floor(km / 10) * 10);
  return `${b}–${b === 90 ? 100 : b + 9} %`;
}

// Les dix tranches de compétences en commun, de la plus basse à la plus haute
const TRANCHES_ACCORD = Array.from({ length: 10 }, (_, i) => tranche(i * 10));

const jourDe = (ms: number) => new Date(ms).toLocaleDateString('sv-SE');

// Les jours de `debut` à `fin` compris, au fuseau du navigateur
function joursEntre(debut: string, fin: string) {
  const [a, m, j] = debut.split('-').map(Number);
  const jours: string[] = [];
  for (const d = new Date(a, m - 1, j); jourDe(d.getTime()) <= fin; d.setDate(d.getDate() + 1)) jours.push(jourDe(d.getTime()));
  return jours;
}

// Gardée si elle a une valeur choisie de chaque sorte, hors celles de `sauf`
const garde = (f: Fait, sel: Selection, ...sauf: Sorte[]) => (Object.entries(sel) as [Sorte, string[]][])
  .every(([s, choisis]) => sauf.includes(s) || !choisis.length || valeurs(f, s).some((v) => choisis.includes(v)));

// Un créneau de réponse est une fenêtre de temps, pas un tri des offres
const MOMENTS_REPONSE: Sorte[] = ['jour_reponse', 'heure_reponse'];
// La réponse d'une offre compte-t-elle sous les moments choisis ?
const dansMoments = (sel: Selection) => (f: Fait) => MOMENTS_REPONSE
  .every((s) => !sel[s]?.length || valeurs(f, s).some((v) => sel[s]?.includes(v)));

// Le créneau choisi : vrai pour un moment qui y tombe ; aucun choix, aucun créneau
function creneau(sel: Selection) {
  const jours = sel.jour_reponse ?? [];
  const heures = sel.heure_reponse ?? [];
  if (!jours.length && !heures.length) return null;
  return (quand: number | null) => {
    if (quand == null) return false;
    const q = new Date(quand);
    return (!jours.length || jours.includes(jourSemaine(q))) && (!heures.length || heures.includes(heureDe(q)));
  };
}

// Les comptes d'un créneau : chaque événement compte à son propre moment
function compterCreneau(faits: Fait[], dans: (quand: number | null) => boolean): Comptes {
  const c = comptesVides();
  for (const f of faits) {
    if (dans(f.jt ? Date.parse(f.jt) : null)) c.offres += 1;
    if (f.s === 'ECHEC' && dans(apres(f, 0))) c.echecs += 1;
    if (f.s !== ENVOYEE) continue;
    if (dans(apres(f, 0))) {
      c.envoyees += 1;
      c[f.o ? 'main' : 'auto'] += 1;
    }
    if (dans(reponseDe(f)?.getTime() ?? null)) {
      c.reponses += 1;
      if (f.t?.includes('refus')) c.refus += 1;
      if (f.d != null) c.delais.push(f.d);
      if (f.rn) c.natures[f.rn] = (c.natures[f.rn] ?? 0) + 1;
    }
    if (dans(apres(f, f.dv))) c.entretiens += 1;
    if (f.ar && dans(apres(f, f.da))) c.arep += 1;
    if (f.l && dans(apres(f, f.dl))) {
      c.relancees += 1;
      c.relances += f.l;
    }
    if (f.lr && dans(apres(f, f.dlr))) c.suivies += 1;
  }
  return c;
}

// La sélection avec cette valeur posée ou retirée ; une sorte vide disparaît
function poser(sel: Selection, s: Sorte, v: string, oui: boolean): Selection {
  const { [s]: avant = [], ...autres } = sel;
  const apresPose = oui ? (avant.includes(v) ? avant : [...avant, v]) : avant.filter((x) => x !== v);
  return apresPose.length ? { ...autres, [s]: apresPose } : autres;
}

const comptesVides = (): Comptes => ({
  offres: 0, envoyees: 0, auto: 0, main: 0, echecs: 0, reponses: 0, natures: {}, entretiens: 0, refus: 0, arep: 0,
  relancees: 0, relances: 0, suivies: 0, delais: [],
});

function compter(faits: Fait[]): Comptes {
  const c = comptesVides();
  for (const f of faits) {
    c.offres += 1;
    if (f.s === 'ECHEC') c.echecs += 1;
    if (f.s !== ENVOYEE) continue;
    const t = f.t ?? [];
    c.envoyees += 1;
    c[f.o ? 'main' : 'auto'] += 1;
    if (f.rn) c.natures[f.rn] = (c.natures[f.rn] ?? 0) + 1;
    if (t.some((x) => REPONSES.has(x))) c.reponses += 1;
    if (t.includes('rendez_vous')) c.entretiens += 1;
    if (t.includes('refus')) c.refus += 1;
    if (f.ar) c.arep += 1;
    if (f.l) {
      c.relancees += 1;
      c.relances += f.l;
      if (f.lr) c.suivies += 1;
    }
    if (f.d != null) c.delais.push(f.d);
  }
  return c;
}

// Arrondi au pair, comme le round() du serveur : 12,5 % donne 12 %
const arrondi = (x: number) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));
const pct = (n: number, sur: number) => (sur ? arrondi((100 * n) / sur) : null);

function mediane(v: number[]) {
  if (!v.length) return null;
  const t = [...v].sort((a, b) => a - b);
  const m = t.length >> 1;
  return Math.round((t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2) * 10) / 10;
}

// Les graduations d'un axe : quatre pas environ, de 1, 2 ou 5 puissance de dix
function graduer(max: number) {
  const brut = Math.max(max, 4) / 4;
  const p = 10 ** Math.floor(Math.log10(brut));
  const pas = [1, 2, 5, 10].map((m) => m * p).find((m) => m >= brut - 1e-9) ?? 10 * p;
  return Array.from({ length: Math.max(2, Math.ceil(max / pas - 1e-9) + 1) }, (_, k) => k * pas);
}

// Les lignes d'une sorte, comptées sous tous les choix sauf le sien
function lignesDe(faits: Fait[], s: Sorte, sel: Selection, debut: string, fen: { avant: string; depuis: string }): Ligne[] {
  const groupes = new Map<string, Fait[]>((sel[s] ?? []).map((v) => [v, []]));
  const repondue = dansMoments(sel);
  const dans = creneau(sel);
  for (const f of faits) {
    // Les natures se lisent au moment choisi ; les autres sortes, sur toutes
    if (!garde(f, sel, s, ...MOMENTS_REPONSE) || (s === 'reponse' && !repondue(f))) continue;
    for (const v of valeurs(f, s)) {
      const g = groupes.get(v);
      if (g) g.push(f);
      else groupes.set(v, [f]);
    }
  }
  const lignes = [...groupes].map(([valeur, fs]) => {
    const periode = fs.filter((f) => (f.j ?? '') >= debut);
    // Dans un créneau, chaque valeur compte ses événements à leur moment
    return {
      valeur, c: dans && s !== 'reponse' ? compterCreneau(periode, dans) : compter(periode),
      avant: fs.filter((f) => (f.j ?? '') >= fen.avant && (f.j ?? '') < fen.depuis).length,
      apres: fs.filter((f) => (f.j ?? '') >= fen.depuis).length,
    };
  });
  const vivante = ({ c }: Ligne) => c.offres || c.envoyees || c.echecs || c.reponses || c.entretiens || c.arep || c.relancees;
  // Hors période, une valeur ne reste que choisie, ou en baisse sur le marché
  return lignes.filter((l) => vivante(l) || (MARCHE.has(s) && l.avant) || sel[s]?.includes(l.valeur)).sort(
    s === 'reponse' ? (a, b) => ORDRE_NATURES.indexOf(a.valeur) - ORDRE_NATURES.indexOf(b.valeur)
      : s === 'accord' ? (a, b) => parseInt(b.valeur, 10) - parseInt(a.valeur, 10)
      : MARCHE.has(s) ? (a, b) => b.c.offres - a.c.offres || b.avant - a.avant || a.valeur.localeCompare(b.valeur)
        : (a, b) => b.c.envoyees - a.c.envoyees || b.c.offres - a.c.offres || a.valeur.localeCompare(b.valeur));
}

// L'écart des trouvées entre la fenêtre d'avant et la dernière
function tendance({ avant, apres: depuis }: Ligne): [string, string] {
  if (!avant) return depuis ? ['nouveau', 'hausse'] : ['—', ''];
  const e = arrondi((100 * (depuis - avant)) / avant);
  return e > 0 ? [`▲ +${e} %`, 'hausse'] : e < 0 ? [`▼ −${-e} %`, 'baisse'] : ['= 0 %', ''];
}

function cellule(col: Colonne, l: Ligne, envoyees: number, fenetre: number) {
  const c = l.c;
  if (col === 'trouvees') return nombre(c.offres);
  if (col === 'tendance') {
    const [texte, sens] = tendance(l);
    const [depuis, avant] = fenetre === 1 ? ["aujourd'hui", 'hier'] : [`ces ${fenetre} derniers jours`, `les ${fenetre} d'avant`];
    return <span className={sens || undefined} title={`${l.apres} ${depuis}, ${l.avant} ${avant}`}>{texte}</span>;
  }
  if (col === 'part') return pourcent(pct(c.envoyees, envoyees));
  if (col === 'envoyees' || col === 'candidatures') return nombre(c.envoyees);
  if (!c.envoyees) return '—';
  return col === 'reponses' ? `${nombre(c.reponses)} · ${pourcent(pct(c.reponses, c.envoyees))}`
    : `${c.entretiens}/${c.envoyees} · ${pourcent(pct(c.entretiens, c.envoyees))}`;
}

// Le nom lu d'une valeur : la police sans ses replis, la structure sans .svg
const nomDe = (s: Sorte, v: string) => (s === 'reponse' ? NATURES[v] ?? v : s === 'src' ? libelleSource(v)
  : s === 'famille' ? v.split(',')[0].replace(/["']/g, '').trim() || v
    : s === 'structure' ? v.replace(/\.svg$/i, '') : v);

export default function PageStatistiques({ compte: moi }: ProprietesPage) {
  return (
    <PageDock id="statistiques" principal="metriques" panneau={null}
      fenetres={{ metriques: { mini: [560, 420], pref: [760, 480], flot: [920, 620] }, panneau: { flot: [480, 600] } }}>
      <Statistiques admin={moi.admin} />
    </PageDock>
  );
}

function Statistiques({ admin }: { admin: boolean }) {
  const { onglet, objet, ouvrir, fermer } = usePanneau();
  const [duree, setDuree] = useState(() => repris<number>('statistiques:jours', 30));
  // « » : mon compte ; l'admin peut lire celui de n'importe qui
  const [compte, setCompte] = useState(() => repris<string>('statistiques:compte', ''));
  const [comptes, setComptes] = useState<string[]>([]);
  // Chaque période lue reste en mémoire : y revenir ne recharge rien d'abord
  const [pages, setPages] = useState(() => repris<Record<string, PageStats>>('statistiques:pages', {}));
  const [selection, setSelection] = useState(() => repris<Selection>('statistiques:selection', {}));
  const [cachees, basculerCourbe] = useCachees('courbes');
  const [erreur, setErreur] = useState('');
  const [fantomes, setFantomes] = useState<Fantome[] | null>(null);
  const [erreurFantomes, setErreurFantomes] = useState('');
  useGarder('statistiques', { jours: duree, compte, pages, selection });
  const q = requete(duree, compte);
  const page = pages[q] ?? null;

  useEffect(() => {
    let vivant = true;
    appeler<PageStats>(`/metriques/utilisateur?${q}`).then((p) => {
      if (!vivant) return;
      setPages((avant) => ({ ...avant, [q]: p }));
      setErreur('');
    }).catch((e) => {
      if (vivant) setErreur(message(e));
    });
    appeler<Fantome[]>(`/vues/metriques/fantomes?${requete(duree, compte, 1)}`).then((f) => {
      if (!vivant) return;
      setFantomes(f);
      setErreurFantomes('');
    }).catch((e) => {
      if (vivant) setErreurFantomes(message(e));
    });
    return () => {
      vivant = false;
    };
  }, [q, duree, compte]);

  useEffect(() => {
    if (admin) appeler<string[]>('/metriques/comptes').then(setComptes).catch(() => undefined);
  }, [admin]);

  useEchap(() => {
    if (onglet) fermer();
  });
  const ouvrirDetail = useCallback((d: string) => ouvrir('detail', d), [ouvrir]);
  const voirOffre = (c: string) => ouvrir('fiche-offre', c);
  const voirEntreprise = (s: string) => ouvrir('fiche-entreprise', s);
  // Un clic choisit la valeur, un second la rend
  const basculer = useCallback((s: Sorte, v: string) => setSelection((sel) => poser(sel, s, v, !sel[s]?.includes(v))), []);
  // Une case de grille pose son jour et son heure, ou les retire ensemble
  const choisirCase = useCallback((sj: Sorte, vj: string, sh: Sorte, vh: string) => setSelection((sel) => {
    const deja = !!sel[sj]?.includes(vj) && !!sel[sh]?.includes(vh);
    return poser(poser(sel, sj, vj, !deja), sh, vh, !deja);
  }), []);
  // Une heure ou un jour : sa colonne ou sa ligne seule, l'autre axe se vide
  const choisirAxe = useCallback((s: Sorte, v: string, autre: Sorte) => setSelection((sel) => {
    const { [autre]: _vide, ...reste } = sel;
    return poser(reste, s, v, !sel[s]?.includes(v));
  }), []);

  const calcul = useMemo((): Calcul | null => {
    if (!page) return null;
    // Tendance : la période face à celle d'avant ; sur tout, trente jours
    const fenetre = duree || 30;
    const fen = { depuis: ilYa(fenetre - 1), avant: ilYa(2 * fenetre - 1) };
    const debut = duree ? fen.depuis : '';
    const dedans = page.offres.filter((f) => (f.j ?? '') >= debut);
    // Un créneau de réponse choisi ne trie pas les offres : chaque compte s'y date
    const dans = creneau(selection);
    const pendant = (quand: number | null) => !dans || dans(quand);
    const gardes = dedans.filter((f) => garde(f, selection, ...MOMENTS_REPONSE));
    const accords = gardes.flatMap((f) => (f.km == null || !pendant(apres(f, 0)) ? [] : [f.km]));
    // Une grille jour × heure, comptée sous tous les choix sauf les siens
    const grille = (sj: Sorte, sh: Sorte, moment: (f: Fait) => Date | null) => {
      const g = SEMAINE.map(() => HEURES.map(() => 0));
      for (const f of dedans) {
        const quand = moment(f);
        if (quand && garde(f, selection, sj, sh, ...MOMENTS_REPONSE)) g[(quand.getDay() + 6) % 7][quand.getHours()] += 1;
      }
      return g;
    };
    // Les graphes datent chaque événement : toutes les offres lues y servent
    const datees = page.offres.filter((f) => garde(f, selection, ...MOMENTS_REPONSE));
    // Chaque événement compté à son jour, ou à son heure s'il est d'aujourd'hui
    const fin = ilYa(0);
    const heures = duree === 1;
    const caseDe = (t: number) => (!heures ? jourDe(t) : jourDe(t) === fin ? libelleHeure(new Date(t).getHours()) : null);
    const comptes = new Map<string, Record<string, number>>();
    for (const f of datees) {
      for (const c of COURBES) {
        const t = c.quand(f);
        const k = t == null || !pendant(t) ? null : caseDe(t);
        if (k == null) continue;
        const v = comptes.get(k) ?? {};
        v[c.cle] = (v[c.cle] ?? 0) + 1;
        comptes.set(k, v);
      }
    }
    // Sur tout, dès le premier jour qui compte
    const cases = heures ? HEURES.map(libelleHeure) : joursEntre(duree ? ilYa(duree - 1) : [...comptes.keys()].sort()[0] ?? fin, fin);
    return {
      fenetre, tete: dans ? compterCreneau(gardes, dans) : compter(gardes),
      envoyees: dedans.filter((f) => f.s === ENVOYEE && pendant(apres(f, 0))
        && garde(f, selection, 'reponse', ...MOMENTS_REPONSE)).length,
      lignes: Object.fromEntries(SORTES.map((s) => [s, lignesDe(page.offres, s, selection, debut, fen)])) as Record<Sorte, Ligne[]>,
      accord: accords.length ? Math.round(accords.reduce((a, b) => a + b, 0) / accords.length) : null,
      grilleEnvois: grille('jour_envoi', 'heure_envoi', (f) => (f.s === ENVOYEE ? envoiDe(f) : null)),
      grilleReponses: grille('jour_reponse', 'heure_reponse', reponseDe),
      courbes: {
        x: heures ? cases : cases.map(jourMoisIso), heures,
        v: Object.fromEntries(COURBES.map(({ cle }) => [cle, cases.map((k) => comptes.get(k)?.[cle] ?? 0)])),
      },
    };
  }, [page, selection, duree]);

  const corpsDe = (fiche: Fiche) => {
    if (!calcul || !page) return <p className="texte-f">Lecture des statistiques…</p>;
    return (
      <DetailFiche key={fiche.cle} fiche={fiche} calcul={calcul} variantes={page.variantes} selection={selection} basculer={basculer}>
        {fiche.cle === 'publication' && <ListeFantomes fantomes={fantomes} erreur={erreurFantomes} voir={voirOffre} />}
      </DetailFiche>
    );
  };
  // Le détail d'un graphe est son tableau : chaque valeur s'y lit sans survol
  const corpsGraphe = (cle: Graphe) => {
    if (!calcul) return <p className="texte-f">Lecture des statistiques…</p>;
    const intro = <p className="intro-f">{GRAPHES[cle].intro}</p>;
    if (cle === 'heures-envoi' || cle === 'heures-reponse') {
      return <div className="metriques-f">{intro}<TableHeures grille={cle === 'heures-envoi' ? calcul.grilleEnvois : calcul.grilleReponses} /></div>;
    }
    const { x, heures, v } = calcul.courbes;
    // Les jours ou heures actifs, du plus récent au plus ancien
    const actifs = x.flatMap((lib, i) => (COURBES.some((s) => v[s.cle][i]) ? [[lib, i] as const] : [])).reverse();
    return (
      <div className="metriques-f">
        {intro}
        {actifs.length ? (
          // Un groupe par jour, ses seules courbes non nulles : le panneau reste étroit
          <table className="compact tab-bilans jours-s">
            <thead><tr><th>{heures ? 'Heure' : 'Jour'} et courbe</th><th>Nombre</th></tr></thead>
            {actifs.map(([lib, i]) => (
              <tbody key={lib}>
                <tr><th colSpan={2} scope="rowgroup">{lib}</th></tr>
                {COURBES.filter((s) => v[s.cle][i]).map((s) => (
                  <tr key={s.cle}><td><i className="cle-ligne" style={cleDe(s)} />{s.nom}</td><td>{nombre(v[s.cle][i])}</td></tr>
                ))}
              </tbody>
            ))}
          </table>
        ) : <p className="texte-f">Rien sur la période.</p>}
      </div>
    );
  };
  const elements = {
    detail: (d: string): Onglet | null => {
      const fiche = FICHES.find((x) => x.cle === d);
      if (fiche) return { cle: 'detail', titre: fiche.titre, corps: corpsDe(fiche) };
      return d in GRAPHES ? { cle: 'detail', titre: GRAPHES[d as Graphe].titre, corps: corpsGraphe(d as Graphe) } : null;
    },
    'fiche-offre': (c: string) => ongletFicheOffre(c, { ouvrirEntreprise: voirEntreprise }),
    'fiche-entreprise': (s: string) => ongletFicheEntreprise(s, { ouvrirOffre: voirOffre }),
  };
  const [premier, ...autres] = comptes;
  const choix = (Object.entries(selection) as [Sorte, string[]][]).flatMap(([s, vs]) => vs.map((v) => [s, v] as const));
  // En haut à droite : les taux de réponse et d'entretien, puis le délai
  const t = calcul?.tete;
  const enCreneau = !!creneau(selection);
  const resume: [string, string, string][] = !t ? [] : [
    ['Réponses', enCreneau ? nombre(t.reponses) : pourcent(pct(t.reponses, t.envoyees)),
      enCreneau ? 'Réponses reçues dans le créneau' : `${nombre(t.reponses)} réponse(s) sur ${nombre(t.envoyees)} envoi(s)`],
    ['Entretiens', enCreneau ? nombre(t.entretiens) : pourcent(pct(t.entretiens, t.envoyees)),
      enCreneau ? 'Rendez-vous posés dans le créneau' : `${nombre(t.entretiens)} entretien(s) sur ${nombre(t.envoyees)} envoi(s)`],
    ['Délai', jours(mediane(t.delais)), 'Délai médian entre l’envoi et la première réponse'],
  ];

  return (
    <>
      <Fenetre id="metriques" className="tableau statistiques" aria-label="Statistiques" titrePrise="Glisser pour détacher vos statistiques">
        <div className="outils">
          {comptes.length > 1 && (
            <MenuFiltre lib="Compte" valeur={compte || 'Le mien'} actif={!!compte} courant={compte} choisir={setCompte}
              choix={[{ cle: '', libelle: `Le mien · ${premier}` }, ...autres.map((c) => ({ cle: c, libelle: c }))]} />
          )}
          <span className="raccourcis" role="group" aria-label="Période">
            {RACCOURCIS.map(([j, lib]) => (
              <button key={j} type="button" className={`filtre${duree === j ? ' actif' : ''}`} aria-pressed={duree === j} onClick={() => setDuree(j)}>{lib}</button>
            ))}
          </span>
          {choix.length > 0 && (
            <span className="selection-s" role="group" aria-label="Éléments croisés">
              {choix.map(([s, v]) => (
                <button key={`${s}|${v}`} type="button" className="puce puce-s" title="Retirer ce choix" onClick={() => basculer(s, v)}>
                  <span className="d">{NOMS[s]}</span>{nomDe(s, v)}<span aria-hidden="true">×</span>
                </button>
              ))}
              <button type="button" className="filtre" onClick={() => setSelection({})}>Tout effacer</button>
            </span>
          )}
          {resume.length > 0 && (
            <div className="resume-s" role="group" aria-label="Taux et délai">
              {resume.map(([lib, valeur, titre]) => (
                <div key={lib} className="chiffre-s" title={titre}><span className="etiquette">{lib}</span><b>{valeur}</b></div>
              ))}
            </div>
          )}
        </div>
        {calcul ? <Tableau calcul={calcul} selection={selection} basculer={basculer} choisirCase={choisirCase} choisirAxe={choisirAxe}
          cachees={cachees} basculerCourbe={basculerCourbe} ouvert={onglet === 'detail' ? objet : null} ouvrir={ouvrirDetail} />
          : <p className={`attente-m${erreur ? ' erreur' : ''}`} role={erreur ? 'alert' : 'status'}>{erreur ? `Statistiques illisibles. ${erreur}` : 'Lecture des statistiques…'}</p>}
      </Fenetre>
      <Panneau elements={elements} onglets={[]} />
    </>
  );
}

type Croiser = { selection: Selection; basculer: (s: Sorte, v: string) => void };
type Ouvrir = { ouvert: string | null; ouvrir: (d: string) => void };

function Tableau({ calcul, selection, basculer, choisirCase, choisirAxe, cachees, basculerCourbe, ouvert, ouvrir }: Croiser & Ouvrir & {
  calcul: Calcul; choisirCase: (sj: Sorte, vj: string, sh: Sorte, vh: string) => void;
  choisirAxe: (s: Sorte, v: string, autre: Sorte) => void; cachees: string[]; basculerCourbe: (cle: string) => void;
}) {
  const c = calcul.tete;
  // Dans un créneau de réponse, chaque tuile compte ses événements : plus de taux
  const compte = !!creneau(selection);
  // Chaque tuile et sa courbe : les envois et leur issue, puis l'échange
  const tuiles: [string, string, string, string?][] = [
    ['detectees', 'Offres détectées', nombre(c.offres)], ['envoyees', 'Envoyées', nombre(c.envoyees)],
    ['auto', 'Par Illusion', nombre(c.auto), 'Candidatures envoyées par Illusion'],
    ['main', 'À la main', nombre(c.main), 'Candidatures envoyées à la main'],
    ['echecs', 'Échecs', nombre(c.echecs), 'Candidatures restées en échec'], ['refus', 'Refus', nombre(c.refus)],
    ['proposition', 'Proposition', nombre(c.natures.proposition ?? 0), 'Premières réponses : une proposition'],
    ['rendez_vous', 'Entretien proposé', nombre(c.natures.rendez_vous ?? 0), 'Premières réponses : un entretien proposé'],
    ['prise_information', "Demande d'information", nombre(c.natures.prise_information ?? 0),
      "Premières réponses : une demande d'information"],
    ['arep', 'À répondre', nombre(c.arep), 'Un employeur attend votre réponse'],
    ['relancees', 'Relancées', nombre(c.relancees), `${nombre(c.relances)} relance(s) envoyée(s)`],
    ['suivies', 'Réponses aux relances', compte ? nombre(c.suivies) : pourcent(pct(c.suivies, c.relancees)),
      `${nombre(c.suivies)} réponse(s) après une relance`],
  ];
  const grilles = { selection, basculer, choisirCase, choisirAxe, ouvert, ouvrir };
  return (
    <div className="metriques">
      <div className="tuiles-m">
        {tuiles.map(([cle, lib, valeur, titre]) => (
          <Chiffre key={cle} classe="tuile-m" cle={cle} lib={lib} valeur={valeur} titre={titre} cachees={cachees} basculerCourbe={basculerCourbe} />
        ))}
      </div>
      <div className="cartes">
        <CarteCourbes courbes={calcul.courbes} cachees={cachees} ouvert={ouvert} ouvrir={ouvrir} />
        <CarteHeures cle="heures-envoi" grille={calcul.grilleEnvois} jour="jour_envoi" heure="heure_envoi" teinte="--s-vert" mot="envoi" {...grilles} />
        <CarteHeures cle="heures-reponse" grille={calcul.grilleReponses} jour="jour_reponse" heure="heure_reponse" teinte="--s-bleu" mot="réponse" {...grilles} />
        {FICHES.map((fiche) => (fiche.cle === 'accord'
          ? <CarteAccord key={fiche.cle} fiche={fiche} calcul={calcul} selection={selection} basculer={basculer} ouvert={ouvert} ouvrir={ouvrir} />
          : <CarteFiche key={fiche.cle} fiche={fiche} calcul={calcul} selection={selection} basculer={basculer} ouvert={ouvert} ouvrir={ouvrir} />))}
      </div>
    </div>
  );
}

// Un chiffre ; s'il a sa courbe dans Évolution, un clic la montre ou la cache
function Chiffre({ classe, cle, lib, valeur, titre, cachees, basculerCourbe }: {
  classe: string; cle: string; lib: string; valeur: string; titre?: string; cachees: string[]; basculerCourbe: (cle: string) => void;
}) {
  const courbe = COURBES.find((x) => x.cle === cle);
  const corps = <><span className="etiquette">{lib}</span><b>{valeur}</b></>;
  if (!courbe) return <div className={classe} title={titre}>{corps}</div>;
  const vue = !cachees.includes(cle);
  // Il porte la teinte et le trait de sa courbe, comme une légende
  return (
    <button type="button" aria-pressed={vue} title={titre} onClick={() => basculerCourbe(cle)}
      className={`${classe} ${courbe.teinte.slice(2)}${courbe.trait ? ` ${courbe.trait}` : ''}${vue ? '' : ' eteinte'}`}>{corps}</button>
  );
}

// Les fiches aux nombreuses valeurs : leur détail a une recherche
const CHERCHABLES = new Set(['cv', 'pr', 'poste', 'metier', 'source', 'competence']);
const plat = (texte: string) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Le détail d'une fiche : toutes ses valeurs, que la recherche filtre
function DetailFiche({ fiche, calcul, variantes, selection, basculer, children }: Croiser & {
  fiche: Fiche; calcul: Calcul; variantes: Record<string, number>; children?: ReactNode;
}) {
  const [cherche, setCherche] = useState('');
  const q = plat(cherche.trim());
  const pleines = fiche.sortes.filter((s) => calcul.lignes[s].length);
  const n = calcul.fenetre;
  return (
    <div className="metriques-f">
      <p className="intro-f">{fiche.intro}{fiche.sortes.some((s) => MARCHE.has(s))
        && ` Tendance : offres trouvées ${n === 1 ? "aujourd'hui face à hier" : `les ${n} derniers jours face aux ${n} d'avant`}.`} Un clic sur une ligne la croise avec les autres choix.</p>
      {CHERCHABLES.has(fiche.cle) && (
        <label className="cherche-s">
          {ICONES.loupe}
          <ChampRecherche section={`statistiques:${fiche.cle}`} suggestions={fiche.sortes.flatMap((s) => calcul.lignes[s].map((l) => nomDe(s, l.valeur)))}
            valeur={cherche} changer={setCherche} placeholder="Rechercher" aria-label={`Rechercher dans ${fiche.titre}`} />
        </label>
      )}
      {pleines.length ? pleines.map((s) => {
        const lignes = q ? calcul.lignes[s].filter((l) => plat(nomDe(s, l.valeur)).includes(q)) : calcul.lignes[s];
        return lignes.length ? <Table key={s} sorte={s} lignes={lignes} colonnes={fiche.detail} selection={selection} basculer={basculer}
          envoyees={calcul.envoyees} fenetre={calcul.fenetre} variantes={variantes} detail />
          : <p key={s} className="texte-f">Aucune valeur ne contient « {cherche.trim()} ».</p>;
      }) : <p className="texte-f">{fiche.vide}</p>}
      {children}
    </div>
  );
}

// Une carte : ses valeurs, autant qu'il en tient ; son détail les montre toutes
function CarteFiche({ fiche, calcul, selection, basculer, ouvert, ouvrir }: Croiser & Ouvrir & { fiche: Fiche; calcul: Calcul }) {
  const boite = useLignesQuiTiennent(calcul);
  const pleines = fiche.sortes.filter((s) => calcul.lignes[s].length);
  const d = fiche.d ?? (fiche.mot ? pluriel(calcul.lignes[fiche.sortes[0]].length, fiche.mot) : pluriel(calcul.envoyees, 'envoyée'));
  return (
    <Carte titre={fiche.titre} detail={fiche.cle} d={d} ouvert={ouvert} ouvrir={ouvrir}>
      <div ref={boite} className="corps-carte">
        {pleines.length ? pleines.map((s) => (
          <Table key={s} sorte={s} lignes={calcul.lignes[s].slice(0, CARTE_MAX)} colonnes={fiche.carte} selection={selection}
            basculer={basculer} envoyees={calcul.envoyees} fenetre={calcul.fenetre} />
        )) : <p className="vide-m">{fiche.vide}</p>}
      </div>
    </Carte>
  );
}

// Un tableau de valeurs : un clic sur une ligne la choisit, un second la rend
function Table({ sorte, lignes, colonnes, selection, basculer, envoyees, fenetre, variantes, detail }: Croiser & {
  sorte: Sorte; lignes: Ligne[]; colonnes: Colonne[]; envoyees: number; fenetre: number; variantes?: Record<string, number>; detail?: boolean;
}) {
  return (
    <table className={`compact t-choix ${detail ? 'tab-bilans' : 't-stats'}`}>
      <thead data-titre><tr><th>{NOMS[sorte]}</th>{colonnes.map((c) => <th key={c} data-col={c}>{TETES[c]}</th>)}</tr></thead>
      <tbody>
        {lignes.map((l) => {
          const choisie = !!selection[sorte]?.includes(l.valeur);
          const nom = nomDe(sorte, l.valeur);
          const ecritures = detail && sorte === 'poste' ? variantes?.[l.valeur] : 0;
          return (
            <tr key={l.valeur} data-ligne className={choisie ? 'choisie' : undefined} onClick={(e) => {
              e.stopPropagation();
              basculer(sorte, l.valeur);
            }}>
              <td title={nom}><button type="button" aria-pressed={choisie}>{nom}{ecritures ? <span className="d"> · {ecritures} écritures</span> : null}</button></td>
              {colonnes.map((c) => <td key={c} data-col={c}>{cellule(c, l, envoyees, fenetre)}</td>)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Les courbes du suivi par jour, ou par heure aujourd'hui
function CarteCourbes({ courbes, cachees, ouvert, ouvrir }: Ouvrir & { courbes: Suite; cachees: string[] }) {
  const { x, heures, v } = courbes;
  const n = x.length;
  // Une heure sur trois dès minuit, ou une date tous les quelques jours
  const pas = heures ? 3 : [1, 2, 7, 14, 28].find((p) => n / p <= 12) ?? 28;
  return (
    <CarteLignes nom={GRAPHES.courbes.titre} detail="courbes" courbes={COURBES} valeurs={v} cachees={cachees} ouvert={ouvert} ouvrir={ouvrir}
      d={`par ${heures ? 'heure' : 'jour'}, un clic sur une tuile du haut montre ou cache sa courbe`}
      x={x} titre={heures ? "Évolution d'aujourd'hui, heure par heure" : `Évolution du ${x[0]} au ${x.at(-1)}`}
      format={(y) => y.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}
      etiquettes={x.flatMap((lib, i): [number, string][] => ((heures ? i : n - 1 - i) % pas ? [] : [[i, lib]]))} />
  );
}

// Une grille jour × heure sur toute la largeur ; case, jour ou heure se croisent
function CarteHeures({ cle, grille, jour, heure, teinte, mot, selection, choisirCase, choisirAxe, ouvert, ouvrir }: Croiser & Ouvrir & {
  cle: Graphe; grille: number[][]; jour: Sorte; heure: Sorte; teinte: string; mot: string;
  choisirCase: (sj: Sorte, vj: string, sh: Sorte, vh: string) => void; choisirAxe: (s: Sorte, v: string, autre: Sorte) => void;
}) {
  const max = Math.max(1, ...grille.flat());
  const total = grille.flat().reduce((a, b) => a + b, 0);
  const jours = selection[jour] ?? [];
  const heures = selection[heure] ?? [];
  // Sans clic qui remonte : la carte n'ouvre son détail que hors des cases
  const sans = (agir: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    agir();
  };
  return (
    <Carte titre={GRAPHES[cle].titre} detail={cle} d={pluriel(total, mot)} large ouvert={ouvert} ouvrir={ouvrir} className="graphe-s">
      <div className="chaleur-s" role="group" aria-label={GRAPHES[cle].titre}>
        <span />
        {HEURES.map((h) => {
          const v = libelleHeure(h);
          const choisie = heures.includes(v);
          return <button key={h} type="button" className={`h-s${choisie ? ' choisie' : ''}`} aria-pressed={choisie} onClick={sans(() => choisirAxe(heure, v, jour))}>{v}</button>;
        })}
        {SEMAINE.map((nom, j) => [
          <button key={nom} type="button" className={`j-s${jours.includes(nom) ? ' choisie' : ''}`} aria-pressed={jours.includes(nom)} aria-label={nom}
            onClick={sans(() => choisirAxe(jour, nom, heure))}>{nom.slice(0, 3)}</button>,
          ...HEURES.map((h) => {
            const n = grille[j][h];
            const v = libelleHeure(h);
            const dedans = (jours.length > 0 || heures.length > 0) && (!jours.length || jours.includes(nom)) && (!heures.length || heures.includes(v));
            return (
              <button key={`${nom}-${h}`} type="button" className={dedans ? 'choisie' : undefined} aria-pressed={dedans} title={`${nom} ${v} : ${pluriel(n, mot)}`}
                style={n ? { background: `color-mix(in srgb, var(${teinte}) ${Math.round(14 + (56 * n) / max)}%, transparent)` } : undefined}
                onClick={sans(() => choisirCase(jour, nom, heure, v))}>
                {n || ''}
              </button>
            );
          }),
        ])}
      </div>
    </Carte>
  );
}

// Le tableau d'une grille, une heure par ligne pour tenir dans le panneau
function TableHeures({ grille }: { grille: number[][] }) {
  return (
    <table className="compact tab-bilans">
      <thead><tr><th>Heure</th>{SEMAINE.map((jour) => <th key={jour}>{jour.slice(0, 3)}</th>)}</tr></thead>
      <tbody>
        {HEURES.map((h) => (
          <tr key={h}><td>{libelleHeure(h)}</td>{SEMAINE.map((jour, j) => <td key={jour}>{grille[j][h] || '—'}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

// Le tracé d'une courbe en coordonnées de 0 à 100, levé là où la valeur manque
function chemin(valeurs: (number | null)[], px: (i: number) => number, py: (v: number) => number) {
  let d = '';
  let leve = true;
  valeurs.forEach((v, i) => {
    if (v == null) {
      leve = true;
      return;
    }
    d += `${leve ? 'M' : 'L'}${px(i).toFixed(2)} ${py(v).toFixed(2)}`;
    leve = false;
  });
  return d;
}

// Les abscisses d'un graphe en courbes, leurs repères et ce qu'un clic y choisit
type Axe = {
  x: string[]; format: (v: number) => string; titre: string; etiquettes: [number, string][];
  sous?: (i: number) => string; points?: boolean; choisis?: number[]; choisir?: (i: number) => void;
};

// Des courbes sur un seul axe ; au survol, un viseur et la valeur de chacune
function Lignes({ x, traces, format, titre, etiquettes, sous, points, choisis, choisir }: Axe & { traces: Trace[] }) {
  const [survol, setSurvol] = useState<number | null>(null);
  const plan = useRef<HTMLDivElement>(null);
  const graduations = graduer(Math.max(0, ...traces.flatMap((t) => t.valeurs.filter((v): v is number => v != null))));
  const haut = graduations[graduations.length - 1];
  const n = x.length;
  const px = (i: number) => (n > 1 ? (100 * i) / (n - 1) : 50);
  const py = (v: number) => 100 - (100 * v) / haut;
  // L'abscisse la plus proche du pointeur
  const rang = (e: React.MouseEvent) => {
    const r = plan.current?.getBoundingClientRect();
    return r ? Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))) : 0;
  };
  return (
    <div className="lignes-s">
      <span className="axe-s" aria-hidden="true">{graduations.map((g) => <i key={g} style={{ top: `${py(g)}%` }}>{format(g)}</i>)}</span>
      <div ref={plan} className={`plan-s${choisir ? ' choix' : ''}`} role="img" aria-label={titre}
        onMouseMove={(e) => setSurvol(rang(e))} onMouseLeave={() => setSurvol(null)}
        onClick={choisir ? (e) => {
          e.stopPropagation();
          choisir(rang(e));
        } : undefined}>
        {graduations.slice(1).map((g) => <span key={g} className="grille-y" style={{ top: `${py(g)}%` }} />)}
        {etiquettes.map(([i]) => <span key={i} className="grille-x" style={{ left: `${px(i)}%` }} />)}
        {choisis?.map((i) => <span key={i} className="choisi-s" style={{ left: `${px(i)}%`, width: `${100 / Math.max(n - 1, 1)}%` }} />)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {traces.map((t) => <path key={t.cle} d={chemin(t.valeurs, px, py)} style={{ stroke: `var(${t.teinte})`, strokeDasharray: t.trait === 'points' ? '0.1 4' : t.trait ? '6 4' : undefined }} />)}
        </svg>
        {points && traces.flatMap((t) => t.valeurs.map((v, i) => (v == null ? null
          : <i key={`${t.cle}-${i}`} className="point-s" style={{ left: `${px(i)}%`, top: `${py(v)}%`, background: `var(${t.teinte})` }} />)))}
        {survol != null && (
          <>
            <span className="viseur-s" style={{ left: `${px(survol)}%` }} />
            <div className={`bulle-s${px(survol) > 55 ? ' gauche' : ''}`} style={{ left: `${px(survol)}%` }}>
              <b>{x[survol]}</b>
              {sous && <small>{sous(survol)}</small>}
              {traces.map((t) => {
                const v = t.valeurs[survol];
                return <span key={t.cle}><i style={cleDe(t)} /><b>{v == null ? '—' : format(v)}</b>{t.nom}</span>;
              })}
            </div>
          </>
        )}
      </div>
      <div className="x-s" aria-hidden="true">
        {etiquettes.map(([i, lib]) => <span key={i} className={px(i) < 4 ? 'debut' : px(i) > 96 ? 'fin' : undefined} style={{ left: `${px(i)}%` }}>{lib}</span>)}
      </div>
    </div>
  );
}

// Les courbes cachées d'un graphe pour la session, et de quoi en basculer une
function useCachees(graphe: string) {
  const [cachees, setCachees] = useState(() => repris<string[]>(`statistiques:cachees-${graphe}`, []));
  useGarder('statistiques', { [`cachees-${graphe}`]: cachees });
  const basculerCourbe = useCallback((cle: string) => setCachees((x) => (x.includes(cle) ? x.filter((k) => k !== cle) : [...x, cle])), []);
  return [cachees, basculerCourbe] as const;
}

// Des courbes pleine largeur ; la légende n'y est que si elle peut basculer
function CarteLignes({ nom, detail, d, courbes, valeurs, cachees, basculerCourbe, ouvert, ouvrir, ...axe }: Ouvrir & Axe & {
  nom: string; detail: string; d: string; courbes: Courbe[]; valeurs: Record<string, (number | null)[]>;
  cachees: string[]; basculerCourbe?: (cle: string) => void;
}) {
  return (
    <Carte titre={nom} detail={detail} d={d} large ouvert={ouvert} ouvrir={ouvrir} className="graphe-s courbes-s">
      {basculerCourbe && (
        <ul className="legende-s">
          {courbes.map((c) => {
            const vue = !cachees.includes(c.cle);
            return (
              <li key={c.cle}>
                <button type="button" aria-pressed={vue} className={vue ? undefined : 'eteinte'} onClick={(e) => {
                  e.stopPropagation();
                  basculerCourbe(c.cle);
                }}><i className="cle-ligne" style={cleDe(c)} />{c.nom}</button>
              </li>
            );
          })}
        </ul>
      )}
      <Lignes {...axe} traces={courbes.filter((c) => !cachees.includes(c.cle)).map((c) => ({ ...c, valeurs: valeurs[c.cle] }))} />
    </Carte>
  );
}

// Réponses et winrate selon les compétences en commun ; un clic croise la tranche
function CarteAccord({ fiche, calcul, selection, basculer, ouvert, ouvrir }: Croiser & Ouvrir & { fiche: Fiche; calcul: Calcul }) {
  const bandes = TRANCHES_ACCORD;
  const [cachees, basculerCourbe] = useCachees(fiche.cle);
  const lignes = new Map(calcul.lignes.accord.map((l) => [l.valeur, l.c]));
  const taux = (cle: 'reponses' | 'entretiens') => bandes.map((b) => {
    const c = lignes.get(b);
    return c?.envoyees ? (100 * c[cle]) / c.envoyees : null;
  });
  return (
    <CarteLignes nom={fiche.titre} detail={fiche.cle} d={calcul.accord == null ? '' : `${calcul.accord} % en moyenne`}
      courbes={COURBES_ACCORD} valeurs={{ reponses: taux('reponses'), winrate: taux('entretiens') }} ouvert={ouvert} ouvrir={ouvrir}
      cachees={cachees} basculerCourbe={basculerCourbe}
      x={bandes} points titre="Réponses et winrate selon la part de compétences en commun"
      format={(x) => `${Math.round(x)} %`} sous={(i) => pluriel(lignes.get(bandes[i])?.envoyees ?? 0, 'envoi')}
      choisis={bandes.flatMap((b, i) => (selection.accord?.includes(b) ? [i] : []))} choisir={(i) => basculer('accord', bandes[i])}
      etiquettes={bandes.map((_, i): [number, string] => [i, `${i * 10} %`])} />
  );
}
