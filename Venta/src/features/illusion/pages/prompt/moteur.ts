// Remplissage à la manière de Dynamic Prompts : variantes, poids, nombres, wildcards, variables
import { isMap, isScalar, isSeq, parse as lireYaml, parseDocument, type Document as DocYaml, type Pair } from 'yaml';

export type Marque = { a: number; b: number; k: string; chemin?: string | null };
type Lit = { t: 'lit'; v: string };
type Option = { w: number; s: Noeud[]; joker?: string };
type Variante = { t: 'var'; opts: Option[]; min: number; max: number; maxOmis: boolean; sep: string; ech: string; brut: string };
type Joker = { t: 'wc'; parts: (string | Noeud)[]; fixe: string | null; ech: string; params: Record<string, string> | null; brut: string };
type Poser = { t: 'set'; nom: string; si?: boolean; imm?: boolean; s: Noeud[]; brut: string };
type Lire = { t: 'get'; nom: string; def?: Noeud[]; brut: string };
export type Noeud = Lit | Variante | Joker | Poser | Lire;
export type Faute = { msg: string; pos: number };
export type Analyse = { arbre?: Noeud[]; erreur?: Faute; marques: Marque[] };
export type Seg = { t: string; k: string; s: string };
type Valeur = { v: string; w: number };
export type Fichier = { p: string; f: string; v: string[] };
export type Biblio = { cache: Map<string, Valeur[]>; jokers: { p: string; vals: Valeur[] }[] };
export type Perso = { id: string | number; A: Noeud[]; N: Noeud[] };
export type Demande = { lib: Biblio; mode: 'alea' | 'comb'; graine: number; nombre: number; A: Noeud[]; N: Noeud[]; persos?: Perso[]; ordre?: string[] };
export type Ligne = { pos: Seg[]; neg: Seg[]; persos: { pos: Seg[]; neg: Seg[] }[]; vals: string[]; idx: number[] };
export type Element = { cle: string; cote: string; lib: string; brut: string; n: number; alts: string[] };
export type Resultat = { lignes: Ligne[]; total: number; borne?: boolean; elements: Element[]; manques: string[]; erreur?: Faute };
export type Morceau = { t: string; c: string };

type Mq = { k: string; s: string };
type Var = { s: Noeud[]; segs?: undefined } | { segs: Seg[] };
type Cx = {
  lib: Biblio; rng: () => number; vars: Map<string, Var>; cycles: Map<Noeud, number>; imm: Map<Noeud, Seg[]>;
  asts: Map<string, Noeud[]>; marque: Mq | null; prof: number; out: Seg[]; manques: Set<string>;
};
type El = { cle: string; cote: string; n: Noeud; alts: Seg[][]; lib: string };
type Piece = { fixe: Seg[] } | { vivant: Variante | Joker } | { el: El };

class FauteDp extends Error {
  pos: number;
  constructor(msg: string, pos: number) { super(msg); this.pos = pos; }
}
const LIM = 10000;

