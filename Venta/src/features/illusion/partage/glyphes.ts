'use client';

import { CONTENU, DUREE_RANGEMENT } from '../dock/moteur';

// Un morceau se déplie ou se replie depuis son milieu, son texte s'écrit
const GLYPHES = '#$%&*+<=>?@/|^~0123456789ABCDEFX';
const LETTRE = /[\p{L}\p{N}]/u;
const TETE = 4;
// Morceaux animés un à un, du milieu de la fenêtre vers ses bords
const MORCEAUX =
  'td,th,.outils>*,.confirmer,.etat-boite,.pagination,.vignette,.grille-l>*,.p-tete,.f-pied,.f-tete,.section-f>*,.bloc-f,' +
  '.f-corps>:not(.section-f):not(.f-tete):not(.bloc-f),.detail-appel>*,.echos-tete>*,.tuiles-sortes>*,.fil-actions>li,.tete>*';
// Textes jamais touchés : la valeur d'un champ et les dessins
const HORS = 'textarea,select,option,svg,script,style';
// Texte d'attente qu'une valeur lue remplace : tiret, points, zéros ou rien
const EN_ATTENTE = /^[\s—–\-…·.0]*$/;
// Durées en ms : toute transition dure 300, effacement et voile compris dedans
export const DUREES = { effacer: 130, ouvrir: DUREE_RANGEMENT, voile: 120, contenu: DUREE_RANGEMENT, signal: DUREE_RANGEMENT, canaux: DUREE_RANGEMENT };
// Après la vague, le contenu qui arrive s'écrit encore, lecture lente comprise
const ATTENTE = 6000;
// Un geste dans la fenêtre clôt son arrivée : la suite vient de lui
const GESTES = ['pointerdown', 'keydown', 'wheel'];

export type Controle = { fini: Promise<void>; annuler: () => void };
// `texte` : seul le texte s'écrit, avec un bref éclat blanc, sans dépli
type Options = { duree: number; delai?: number; texte?: boolean };
type Texte = { n: Text; v0: string; dernier: string; debut: number; fin: number; fait: boolean };
type Mesure = { el: HTMLElement; b: DOMRect };

const RIEN: Controle = { fini: Promise.resolve(), annuler: () => {} };

export const mouvementReduit = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function brouiller(s: string) {
  let sortie = '';
  for (let i = 0; i < s.length; i += 1) sortie += LETTRE.test(s[i]) ? GLYPHES[Math.floor(Math.random() * GLYPHES.length)] : s[i];
  return sortie;
}

// À l'avancement p (0 à 1) : lettres posées, puis tête en glyphes
function aLAvancement(v0: string, p: number) {
  const q = Math.floor(p * (v0.length + TETE));
  const ecrit = Math.min(v0.length, q);
  const pose = Math.max(0, Math.min(v0.length, q - TETE));
  return v0.slice(0, pose) + brouiller(v0.slice(pose, ecrit));
}

const texteDirect = (el: Element) => Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && LETTRE.test(n.nodeValue ?? ''));

// Un bloc qui se dessine : fond, bord, ombre, flou ou pseudo-élément
function orne(el: Element) {
  const s = getComputedStyle(el);
  if (s.backgroundImage !== 'none' || s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.boxShadow !== 'none' || s.backdropFilter !== 'none') return true;
  if (parseFloat(s.borderTopWidth) + parseFloat(s.borderRightWidth) + parseFloat(s.borderBottomWidth) + parseFloat(s.borderLeftWidth) > 0) return true;
  return ['::before', '::after'].some((p) => !['none', 'normal'].includes(getComputedStyle(el, p).content));
}

