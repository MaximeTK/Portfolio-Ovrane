'use client';

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { create } from 'zustand';
import { DUREES, ecrire, effacer, mouvementReduit, voiler, type Controle } from '../partage/glyphes';
import { Verre } from '@/features/fenetres/Verre';
import { quitterSection, type Compte } from '../api';
import { aOublier } from '../stockage';
import { ANCRES, DUREE_FLOTTANTE, DUREE_RANGEMENT, ECART, LENTEUR_FLOTTANTE, MARGE_GLISSE, PRISES, CONTENU, installerDock, poserFige, type Arbre, type DefFenetre, type Moteur, type OptionsRangement, type Repli, type Zone } from './moteur';
import { useModeFenetres } from './mode';
import { useReduites, type Reduite } from './reduites';
import { useBarre } from './barre';
import { partiesIllusion, useUIStore } from '@/lib/uiStore';
import { ICONES } from '../elements/icones';
import { ouvrirIllusion } from '../partage/LienIllusion';

// Ce que l'arbre d'une page sait du mode : l'écart, et le mode fixe
export type ContexteArbre = { ecart: number; fixe: boolean };
export type ArbreDepart = Arbre | ((zone: Zone, style: CSSStyleDeclaration, c: ContexteArbre) => Arbre);

// Tailles minimales, bande de bord d'écran et premier détachement des fenêtres
const TAILLES_PANNEAU: DefFenetre = { mini: [360, 220], pref: [440, 320], flot: [460, 560] };
const TAILLES_PRINCIPALE: DefFenetre = { mini: [470, 220], pref: [620, 360], flot: [760, 480] };

// Téléphone : la fenêtre secondaire ouverte prend toute la largeur
const TEL = '(max-width: 599px)';

// Rangée de départ : fenêtre principale | panneau (--panneau)
const arbreDePage = (principal: string, miniPrincipal = TAILLES_PRINCIPALE.mini![0]): ArbreDepart => (zone, style, { ecart }) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  if (window.matchMedia(TEL).matches) return { dir: 'row', enfants: [{ id: principal }, { id: 'panneau' }], parts: [0, zone.w] };
  return { dir: 'row', enfants: [{ id: principal }, { id: 'panneau' }], parts: [Math.max(zone.w - lp - ecart, miniPrincipal), lp] };
};

// Passage de page : la fenêtre se ferme, s'ouvre ou garde son verre
type Mode = 'holo' | 'organique' | 'ecrit';

// Fenêtre d'éléments : `objets` garde le dernier objet montré de chaque sorte
// `ancre` : les filtres, sous ce bouton (null : ouverts sans bouton, au centre)
export type Vue = { id: string; cle: string | null; objets: Record<string, string>; serie: number; ferme?: boolean; dialogue?: boolean;
  ancre?: HTMLElement | null };
// Onglet de la page : ce que montre une fenêtre ouverte, même réduite
export type Carte = { cle: string; objet?: string };
// Fenêtres en plus : six fenêtres ouvertes au plus avec la principale et le panneau
const EN_PLUS = ['panneau-2', 'panneau-3', 'panneau-4', 'panneau-5'];
// Onglet des filtres (clé et groupe « filtres ») : posé sous son bouton
export const FILTRES = 'filtres';
// Sa fenêtre : une petite flottante, hors des six
const ANCREE = 'ancree';
// Le bouton pressé à l'instant : les filtres qu'il ouvre se posent sous lui
const BOUTON: { el: HTMLElement | null } = { el: null };
// Fenêtres à l'écran, invitées comprises, et depuis quand elles y sont
const MONTREES = new Map<string, { depuis: number; reduire: () => void; garder: boolean }>();
// Au-delà de six, les plus anciennes se réduisent, sauf la principale
function limiter(nouvelle: string) {
  const exces = MONTREES.size - 2 - EN_PLUS.length;
  if (exces <= 0) return;
  [...MONTREES].filter(([c, f]) => c !== nouvelle && !f.garder).sort((a, b) => a[1].depuis - b[1].depuis)
    .slice(0, exces).forEach(([, f]) => f.reduire());
}
// Fenêtres d'éléments de chaque page, retrouvées en y revenant
const GARDEES = new Map<string, { vues: Vue[]; focus: string }>();
aOublier(() => GARDEES.clear());
// Un écran : la page, ses fenêtres d'éléments et celle qui a le focus
type Ecran = { page: string; dock: string; vues: Vue[]; focus: string };
// Ce qu'il montre : la page et le contenu de chaque fenêtre, sans le focus
const signature = (e: Ecran) => [e.page, ...e.vues.map((v) => (v.cle ? `${v.id}=${v.cle}:${v.objets[v.cle] ?? ''}` : ''))].join('|');
// Écrans montrés tour à tour, toutes pages comprises : quinze retours au plus
const RETOURS = 15;
type Histoire = {
  liste: Ecran[];
  pos: number;
  // Retour en cours : l'écran visé, attendu jusqu'à `fin`
  vise: string | null;
  fin: number;
  // La page montrée rend un écran sur place ; une autre se rouvre avec lui
  ici: { page: string; appliquer: (e: Ecran) => void } | null;
};
export const useHistoire = create<Histoire>(() => ({ liste: [], pos: -1, vise: null, fin: 0, ici: null }));
aOublier(() => useHistoire.setState({ liste: [], pos: -1, vise: null, fin: 0 }));
// L'écran change : il entre à l'historique et efface ce qui suivait
function noterEcran(e: Ecran) {
  useHistoire.setState((h) => {
    const sig = signature(e);
    const remplacer = () => ({ liste: h.liste.map((x, i) => (i === h.pos ? e : x)) });
    // Pendant un retour, seul l'écran visé compte, ou le premier après l'attente
    if (h.vise !== null) return sig === h.vise || performance.now() > h.fin ? { ...remplacer(), vise: null } : h;
    if (h.liste[h.pos] && signature(h.liste[h.pos]) === sig) return remplacer();
    const liste = [...h.liste.slice(0, h.pos + 1), e].slice(-(RETOURS + 1));
    return { liste, pos: liste.length - 1 };
  });
}
// Flèches : l'écran d'avant ou d'après, rendu sur place ou avec sa page
export function allerHistoire(pas: -1 | 1) {
  const h = useHistoire.getState(), pos = h.pos + pas, e = h.liste[pos];
  if (!e) return;
  useHistoire.setState({ pos, vise: signature(e), fin: performance.now() + 1000 });
  if (h.ici?.page === e.page) return h.ici.appliquer(e);
  GARDEES.set(e.dock, { vues: e.vues, focus: e.focus });
  ouvrirIllusion(e.page);
}
// Onglet fermé depuis une autre page : ôté de ce que garde la sienne
export function retirerGarde(dock: string, cle: string, objet?: string) {
  const g = GARDEES.get(dock);
  if (!g) return;
  const meme = (v: Vue) => v.cle === cle && v.objets[cle] === objet;
  GARDEES.set(dock, { ...g, vues: g.vues.flatMap((v) => (!meme(v) ? [v] : v.id === 'panneau' ? [{ ...v, cle: null }] : [])) });
}