export const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export function analyser(src: string): Analyse {
  let i = 0;
  const marques: Marque[] = [];
  const blanc = () => { while (i < src.length && ' \t\n\r'.includes(src[i])) i++; };
  function suite(arret: string): Noeud[] {
    const out: Noeud[] = [];
    let buf = '';
    const vide = () => { if (buf) { out.push({ t: 'lit', v: buf }); buf = ''; } };
    while (i < src.length) {
      const c = src[i];
      if (arret.includes(c)) break;
      if (c === '#') { let e = src.indexOf('\n', i); if (e < 0) e = src.length; vide(); marques.push({ a: i, b: e, k: 'h-comm' }); i = e; continue; }
      if (c === '{') { vide(); out.push(variante()); continue; }
      if (c === '}') throw new FauteDp('Accolade fermante en trop', i);
      if (c === '$') { if (src[i + 1] === '{') { vide(); out.push(variable()); continue; } throw new FauteDp('Symbole $ seul', i); }
      if (c === '%') throw new FauteDp('Symbole % seul', i);
      if (c === '_' && src[i + 1] === '_') { vide(); out.push(joker()); continue; }
      buf += c; i++;
    }
    vide();
    return out;
  }
  function variante(): Variante {
    const a = i;
    marques.push({ a: i, b: i + 1, k: 'h-acc' });
    i++;
    let ech = '';
    if (src[i] === '~' || src[i] === '@' || src[i] === '!') { ech = src[i]; marques.push({ a: i, b: i + 1, k: 'h-acc' }); i++; }
    let min = 1, max = 1, maxOmis = false, sep = ',';
    const q = /^(\d*)(-?)(\d*)\$\$/.exec(src.slice(i));
    if (q && (q[1] || q[3])) {
      const q0 = i;
      if (q[2]) { min = q[1] ? +q[1] : 1; if (q[3]) max = +q[3]; else maxOmis = true; } else min = max = +q[1];
      i += q[0].length;
      const s = /^([^${}]*)\$\$/.exec(src.slice(i));
      if (s) { sep = s[1]; i += s[0].length; }
      marques.push({ a: q0, b: i, k: 'h-quant' });
    }
    const opts: Option[] = [];
    for (;;) {
      blanc();
      let w = 1;
      const p = /^(\d+(?:\.\d+)?|\.\d+)::/.exec(src.slice(i));
      if (p) { w = +p[1]; marques.push({ a: i, b: i + p[0].length, k: 'h-poids' }); i += p[0].length; }
      opts.push({ w, s: suite('|}') });
      if (i >= src.length) throw new FauteDp('Accolade non fermée', a);
      marques.push({ a: i, b: i + 1, k: 'h-acc' });
      if (src[i++] === '}') break;
    }
    return { t: 'var', opts, min, max, maxOmis, sep, ech, brut: src.slice(a, i) };
  }
  function variable(): Poser | Lire {
    const a = i;
    i += 2;
    const m = /^\s*([\w-]+)\s*/.exec(src.slice(i));
    if (!m) throw new FauteDp('Variable sans nom', a);
    i += m[0].length;
    let n: Poser | Lire;
    if (src.startsWith('?=', i)) { i += 2; n = { t: 'set', nom: m[1], si: true, s: [], brut: '' }; }
    else if (src[i] === '=') { i++; n = { t: 'set', nom: m[1], s: [], brut: '' }; if (src[i] === '!') { i++; n.imm = true; } }
    else if (src[i] === ':') { i++; n = { t: 'get', nom: m[1], brut: '' }; }
    else if (src[i] === '}') n = { t: 'get', nom: m[1], brut: '' };
    else throw new FauteDp('Variable mal formée', a);
    marques.push({ a, b: i, k: 'h-var' });
    if (n.t === 'set') n.s = suite('}');
    else if (src[i] !== '}') n.def = suite('}');
    if (src[i] !== '}') throw new FauteDp('Accolade non fermée', a);
    marques.push({ a: i, b: i + 1, k: 'h-var' });
    i++;
    n.brut = src.slice(a, i);
    return n;
  }
  function joker(): Joker {
    const a = i;
    i += 2;
    let ech = '';
    if (src[i] === '~' || src[i] === '@') { ech = src[i]; i++; }
    const parts: (string | Noeud)[] = [];
    let buf = '', params: Record<string, string> | null = null;
    while (i < src.length && !src.startsWith('__', i)) {
      const c = src[i];
      if (c === '\n') break;
      if (c === '{') { if (buf) { parts.push(buf); buf = ''; } parts.push(variante()); continue; }
      if (c === '$' && src[i + 1] === '{') { if (buf) { parts.push(buf); buf = ''; } parts.push(variable()); continue; }
      if (c === '(') {
        const f = src.indexOf(')', i);
        if (f < 0) throw new FauteDp('Parenthèse non fermée', i);
        const ps: Record<string, string> = {};
        for (const kv of src.slice(i + 1, f).split(',')) { const [k, ...v] = kv.split('='); if (k.trim()) ps[k.trim()] = v.join('=').trim(); }
        params = ps;
        i = f + 1;
        continue;
      }
      buf += c; i++;
    }
    if (!src.startsWith('__', i)) throw new FauteDp('Joker non fermé', a);
    if (buf) parts.push(buf);
    i += 2;
    const fixe = parts.every((p) => typeof p === 'string') ? parts.join('') : null;
    marques.push({ a, b: i, k: 'h-joker', chemin: fixe });
    return { t: 'wc', parts, fixe, ech, params, brut: src.slice(a, i) };
  }
  try { return { arbre: suite(''), marques }; } catch (e) { if (!(e instanceof FauteDp)) throw e; return { erreur: { msg: e.message, pos: e.pos }, marques }; }
}