// Morceaux visibles sous ces racines : ceux de la liste, sinon des blocs
function morceauxDe(racines: Iterable<Element>, haut: number, h: number): Mesure[] {
  const mesures: Mesure[] = [];
  const dedans = (b: DOMRect) => b.width > 0 && b.height > 0 && b.bottom >= haut && b.top <= haut + h;
  // Un bloc sans morceau de la liste en est un ; grand et nu, il se partage
  const decouper = (el: Element) => {
    const b = el.getBoundingClientRect();
    if (!b.width && !b.height) {
      if (getComputedStyle(el).display === 'contents') for (const c of el.children) decouper(c);
      return;
    }
    if (!dedans(b)) return;
    // Un verre dedans perdrait son flou sous la découpe : il se découpe seul
    const verre = !el.classList.contains('verre') && !!el.querySelector('.verre');
    if (el.childElementCount && !texteDirect(el) && (verre || (b.height > Math.max(120, h / 4) && !orne(el)))) for (const c of el.children) decouper(c);
    else mesures.push({ el: el as HTMLElement, b });
  };
  const parcourir = (el: Element) => {
    if (el.matches(MORCEAUX)) {
      const b = el.getBoundingClientRect();
      if (dedans(b)) mesures.push({ el: el as HTMLElement, b });
    } else if (el.querySelector(MORCEAUX)) for (const c of el.children) parcourir(c);
    else decouper(el);
  };
  for (const el of racines) parcourir(el);
  return mesures;
}

function textesDe(el: Element): Text[] {
  const textes: Text[] = [];
  const marche = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = marche.nextNode(); n; n = marche.nextNode()) {
    if (n.nodeValue && LETTRE.test(n.nodeValue) && !n.parentElement?.closest(HORS)) textes.push(n as Text);
  }
  return textes;
}