type ContexteDock = {
  ranger: (anime?: boolean, options?: OptionsRangement) => void;
  // Mode écart : la fenêtre décrochée flotte, accrochée elle reprend sa place
  basculer: (cle: string) => void;
  // Lancé une fois les fenêtres posées, ou juste après la première pose
  quandPose: (f: () => void) => void;
  // Fenêtres visibles sur la page quittée ; null à l'arrivée dans Illusion
  avant: Record<string, boolean> | null;
  // Ce que le changement de page prévoit pour une fenêtre ; rien sinon
  prevue: (id: string) => { mode?: Mode };
  onglet: string | null;
  // L'objet de l'élément montré par le panneau
  objet: string | null;
  // Un onglet va dans la fenêtre en plus qui a le focus, sinon dans le panneau
  ouvrir: (cle: string, objet?: string) => void;
  // Bouton d'en-tête : sa fenêtre passe devant, sinon il en ouvre une nouvelle
  ouvrirFenetre: (cle: string) => void;
  // Onglets montrés dans une fenêtre, panneau compris
  ouverts: string[];
  fermer: () => void;
  // La fenêtre qui a le focus reçoit le clic gauche ; un clic lui donne le focus
  vues: Vue[];
  focus: string;
  focaliser: (id: string) => void;
  fermerVue: (id: string) => void;
  // Clic droit : l'élément dans une nouvelle fenêtre, à huit dans celle en focus
  ailleurs: (cle: string, objet: string) => void;
  // Le dock posé : une fenêtre qui apparaît ensuite se déplie
  posee: () => boolean;
  // Mode fixe : fenêtres collées, sans gestes ; la fenêtre principale
  fixe: boolean;
  principal: string;
  // Bouton qui ouvre une fenêtre : en mode fixe, un dialogue au centre
  ouvrirDialogue: (cle: string) => void;
  cartes: Carte[];
  // Clé de garde du dock, et la page qu'il montre depuis son montage
  cleDock: string;
  pageDock: string;
};
const Contexte = createContext<ContexteDock | null>(null);
// L'icône de remise de la page montrée : la bande du logiciel la reprend
export const useRemise = create<{ vu: boolean; remettre: (() => void) | null }>(() => ({ vu: false, remettre: null }));

// Mode écart : une fenêtre d'une autre page rouverte ici (montée, et visible)
type ContexteInvite = { page: string; montre: (fen: string) => boolean; actif: (fen: string) => boolean };
const Invite = createContext<ContexteInvite | null>(null);
export const useInvite = () => useContext(Invite);
// Les pages d'Illusion et le compte, pour monter une page invitée
export type Registre = { composant: (slug: string) => ComponentType<{ compte: Compte; recherche?: string }> | null; compte: Compte };
export const RegistrePages = createContext<Registre | null>(null);

// Les fenêtres invitées ici ; celles qui partent restent le temps de se replier
function Invites({ ici }: { ici: string }) {
  const registre = useContext(RegistrePages);
  const liste = useReduites((s) => s.liste);
  // Une page dont la barre demande une fenêtre se monte ici pour l'ouvrir
  const demandee = useReduites((s) => (s.demande && !s.demande.fermer && s.demande.page !== ici ? s.demande.page : null));
  const hotes = useMemo(() => liste.filter((e) => e.hote === ici), [liste, ici]);
  const [sortantes, setSortantes] = useState<Reduite[]>([]);
  const vus = useRef<Reduite[]>([]);
  useLayoutEffect(() => {
    const partis = vus.current.filter((e) => !hotes.some((h) => h.cle === e.cle));
    vus.current = hotes;
    if (!partis.length) return;
    setSortantes((s) => [...s.filter((x) => !partis.some((p) => p.cle === x.cle)), ...partis]);
    window.setTimeout(() => setSortantes((s) => s.filter((x) => !partis.some((p) => p.cle === x.cle))), DUREE_FLOTTANTE + MARGE_GLISSE + 40);
  }, [hotes]);
  if (!registre) return null;
  const pages = [...new Set([...[...hotes, ...sortantes].map((e) => e.page), ...(demandee ? [demandee] : [])])];
  return pages.map((page) => {
    const Composant = registre.composant(page);
    if (!Composant) return null;
    // Seules les fenêtres invitées une à une se montrent, chacune pour elle-même
    const actives = hotes.filter((e) => e.page === page).map((e) => e.fen);
    const montees = [...actives, ...sortantes.filter((e) => e.page === page).map((e) => e.fen)];
    const valeur = { page, montre: (f: string) => montees.includes(f), actif: (f: string) => actives.includes(f) };
    return (
      <Invite.Provider key={page} value={valeur}>
        <Composant compte={registre.compte} recherche="" />
      </Invite.Provider>
    );
  });
}

// Fenêtre de la page quittée : son passage, son état et sa place à l'écran
type Sortant = { id: string; passage: string; vue: boolean; flot: boolean; rect: DOMRect; copie: HTMLElement | null; enfants: DOMRect[]; defiles: number[][] };
type Sortants = { page: string; cle: string; principal: string; fenetres: Sortant[] };
// Ce que prévoit le changement de page : le mode des fenêtres
type Passage = { modes: Map<string, Mode> };

// Fenêtres visibles du dock monté, lues par le suivant (`sortants` : démonté)
const DOCK = { visibles: {} as Record<string, boolean>, sortants: null as Sortants | null };

// Copie d'une fenêtre de la page quittée, au premier plan, à sa place d'avant
function copier(s: Sortant, calque: HTMLElement, o: DOMRect, classe: string) {
  const copie = s.copie!;
  copie.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  copie.inert = true;
  copie.classList.add(classe);
  copie.style.setProperty('--fw', `${s.rect.width}px`);
  copie.style.setProperty('--fh', `${s.rect.height}px`);
  Object.assign(copie.style, { left: `${s.rect.left - o.left}px`, top: `${s.rect.top - o.top}px`, width: `${s.rect.width}px`, height: `${s.rect.height}px`, transition: 'none' });
  calque.append(copie);
  return copie;
}

// Ouverture à rebours : la coupe ôte l'ombre, une doublure dessous la garde
function doublerOmbre(el: HTMLElement) {
  const s = getComputedStyle(el);
  if (s.boxShadow === 'none') return;
  const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = el;
  const d = document.createElement('div');
  Object.assign(d.style, { position: 'absolute', pointerEvents: 'none', boxShadow: s.boxShadow, borderRadius: s.borderRadius, zIndex: s.zIndex });
  el.before(d);
  const zone = (l: number, t: number, lw: number, lh: number) => ({ left: `${l}px`, top: `${t}px`, width: `${lw}px`, height: `${lh}px` });
  const courbe = 'cubic-bezier(.6,0,.2,1)';
  const a = d.animate([{ ...zone(x + w / 2, y + h / 2 - 1, 0, 2), easing: courbe }, { ...zone(x, y + h / 2 - 1, w, 2), offset: 0.4, easing: courbe }, zone(x, y, w, h)],
    { duration: DUREE_FLOTTANTE, direction: 'reverse', fill: 'both' });
  a.onfinish = a.oncancel = () => d.remove();
}

