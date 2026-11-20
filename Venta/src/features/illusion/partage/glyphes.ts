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
// Durées en ms : toute transition dure 300, effacement et voile compris dedans
export const DUREES = { effacer: 130, ouvrir: DUREE_RANGEMENT, voile: 120, contenu: DUREE_RANGEMENT, signal: DUREE_RANGEMENT, canaux: DUREE_RANGEMENT };

export type Controle = { fini: Promise<void>; annuler: () => void };
// `texte` : seul le texte s'écrit, avec un bref éclat blanc, sans dépli
type Options = { duree: number; delai?: number; texte?: boolean };
type Texte = { n: Text; v0: string; dernier: string; debut: number; fin: number; fait: boolean };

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

// Morceaux visibles de la cible hors ceux d'un autre ; sinon la cible entière
function morceauxDe(cible: Element, r: DOMRect, h: number): HTMLElement[] {
  const morceaux = Array.from(cible.querySelectorAll<HTMLElement>(MORCEAUX)).filter((el) => {
    const porteur = el.parentElement?.closest(MORCEAUX);
    if (porteur && cible.contains(porteur)) return false;
    const b = el.getBoundingClientRect();
    return b.width > 0 && b.height > 0 && b.bottom >= r.top && b.top <= r.top + h;
  });
  return morceaux.length ? morceaux : [cible as HTMLElement];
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
  const r = cible.getBoundingClientRect();
  // Fenêtre qui glisse : son contenu est déjà à sa hauteur finale
  const fige = (cible as HTMLElement).dataset?.fige;
  const h = fige ? parseFloat(fige.split(' ')[1]) : r.height;
  const anims: Animation[] = [];
  const textes: Texte[] = [];
  if (texte && plat) anims.push(cible.animate([{ opacity: ecrit ? 0 : 1 }, { opacity: ecrit ? 1 : 0 }], { duration: duree, delay: delai, easing: 'ease-out', fill: 'backwards' }));
  else if (texte) {
    anims.push(cible.animate([{ filter: 'drop-shadow(0 0 3px rgb(255 255 255 / .125))' }, { filter: 'none' }], { duration: duree * 2, delay: delai, easing: 'ease-out' }));
    for (const n of textesDe(cible)) textes.push({ n, v0: n.nodeValue ?? '', dernier: n.nodeValue ?? '', debut: delai, fin: delai + duree, fait: false });
  }
  // Mesures d'abord : une mesure après une animation recalcule toute la page
  const mesures = (texte ? [] : morceauxDe(cible, r, h)).map((el) => ({ el, b: el.getBoundingClientRect() }));
  for (const { el, b } of mesures) {
    // 0 au milieu de la cible, 1 à ses bords : l'écriture part du milieu
    const ecart = h ? Math.min(1, Math.abs((b.top + b.height / 2 - r.top) / h - 0.5) * 2) : 0;
    const depart = delai + (ecrit ? ecart * 0.4 : (1 - ecart) * 0.35) * duree;
    const longueur = (ecrit ? 0.45 : 0.6) * duree;
    anims.push(
      el.animate(
        ecrit
          ? plat
            ? [{ opacity: 0, clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0% 0 0%)', offset: 0.4 }, { opacity: 1, clipPath: 'inset(0 0% 0 0%)' }]
            // Sans opacité : une découpe nulle le cache, sans couche par morceau
            : [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0% 0 0%)' }]
          : [{ opacity: 1, clipPath: 'inset(0 0% 0 0%)' }, { opacity: 0, clipPath: 'inset(0 50% 0 50%)' }],
        { duration: longueur, delay: depart, easing: ecrit ? 'cubic-bezier(.2,.7,.3,1)' : 'cubic-bezier(.5,0,.75,0)', fill: ecrit ? 'both' : 'forwards' },
      ),
    );
    const debut = depart + (ecrit ? 0.05 * duree : 0);
    for (const n of plat ? [] : textesDe(el)) {
      const v0 = n.nodeValue ?? '';
      textes.push({ n, v0, dernier: v0, debut, fin: debut + longueur, fait: false });
    }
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

  let image = 0;
  let annule = false;
  const t0 = performance.now();
  const textesFinis = new Promise<void>((fin) => {
    const pas = (maintenant: number) => {
      if (annule) return fin();
      const t = maintenant - t0;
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
      if (reste) image = requestAnimationFrame(pas);
      else fin();
    };
    image = requestAnimationFrame(pas);
  });
  const fini = Promise.all([textesFinis, ...anims.map((a) => a.finished.catch(() => {}))]).then(() => {
    // Écrit : style repris ; effacé : repliés jusqu'à l'annulation, fenêtre cachée
    if (ecrit || texte) anims.forEach((a) => a.cancel());
  });
  // Contenu encore en lecture (aria-busy) : il s'écrit à son tour en arrivant
  let suite: Controle | null = null;
  const attente: MutationObserver | null = ecrit && !texte && cible.querySelector('[aria-busy="true"]') ? new MutationObserver(() => {
    if (cible.querySelector('[aria-busy="true"]')) return;
    attente?.disconnect();
    suite = animer(cible, 'ecrire', { duree });
  }) : null;
  attente?.observe(cible, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-busy'] });
  return {
    fini,
    annuler: () => {
      annule = true;
      attente?.disconnect();
      suite?.annuler();
      cancelAnimationFrame(image);
      rendre();
      anims.forEach((a) => a.cancel());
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