// Glob de fnmatch : * traverse les dossiers, casse ignorée
function motif(p: string) {
  let r = '';
  for (let j = 0; j < p.length; j++) {
    const c = p[j];
    if (c === '*') r += '.*';
    else if (c === '?') r += '.';
    else if (c === '[' && p.indexOf(']', j + 1) > 0) { const f = p.indexOf(']', j + 1); const cl = p.slice(j + 1, f); r += '[' + (cl[0] === '!' ? '^' + cl.slice(1) : cl).replace(/\\/g, '\\\\') + ']'; j = f; }
    else r += c.replace(/[.+^${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp('^' + r + '$', 'i');
}
// Les poids « 2:: » ne valent que dans les fichiers YAML et JSON
export function biblio(fichiers: Fichier[]): Biblio {
  return { cache: new Map(), jokers: fichiers.map((j) => ({ p: j.p, vals: j.v.map((l) => {
    const m = /\.(ya?ml|json)$/i.test(j.f) ? /^(\d+(?:\.\d+)?)::(.*)$/.exec(l) : null;
    return m ? { v: m[2].trim(), w: +m[1] } : { v: l.trim(), w: 1 };
  }).filter((x) => x.v && !x.v.startsWith('#')) })) };
}

const estObjet = (n: unknown): n is Record<string, unknown> => n !== null && typeof n === 'object' && !Array.isArray(n);
const scalaire = (n: unknown) => typeof n === 'string' || typeof n === 'number' || typeof n === 'boolean';
const parent = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
// Un fichier en jokers : un .txt ligne à ligne ; un objet JSON ou YAML part du dossier du fichier
export function jokersDe(chemin: string, texte: string): Fichier[] {
  const racine = chemin.slice(0, chemin.lastIndexOf('.'));
  if (/\.txt$/i.test(chemin)) {
    const lignes = texte.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/);
    if (lignes[lignes.length - 1] === '') lignes.pop();
    return [{ p: racine, f: chemin, v: lignes }];
  }
  const sortie: Fichier[] = [];
  const parcourir = (n: unknown, nom: string) => {
    if (estObjet(n)) { for (const [k, x] of Object.entries(n)) parcourir(x, nom ? `${nom}/${k}` : k); return; }
    const v = Array.isArray(n) ? n.filter(scalaire).map(String) : scalaire(n) ? [String(n)] : null;
    if (v) sortie.push({ p: nom, f: chemin, v });
  };
  // Clés en double admises, comme le chargeur YAML de Python : la dernière l'emporte
  const donnees: unknown = /\.ya?ml$/i.test(chemin) ? lireYaml(texte, { uniqueKeys: false }) : JSON.parse(texte);
  parcourir(donnees, estObjet(donnees) ? parent(chemin) : racine);
  return sortie;
}
// Le texte du fichier une fois les valeurs du joker remplacées, fins de ligne gardées
export function reecrire(chemin: string, joker: string, texte: string, valeurs: string[]): string {
  const racine = chemin.slice(0, chemin.lastIndexOf('.')), fin = texte.includes('\r\n') ? '\r\n' : '\n';
  if (/\.txt$/i.test(chemin)) return valeurs.map((v) => v + fin).join('');
  const absent = new Error(`« ${joker} » n'est pas dans « ${chemin} ».`);
  const pre = parent(chemin) ? `${parent(chemin)}/` : '';
  if (/\.ya?ml$/i.test(chemin)) {
    // Le document garde ses commentaires et sa mise en forme : seules les valeurs changent
    const doc: DocYaml = parseDocument(texte, { uniqueKeys: false });
    if (doc.errors.length) throw doc.errors[0];
    let noeud: unknown = doc.contents, paire: Pair | undefined;
    if (isMap(noeud)) {
      if (!joker.startsWith(pre)) throw absent;
      for (const nom of joker.slice(pre.length).split('/')) {
        // Clé en double : la dernière, celle qui a été lue, est celle qui s'écrit
        paire = isMap(noeud) ? noeud.items.findLast((x) => String(isScalar(x.key) ? x.key.value : x.key) === nom) : undefined;
        if (!paire) throw absent;
        noeud = paire.value;
      }
      if (isMap(noeud)) throw absent;
    } else if (joker !== racine) throw absent;
    if (isSeq(noeud)) {
      // Une valeur gardée garde son nœud, style et commentaires ; la tête reste en tête
      const anciens = noeud.items.filter(isScalar), premier = anciens[0], tete = premier?.commentBefore;
      const neufs = valeurs.map((v) => {
        const i = anciens.findIndex((x) => String(x.value) === v);
        return i < 0 ? doc.createNode(v) : anciens.splice(i, 1)[0];
      });
      if (tete && neufs[0] && neufs[0] !== premier) {
        premier.commentBefore = undefined;
        neufs[0].commentBefore = neufs[0].commentBefore ? `${tete}\n${neufs[0].commentBefore}` : tete;
      }
      noeud.items = neufs;
    } else if (paire) paire.value = doc.createNode(valeurs);
    else doc.contents = doc.createNode(valeurs);
    return doc.toString({ lineWidth: 0, flowCollectionPadding: false }).replace(/\r?\n/g, fin);
  }
  let donnees: unknown = JSON.parse(texte);
  if (estObjet(donnees)) {
    if (!joker.startsWith(pre)) throw absent;
    let noeud: unknown = donnees, haut: Record<string, unknown> = donnees, cle = '';
    for (const nom of joker.slice(pre.length).split('/')) {
      if (!estObjet(noeud) || !Object.hasOwn(noeud, nom)) throw absent;
      [haut, cle, noeud] = [noeud, nom, noeud[nom]];
    }
    if (estObjet(noeud)) throw absent;
    haut[cle] = valeurs;
  } else if (joker === racine) donnees = valeurs;
  else throw absent;
  return JSON.stringify(donnees, null, 2).replace(/\n/g, fin) + fin;
}
export function resoudre(lib: Biblio, ch: string): Valeur[] {
  const deja = lib.cache.get(ch);
  if (deja) return deja;
  let re = motif(ch), trouves = lib.jokers.filter((j) => re.test(j.p));
  if (!trouves.length) { re = motif('**/' + ch); trouves = lib.jokers.filter((j) => re.test(j.p)); }
  const vus = new Map<string, Valeur>();
  for (const j of trouves) for (const v of j.vals) if (!vus.has(v.v)) vus.set(v.v, v);
  const vals = [...vus.values()].sort((x, y) => (x.v < y.v ? -1 : x.v > y.v ? 1 : 0));
  lib.cache.set(ch, vals);
  return vals;
}

const mk = (t: string, k: string, s: string, mq: Mq | null): Seg => (mq ? { t, k: mq.k, s: mq.s } : { t, k, s });
const seul = (n: Variante): Joker | null => {
  const s = n.opts.length === 1 && n.opts[0].s.length === 1 ? n.opts[0].s[0] : null;
  return s && s.t === 'wc' ? s : null;
};
const lits = (parts: (string | Noeud)[]): Noeud[] => parts.map((p) => (typeof p === 'string' ? { t: 'lit', v: p } : p));
function bornes(n: Variante, nb: number) { let lo = n.min, hi = n.maxOmis ? n.opts.length : n.max; if (lo > hi) [lo, hi] = [hi, lo]; return [lo, Math.min(hi, nb)]; }
function ast(t: string, cx: Cx) {
  let a = cx.asts.get(t);
  if (!a) { const r = analyser(t); if (r.erreur || !r.arbre) throw new FauteDp('Valeur de wildcard illisible : ' + r.erreur?.msg, -1); a = r.arbre; cx.asts.set(t, a); }
  return a;
}
function tirer(r: () => number, items: { w: number }[]) {
  let tot = 0;
  for (const x of items) tot += x.w;
  let v = r() * tot;
  for (let j = 0; j < items.length; j++) { v -= items[j].w; if (v < 0) return j; }
  return items.length - 1;
}
export const texteDe = (segs: { t: string }[]) => segs.map((s) => s.t).join('');

// Aléatoire : un tirage par prompt, graine + rang
function evalR(seq: Noeud[], cx: Cx) {
  for (const n of seq) {
    if (n.t === 'lit') cx.out.push(mk(n.v, 'texte', '', cx.marque));
    else if (n.t === 'var') rVariante(n, cx);
    else if (n.t === 'wc') rJoker(n, cx);
    else if (n.t === 'set') poser(n, cx, false);
    else lire(n, cx);
  }
}
function chemin(n: Joker, cx: Cx) {
  if (n.fixe != null) return n.fixe;
  const sous = { ...cx, out: [], marque: null };
  evalR(lits(n.parts), sous);
  return texteDe(sous.out);
}
function rVariante(n: Variante, cx: Cx) {
  let opts = n.opts;
  const w = seul(n);
  if (w) { const ch = chemin(w, cx), vals = resoudre(cx.lib, ch); if (vals.length) opts = vals.map((v) => ({ w: v.w, s: ast(v.v, cx), joker: ch })); }
  const [lo, hi] = bornes(n, opts.length);
  const k = Math.max(0, Math.min(lo + Math.floor(cx.rng() * (hi - lo + 1)), opts.length));
  const choisis: Option[] = [];
  if (n.ech === '@') { const c = cx.cycles.get(n) || 0; for (let j = 0; j < k; j++) choisis.push(opts[(c + j) % opts.length]); cx.cycles.set(n, c + k); }
  else { const pool = opts.slice(); for (let j = 0; j < k && pool.length; j++) choisis.push(pool.splice(tirer(cx.rng, pool), 1)[0]); }
  choisis.forEach((o, j) => {
    if (j) cx.out.push(mk(n.sep, 'choix', n.brut, cx.marque));
    const m = cx.marque;
    if (!m) cx.marque = o.joker ? { k: 'joker', s: '__' + o.joker + '__' } : { k: 'choix', s: n.brut };
    cx.prof++;
    evalR(o.s, cx);
    cx.prof--;
    cx.marque = m;
  });
}
function rJoker(n: Joker, cx: Cx) {
  const ch = chemin(n, cx), vals = resoudre(cx.lib, ch);
  if (!vals.length) { cx.manques.add(ch); cx.out.push({ t: '__' + ch + '__', k: 'manque', s: '__' + ch + '__' }); return; }
  if (cx.prof > 24) throw new FauteDp('Wildcard récursive : __' + ch + '__', -1);
  let v: Valeur;
  if (n.ech === '@') { const c = cx.cycles.get(n) || 0; v = vals[c % vals.length]; cx.cycles.set(n, c + 1); } else v = vals[tirer(cx.rng, vals)];
  const m = cx.marque, vars = cx.vars;
  if (!m) cx.marque = { k: 'joker', s: '__' + ch + '__' };
  if (n.params) { cx.vars = new Map(vars); for (const k in n.params) cx.vars.set(k, { segs: [{ t: n.params[k], k: 'texte', s: '' }] }); }
  cx.prof++;
  evalR(ast(v.v, cx), cx);
  cx.prof--;
  cx.marque = m;
  cx.vars = vars;
}
function poser(n: Poser, cx: Cx, combi: boolean) {
  if (n.si && cx.vars.has(n.nom)) return;
  if (!n.imm) { cx.vars.set(n.nom, { s: n.s }); return; }
  let segs = cx.imm.get(n);
  if (!segs) {
    if (combi) { const it = cSeq(n.s, 0, cx, null, 0).next(); segs = it.done ? [] : it.value; }
    else { const sous = { ...cx, out: [], marque: null }; evalR(n.s, sous); segs = sous.out; }
    cx.imm.set(n, segs);
  }
  cx.vars.set(n.nom, { segs });
}
function lire(n: Lire, cx: Cx) {
  const v = cx.vars.get(n.nom);
  if (!v) { if (n.def) { evalR(n.def, cx); return; } throw new FauteDp('Variable inconnue : ' + n.nom, -1); }
  if (v.segs) for (const s of v.segs) cx.out.push(cx.marque ? mk(s.t, '', '', cx.marque) : s);
  else evalR(v.s, cx);
}

// Combinatoire : produit cartésien, le premier élément en boucle externe
function* perms(nb: number, k: number, pris: number[]): Generator<number[]> {
  if (pris.length === k) { yield pris.slice(); return; }
  for (let j = 0; j < nb; j++) if (!pris.includes(j)) { pris.push(j); yield* perms(nb, k, pris); pris.pop(); }
}
function* cSeq(seq: Noeud[], j: number, cx: Cx, mq: Mq | null, prof: number): Generator<Seg[]> {
  if (j >= seq.length) { yield []; return; }
  for (const tete of cNoeud(seq[j], cx, mq, prof)) for (const queue of cSeq(seq, j + 1, cx, mq, prof)) yield tete.concat(queue);
}
function* cChemin(n: Joker, cx: Cx): Generator<string> {
  if (n.fixe != null) { yield n.fixe; return; }
  for (const segs of cSeq(lits(n.parts), 0, cx, null, 0)) yield texteDe(segs);
}
function* cNoeud(n: Noeud, cx: Cx, mq: Mq | null, prof: number): Generator<Seg[]> {
  if (n.t === 'lit') { yield [mk(n.v, 'texte', '', mq)]; return; }
  if (n.t === 'set') { poser(n, cx, true); yield []; return; }
  if (n.t === 'get') {
    const v = cx.vars.get(n.nom);
    if (!v) { if (n.def) { yield* cSeq(n.def, 0, cx, mq, prof); return; } throw new FauteDp('Variable inconnue : ' + n.nom, -1); }
    if (v.segs) { yield v.segs.map((s) => (mq ? mk(s.t, '', '', mq) : s)); return; }
    yield* cSeq(v.s, 0, cx, mq, prof);
    return;
  }
  if (n.ech === '~' || n.ech === '@') {
    const sous = { ...cx, out: [], marque: mq, prof };
    if (n.t === 'wc') rJoker(n, sous); else rVariante(n, sous);
    yield sous.out;
    return;
  }
  if (prof > 24) throw new FauteDp('Wildcard récursive', -1);
  if (n.t === 'wc') {
    for (const ch of cChemin(n, cx)) {
      const vals = resoudre(cx.lib, ch);
      if (!vals.length) { cx.manques.add(ch); yield [{ t: '__' + ch + '__', k: 'manque', s: '__' + ch + '__' }]; continue; }
      if (n.params) for (const k in n.params) cx.vars.set(k, { segs: [{ t: n.params[k], k: 'texte', s: '' }] });
      const m = mq || { k: 'joker', s: '__' + ch + '__' };
      for (const v of vals) yield* cSeq(ast(v.v, cx), 0, cx, m, prof + 1);
    }
    return;
  }
  const w = seul(n);
  const listes: Option[][] = [];
  if (w) for (const ch of cChemin(w, cx)) { const vals = resoudre(cx.lib, ch); listes.push(vals.length ? vals.map((v) => ({ w: v.w, s: ast(v.v, cx), joker: ch })) : n.opts); }
  else listes.push(n.opts);
  for (const opts of listes) {
    const [lo, hi] = bornes(n, opts.length);
    for (let k = Math.max(0, lo); k <= hi; k++) for (const perm of perms(opts.length, k, [])) yield* cListe(perm.map((x) => opts[x]), 0, n, cx, mq, prof);
  }
}
function* cListe(choisis: Option[], j: number, n: Variante, cx: Cx, mq: Mq | null, prof: number): Generator<Seg[]> {
  if (j >= choisis.length) { yield []; return; }
  const o = choisis[j];
  const m = mq || (o.joker ? { k: 'joker', s: '__' + o.joker + '__' } : { k: 'choix', s: n.brut });
  const sep = j ? [mk(n.sep, 'choix', n.brut, mq)] : [];
  for (const tete of cSeq(o.s, 0, cx, m, prof + 1)) for (const queue of cListe(choisis, j + 1, n, cx, mq, prof)) yield sep.concat(tete, queue);
}

function fusion(segs: Seg[]) {
  const out: Seg[] = [];
  for (const s of segs) {
    if (!s.t) continue;
    const d = out[out.length - 1];
    if (d && d.k === s.k && d.s === s.s) d.t += s.t; else out.push({ t: s.t, k: s.k, s: s.s });
  }
  return out;
}

// Nom court d'un élément : la wildcard sans son dossier, les options d'une variante
function etiquette(n: Noeud) {
  const nom = (w: Joker) => (w.fixe == null ? w.brut.replace(/^__[~@]?|__$/g, '') : w.fixe.includes('*') ? w.fixe : w.fixe.split('/').pop() || '');
  if (n.t === 'wc') return nom(n);
  if (n.t === 'get') return '${' + n.nom + '}';
  if (n.t !== 'var') return '';
  const w = seul(n), q = n.min === 1 && n.max === 1 && !n.maxOmis ? '' : (n.maxOmis ? n.min + '-' : n.min === n.max ? n.min : n.min + '-' + n.max) + ' × ';
  const opt = (o: Option) => (o.s.length === 1 && o.s[0].t === 'wc' ? nom(o.s[0]) : o.s.map((x) => (x.t === 'lit' ? x.v : '')).join('').trim().slice(0, 14) || '…');
  return q + (w ? nom(w) : n.opts.map(opt).join(' | '));
}
// Chaque élément du haut énuméré à part ; un élément à une seule valeur reste fixe
function preparer(arbre: Noeud[], cote: string, cx: Cx, borne: { v: boolean }, tolerant: boolean) {
  const vus: Record<string, number> = {}, pieces: Piece[] = [], els: El[] = [];
  for (const n of arbre) {
    if (n.t === 'lit') { pieces.push({ fixe: [mk(n.v, 'texte', '', null)] }); continue; }
    if ((n.t === 'var' || n.t === 'wc') && (n.ech === '~' || n.ech === '@')) { pieces.push({ vivant: n }); continue; }
    const k = n.t === 'set' ? 0 : (vus[n.brut] = (vus[n.brut] || 0) + 1);
    const alts: Seg[][] = [];
    try {
      for (const a of cNoeud(n, cx, null, 0)) { alts.push(a); if (alts.length >= LIM) { borne.v = true; break; } }
    } catch (e) {
      // En aléatoire, une branche que l'énumération ne peut finir ne bloque pas le tirage
      if (!tolerant || !(e instanceof FauteDp)) throw e;
      pieces.push({ fixe: [] });
      continue;
    }
    if (n.t === 'set' || alts.length < 2) { pieces.push({ fixe: alts[0] || [] }); continue; }
    const el = { cle: cote + ':' + n.brut + (k > 1 ? '#' + k : ''), cote, n, alts, lib: etiquette(n) };
    els.push(el);
    pieces.push({ el });
  }
  return { pieces, els };
}

// Lance un remplissage : A et N sont les arbres du prompt et du négatif, ordre les clés qui changent d'abord
export function lancer(o: Demande): Resultat {
  const partage = { cycles: new Map<Noeud, number>(), imm: new Map<Noeud, Seg[]>(), asts: new Map<string, Noeud[]>() };
  const manques = new Set<string>();
  const contexte = (g: number): Cx => ({ lib: o.lib, rng: rng(g), vars: new Map(), cycles: partage.cycles, imm: partage.imm, asts: partage.asts, marque: null, prof: 0, out: [], manques });
  try {
    const comb = o.mode === 'comb', cx = comb ? contexte(o.graine) : { ...contexte(o.graine), cycles: new Map(), imm: new Map() };
    const borne = { v: false }, P = preparer(o.A, 'p', cx, borne, !comb), Q = preparer(o.N, 'n', cx, borne, !comb);
    const C = (o.persos || []).map((c) => ({ c, P: preparer(c.A, 'c' + c.id, cx, borne, !comb), Q: preparer(c.N, 'c' + c.id + 'n', cx, borne, !comb) }));
    const inv = (x: { els: El[] }) => x.els.slice().reverse();
    // Par défaut : prompt, personnages, puis négatif ; le dernier change d'abord
    const defaut = inv(P).concat(...C.map((x) => inv(x.P)), inv(Q), ...C.map((x) => inv(x.Q))), choisi = o.ordre || [];
    const rang = (e: El) => { const i = choisi.indexOf(e.cle); return i >= 0 ? i : 1e6 + defaut.indexOf(e); };
    const els = defaut.slice().sort((x, y) => rang(x) - rang(y));
    const textes = els.map((e) => e.alts.map(texteDe));
    const elements = els.map((e, j) => ({ cle: e.cle, cote: e.cote, lib: e.lib, brut: e.n.t === 'lit' ? e.n.v : e.n.brut, n: e.alts.length, alts: textes[j] }));
    if (!comb) {
      const lignes: Ligne[] = [];
      const un = (arbre: Noeud[], pieces: Piece[], g: number, vals: Map<El, string>) => {
        const c = contexte(g), out: Seg[] = [];
        arbre.forEach((n, j) => { c.out = []; evalR([n], c); const p = pieces[j]; if ('el' in p) vals.set(p.el, texteDe(c.out)); out.push(...c.out); });
        return fusion(out);
      };
      for (let j = 0; j < o.nombre; j++) {
        const vals = new Map<El, string>(), pos = un(o.A, P.pieces, o.graine + j, vals), neg = o.N.length ? un(o.N, Q.pieces, o.graine + j, vals) : [];
        // Chaque personnage tire sur sa propre graine
        const persos = C.map((x, k) => {
          const g = o.graine + j + (k + 1) * 7919;
          return { pos: un(x.c.A, x.P.pieces, g, vals), neg: x.c.N.length ? un(x.c.N, x.Q.pieces, g, vals) : [] };
        });
        lignes.push({ pos, neg, persos, vals: els.map((e) => vals.get(e) || ''), idx: els.map((e, k) => textes[k].indexOf(vals.get(e) as string)) });
      }
      return { lignes, total: lignes.length, elements, manques: [...manques] };
    }
    // Combinatoire : compteur à bases mixtes, le premier élément de l'ordre tourne le plus vite
    const total = els.reduce((t, e) => t * e.alts.length, 1), plafond = o.nombre > 0 ? Math.min(o.nombre, 500) : 500;
    const faire = (pieces: Piece[], choix: Map<El, number>) => {
      const out: Seg[] = [];
      for (const p of pieces) {
        if ('fixe' in p) out.push(...p.fixe);
        else if ('vivant' in p) { const sous = { ...cx, out: [], marque: null, prof: 0 }; if (p.vivant.t === 'wc') rJoker(p.vivant, sous); else rVariante(p.vivant, sous); out.push(...sous.out); }
        else out.push(...p.el.alts[choix.get(p.el) as number]);
      }
      return fusion(out);
    };
    const lignes: Ligne[] = [];
    for (let r = 0; r < Math.min(plafond, total); r++) {
      const choix = new Map<El, number>();
      let q = r;
      for (const e of els) { choix.set(e, q % e.alts.length); q = Math.floor(q / e.alts.length); }
      lignes.push({ pos: faire(P.pieces, choix), neg: faire(Q.pieces, choix), persos: C.map((x) => ({ pos: faire(x.P.pieces, choix), neg: faire(x.Q.pieces, choix) })), vals: els.map((e, k) => textes[k][choix.get(e) as number]), idx: els.map((e) => choix.get(e) as number) });
    }
    return { lignes, total, borne: borne.v, elements, manques: [...manques] };
  } catch (e) {
    if (!(e instanceof FauteDp)) throw e;
    return { erreur: { msg: e.message, pos: -1 }, lignes: [], total: 0, elements: [], manques: [...manques] };
  }
}

// Couleurs de la saisie : les marques du parseur, la faute en rouge
export function surligner(src: string, an: Analyse, existe: (chemin: string) => boolean): Morceau[] {
  const fin = an.erreur ? Math.max(0, Math.min(an.erreur.pos, src.length)) : src.length;
  const ms = an.marques.filter((m) => m.b <= fin).sort((x, y) => x.a - y.a || y.b - x.b);
  const out: Morceau[] = [];
  let p = 0;
  for (const m of ms) {
    if (m.a < p) continue;
    if (m.a > p) out.push({ t: src.slice(p, m.a), c: 'h' });
    out.push({ t: src.slice(m.a, m.b), c: m.k + (m.k === 'h-joker' && m.chemin != null && !existe(m.chemin) ? ' h-manque' : '') });
    p = m.b;
  }
  if (fin > p) out.push({ t: src.slice(p, fin), c: 'h' });
  if (an.erreur) { out.push({ t: src.slice(fin, fin + 1) || ' ', c: 'h-err' }); if (fin + 1 < src.length) out.push({ t: src.slice(fin + 1), c: 'h' }); }
  out.push({ t: ' ', c: 'h' });
  return out;
}