// Fenêtres de la page quittée sans place ici, copiées pour se refermer
function sortir(holo: Sortant[], organiques: Sortant[], ov: HTMLElement, coq: DOMRect, page: string, glisse: (s: Sortant) => boolean): Repli[] {
  const calque = document.createElement('div');
  calque.className = 'dock fantomes';
  calque.dataset.pret = '1';
  // Les copies gardent les styles de leur page le temps de se refermer
  calque.dataset.page = page;
  calque.setAttribute('aria-hidden', 'true');
  ov.append(calque);
  const o = ov.getBoundingClientRect();
  // Une copie neuve revient en haut : chacune reprend là où elle était défilée
  const redefiler = (s: Sortant) => {
    const tous = s.copie!.querySelectorAll('*');
    for (const [i, haut, gauche] of s.defiles) tous[i].scrollTo(gauche, haut);
  };
  for (const s of holo) {
    doublerOmbre(copier(s, calque, o, 'holo-ferme'));
    redefiler(s);
  }
  const replis = organiques.map((s): Repli => {
    const copie = copier(s, calque, o, 'replie'), r = s.rect, g = glisse(s);
    // Contenu sur place, elle se referme dessus ; sous une ombre, il la suit
    const st = getComputedStyle(copie), surPlace = st.boxShadow === 'none' && st.backdropFilter === 'none';
    if (!g) poserFige(copie, '', Array.from(copie.querySelectorAll<HTMLElement>(CONTENU), (c, i) => ({ c, b: s.enfants[i] })).filter(({ b }) => b.width && b.height),
      surPlace ? 0 : r.left + copie.clientLeft, surPlace ? 0 : r.top + copie.clientTop, surPlace);
    redefiler(s);
    return { el: copie, de: { x: r.left - coq.left, y: r.top - coq.top, w: r.width, h: r.height }, dx: coq.left - o.left, dy: coq.top - o.top, glisse: g };
  });
  calque.dataset.duree = String((holo.length ? DUREE_FLOTTANTE : DUREE_RANGEMENT) + 120);
  return replis;
}

// Montage d'une page lourde : le passage reste figé jusqu'à la peinture
function lancerApresPeinture(ov: HTMLElement, fin: () => void) {
  void ov.offsetWidth;
  const anims = ov.getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
  anims.forEach((a) => a.pause());
  requestAnimationFrame(() => requestAnimationFrame(() => {
    anims.forEach((a) => { if (a.playState === 'paused') a.play(); });
    ov.querySelectorAll<HTMLElement>(':scope > .fantomes').forEach((c) => window.setTimeout(() => c.remove(), Number(c.dataset.duree)));
    fin();
  }));
}