function animer(cible: Element, sens: 'ecrire' | 'effacer', { duree, delai = 0, texte = false }: Options): Controle {
  if (mouvementReduit() || typeof (cible as HTMLElement).animate !== 'function') return RIEN;
  const ecrit = sens === 'ecrire';
  // Thèmes pleins : mêmes morceaux, moments et durées, sans glyphes
  const plat = !!document.querySelector('.ov.th-plein');
  const t0 = performance.now();
  // Fenêtre qui glisse : son contenu est déjà à sa hauteur finale
  const hauteur = (r: DOMRect) => {
    const fige = (cible as HTMLElement).dataset?.fige;
    return fige ? parseFloat(fige.split(' ')[1]) : r.height;
  };
  const r = cible.getBoundingClientRect();
  const anims: Animation[] = [];
  // Morceaux arrivés après le départ, chacun repris à sa fin
  const tard: Animation[] = [];
  const textes: Texte[] = [];
  // Chaque morceau lancé, avec son animation ; chaque texte qu'il écrit
  const vus = new WeakMap<Element, Animation>();
  const suivis = new WeakMap<Text, Texte>();
  if (texte && plat) anims.push(cible.animate([{ opacity: ecrit ? 0 : 1 }, { opacity: ecrit ? 1 : 0 }], { duration: duree, delay: delai, easing: 'ease-out', fill: 'backwards' }));
  else if (texte) {
    anims.push(cible.animate([{ filter: 'drop-shadow(0 0 3px rgb(255 255 255 / .125))' }, { filter: 'none' }], { duration: duree * 2, delay: delai, easing: 'ease-out' }));
    for (const n of textesDe(cible)) textes.push({ n, v0: n.nodeValue ?? '', dernier: n.nodeValue ?? '', debut: delai, fin: delai + duree, fait: false });
  }
  // La vague part à `o` ms ; `maintenant` : son temps déjà écoulé
  const lancer = (mesures: Mesure[], haut: number, h: number, o: number, maintenant: number, liste: Animation[]) => {
    for (const { el, b } of mesures) {
      // 0 au milieu de la cible, 1 à ses bords : l'écriture part du milieu
      const ecart = h ? Math.min(1, Math.abs((b.top + b.height / 2 - haut) / h - 0.5) * 2) : 0;
      const depart = o + (ecrit ? ecart * 0.4 : (1 - ecart) * 0.35) * duree;
      const longueur = (ecrit ? 0.45 : 0.6) * duree;
      const a = el.animate(
        ecrit
          ? plat
            ? [{ opacity: 0, clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0% 0 0%)', offset: 0.4 }, { opacity: 1, clipPath: 'inset(0 0% 0 0%)' }]
            // Sans opacité : une découpe nulle le cache, sans couche par morceau
            : [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0% 0 0%)' }]
          : [{ opacity: 1, clipPath: 'inset(0 0% 0 0%)' }, { opacity: 0, clipPath: 'inset(0 50% 0 50%)' }],
        { duration: longueur, delay: depart - maintenant, easing: ecrit ? 'cubic-bezier(.2,.7,.3,1)' : 'cubic-bezier(.5,0,.75,0)', fill: ecrit ? 'both' : 'forwards' },
      );
      liste.push(a);
      vus.set(el, a);
      const debut = depart + (ecrit ? 0.05 * duree : 0);
      for (const n of plat ? [] : textesDe(el)) {
        const v0 = n.nodeValue ?? '', x = { n, v0, dernier: v0, debut, fin: debut + longueur, fait: false };
        textes.push(x);
        suivis.set(n, x);
      }
    }
  };
  // Mesures d'abord : une mesure après une animation recalcule toute la page
  if (!texte) {
    const h = hauteur(r), mesures = morceauxDe(cible.querySelectorAll(CONTENU), r.top, h);
    lancer(mesures.length ? mesures : [{ el: cible as HTMLElement, b: r }], r.top, h, delai, 0, anims);
  }

  const poser = (t: Texte, valeur: string) => {
    // React a réécrit ce texte : sa valeur est la bonne, on n'y touche plus
    if (t.n.nodeValue !== t.dernier) { t.fait = true; return; }
    if (valeur === t.dernier) return;
    t.n.nodeValue = valeur;
    t.dernier = valeur;
  };
  const rendre = () => textes.forEach((t) => { if (!t.fait) { poser(t, t.v0); t.fait = true; } });
  // Un morceau est caché par son animation : son texte attend la première image
  if (texte) textes.forEach((t) => poser(t, aLAvancement(t.v0, ecrit ? 0 : 1)));

  // Vrai tant qu'un texte reste à écrire
  const avancer = (t: number) => {
    let reste = false;
    for (const x of textes) {
      if (x.fait) continue;
      if (t >= x.fin) { poser(x, x.v0); x.fait = true; continue; }
      reste = true;
      // Pas encore ouvert : sa découpe le cache, rien à réécrire
      if (t < x.debut - 32) continue;
      const p = t <= x.debut ? 0 : (t - x.debut) / (x.fin - x.debut);
      poser(x, aLAvancement(x.v0, ecrit ? p : 1 - p));
    }
    return reste;
  };
  // Arrivés pendant la pause d'un passage : ils repartent avec la vague
  const enPause: Animation[] = [];
  let image = 0;
  let annule = false;
  let tourne = true;
  let finTextes = () => {};
  const textesFinis = new Promise<void>((fin) => { finTextes = fin; });
  const pas = (maintenant: number) => {
    if (annule) return finTextes();
    if (enPause.length && anims[0]?.playState !== 'paused') enPause.splice(0).forEach((a) => a.play());
    tourne = avancer(maintenant - t0) || enPause.length > 0;
    if (tourne) image = requestAnimationFrame(pas);
    else finTextes();
  };
  image = requestAnimationFrame(pas);
  const fini = Promise.all([textesFinis, ...anims.map((a) => a.finished.catch(() => {}))]).then(() => {
    // Écrit : style repris ; effacé : repliés jusqu'à l'annulation, fenêtre cachée
    if (ecrit || texte) anims.forEach((a) => a.cancel());
  });

  // Contenu posé après le départ : il rejoint la vague, ou en lance une à lui
  const ajouter = (ms: MutationRecord[]) => {
    // Né dans un morceau en route, il s'écrit avec ; un morceau fini ne couvre plus
    const enRoute = (e: Element) => {
      const a = vus.get(e);
      return !!a && a.playState !== 'finished' && a.playState !== 'idle';
    };
    const couvert = (n: Element) => {
      for (let e: Element | null = n; e && e !== cible; e = e.parentElement) if (enRoute(e)) return true;
      return false;
    };
    const nouveaux: Element[] = [];
    for (const m of ms) {
      if (m.type === 'characterData') {
        // Une valeur lue à la place d'un texte d'attente : son morceau s'écrit
        const n = m.target as Text, p = n.parentElement, x = suivis.get(n);
        if (p && p !== cible && (!x || n.nodeValue !== x.dernier) && EN_ATTENTE.test(m.oldValue ?? '') && LETTRE.test(n.nodeValue ?? '')
          && !p.closest(HORS) && !couvert(p)) nouveaux.push(p);
        continue;
      }
      for (const n of m.addedNodes) {
        const e = n instanceof Element ? n : n.nodeType === Node.TEXT_NODE ? n.parentElement : null;
        if (e && e !== cible && cible.contains(e) && !couvert(e)) nouveaux.push(e);
      }
    }
    const racines = nouveaux.filter((n, i) => nouveaux.indexOf(n) === i && !nouveaux.some((x) => x !== n && x.contains(n)));
    if (!racines.length) return;
    const rc = cible.getBoundingClientRect();
    const mesures = morceauxDe(racines, rc.top, hauteur(rc)).filter(({ el }) => !enRoute(el));
    if (!mesures.length) return;
    // L'horloge de la vague : figée avec elle pendant la pause d'un passage
    const t = performance.now() - t0, horloge = anims[0]?.currentTime ?? null;
    const vague = typeof horloge === 'number' ? horloge : t;
    const joint = vague < delai + 0.25 * duree;
    const liste: Animation[] = [];
    lancer(mesures, rc.top, hauteur(rc), joint ? delai : t, joint ? vague : t, liste);
    for (const a of liste) {
      tard.push(a);
      a.finished.then(() => a.cancel(), () => {});
      if (anims[0]?.playState === 'paused') {
        a.pause();
        enPause.push(a);
      }
    }
    avancer(t);
    if (!tourne && !annule) {
      tourne = true;
      image = requestAnimationFrame(pas);
    }
  };
  // Lecture en cours (aria-busy) : quand elle finit, la cible s'écrit de nouveau
  const occupe = ecrit && !texte && !!cible.querySelector('[aria-busy="true"]');
  let generique = ecrit && !texte;
  let suite: Controle | null = null;
  let minuteur = 0;
  const arreter = () => {
    suivi?.disconnect();
    clearTimeout(minuteur);
    for (const g of GESTES) cible.removeEventListener(g, clore, true);
  };
  const clore = () => {
    generique = false;
    if (!occupe) arreter();
  };
  const suivi = ecrit && !texte ? new MutationObserver((ms) => {
    if (occupe && !cible.querySelector('[aria-busy="true"]')) {
      arreter();
      tard.forEach((a) => a.cancel());
      suite = animer(cible, 'ecrire', { duree });
      return;
    }
    if (generique) ajouter(ms);
  }) : null;
  if (suivi) {
    suivi.observe(cible, { subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeFilter: ['aria-busy'] });
    for (const g of GESTES) cible.addEventListener(g, clore, true);
    minuteur = window.setTimeout(clore, delai + duree + ATTENTE);
  }
  return {
    fini,
    annuler: () => {
      annule = true;
      arreter();
      suite?.annuler();
      cancelAnimationFrame(image);
      rendre();
      anims.forEach((a) => a.cancel());
      tard.forEach((a) => a.cancel());
    },
  };
}

export const ecrire = (cible: Element, options: Options) => animer(cible, 'ecrire', options);
export const effacer = (cible: Element, options: Options) => animer(cible, 'effacer', options);

// Contenu caché le temps qu'une fenêtre se déplie, avant d'être écrit
export function voiler(fenetre: Element, duree: number): Controle {
  if (mouvementReduit()) return RIEN;
  const anims = Array.from(fenetre.querySelectorAll<HTMLElement>(CONTENU)).map((el) =>
    el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: duree }),
  );
  return { fini: Promise.all(anims.map((a) => a.finished.catch(() => {}))).then(() => {}), annuler: () => anims.forEach((a) => a.cancel()) };
}