// D'une page à l'autre : l'Activité glisse, les détachées se relaient
function passer({ page, fenetres, principal: ancien }: Sortants, coq: HTMLElement, m: Moteur, principal: string): Passage {
  const passage: Passage = { modes: new Map() };
  if (mouvementReduit()) return passage;
  // Fenêtre fermée ici, même affichée le temps de se replier : pas de la page
  const vue = (el: HTMLElement) => !el.hidden && el.dataset.fermee === undefined && getComputedStyle(el).visibility !== 'hidden';
  const recouvre = (a: DOMRect, b: DOMRect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const aire = (r: DOMRect) => r.width * r.height;
  // Deux places voisines au plus : elles se touchent, à l'écart près
  const proches = (a: DOMRect, b: DOMRect) => a.left <= b.right + ECART + 2 && b.left <= a.right + ECART + 2 && a.top <= b.bottom + ECART + 2 && b.top <= a.bottom + ECART + 2;
  // Le rôle d'une fenêtre d'une page à l'autre : la grande, sinon son nom
  const role = (id: string, p: string) => (id === p ? '@principal' : id);
  const c = coq.getBoundingClientRect();
  const zone = (r: DOMRect): Zone => ({ x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height });
  const ici = Array.from(coq.querySelectorAll<HTMLElement>('[data-fen]')).filter(vue);
  const avant = fenetres.filter((s) => s.vue);
  const depuis: Record<string, Zone> = {};
  const holo: Sortant[] = [];
  for (const s of avant.filter((x) => x.passage === 'fixe')) if (ici.some((el) => el.dataset.fen === s.id)) depuis[s.id] = zone(s.rect);
  for (const s of avant) if (s.passage !== 'fixe' && s.flot) holo.push(s);
  for (const el of ici) if (el.dataset.passage !== 'fixe' && el.dataset.flot) passage.modes.set(el.dataset.fen!, 'holo');
  const rangeesAvant = avant.filter((s) => s.passage !== 'fixe' && !s.flot);
  const posees = ici.filter((el) => !el.dataset.flot).map((el) => ({ el, r: el.getBoundingClientRect() }));
  const rangeesIci = posees.filter(({ el }) => el.dataset.passage !== 'fixe');
  // Une rangée relaie la même place, puis le même rôle voisin
  const relais = new Map<HTMLElement, Sortant>();
  const lier = (el: HTMLElement, s: Sortant) => { if (!relais.has(el) && ![...relais.values()].includes(s)) relais.set(el, s); };
  const paires = rangeesIci.flatMap(({ el, r }) => rangeesAvant.map((s) => ({ el, r, s, a: recouvre(r, s.rect) })));
  paires.filter((x) => x.a / (aire(x.r) + aire(x.s.rect) - x.a) >= 0.8).forEach(({ el, s }) => lier(el, s));
  paires.filter((x) => role(x.el.dataset.fen!, principal) === role(x.s.id, ancien) && proches(x.r, x.s.rect)).forEach(({ el, s }) => lier(el, s));
  paires.filter((x) => x.a > 0)
    .sort((x, y) => y.a - x.a || Math.hypot(x.r.left - x.s.rect.left, x.r.top - x.s.rect.top) - Math.hypot(y.r.left - y.s.rect.left, y.r.top - y.s.rect.top))
    .forEach(({ el, s }) => lier(el, s));
  for (const { el } of rangeesIci) {
    const s = relais.get(el);
    if (s) depuis[el.dataset.fen!] = zone(s.rect);
    passage.modes.set(el.dataset.fen!, s ? 'ecrit' : 'organique');
  }
  const relayees = [...relais.values()];
  const sansRelais = rangeesAvant.filter((x) => !relayees.includes(x));
  // Une rangée absente se déplie quand les autres lui font de la place
  const entrantes = rangeesIci.filter(({ el }) => !relais.has(el)).map(({ el }) => el.dataset.fen!);
  m.figer([...Object.keys(depuis), ...entrantes]);
  const ov = coq.closest<HTMLElement>('.ov');
  // Mode fixe : une secondaire sans relais repart par la droite, d'où elle vient
  const glisse = (s: Sortant) => coq.dataset.mode === 'fixe' && s.id !== ancien;
  const replis = ov && (holo.length || sansRelais.length) ? sortir(holo, sansRelais, ov, c, page, glisse) : [];
  if (Object.keys(depuis).length || replis.length) m.ranger(true, { depuis, replis });
  return passage;
}

function useContexte() {
  const c = useContext(Contexte);
  if (!c) throw new Error('Fenêtre ou panneau hors d’un <Dock>');
  return c;
}

// Onglet ouvert du panneau et son objet ; ouvrir choisit l'élément et le montre
export function usePanneau() {
  const { onglet, objet, ouvrir, ouvrirFenetre, ouverts, fermer } = useContexte();
  // Vrai si l'onglet est montré dans une fenêtre, le panneau ou une en plus
  const estOuvert = useCallback((cle: string) => ouverts.includes(cle), [ouverts]);
  return { onglet, objet, ouvrir, ouvrirFenetre, estOuvert, fermer };
}

// Pour le panneau : ses fenêtres d'éléments et leur focus
export function useVues() {
  const { vues, focus, focaliser, fermerVue, ailleurs } = useContexte();
  return { vues, focus, focaliser, fermerVue, ailleurs };
}

// Le mode du dock, ses dialogues, et les onglets de sa page
export function useModeDock() {
  const { fixe, ouvrirDialogue, ouvrirFenetre, cartes, cleDock, pageDock } = useContexte();
  return { fixe, ouvrirDialogue, ouvrirFenetre, cartes, cleDock, pageDock };
}

type ProprietesDock = {
  // Clé de la disposition gardée pendant la session : le slug de la page
  id: string;
  principal?: string;
  arbre?: ArbreDepart;
  fenetres?: Record<string, DefFenetre>;
  prises?: string;
  // Onglet du panneau ouvert à l'arrivée, null : panneau fermé
  panneau?: string | null;
  children: React.ReactNode;
};

export function Dock({ id, principal = 'principal', arbre, fenetres, prises = PRISES, panneau = null, children }: ProprietesDock) {
  // Invité : pas de moteur à soi, celui de la page hôte place ses fenêtres
  const invite = useContext(Invite), hote = useContext(Contexte);
  const mode = useModeFenetres(), fixe = mode === 'fixe';
  const slugIci = useUIStore((s) => partiesIllusion(s.page)?.slug ?? '');
  // Clé de la page, la même invitée ou chez elle ; chaque mode a sa disposition
  const cle = id;
  const cleMode = `${mode}:${cle}`;
  const coquille = useRef<HTMLDivElement>(null);
  const entiere = useRef<HTMLDivElement>(null);
  const fentes = useRef<HTMLDivElement>(null);
  const remise = useRef<HTMLButtonElement>(null);
  const moteur = useRef<Moteur | null>(null);
  const attente = useRef<(() => void)[]>([]);
  const prevu = useRef<Passage>({ modes: new Map() });
  // Vrai du changement de page au lancement, remontage du mode strict compris
  const enPassage = useRef(false);
  const [avant] = useState(() => (!invite && Object.keys(DOCK.visibles).length ? { ...DOCK.visibles } : null));
  const pose = useRef(false);
  // Panneau puis fenêtres du clic droit ; celle en focus prend le clic gauche
  const [gardees] = useState(() => GARDEES.get(cle));
  const [vues, setVues] = useState<Vue[]>(() => gardees?.vues.filter((v) => !v.ferme) ?? [{ id: 'panneau', cle: panneau, objets: {}, serie: 0 }]);
  const [focus, setFocus] = useState(() => (gardees && vues.some((v) => v.id === gardees.focus) ? gardees.focus : 'panneau'));
  const onglet = vues[0].cle;
  const objet = (onglet && vues[0].objets[onglet]) ?? null;
  const ouverts = useMemo(() => vues.flatMap((v) => (v.cle && !v.ferme ? [v.cle] : [])), [vues]);
  // Un onglet par fenêtre, hors filtres : il change avec elle, sans s'ajouter
  const cartes = useMemo(() => vues.filter((v) => v.id !== ANCREE).reduce<Carte[]>((l, v) => {
    const objet = v.cle ? v.objets[v.cle] : undefined;
    return v.cle && !v.ferme && !l.some((x) => x.cle === v.cle && x.objet === objet) ? [...l, { cle: v.cle, objet }] : l;
  }, []), [vues]);
  // La page du dock : celle de son montage, même pendant qu'on la quitte
  const [pageDock] = useState(() => invite?.page ?? slugIci);
  // Fermée, une fenêtre quitte les onglets ouverts de la barre latérale
  const oublier = useCallback((f: string) => useReduites.getState().oublier(`${invite?.page ?? slugIci}/${f}`), [invite, slugIci]);
  const etat = useRef({ vues, focus });
  useLayoutEffect(() => {
    etat.current = { vues, focus };
    // Les filtres ne se gardent pas : ils se rouvrent sous leur bouton
    GARDEES.set(cle, { vues: vues.filter((v) => v.id !== ANCREE), focus });
  });
  // Le panneau change d'élément ; sans objet, il reprend le dernier de la sorte
  const setOnglet = useCallback((cle: string | null, objet?: string) => setVues((v) => [
    { ...v[0], cle, objets: cle && objet !== undefined ? { ...v[0].objets, [cle]: objet } : v[0].objets, serie: v[0].serie + 1 }, ...v.slice(1),
  ]), []);
  // Le moteur relit les dernières propriétés sans se réinstaller
  const proprietes = useRef({ principal, arbre, prises, fixe, cleMode, tailles: {} as Record<string, DefFenetre> });
  useLayoutEffect(() => {
    const tailles: Record<string, DefFenetre> = { panneau: TAILLES_PANNEAU, [principal]: TAILLES_PRINCIPALE };
    for (const f of EN_PLUS) tailles[f] = TAILLES_PANNEAU;
    for (const [nom, t] of Object.entries(fenetres ?? {})) tailles[nom] = { ...tailles[nom], ...t };
    // Téléphone : la principale cède toute sa place à la fiche ouverte
    if (window.matchMedia(TEL).matches) tailles[principal] = { ...tailles[principal], mini: [0, tailles[principal].mini?.[1] ?? 220] };
    proprietes.current = { principal, arbre, prises, fixe, cleMode, tailles };
  });

  useLayoutEffect(() => {
    if (invite) return;
    const p = () => proprietes.current;
    const coq = coquille.current!;
    const ecart = () => (p().fixe ? 0 : ECART);
    const m = installerDock(coq, {
      id: p().cleMode,
      principal: () => p().principal,
      depart: () => {
        const a = p().arbre ?? arbreDePage(p().principal, p().tailles[p().principal].mini?.[0]);
        return typeof a === 'function' ? (z, s) => a(z, s, { ecart: ecart(), fixe: p().fixe }) : a;
      },
      tailles: () => p().tailles,
      prises: () => p().prises,
      entiere: entiere.current!,
      fentes: fentes.current!,
      remise: remise.current!,
      elements: (fen) => EN_PLUS.includes(fen) || fen.includes('/'),
      ecart,
      libre: () => !p().fixe,
      // Mode fixe : une secondaire glisse depuis la droite ; en écart, elle se déplie
      glisse: (fen) => p().fixe && fen !== p().principal,
    });
    moteur.current = m;
    const sortants = DOCK.sortants;
    DOCK.sortants = null;
    // Un dock remonté (mode strict, rechargement à chaud) garde son prévu
    if (sortants && sortants.cle !== cle) {
      prevu.current = passer(sortants, coq, m, p().principal);
      enPassage.current = true;
    }
    const enAttente = attente.current;
    attente.current = [];
    enAttente.forEach((f) => f());
    pose.current = true;
    const ov = coq.closest<HTMLElement>('.ov');
    if (ov && enPassage.current && !mouvementReduit()) {
      lancerApresPeinture(ov, () => {
        enPassage.current = false;
        window.setTimeout(m.degeler, DUREE_RANGEMENT + MARGE_GLISSE);
      });
    }
    return () => {
      // Avant le départ de la page : ses fenêtres et leur place, pour la suivante
      const fenetres = Array.from(coq.querySelectorAll<HTMLElement>('[data-fen]')).map((el): Sortant => {
        const s = getComputedStyle(el), passage = el.dataset.passage ?? 'fondu', vue = !el.hidden && s.display !== 'none' && s.visibility !== 'hidden';
        // Copiée ici : plus tard, ses contenus en portail seraient déjà partis
        const copiee = vue && passage !== 'fixe';
        return { id: el.dataset.fen!, passage, vue, flot: el.dataset.flot === '1', rect: el.getBoundingClientRect(),
          copie: copiee ? el.cloneNode(true) as HTMLElement : null,
          enfants: copiee ? Array.from(el.querySelectorAll(CONTENU), (c) => c.getBoundingClientRect()) : [],
          defiles: copiee ? Array.from(el.querySelectorAll('*')).flatMap((n, i) => (n.scrollTop || n.scrollLeft ? [[i, n.scrollTop, n.scrollLeft]] : [])) : [] };
      });
      DOCK.sortants = { page: id, cle, principal: p().principal, fenetres };
      quitterSection();
      queueMicrotask(() => { DOCK.sortants = null; });
      m.detruire();
      moteur.current = null;
      DOCK.visibles = {};
    };
  }, [id, cle, invite]);
  // Autre mode : mêmes fenêtres, même rangement, sans remontage
  useLayoutEffect(() => {
    if (!invite) moteur.current?.changerMemoire(cleMode);
  }, [cleMode, invite]);
  // Le bouton pressé, noté avant son geste ; oublié après
  useLayoutEffect(() => {
    const coq = coquille.current;
    if (invite || !coq) return;
    const noter = (e: Event) => {
      BOUTON.el = (e.target as Element).closest<HTMLElement>('button,[role=button]');
      window.setTimeout(() => { BOUTON.el = null; });
    };
    coq.addEventListener('click', noter, true);
    coq.addEventListener('contextmenu', noter, true);
    return () => {
      coq.removeEventListener('click', noter, true);
      coq.removeEventListener('contextmenu', noter, true);
    };
  }, [invite]);

  const ranger = useCallback((anime = true, options?: OptionsRangement) => (invite ? hote?.ranger(anime, options) : moteur.current?.ranger(anime, options)), [invite, hote]);
  const basculer = useCallback((k: string) => (invite ? hote?.basculer(k) : moteur.current?.basculer(k)), [invite, hote]);
  const quandPose = useCallback((f: () => void) => {
    if (invite && hote) hote.quandPose(f);
    else if (moteur.current) f();
    else attente.current.push(f);
  }, [invite, hote]);

  // Autre élément du panneau : la fenêtre reste, sa vue s'efface puis se réécrit
  const montre = onglet === null ? null : `${onglet} ${objet ?? ''}`;
  const montrePose = useRef(montre);
  const echange = useRef<{ efface: Controle | null; ecrit: Controle | null; minuteur: number; aEcrire: boolean }>({ efface: null, ecrit: null, minuteur: 0, aEcrire: false });
  const arreterEchange = useCallback(() => {
    const e = echange.current;
    clearTimeout(e.minuteur);
    e.efface?.annuler();
    e.ecrit?.annuler();
    Object.assign(e, { efface: null, ecrit: null, aEcrire: false });
  }, []);
  // Fenêtre rappelée : réduite, elle revient ; invitée, elle se montre ici
  const rendre = useCallback((fen: string) => {
    const r = useReduites.getState(), c = `${invite?.page ?? slugIci}/${fen}`;
    if (invite) r.heberger({ cle: c, page: invite.page, fen, titre: fen, principal: fen === principal }, slugIci);
    else if (r.liste.some((x) => x.cle === c)) r.restaurer(c, slugIci);
  }, [invite, slugIci, principal]);
  const ouvrirPanneau = useCallback((cle: string, objet?: string) => {
    arreterEchange();
    rendre('panneau');
    setFocus('panneau');
    const actuel = montrePose.current;
    const suivant = `${cle} ${objet ?? etat.current.vues[0].objets[cle] ?? ''}`;
    const vue = actuel !== null && actuel !== suivant && !mouvementReduit() ? coquille.current?.querySelector('[data-fen="panneau"]:not([hidden]) .p-vue.ouverte') : null;
    if (!vue) {
      setOnglet(cle, objet);
      return;
    }
    const e = echange.current;
    e.efface = effacer(vue, { duree: DUREES.effacer });
    e.minuteur = window.setTimeout(() => {
      e.aEcrire = true;
      setOnglet(cle, objet);
    }, DUREES.effacer);
  }, [arreterEchange, rendre, setOnglet]);

  // Un onglet dans une fenêtre en plus, nouvelle ou existante : elle a le focus
  const poserVue = useCallback((cible: string, cle: string, objet?: string, dialogue?: boolean) => {
    rendre(cible);
    setFocus(cible);
    setVues((v) => {
      const avantCible = v.find((x) => x.id === cible);
      const objets = objet === undefined ? { ...avantCible?.objets } : { ...avantCible?.objets, [cle]: objet };
      const nouvelle = { id: cible, cle, objets, serie: (avantCible?.serie ?? 0) + 1, dialogue: dialogue ?? avantCible?.dialogue };
      return avantCible ? v.map((x) => (x.id === cible ? nouvelle : x)) : [...v, nouvelle];
    });
  }, [rendre]);
  // Fenêtre en plus pour un clic droit : une place libre, sinon celle en focus
  const placeLibre = useCallback(() => {
    const { vues: v, focus: f } = etat.current;
    return EN_PLUS.find((x) => !v.some((y) => y.id === x)) ?? v.find((x) => x.id === f && x.id !== 'panneau' && !x.ferme)?.id ?? null;
  }, []);

  const fermerVue = useCallback((cible: string) => {
    oublier(cible);
    if (cible === 'panneau') {
      arreterEchange();
      setOnglet(null);
      return;
    }
    setVues((v) => v.map((x) => (x.id === cible ? { ...x, ferme: true } : x)));
    // Le focus revient à la dernière fenêtre en plus ouverte (filtres à part)
    const autre = (x: Vue) => ![cible, 'panneau', ANCREE].includes(x.id) && !x.ferme;
    const reste = [...etat.current.vues].reverse().find(autre);
    setFocus((f) => (f === cible ? reste?.id ?? 'panneau' : f));
    // Flottante, elle reste le temps de son repli, plus lent ; rouverte entre-temps, elle reste
    const flot = coquille.current?.querySelector<HTMLElement>(`[data-fen="${cible}"]`)?.dataset.flot !== undefined;
    window.setTimeout(() => setVues((v) => v.filter((x) => x.id !== cible || !x.ferme)), (flot ? DUREE_FLOTTANTE : DUREE_RANGEMENT) + 80);
  }, [arreterEchange, oublier, setOnglet]);
  // Filtres : une petite flottante sous le bouton pressé, qui la referme
  const ancrer = useCallback((cle: string, basculer: boolean) => {
    if (etat.current.vues.some((x) => x.id === ANCREE && x.cle === cle && !x.ferme)) {
      if (basculer) fermerVue(ANCREE);
      return;
    }
    const nouvelle: Vue = { id: ANCREE, cle, objets: {}, serie: 0, ancre: BOUTON.el };
    setVues((v) => [...v.filter((x) => x.id !== ANCREE), nouvelle]);
  }, [fermerVue]);

  const ouvrir = useCallback((cle: string, objet?: string) => {
    if (cle === FILTRES) return ancrer(cle, true);
    const { vues: v, focus: f } = etat.current;
    // Mode fixe : tout s'ouvre dans la fenêtre secondaire
    const enFocus = proprietes.current.fixe ? undefined : v.find((x) => x.id === f && x.id !== 'panneau' && !x.ferme)?.id;
    if (enFocus) poserVue(enFocus, cle, objet);
    else ouvrirPanneau(cle, objet);
  }, [ancrer, ouvrirPanneau, poserVue]);

  // Mode fixe : le bouton ouvre un dialogue, ramené devant s'il est déjà là
  const ouvrirDialogue = useCallback((cle: string) => {
    if (cle === FILTRES) return ancrer(cle, true);
    const { vues: v } = etat.current;
    const deja = v.find((x) => x.cle === cle && !x.ferme);
    if (deja) {
      rendre(deja.id);
      setFocus(deja.id);
      moteur.current?.devant(deja.id);
      return;
    }
    const cible = EN_PLUS.find((x) => !v.some((y) => y.id === x));
    if (cible) poserVue(cible, cle, undefined, true);
    else ouvrirPanneau(cle);
  }, [ancrer, ouvrirPanneau, poserVue, rendre]);

  // Déjà montré : sa fenêtre prend le focus ; panneau fermé : il s'ouvre dessus
  const ouvrirFenetre = useCallback((cle: string) => {
    if (cle === FILTRES) return ancrer(cle, false);
    if (proprietes.current.fixe) return ouvrirDialogue(cle);
    const { vues: v } = etat.current;
    const deja = v.find((x) => x.cle === cle && !x.ferme);
    if (deja) {
      rendre(deja.id);
      return setFocus(deja.id);
    }
    const cible = v[0].cle === null ? null : EN_PLUS.find((x) => !v.some((y) => y.id === x));
    if (cible) poserVue(cible, cle);
    else ouvrirPanneau(cle);
  }, [ancrer, ouvrirDialogue, ouvrirPanneau, poserVue, rendre]);

  const ailleurs = useCallback((cle: string, objet?: string) => {
    if (cle === FILTRES) return ancrer(cle, false);
    const cible = proprietes.current.fixe || etat.current.vues[0].cle === null ? null : placeLibre();
    if (cible) poserVue(cible, cle, objet);
    else ouvrirPanneau(cle, objet);
  }, [ancrer, ouvrirPanneau, placeLibre, poserVue]);

  // Fermer depuis un élément : la fenêtre en focus, celle du clic
  const fermer = useCallback(() => fermerVue(etat.current.vues.some((x) => x.id === etat.current.focus && !x.ferme) ? etat.current.focus : 'panneau'), [fermerVue]);

  // Onglet choisi : sa fenêtre revient, sinon une fenêtre libre l'ouvre
  const montrerOnglet = useCallback((cle: string, objet?: string) => {
    const vue = etat.current.vues.find((v) => v.cle === cle && !v.ferme && v.objets[cle] === objet);
    if (!vue) return ailleurs(cle, objet);
    rendre(vue.id);
    setFocus(vue.id);
    moteur.current?.devant(vue.id);
  }, [ailleurs, rendre]);
  // Onglet fermé depuis la barre : il quitte la page, ses fenêtres se ferment
  const fermerOnglet = useCallback((cle: string, objet?: string) => {
    for (const v of etat.current.vues) if (v.cle === cle && !v.ferme && v.objets[cle] === objet) fermerVue(v.id);
  }, [fermerVue]);
  // Un onglet demandé par la barre latérale : chez elle, ou la page invitée ici
  useLayoutEffect(() => {
    const servir = () => {
      const d = useReduites.getState().demande;
      if (!d || d.page !== pageDock) return;
      useReduites.getState().demander(null);
      if (d.cle === null) rendre(principal);
      else if (d.fermer) fermerOnglet(d.cle, d.objet);
      else montrerOnglet(d.cle, d.objet);
    };
    quandPose(servir);
    return useReduites.subscribe(servir);
  }, [pageDock, principal, quandPose, rendre, montrerOnglet, fermerOnglet]);

  // Un écran de l'historique sur cette page : ses fenêtres rouvertes, les autres fermées
  const appliquer = useCallback((e: Ecran) => {
    const actuelles = etat.current.vues.filter((v) => !v.ferme);
    const contenu = (v?: Vue) => (v?.cle ? `${v.cle}:${v.objets[v.cle] ?? ''}` : '');
    for (const v of actuelles) if (v.id !== 'panneau' && !e.vues.some((x) => x.id === v.id && x.cle)) fermerVue(v.id);
    for (const v of e.vues) {
      if (contenu(actuelles.find((x) => x.id === v.id)) === contenu(v)) continue;
      if (v.cle) {
        if (v.id === 'panneau') ouvrirPanneau(v.cle, v.objets[v.cle]);
        else poserVue(v.id, v.cle, v.objets[v.cle], v.dialogue);
      } else if (v.id === 'panneau') fermerVue('panneau');
    }
    setFocus(e.focus);
  }, [fermerVue, ouvrirPanneau, poserVue]);
  // Chaque écran de la page entre à l'historique ; les flèches le rendent ici
  useLayoutEffect(() => {
    // Les filtres, passagers, n'entrent pas à l'historique
    const montrees = vues.filter((v) => !v.ferme && v.id !== ANCREE);
    if (!invite) noterEcran({ page: pageDock, dock: cle, vues: montrees, focus });
  }, [invite, pageDock, cle, vues, focus]);
  useLayoutEffect(() => {
    if (invite) return;
    const ici = { page: pageDock, appliquer };
    useHistoire.setState({ ici });
    return () => {
      if (useHistoire.getState().ici === ici) useHistoire.setState({ ici: null });
    };
  }, [invite, pageDock, appliquer]);

  // Clic droit sur un ouvreur : élément en nouvelle fenêtre, sinon menu normal
  const surMenu = useCallback((e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    // Le clic droit d'une invitée reste chez elle
    if (proprietes.current.fixe || (!invite && t.closest('.invite'))) return;
    if (invite) e.stopPropagation();
    const cible = t.closest<HTMLElement>('[data-ouvre][data-objet]:not([data-objet=""])');
    const commande = t.closest('a[target],button,input,select,textarea,label,summary');
    if (!cible || (commande && commande !== cible && cible.contains(commande))) return;
    e.preventDefault();
    ailleurs(cible.dataset.ouvre!, cible.dataset.objet!);
  }, [ailleurs, invite]);
  useLayoutEffect(() => {
    montrePose.current = montre;
    const e = echange.current;
    if (!e.aEcrire) return;
    e.aEcrire = false;
    // L'ancienne vue, cachée maintenant, retrouve son texte avant d'être peinte
    e.efface?.annuler();
    e.efface = null;
    const vue = coquille.current?.querySelector('[data-fen="panneau"] .p-vue.ouverte');
    if (vue) e.ecrit = ecrire(vue, { duree: DUREES.contenu - DUREES.effacer });
  }, [montre]);
  useLayoutEffect(() => arreterEchange, [arreterEchange]);

  const prevue = useCallback((cle: string) => ({ mode: prevu.current.modes.get(cle) }), []);
  const posee = useCallback(() => (invite && hote ? hote.posee() : pose.current), [invite, hote]);
  // La bande du logiciel reprend l'icône de remise, montrée quand elle sert
  useLayoutEffect(() => {
    const b = remise.current;
    if (invite || !b) return;
    const remettre = () => b.click();
    const lire = () => useRemise.setState({ vu: b.classList.contains('vu'), remettre });
    const suivi = new MutationObserver(lire);
    suivi.observe(b, { attributeFilter: ['class'] });
    lire();
    return () => {
      suivi.disconnect();
      if (useRemise.getState().remettre === remettre) useRemise.setState({ vu: false, remettre: null });
    };
  }, [invite]);
  const valeur = useMemo(
    () => ({ ranger, basculer, quandPose, avant, prevue, onglet, objet, ouvrir, ouvrirFenetre, ouverts, fermer, vues, focus, focaliser: setFocus, fermerVue, ailleurs, posee,
      fixe, principal, ouvrirDialogue, cartes, cleDock: cle, pageDock }),
    [ranger, basculer, quandPose, avant, prevue, onglet, objet, ouvrir, ouvrirFenetre, ouverts, fermer, vues, focus, fermerVue, ailleurs, posee,
      fixe, principal, ouvrirDialogue, cartes, cle, pageDock],
  );

  // Invitée : ses fenêtres dans la coquille hôte ; son mode pour leurs styles
  if (invite) return (
    <Contexte.Provider value={valeur}>
      <div ref={coquille} className="coquille dock invite" data-page={id} data-mode={mode} data-pret="1" style={{ display: 'contents' }} onContextMenu={surMenu}>{children}</div>
    </Contexte.Provider>
  );
  return (
    <Contexte.Provider value={valeur}>
      {/* La page sur le dock : ses styles propres, sans :has() sur la racine */}
      <div ref={coquille} className="coquille dock" data-page={id} data-mode={mode} onContextMenu={surMenu}>
        {children}
        <Invites ici={slugIci} />
        <div ref={entiere} className="place-entiere" />
        <div ref={fentes} className="fentes" />
      </div>
      <button ref={remise} type="button" className="remise" title="Remettre les fenêtres à leur place" aria-label="Remettre les fenêtres à leur place" onClick={() => useReduites.getState().rouvrirPage(pageDock)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" aria-hidden="true"><path d="M3 4h18v16H3zM9 4v16M15 4v16" /></svg>
      </button>
    </Contexte.Provider>
  );
}

type ProprietesFenetre = Omit<React.HTMLAttributes<HTMLElement>, 'id'> & {
  id: string;
  as?: 'section' | 'div' | 'aside' | 'main';
  // Infobulle de la prise, « Glisser pour détacher … »
  titrePrise?: string;
  hidden?: boolean;
  // Page à page : 'fixe' glisse, 'ecrit' est gardée, 'fondu' est propre à sa page
  passage?: 'fixe' | 'fondu' | 'ecrit';
  // Dialogue : née flottante au centre de la page
  flottante?: boolean;
  // Fermer cette fenêtre (panneau, fenêtre en plus) ; sinon elle se ferme ici
  onFermer?: () => void;
  // Filtres : sous ce bouton, sans prise, ni bords, ni réduire (null : centre)
  ancre?: HTMLElement | null;
  // Nom de sa barre de titre, son libellé sinon ; false : elle porte la sienne
  titre?: string | false;
};

const ICONE_REDUIRE = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true"><path d="M6 12h12" /></svg>;
// Rangée, la flèche sort du cadre ; flottante, elle y rentre
const ICONE_DECROCHER = <svg className="f-decroche" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8M10 5H5v14h14v-5" /></svg>;
const ICONE_ACCROCHER = <svg className="f-raccroche" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true"><path d="M12 6v6h6M12 12l8-8M10 5H5v14h14v-5" /></svg>;

// Le contenu d'une fenêtre qui se déplie arrive en route et finit avec elle
const CONTENU_APRES = 60;

type EnCours = { tour: number; anims: Controle[]; minuteurs: number[]; sortie: 'non' | 'efface' | 'replie' };

// Fenêtre du dock ; d'une page invitée, seules celles qu'elle héberge
export function Fenetre(p: ProprietesFenetre) {
  const invite = useContext(Invite);
  if (invite && !invite.montre(p.id)) return null;
  return <FenetreDock {...p} invite={invite} />;
}

// Fenêtre du dock : verre, prise, poignées ; cachée, elle garde sa place
function FenetreDock({ id, as: Balise = 'section', className, titrePrise = 'Glisser pour détacher la fenêtre', hidden: demandee = false, passage = 'fondu', flottante,
  onFermer, ancre, titre, invite, children, ...reste }: ProprietesFenetre & { invite: ContexteInvite | null }) {
  const { ranger, basculer, quandPose, avant: avantDock, prevue, posee, fixe, principal } = useContexte();
  // Réduite dans la barre latérale ou fermée par son bouton : cachée, à sa place
  const slug = useUIStore((s) => partiesIllusion(s.page)?.slug ?? '');
  const pageFen = invite?.page ?? slug;
  const cleGlobale = `${pageFen}/${id}`;
  // Clé du moteur : une invitée porte sa page, pour ne croiser aucune fenêtre d'ici
  const k = invite ? cleGlobale : id;
  const reduite = useReduites((s) => s.liste.some((e) => e.cle === cleGlobale && e.reduite && !e.hote));
  // Principale fermée, par sa croix ou son onglet : cachée jusqu'au retour
  const fermee = useReduites((s) => id === principal && s.fermees.includes(pageFen));
  const hidden = demandee || reduite || fermee || (!!invite && !invite.actif(id));
  const ancree = ancre !== undefined;
  // Son nom aux onglets ouverts : l'élément montré, sinon son libellé ; sa sorte, son rôle
  const nom = () => el.current?.querySelector('.p-tete .p-onglet.actif')?.textContent?.trim() || reste['aria-label'] || id;
  const sorte = (reste as Record<string, unknown>)['data-sorte'] as string | undefined;
  const reduire = () => useReduites.getState().reduire({ cle: cleGlobale, page: pageFen, fen: id, titre: nom(), sorte, principal: id === principal });
  // Fermer la principale ferme son onglet ; une autre invitée rentre chez elle
  const fermerIci = onFermer ?? (id === principal ? () => useReduites.getState().fermerPrincipale(pageFen) : () => useReduites.getState().oublier(cleGlobale));
  // Apparue une fois le dock posé, elle n'arrive pas d'une autre page
  const [avant] = useState(() => (posee() ? null : avantDock));
  const el = useRef<HTMLElement | null>(null);
  const poserEl = useCallback((n: HTMLElement | null) => {
    el.current = n;
  }, []);
  // Apparue après la pose, elle part cachée pour se déplier ; fermée ici, cachée
  const [cachee, setCachee] = useState(() => posee() || hidden);
  // État au montage
  const depart = useRef({ avant, cachee, hidden });
  const cacheeVue = useRef(cachee);
  const entrante = useRef(false);
  const enCours = useRef<EnCours>({ tour: 0, anims: [], minuteurs: [], sortie: 'non' });
  // Montrée, elle compte parmi les six ; la principale de la page reste
  const garder = id === principal && !invite;
  const reduireVif = useRef(reduire), fermerVif = useRef(fermerIci);
  useLayoutEffect(() => {
    reduireVif.current = reduire;
    fermerVif.current = fermerIci;
  });
  useLayoutEffect(() => {
    if (hidden || ancree) return;
    MONTREES.set(cleGlobale, { depuis: performance.now(), reduire: () => reduireVif.current(), garder });
    limiter(cleGlobale);
    return () => {
      MONTREES.delete(cleGlobale);
    };
  }, [hidden, ancree, cleGlobale, garder]);
  // Des filtres : le moteur les pose sous leur bouton
  useLayoutEffect(() => {
    if (ancre && el.current) ANCRES.set(el.current, ancre);
  }, [ancre]);
  // Un clic hors d'eux et de leur bouton, ou Échap ailleurs, ferme des filtres
  useLayoutEffect(() => {
    if (!ancree || hidden) return;
    const dehors = (e: Event) => {
      const t = e.target as Node;
      if (!el.current?.contains(t) && !ancre?.contains(t)) fermerVif.current();
    };
    const echap = (e: KeyboardEvent) => {
      const dedans = el.current?.contains(e.target as Node);
      if (e.key === 'Escape' && !e.defaultPrevented && !dedans) fermerVif.current();
    };
    document.addEventListener('pointerdown', dehors, true);
    document.addEventListener('keydown', echap);
    return () => {
      document.removeEventListener('pointerdown', dehors, true);
      document.removeEventListener('keydown', echap);
    };
  }, [ancree, ancre, hidden]);

  // Arrête le passage en cours : textes rendus, minuteurs oubliés
  const arreter = useCallback(() => {
    const e = enCours.current;
    e.anims.forEach((c) => c.annuler());
    e.minuteurs.forEach((m) => clearTimeout(m));
    Object.assign(e, { tour: e.tour + 1, anims: [], minuteurs: [], sortie: 'non' });
    if (el.current) {
      el.current.inert = false;
      el.current.classList.remove('holo-ouvre', 'holo-ferme');
    }
    return e.tour;
  }, []);
  const plus = useCallback((tour: number, f: () => void, apres: number) => {
    const e = enCours.current;
    e.minuteurs.push(window.setTimeout(() => { if (e.tour === tour) f(); }, apres));
  }, []);

  // Fenêtre ouverte ici venue d'une autre page : verre gardé, ou dépli
  useLayoutEffect(() => {
    const d = depart.current;
    if (!d.avant || d.cachee || d.hidden || passage === 'fixe' || mouvementReduit()) return;
    const e = enCours.current, tour = e.tour;
    quandPose(() => {
      if (e.tour !== tour || !el.current) return;
      const { mode = 'holo' } = prevue(k);
      if (mode === 'ecrit') {
        e.anims.push(ecrire(el.current, { duree: DUREES.contenu }));
      } else if (mode === 'organique') {
        ranger(true, { entrees: [k] });
        e.anims.push(voiler(el.current, CONTENU_APRES + 60));
        plus(tour, () => {
          if (!el.current) return;
          e.anims.forEach((c) => c.annuler());
          e.anims = [ecrire(el.current, { duree: DUREES.contenu - CONTENU_APRES })];
        }, CONTENU_APRES);
      } else {
        // Flottante : elle s'ouvre dès le départ, pendant que l'ancienne se ferme
        el.current.classList.add('holo-ouvre');
        e.anims.push(ecrire(el.current, { duree: (DUREES.ouvrir - DUREES.voile) * LENTEUR_FLOTTANTE, delai: DUREES.voile * LENTEUR_FLOTTANTE }));
        plus(tour, () => el.current?.classList.remove('holo-ouvre'), DUREE_FLOTTANTE + 50);
      }
    });
  }, [k, passage, quandPose, prevue, ranger, plus]);

  useLayoutEffect(() => {
    const e = enCours.current;
    // Rouverte dans la mise à jour où elle se cache : l'état lu doit être le bon
    cacheeVue.current = cachee;
    if (hidden) {
      if (cacheeVue.current || e.sortie !== 'non') return;
      if (mouvementReduit()) {
        setCachee(true);
        return;
      }
      const tour = arreter();
      e.sortie = 'efface';
      quandPose(() => {
        if (e.tour !== tour || !el.current) return;
        el.current.inert = true;
        const flot = el.current.dataset.flot !== undefined;
        const replier = () => {
          e.sortie = 'replie';
          // Flottante : elle se referme sur place, son ouverture à rebours
          if (flot && el.current) {
            el.current.classList.add('holo-ferme');
            doublerOmbre(el.current);
          }
          ranger(true, { sortie: k });
          plus(tour, () => {
            e.sortie = 'non';
            setCachee(true);
          }, (flot ? DUREE_FLOTTANTE : DUREE_RANGEMENT) + MARGE_GLISSE);
        };
        replier();
      });
      return;
    }
    if (cacheeVue.current) {
      arreter();
      entrante.current = !mouvementReduit();
      setCachee(false);
      return;
    }
    if (e.sortie === 'non') return;
    // Rouverte pendant qu'elle se fermait, elle repart de là où elle en est
    const replie = e.sortie === 'replie';
    arreter();
    if (replie) ranger(true, { entrees: [k] });
  }, [hidden, cachee, k, ranger, quandPose, prevue, arreter, plus]);

  // Montrée : rangée avant d'être peinte ; retirée : rangée une fois sortie
  useLayoutEffect(() => {
    cacheeVue.current = cachee;
    DOCK.visibles[k] = !cachee;
    if (cachee || !entrante.current) ranger();
    else {
      entrante.current = false;
      const e = enCours.current, tour = arreter();
      quandPose(() => {
        if (e.tour !== tour || !el.current) return;
        ranger(true, { entrees: [k] });
        e.anims.push(voiler(el.current, CONTENU_APRES + 60));
        plus(tour, () => {
          if (!el.current) return;
          e.anims.forEach((c) => c.annuler());
          e.anims = [ecrire(el.current, { duree: DUREES.contenu - CONTENU_APRES })];
        }, CONTENU_APRES);
      });
    }
    return () => {
      requestAnimationFrame(() => ranger());
    };
  }, [cachee, k, ranger, quandPose, arreter, plus]);

  useLayoutEffect(() => () => {
    arreter();
    delete DOCK.visibles[k];
  }, [arreter, k]);

  const aidePrise = `${titrePrise ?? 'Glisser pour détacher'} · double clic : détacher ou remettre en place`;
  return (
    <Verre as={Balise} ref={poserEl} data-fen={id} data-passage={passage} data-fermee={hidden || undefined} data-cle={invite ? k : undefined} data-flottante={flottante || undefined} data-reduite={reduite || undefined} data-ctrl data-principal={(id === principal && !invite) || undefined}
      className={className} hidden={cachee} data-ancree={ancree || undefined} {...reste}>
      {/* Téléphone : le menu des pages ; avant la prise, qui reste collée à l'en-tête */}
      {id === principal && !invite && (
        <button type="button" className="menu-pages" title="Pages" aria-label="Pages" onClick={() => useBarre.getState().ouvrirTiroir(true)}>
          {ICONES.menu}
        </button>
      )}
      {/* Mode fixe ou filtres : ni prise ni bords, la fenêtre ne se saisit pas */}
      {!fixe && !ancree && (
        <button type="button" className="prise" title={aidePrise} aria-label={aidePrise}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 18c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zm-2-8c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" /></svg>
        </button>
      )}
      {/* Barre de titre de toute fenêtre, dans les deux modes : le nom, puis Réduire et Fermer */}
      {titre !== false && (
        <header className="p-tete"><div className="p-onglets"><span className="p-onglet actif">{titre ?? reste['aria-label']}</span></div></header>
      )}
      {children}
      <span className="f-ctrl">
        {/* Des filtres n'ont que Fermer */}
        {!ancree && (
          <button type="button" className="f-ctrl-b" title="Réduire" aria-label="Réduire la fenêtre" onClick={reduire}>{ICONE_REDUIRE}</button>
        )}
        {/* Mode écart : décrochée elle flotte, accrochée elle reprend sa place */}
        {!fixe && !ancree && (
          <button type="button" className="f-ctrl-b f-accroche" title="Décrocher ou accrocher" aria-label="Décrocher ou accrocher la fenêtre" onClick={() => basculer(k)}>
            {ICONE_DECROCHER}{ICONE_ACCROCHER}
          </button>
        )}
        <button type="button" className="f-ctrl-b" title="Fermer" aria-label="Fermer la fenêtre" onClick={fermerIci}>{ICONES.croix_dock}</button>
      </span>
      {!fixe && !ancree && (
        <>
          <span className="taille d" data-taille="d" aria-hidden="true" />
          <span className="taille b" data-taille="b" aria-hidden="true" />
          <span className="taille c" data-taille="c" aria-hidden="true" />
        </>
      )}
      {/* Ouverture : deux lignes nées au milieu, qui s'écartent en haut et en bas */}
      <span className="ouv-ligne" aria-hidden="true" />
      <span className="ouv-ligne" aria-hidden="true" />
    </Verre>
  );
}
