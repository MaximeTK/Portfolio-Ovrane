'use client';

import './prompt.css';
import { Fragment, memo, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { Verre } from '@/features/fenetres/Verre';
import { pont, type Pont, type RenduPrompt } from '@/features/logiciel/pont';
import { ecrireBrouillon, lireBrouillon, repris, useGarder } from '../../stockage';
import { Fenetre, type ArbreDepart } from '../../dock/Dock';
import type { ProprietesPage } from '../liste';
import { Action, Repli } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { BarreOutils } from '../../elements/BarreOutils';
import { ICONES, TRAIT } from '../../elements/icones';
import { message } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';
import { analyser, biblio, jokersDe, lancer, reecrire, resoudre, rng, surligner, texteDe, type Analyse, type Fichier, type Ligne, type Resultat, type Seg } from './moteur';
import { FLECHE_D, FLECHE_G, VERSIONS, nomVersion, useSection, voisine, type Acces, type Sorte, type Version } from './section';

// Le dossier local d'une version : n fichiers lus, d'autres écartés
type Lu = { acces: Acces; nom: string; n: number; jokers: Fichier[]; ecartes: number };
// Son dossier d'images : l'adresse de n images, trouvées par chemin ou par nom
type Imgs = { acces: Acces; nom: string; n: number; parChemin: Map<string, string>; parNom: Map<string, string> };
// Wildcards de même but d'une version à l'autre : une par version au plus
type Groupe = { id: string; membres: Partial<Record<Version, string>> };
type Ouverte = { v: Version; p: string };
type Perso = { id: number; plie: boolean; negVu: boolean };
// Brouillon du compte : les textes par champ (prompt, negatif, c1, c1n…)
type Brouillon = { textes: Record<string, string>; persos: Perso[]; version: Version; mode: 'alea' | 'comb'; nombre: string; graine: string };
type Carte = { p: string; f: string; nom: string; dossier: string; vals: { v: string; w: number }[]; cherche: string; fond: string };
type LigneVue = { j: number; l: Ligne; texte: string; cherche: string };
// Filtre des résultats sur « <lora: » : chaque clic passe à l'état suivant
type Lora = 'tous' | 'sans' | 'avec';
const LORA: Record<Lora, { nom: string; aide: string; suite: Lora }> = {
  tous: { nom: 'LoRA', aide: 'Exclure les prompts avec <lora:…>', suite: 'sans' },
  sans: { nom: 'Sans LoRA', aide: 'Ne garder que les prompts avec <lora:…>', suite: 'avec' },
  avec: { nom: 'Avec LoRA', aide: 'Montrer tous les prompts', suite: 'tous' },
};

const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
const fr = (n: number) => n.toLocaleString('fr-FR');
const dossierDe = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const CLS: Record<string, string> = { texte: 'h', choix: 'r-choix', joker: 'r-joker', manque: 'r-manque' };
const segments = (l: Seg[]) => l.map((x, i) => <span key={i} className={CLS[x.k] ?? 'h'} title={x.s || undefined}>{x.t}</span>);

// Image neutre tirée du nom : un ciel, un horizon et un disque
function vignette(cle: string) {
  let g = 2166136261;
  for (let i = 0; i < cle.length; i += 1) { g ^= cle.charCodeAt(i); g = Math.imul(g, 16777619); }
  const r = rng(g >>> 0);
  const h = Math.floor(r() * 360), h2 = (h + 20 + Math.floor(r() * 60)) % 360;
  const sx = 15 + Math.floor(r() * 70), sy = 12 + Math.floor(r() * 40), sr = 6 + Math.floor(r() * 10), hz = 45 + Math.floor(r() * 30);
  return `radial-gradient(circle at ${sx}% ${sy}%, hsl(${h} 30% 86% / .92) 0 ${sr}%, transparent ${sr + 0.6}%), linear-gradient(180deg, hsl(${h} 16% 64%) 0, hsl(${h} 14% 74%) ${hz}%, hsl(${h2} 12% 34%) ${hz}%, hsl(${h2} 10% 22%) 100%)`;
}

// PC : Wildcards | Prompt | Résultats ; tablette : Prompt sur les Wildcards
const ARBRE: ArbreDepart = (zone, _style, { fixe }) => {
  if (fixe && window.matchMedia(TEL).matches) return { dir: 'row', enfants: [{ id: 'wildcards' }, { id: 'prompt' }, { id: 'resultats' }], parts: [0, zone.w, 0] };
  if (zone.w < 1040) return { dir: 'row', enfants: [{ dir: 'col', enfants: [{ id: 'prompt' }, { id: 'wildcards' }], parts: [46, 54] }, { id: 'resultats' }], parts: [Math.max(zone.w - 280, 1), 280] };
  return { dir: 'row', enfants: [{ id: 'wildcards' }, { id: 'prompt' }, { id: 'resultats' }], parts: [530, 640, 495] };
};
// Une wildcard citée : « __chemin__ », « __~chemin__ » ou « __@chemin__ »
const CITEE = /__([~@]?)([^\n]+?)__/g;

// Les dossiers de ce PC, lus et servis par le logiciel à cette origine : rien ne part au serveur
const LOCAL = '/__ovrane/prompt/';
const VIEUX = 'Mets à jour le logiciel Ovrane pour ouvrir tes dossiers.';
// Un dossier lu : ses textes trop lourds ou illisibles sont écartés ; ses images, datées
type Liste = { ok: boolean; aucun?: boolean; erreur?: string; nom?: string; fichiers?: [string, string][]; ecartes?: number; images?: [string, number][] };
const parChemin = (x: Fichier, y: Fichier) => (x.p !== y.p ? (x.p < y.p ? -1 : 1) : x.f < y.f ? -1 : x.f > y.f ? 1 : 0);
const adresse = (chemin: string) => LOCAL + chemin.split('/').map(encodeURIComponent).join('/');
async function local<T>(chemin: string): Promise<T> {
  const r = await fetch(adresse(chemin), { cache: 'no-store' });
  // Un logiciel d'avant Prompt laisse passer la demande : le site répond en HTML
  if (!r.ok || !r.headers.get('content-type')?.startsWith('application/json')) throw new Error(VIEUX);
  return r.json() as Promise<T>;
}
// Un geste du logiciel ; un refus devient l'erreur à dire
async function geste(faire: (api: Pont) => Promise<RenduPrompt> | undefined) {
  const r = await faire(await pont());
  if (!r) throw new Error(VIEUX);
  if (!r.ok) throw new Error(r.erreur || 'Le logiciel Ovrane a refusé.');
  return r;
}
// Les images illisibles, retenues : une carte remontée n'y retourne pas
const ILLISIBLES = new Set<string>();

export default function PagePrompt(_: ProprietesPage) {
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  return (
    <PageDock id="prompt" principal="prompt" arbre={ARBRE} fenetres={{
      wildcards: { mini: [tel ? 0 : 260, 160], pref: [420, 520], flot: [460, 600] },
      prompt: { mini: [tel ? 0 : 400, 220], pref: [560, 520], flot: [640, 600] },
      resultats: { mini: [tel ? 0 : 280, 220], pref: [400, 520], flot: [460, 600] },
    }}>
      <Prompt />
    </PageDock>
  );
}

function Prompt() {
  const [b, setB] = useState<Brouillon>(() => {
    const l = lireBrouillon<Brouillon>('prompt');
    const textes: Record<string, string> = {};
    for (const [k, v] of Object.entries(l.textes && typeof l.textes === 'object' ? l.textes : {})) if (typeof v === 'string') textes[k] = v;
    return {
      textes,
      persos: Array.isArray(l.persos) ? l.persos.filter((c) => Number.isInteger(c?.id)).map((c) => ({ id: c.id, plie: !!c.plie, negVu: !!c.negVu })) : [],
      version: VERSIONS.find((v) => v.id === l.version)?.id ?? 'sdxl',
      mode: l.mode === 'alea' ? 'alea' : 'comb',
      nombre: typeof l.nombre === 'string' ? l.nombre : '12',
      graine: typeof l.graine === 'string' ? l.graine : '740219',
    };
  });
  useEffect(() => { ecrireBrouillon('prompt', b); }, [b]);
  const [lus, setLus] = useState(() => repris<Partial<Record<Version, Lu>>>('prompt:lus', {}));
  const [imgs, setImgs] = useState(() => repris<Partial<Record<Version, Imgs>>>('prompt:imgs', {}));
  const [rechWc, setRechWc] = useState(() => repris('prompt:rechWc', ''));
  const [rechRes, setRechRes] = useState(() => repris('prompt:rechRes', ''));
  const [tagsRes, setTagsRes] = useState(() => repris<string[]>('prompt:tagsRes', []));
  const [lora, setLora] = useState(() => repris<Lora>('prompt:lora', 'tous'));
  const [zoom, setZoom] = useState(() => repris('prompt:zoom', 1));
  const [negVu, setNegVu] = useState(() => repris('prompt:negVu', false));
  const [champ, setChamp] = useState(() => repris('prompt:champ', 'prompt'));
  const [liens, setLiens] = useState(() => repris<Groupe[] | null>('prompt:liens', null));
  useGarder('prompt', { lus, imgs, rechWc, rechRes, tagsRes, lora, zoom, negVu, champ, liens });
  const [ouverte, setOuverte] = useState<Ouverte | null>(null);
  const dossier = useSection((s) => s.dossier);
  const [copie, setCopie] = useState<{ id: string; n: number } | null>(null);
  const [occupe, setOccupe] = useState(false);
  const { dire, vue } = useAvis('avis-pr', true);
  const champs = useRef(new Map<string, HTMLTextAreaElement>());
  // Champs déjà visités : leur curseur dit où insérer une wildcard
  const vus = useRef(new Set<string>());
  const curseur = useRef<{ champ: string; pos: number } | null>(null);

  const maj = (m: Partial<Brouillon>) => setB((x) => ({ ...x, ...m }));
  const ecrire = (cle: string, v: string) => setB((x) => ({ ...x, textes: { ...x.textes, [cle]: v } }));
  const entrer = (cle: string) => { vus.current.add(cle); if (champ !== cle) setChamp(cle); };
  const poser = (cle: string, e: HTMLTextAreaElement | null) => { if (e) champs.current.set(cle, e); else champs.current.delete(cle); };

  const lu = lus[b.version], img = imgs[b.version];
  const vNom = nomVersion(b.version);
  // Tout le dossier, sous-dossiers compris ; un fichier illisible est écarté
  const charger = useCallback(async (v: Version) => {
    const r = await local<Liste>(`wildcards/${v}`), jokers: Fichier[] = [];
    let n = 0, ecartes = r.ecartes ?? 0;
    for (const [chemin, texte] of r.fichiers ?? []) {
      try { jokers.push(...jokersDe(chemin, texte)); n += 1; } catch { ecartes += 1; }
    }
    const l: Lu = { acces: r.ok ? 'ok' : 'aucun', nom: r.nom ?? '', n, jokers: jokers.sort(parChemin), ecartes };
    setLus((x) => ({ ...x, [v]: l }));
    if (r.erreur) throw new Error(r.erreur);
    return l;
  }, []);
  // Les images par chemin, puis par nom seul, sans extension ni casse ; le premier nom vu l'emporte
  const chargerImages = useCallback(async (v: Version) => {
    const r = await local<Liste>(`images/${v}`), parChemin = new Map<string, string>(), parNom = new Map<string, string>();
    for (const [chemin, date] of r.images ?? []) {
      const sans = chemin.slice(0, chemin.lastIndexOf('.')).toLowerCase(), nom = sans.slice(sans.lastIndexOf('/') + 1);
      // La date dans l'adresse : une image remplacée se recharge
      const url = `${adresse(`images/${v}/${chemin}`)}?v=${date}`;
      parChemin.set(sans, url);
      if (!parNom.has(nom)) parNom.set(nom, url);
    }
    const l: Imgs = { acces: r.ok ? 'ok' : 'aucun', nom: r.nom ?? '', n: parChemin.size, parChemin, parNom };
    setImgs((x) => ({ ...x, [v]: l }));
    if (r.erreur) throw new Error(r.erreur);
    return l;
  }, []);
  useEffect(() => { if (!lu) charger(b.version).catch((e) => dire(message(e), true)); }, [lu, b.version, charger, dire]);
  useEffect(() => { if (!img) chargerImages(b.version).catch((e) => dire(message(e), true)); }, [img, b.version, chargerImages, dire]);
  const pl = (n: number) => (n > 1 ? 's' : '');
  const bilan = (l: Lu) => `${fr(l.n)} fichier${pl(l.n)} lu${pl(l.n)} dans « ${l.nom} »${l.ecartes ? `, ${fr(l.ecartes)} écarté${pl(l.ecartes)}` : ''}.`;
  // La boîte de Windows, ouverte par le logiciel : le dossier choisi y reste retenu
  const choisir = async (s: Sorte, v: Version) => {
    setOccupe(true);
    try {
      if ((await geste((api) => api.prompt_choisir?.(s, v))).annule) return;
      if (s === 'images') {
        const l = await chargerImages(v);
        dire(`${fr(l.n)} image${pl(l.n)} dans « ${l.nom} ».`);
      } else dire(bilan(await charger(v)));
    } catch (e) {
      dire(message(e), true);
    } finally {
      setOccupe(false);
    }
  };
  // Relire reprend aussi les images, ajoutées depuis peut-être
  const relire = async () => {
    setOccupe(true);
    try {
      const [l] = await Promise.all([charger(b.version), img?.acces === 'ok' ? chargerImages(b.version) : null]);
      if (l.acces === 'ok') dire(bilan(l));
    } catch (e) {
      dire(message(e), true);
    } finally {
      setOccupe(false);
    }
  };
  // L'image d'une carte : même chemin, sinon même nom, sans extension ni casse
  const imageDe = useCallback((c: Carte) => (img?.acces === 'ok' ? img.parChemin.get(c.p.toLowerCase()) ?? img.parNom.get(c.nom.toLowerCase()) : undefined), [img]);
  // La wildcard réécrite dans son fichier relu à l'instant, dont les jokers sont relus seuls
  const ecrireJoker = async (v: Version, fichier: string, joker: string, valeurs: string[]) => {
    const lu = await local<{ ok: boolean; texte?: string; erreur?: string }>(`wildcards/${v}/${fichier}`);
    if (lu.texte === undefined) throw new Error(lu.erreur || `Aucun dossier choisi pour ${nomVersion(v)}.`);
    const texte = reecrire(fichier, joker, lu.texte, valeurs);
    await geste((api) => api.prompt_ecrire?.(v, fichier, texte));
    const neufs = jokersDe(fichier, texte);
    setLus((x) => {
      const l = x[v];
      return l ? { ...x, [v]: { ...l, jokers: [...l.jokers.filter((j) => j.f !== fichier), ...neufs].sort(parChemin) } } : x;
    });
  };
  useEffect(() => {
    if (!liens) geste((api) => api.prompt_liens?.()).then((r) => setLiens(r.groupes ?? []), (e) => dire(message(e), true));
  }, [liens, dire]);
  // Chaque wildcard liée, par « version + chemin », vers son groupe
  const parCle = useMemo(() => {
    const m = new Map<string, Groupe>();
    for (const g of liens ?? []) for (const [v, p] of Object.entries(g.membres)) if (p) m.set(`${v}\n${p}`, g);
    return m;
  }, [liens]);

  // Changer de version échange chaque wildcard citée contre sa liée de l'autre version
  const changerVersion = (v: Version) => setB((x) => {
    if (x.version === v) return x;
    const textes: Record<string, string> = {};
    for (const [k, t] of Object.entries(x.textes)) textes[k] = t.replace(CITEE, (tout, pre: string, p: string) => {
      const liee = parCle.get(`${x.version}\n${p}`)?.membres[v];
      return liee ? `__${pre}${liee}__` : tout;
    });
    return { ...x, version: v, textes };
  });
  // La barre de la section change la version et choisit son dossier par la page
  const refChanger = useRef(changerVersion);
  const refChoisir = useRef<(s: Sorte) => void>(() => {});
  useLayoutEffect(() => {
    refChanger.current = changerVersion;
    refChoisir.current = (s) => void choisir(s, b.version);
  });
  useEffect(() => {
    useSection.setState({ changer: (v) => refChanger.current(v), choisirSource: (s) => refChoisir.current(s) });
    return () => useSection.setState({ changer: null, choisirSource: null });
  }, []);
  useEffect(() => {
    useSection.setState({ version: b.version, source: lu?.nom ?? '', images: img?.nom ?? '', occupe });
  }, [b.version, lu, img, occupe]);

  const lib = useMemo(() => biblio(lu?.jokers ?? []), [lu]);
  const existe = useCallback((ch: string) => lu?.acces !== 'ok' || resoudre(lib, ch).length > 0, [lu, lib]);
  // Une carte par chemin : un même chemin peut venir de plusieurs fichiers
  const cartes = useMemo(() => {
    const vals = new Map<string, Map<string, { v: string; w: number }>>(), fichiers = new Map<string, string>();
    lib.jokers.forEach((j, i) => {
      let m = vals.get(j.p);
      if (!m) { vals.set(j.p, (m = new Map())); fichiers.set(j.p, lu?.jokers[i]?.f ?? ''); }
      for (const x of j.vals) if (!m.has(x.v)) m.set(x.v, x);
    });
    return [...vals].map(([p, m]): Carte => {
      const vs = [...m.values()];
      return { p, f: fichiers.get(p) ?? '', nom: p.slice(p.lastIndexOf('/') + 1), dossier: dossierDe(p), vals: vs, cherche: `${p}\n${vs.map((x) => x.v).join('\n')}`.toLowerCase(), fond: vignette(`${b.version}/${p}`) };
    }).sort((x, y) => x.p.localeCompare(y.p, 'fr'));
  }, [lib, lu, b.version]);
  const chemins = useMemo(() => new Set(cartes.map((c) => c.p)), [cartes]);
  // L'arbre de la barre : chaque dossier de la version, parents compris
  useEffect(() => {
    const tous = new Set<string>();
    for (const c of cartes) for (let x = c.dossier; x && !tous.has(x); x = dossierDe(x)) tous.add(x);
    useSection.setState((s) => ({ dossiers: [...tous].sort((x, y) => x.localeCompare(y, 'fr')), dossier: lu?.acces !== 'ok' || tous.has(s.dossier) ? s.dossier : '' }));
  }, [cartes, lu]);
  const qWc = useDeferredValue(rechWc.trim().toLowerCase());
  const groupes = useMemo(() => {
    const g = new Map<string, Carte[]>();
    for (const c of cartes) {
      if (dossier && c.dossier !== dossier && !c.dossier.startsWith(`${dossier}/`)) continue;
      if (!qWc || c.cherche.includes(qWc)) { const l = g.get(c.dossier); if (l) l.push(c); else g.set(c.dossier, [c]); }
    }
    return [...g].sort(([x], [y]) => x.localeCompare(y, 'fr'));
  }, [cartes, qWc, dossier]);
  const nbVisibles = groupes.reduce((t, [, l]) => t + l.length, 0);

  // Champs montrés ; une wildcard est cochée si un champ la cite, ~ et @ compris
  const actifs = ['prompt', 'negatif', ...b.persos.flatMap((c) => [`c${c.id}`, `c${c.id}n`])];
  const tout = actifs.map((k) => b.textes[k] ?? '').join('\n');
  const presCle = useMemo(() => {
    const trouves = new Set<string>();
    for (const t of tout.split('\n')) {
      const bords: number[] = [];
      for (let i = t.indexOf('__'); i >= 0; i = t.indexOf('__', i + 1)) bords.push(i);
      bords.forEach((a, k) => { for (const z of bords.slice(k + 1)) { const p = t.slice(a + 2, z).replace(/^[~@]/, ''); if (chemins.has(p)) trouves.add(p); } });
    }
    return [...trouves].sort().join('\n');
  }, [tout, chemins]);
  const presents = useMemo(() => new Set(presCle.split('\n')), [presCle]);
  const actif = actifs.includes(champ) ? champ : negVu ? 'negatif' : 'prompt';

  // La wildcard entre au curseur du champ actif, ou en sort avec sa virgule
  const basculer = (p: string) => {
    const txt = b.textes[actif] ?? '';
    const esc = p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    const m = new RegExp('__[~@]?' + esc + '__').exec(txt);
    let nv: string, pos: number;
    if (m) {
      let a = m.index, z = a + m[0].length;
      const g = /,?[^\S\n]*$/.exec(txt.slice(0, a))?.[0] ?? '';
      if (g.includes(',')) a -= g.length;
      else { const d = /^[^\S\n]*,?[^\S\n]*/.exec(txt.slice(z))?.[0] ?? ''; z += d.length; if (!d.includes(',')) a -= g.length; }
      nv = txt.slice(0, a) + txt.slice(z);
      pos = a;
    } else {
      const e = champs.current.get(actif), at = vus.current.has(actif) && e ? e.selectionEnd : txt.length;
      const gauche = txt.slice(0, at).replace(/[^\S\n]+$/, ''), droite = txt.slice(at).replace(/^[^\S\n]+/, '');
      const pre = gauche && !/[,{|(\n]$/.test(gauche) ? ', ' : gauche.endsWith(',') ? ' ' : '';
      const post = droite && !/^[,|})\n]/.test(droite) ? ', ' : '';
      nv = `${gauche}${pre}__${p}__${post}${droite}`;
      pos = `${gauche}${pre}__${p}__`.length;
    }
    curseur.current = { champ: actif, pos };
    vus.current.add(actif);
    ecrire(actif, nv);
  };
  // Les cartes gardent la même fonction : la galerie ne se redessine pas à chaque frappe
  const refBasculer = useRef(basculer);
  useLayoutEffect(() => { refBasculer.current = basculer; });
  const basculerStable = useCallback((p: string) => refBasculer.current(p), []);
  const version = b.version;
  const ouvrir = useCallback((p: string) => setOuverte({ v: version, p }), [version]);
  useLayoutEffect(() => {
    const c = curseur.current;
    if (!c) return;
    curseur.current = null;
    const e = champs.current.get(c.champ);
    if (e) { e.focus({ preventScroll: true }); e.setSelectionRange(c.pos, c.pos); }
  });

  const ajouterPerso = () => {
    const id = b.persos.reduce((m, c) => Math.max(m, c.id), 0) + 1, cle = `c${id}`;
    curseur.current = { champ: cle, pos: 0 };
    vus.current.add(cle);
    setB((x) => ({ ...x, persos: [...x.persos, { id, plie: false, negVu: false }], textes: { ...x.textes, [cle]: '', [`${cle}n`]: '' } }));
    setChamp(cle);
  };
  // Un onglet donne la main au champ montré ; plié, elle revient au Prompt
  const majPerso = (id: number, m: Partial<Perso>) => {
    const cle = `c${id}`;
    if (m.negVu !== undefined) setChamp(m.negVu ? `${cle}n` : cle);
    else if (m.plie && (champ === cle || champ === `${cle}n`)) setChamp(negVu ? 'negatif' : 'prompt');
    setB((x) => ({ ...x, persos: x.persos.map((c) => (c.id === id ? { ...c, ...m } : c)) }));
  };
  const retirerPerso = (id: number) => {
    const cle = `c${id}`;
    if (champ === cle || champ === `${cle}n`) setChamp(negVu ? 'negatif' : 'prompt');
    setB((x) => {
      const textes = { ...x.textes };
      delete textes[cle];
      delete textes[`${cle}n`];
      return { ...x, persos: x.persos.filter((c) => c.id !== id), textes };
    });
  };

  // Le remplissage suit la saisie sans la freiner : il part des valeurs différées
  const d = useDeferredValue(b);
  const calc = useMemo(() => {
    const an = (k: string) => analyser(d.textes[k] ?? '');
    const A = an('prompt'), N = an('negatif');
    const CP = d.persos.map((c, k) => ({ id: c.id, k, A: an(`c${c.id}`), N: an(`c${c.id}n`) }));
    const alea = d.mode === 'alea';
    const nombre = alea ? Math.max(1, Math.min(64, parseInt(d.nombre, 10) || 1)) : Math.max(0, Math.min(500, parseInt(d.nombre, 10) || 0));
    const graine = (parseInt(d.graine, 10) || 0) >>> 0;
    const dyn = (a: Analyse) => !!a.arbre?.some((n) => n.t !== 'lit');
    const vide = { lignes: [], total: 0, elements: [], manques: [] };
    const fauteC = CP.find((x) => x.A.erreur || x.N.erreur);
    let r: Resultat, ou = '';
    if (A.erreur || N.erreur) { r = { ...vide, erreur: A.erreur ?? N.erreur }; ou = A.erreur ? 'Prompt' : 'Négatif'; }
    else if (fauteC) { r = { ...vide, erreur: fauteC.A.erreur ?? fauteC.N.erreur }; ou = `Personnage ${fauteC.k + 1}${fauteC.A.erreur ? '' : ' · Négatif'}`; }
    else r = lancer({ lib, mode: d.mode, graine, nombre, A: A.arbre ?? [], N: N.arbre ?? [], persos: CP.map((x) => ({ id: x.id, A: x.A.arbre ?? [], N: x.N.arbre ?? [] })) });
    return { r, ou, alea, negDyn: dyn(N), negDynC: CP.map((x) => dyn(x.N)) };
  }, [d.textes, d.persos, d.mode, d.nombre, d.graine, lib]);
  const termes = useMemo(() => { const q = rechRes.trim(); return (q ? [...tagsRes, q] : tagsRes).map((t) => t.toLowerCase()); }, [rechRes, tagsRes]);
  const lignes = useMemo(() => calc.r.lignes.map((l, j): LigneVue => {
    const texte = [l.pos, ...l.persos.map((p) => p.pos)].map(texteDe).join('\n');
    return { j, l, texte, cherche: [texte, texteDe(l.neg), ...l.persos.map((p) => texteDe(p.neg))].join('\n').toLowerCase() };
  }).filter((x) => termes.every((q) => x.cherche.includes(q)) && (lora === 'tous' || x.cherche.includes('<lora:') === (lora === 'avec'))), [calc, termes, lora]);
  const { r, alea: aleaCalc } = calc, n = r.lignes.length, filtre = termes.length > 0 || lora !== 'tous';
  const compteRes = r.erreur ? '' : filtre ? `${fr(lignes.length)} sur ${fr(n)}` : aleaCalc ? fr(n)
    : n < r.total ? `${fr(n)} sur ${fr(r.total)}${r.borne ? ' et plus' : ''}` : fr(r.total);
  const erreurTexte = r.erreur ? `${r.erreur.msg}${calc.ou ? ` · ${calc.ou}` : ''}${r.erreur.pos >= 0 ? `, caractère ${r.erreur.pos + 1}` : ''}` : '';

  const copier = useCallback((texte: string, id: string) => {
    navigator.clipboard?.writeText(texte)?.then(() => setCopie((c) => ({ id, n: (c?.n ?? 0) + 1 })), () => {});
  }, []);
  useEffect(() => {
    if (!copie) return;
    const t = window.setTimeout(() => setCopie(null), 1400);
    return () => window.clearTimeout(t);
  }, [copie]);
  const poserTags = (texte: string) => {
    const neufs = texte.split(',').map((x) => x.trim()).filter(Boolean);
    if (neufs.length) setTagsRes((t) => neufs.reduce((l, x) => (l.some((v) => v.toLowerCase() === x.toLowerCase()) ? l : [...l, x]), t));
    setRechRes('');
  };

  const alea = b.mode === 'alea';
  const editeur = { existe, ecrire, entrer, poser };
  const imagesAide = `Choisir le dossier d'images de ${vNom}`;

  return (
    <>
      <Fenetre id="wildcards" className="pr pr-wc" aria-label={dossier ? dossier.slice(dossier.lastIndexOf('/') + 1) : 'Wildcards'} titrePrise="Glisser pour détacher les wildcards">
        <BarreOutils recherche={{ section: 'prompt-wildcards', suggestions: [...chemins], valeur: rechWc, changer: setRechWc, placeholder: 'Chemin, valeur…', 'aria-label': 'Rechercher dans les wildcards' }}>
          <span className="compteur">{fr(nbVisibles)}</span>
          <div className="zoom" role="group" aria-label="Taille des cartes">
            <button type="button" className="f-btn" title="Plus petites" aria-label="Cartes plus petites" disabled={zoom <= 0} onClick={() => setZoom((z) => Math.max(0, z - 1))}>
              <svg {...TRAIT}><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg>
            </button>
            <input type="range" min={0} max={4} step={1} value={zoom} onChange={(e) => setZoom(Math.max(0, Math.min(4, +e.target.value || 0)))} aria-label="Taille des cartes" />
            <button type="button" className="f-btn" title="Plus grandes" aria-label="Cartes plus grandes" disabled={zoom >= 4} onClick={() => setZoom((z) => Math.min(4, z + 1))}>
              <svg {...TRAIT}><path d="M4 4h16v16H4z" /></svg>
            </button>
          </div>
          <button type="button" className="f-btn" title={`Choisir le dossier de wildcards de ${vNom}`} aria-label={`Choisir le dossier de wildcards de ${vNom}`} disabled={occupe} onClick={() => void choisir('wildcards', b.version)}>{ICONES.dossier}</button>
          <button type="button" className="f-btn" title={imagesAide} aria-label={imagesAide} disabled={occupe} onClick={() => void choisir('images', b.version)}>{ICONES.image}</button>
          <button type="button" className="f-btn" title="Relire le dossier" aria-label="Relire le dossier" disabled={occupe || lu?.acces !== 'ok'} onClick={() => void relire()}>{ICONES.reprendre}</button>
        </BarreOutils>
        <div className="defile">
          <Galerie groupes={groupes} zoom={zoom} presents={presents} ouvrir={ouvrir} basculer={basculerStable} image={imageDe} />
          {lu && lu.acces !== 'ok' ? (
            <div className="vide-g">
              <Action plein icone={ICONES.dossier} disabled={occupe} onClick={() => void choisir('wildcards', b.version)}>{`Choisir le dossier de ${vNom}`}</Action>
            </div>
          ) : lu && !nbVisibles && <p className="vide-g">Aucune wildcard ici.</p>}
        </div>
        {vue}
      </Fenetre>

      <Fenetre id="prompt" className="pr pr-ecr" aria-label="Prompt">
        <div className="outils ruban" role="toolbar" aria-label="Paramètres">
          <div className="seg" role="group" aria-label="Version">
            {VERSIONS.map((v) => (
              <button key={v.id} type="button" className={`choix${b.version === v.id ? ' actif' : ''}`} aria-pressed={b.version === v.id} onClick={() => changerVersion(v.id)}>{v.nom}</button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Mode">
            <button type="button" className={`choix${alea ? ' actif' : ''}`} aria-pressed={alea} onClick={() => { if (!alea) maj({ mode: 'alea', nombre: '6' }); }}>Aléatoire</button>
            <button type="button" className={`choix${alea ? '' : ' actif'}`} aria-pressed={!alea} onClick={() => { if (alea) maj({ mode: 'comb', nombre: '12' }); }}>Combinatoire</button>
          </div>
          <label className="r-champ">
            <span className="r-lib">{alea ? 'Nombre' : 'Maximum'}</span>
            <input className="saisie" type="number" min={alea ? 1 : 0} max={alea ? 64 : 500} value={b.nombre} onChange={(e) => maj({ nombre: e.target.value })} />
          </label>
          <span className="r-graine">
            <label className="r-champ">
              <span className="r-lib">Graine</span>
              <input className="saisie graine" type="number" min={0} value={b.graine} onChange={(e) => maj({ graine: e.target.value })} />
            </label>
            <button type="button" className="f-btn" title="Nouvelle graine" aria-label="Nouvelle graine" onClick={() => maj({ graine: String(Math.floor(Math.random() * 4294967296)) })}>{ICONES.reprendre}</button>
          </span>
        </div>
        <div className="ecr-corps">
          <div className="ed-bloc ed-p">
            <div className="ed-tete">
              <div className="ed-cotes" role="tablist" aria-label="Prompt ou négatif">
                <button type="button" role="tab" className={`ed-cote${negVu ? '' : ' actif'}`} aria-selected={!negVu} onClick={() => { setNegVu(false); setChamp('prompt'); }}>Prompt</button>
                <button type="button" role="tab" className={`ed-cote${negVu ? ' actif' : ''}`} aria-selected={negVu} onClick={() => { setNegVu(true); setChamp('negatif'); }}>Négatif</button>
              </div>
              <Action className="ajout-perso" icone={ICONES.plus_pages}
                title="Ajouter un personnage" onClick={ajouterPerso}>
                <Repli libelle="Personnage" />
              </Action>
            </div>
            <Editeur {...editeur} cle="prompt" texte={b.textes.prompt ?? ''} cache={negVu} aria="Prompt" />
            <Editeur {...editeur} cle="negatif" texte={b.textes.negatif ?? ''} cache={!negVu} aria="Négatif" />
          </div>
          {b.persos.map((c, k) => {
            const cp = `c${c.id}`, cn = `${cp}n`, titre = `Personnage ${k + 1}`, plier = `${c.plie ? 'Déplier' : 'Replier'} le personnage ${k + 1}`;
            return (
              <div key={c.id} className={`ed-bloc ed-perso${c.plie ? ' plie' : ''}`} role="group" aria-label={titre}>
                <div className="ed-tete">
                  <div className="ed-cotes" role="tablist" aria-label="Prompt ou négatif">
                    <button type="button" role="tab" className={`ed-cote${c.negVu ? '' : ' actif'}`} aria-selected={!c.negVu} onClick={() => majPerso(c.id, { negVu: false, plie: false })}>{titre}</button>
                    <button type="button" role="tab" className={`ed-cote${c.negVu ? ' actif' : ''}`} aria-selected={c.negVu} onClick={() => majPerso(c.id, { negVu: true, plie: false })}>Négatif</button>
                  </div>
                  <span className="ed-apercu mono">{b.textes[c.negVu ? cn : cp]}</span>
                  <button type="button" className="f-btn ed-plier" title={plier} aria-label={plier} aria-expanded={!c.plie} onClick={() => majPerso(c.id, { plie: !c.plie })}>{ICONES.suite}</button>
                  <button type="button" className="f-btn" title="Retirer le personnage" aria-label={`Retirer le personnage ${k + 1}`} onClick={() => retirerPerso(c.id)}>{ICONES.croix_documents}</button>
                </div>
                <Editeur {...editeur} cle={cp} texte={b.textes[cp] ?? ''} cache={c.negVu} aria={titre} />
                <Editeur {...editeur} cle={cn} texte={b.textes[cn] ?? ''} cache={!c.negVu} aria={`${titre}, négatif`} />
              </div>
            );
          })}
        </div>
      </Fenetre>

      <Fenetre id="resultats" className="pr pr-res" aria-label="Résultats" titrePrise="Glisser pour détacher les résultats">
        <BarreOutils recherche={{
          section: 'prompt-resultats', suggestions: [], valeur: rechRes, changer: setRechRes, valider: poserTags, placeholder: 'Rechercher…', 'aria-label': 'Rechercher dans les résultats',
          onBlur: () => poserTags(rechRes),
          onKeyDown: (e) => {
            if (e.key === ',') { e.preventDefault(); poserTags(rechRes); } else if (e.key === 'Backspace' && !rechRes && tagsRes.length) setTagsRes((t) => t.slice(0, -1));
          },
        }}>
          {compteRes && <span className="compteur">{compteRes}</span>}
          <button type="button" className={`filtre lora-r${lora === 'tous' ? '' : ' actif'}`} title={LORA[lora].aide} aria-label={`${LORA[lora].nom} : ${LORA[lora].aide.toLowerCase()}`}
            onClick={() => setLora(LORA[lora].suite)}><span>{LORA[lora].nom}</span>{ICONES.filtres}</button>
          <button type="button" className="f-btn" title={copie?.id === 'tout' ? 'Copié' : 'Tout copier'} aria-label={copie?.id === 'tout' ? 'Copié' : 'Tout copier'} disabled={!lignes.length}
            onClick={() => copier(lignes.map((x) => x.texte).join(b.persos.length ? '\n\n' : '\n'), 'tout')}>{copie?.id === 'tout' ? ICONES.coche : ICONES.dupliquer}</button>
        </BarreOutils>
        {tagsRes.length > 0 && (
          <div className="puces puces-r" role="list" aria-label="Recherche">
            {tagsRes.map((t) => (
              <span key={t} className="puce" role="listitem"><span>{t}</span><button type="button" aria-label={`Retirer ${t}`} onClick={() => setTagsRes((l) => l.filter((x) => x !== t))}>×</button></span>
            ))}
          </div>
        )}
        <div className="defile">
          {r.erreur && <p className="alerte-e" role="alert">{ICONES.attention}{erreurTexte}</p>}
          {lu?.acces === 'ok' && r.manques.length > 0 && <p className="alerte-e">{ICONES.attention}{`Introuvable dans ${vNom} : ${r.manques.map((x) => `__${x}__`).join(', ')}`}</p>}
          <ListeResultats lignes={lignes} negDyn={calc.negDyn} negDynC={calc.negDynC} copie={copie?.id ?? null} copier={copier} />
          {filtre && !r.erreur && !lignes.length && <p className="vide-g">Aucun résultat.</p>}
        </div>
      </Fenetre>

      {ouverte && (
        <ModaleWildcard depart={ouverte} lus={lus} groupe={parCle.get(`${ouverte.v}\n${ouverte.p}`)} charger={charger} fermer={() => setOuverte(null)}
          choisir={choisir} ecrireJoker={ecrireJoker} majLiens={setLiens} />
      )}
    </>
  );
}

// Une wildcard et ses liées : < > passe d'une version à l'autre, sans toucher au prompt
function ModaleWildcard({ depart, lus, groupe, charger, choisir, ecrireJoker, majLiens, fermer }: {
  depart: Ouverte; lus: Partial<Record<Version, Lu>>; groupe: Groupe | undefined; charger: (v: Version) => Promise<Lu>;
  choisir: (s: Sorte, v: Version) => Promise<void>; ecrireJoker: (v: Version, fichier: string, joker: string, valeurs: string[]) => Promise<void>;
  majLiens: (g: Groupe[]) => void; fermer: () => void;
}) {
  const boite = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [vu, setVu] = useState(depart.v);
  const [brouillons, setBrouillons] = useState<Record<string, string>>({});
  const [choix, setChoix] = useState('');
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState('');
  useLayoutEffect(() => {
    const d = boite.current;
    if (!d) return;
    d.showModal();
    d.style.setProperty('--fw', `${d.offsetWidth}px`);
    d.style.setProperty('--fh', `${d.offsetHeight}px`);
    return () => d.close();
  }, []);
  const lu = lus[vu];
  useEffect(() => { if (!lu) charger(vu).catch((e) => setErreur(message(e))); }, [lu, vu, charger]);
  const membre = vu === depart.v ? depart.p : groupe?.membres[vu];
  const joker = membre ? lu?.jokers.find((j) => j.p === membre) : undefined;
  const cle = `${vu}\n${membre}`, origine = joker?.v.join('\n') ?? '';
  const texte = brouillons[cle] ?? origine;
  const nom = (membre ?? depart.p).slice((membre ?? depart.p).lastIndexOf('/') + 1);
  const offerts = useMemo(() => [...new Set(lu?.jokers.map((j) => j.p))], [lu]);
  const vNom = nomVersion(vu);

  const passer = (pas: number) => { setVu((v) => voisine(v, pas)); setChoix(''); setErreur(''); };
  const agir = async (f: () => Promise<void>) => {
    if (occupe) return;
    setOccupe(true);
    setErreur('');
    try { await f(); } catch (e) { setErreur(message(e)); } finally { setOccupe(false); }
  };
  const lier = () => agir(async () => {
    const r = await geste((api) => api.prompt_lier?.({ version: depart.v, chemin: depart.p }, { version: vu, chemin: choix.trim() }));
    majLiens(r.groupes ?? []);
    setChoix('');
  });
  const delier = () => agir(async () => {
    if (membre) majLiens((await geste((api) => api.prompt_delier?.(vu, membre))).groupes ?? []);
  });
  // Un .txt garde ses lignes vides et ses commentaires ; un .json ou un .yaml, ses valeurs
  const enregistrer = () => agir(async () => {
    if (!joker) return;
    const lignes = texte.split('\n');
    while (lignes.length && !lignes[lignes.length - 1].trim()) lignes.pop();
    const valeurs = /\.txt$/i.test(joker.f) ? lignes : lignes.filter((x) => x.trim());
    await ecrireJoker(vu, joker.f, joker.p, valeurs);
    setBrouillons((x) => { const n = { ...x }; delete n[cle]; return n; });
  });

  return (
    <Verre as="dialog" ref={boite} className="confirmer-f wc-f" aria-labelledby={`${id}t`}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        fermer();
      }}
      onCancel={(e: React.SyntheticEvent) => {
        e.preventDefault();
        fermer();
      }}>
      <span className="ouv-ligne" aria-hidden="true" />
      <span className="ouv-ligne" aria-hidden="true" />
      <div className="wc-tete">
        <h2 id={`${id}t`} className="confirmer-titre" title={membre ?? depart.p}>{nom}</h2>
        <div className="wc-versions" role="group" aria-label="Version">
          <button type="button" title="Version précédente" aria-label="Version précédente" onClick={() => passer(-1)}>{FLECHE_G}</button>
          <span aria-live="polite">{vNom}</span>
          <button type="button" title="Version suivante" aria-label="Version suivante" onClick={() => passer(1)}>{FLECHE_D}</button>
        </div>
      </div>
      <div className="wc-corps">
        {!lu ? null : lu.acces !== 'ok' ? (
          <div><Action plein icone={ICONES.dossier} onClick={() => void choisir('wildcards', vu)}>{`Choisir le dossier de ${vNom}`}</Action></div>
        ) : membre ? (
          <>
            <p className="wc-meta"><span>{`__${membre}__`}</span>{joker && <span>{joker.f}</span>}</p>
            {joker ? (
              <textarea className="saisie mono wc-saisie" spellCheck={false} autoComplete="off" aria-label={`Contenu de ${nom}, ${vNom}`} value={texte}
                onChange={(e) => { const v = e.target.value; setBrouillons((x) => ({ ...x, [cle]: v })); }} />
            ) : <p className="wc-vide">{`Introuvable dans ${vNom}.`}</p>}
          </>
        ) : offerts.length ? (
          <form className="wc-lier" onSubmit={(e) => { e.preventDefault(); if (offerts.includes(choix.trim())) void lier(); }}>
            <input className="saisie" list={`${id}l`} value={choix} onChange={(e) => setChoix(e.target.value)} placeholder={`Wildcard de ${vNom}`} aria-label={`Lier à une wildcard de ${vNom}`} />
            <datalist id={`${id}l`}>{offerts.map((p) => <option key={p} value={p} />)}</datalist>
            <Action plein type="submit" disabled={occupe || !offerts.includes(choix.trim())}>Lier</Action>
          </form>
        ) : <p className="wc-vide">{`Aucune wildcard dans ${vNom}.`}</p>}
        {erreur && <p role="alert" className="erreur-c">{erreur}</p>}
      </div>
      <div className="confirmer-gestes">
        {membre && vu !== depart.v && <Action className="wc-delier" disabled={occupe} onClick={() => void delier()}>Délier</Action>}
        <Action onClick={fermer}>Fermer</Action>
        {joker && <Action plein disabled={occupe || texte === origine} onClick={() => void enregistrer()}>Enregistrer</Action>}
      </div>
    </Verre>
  );
}

// Saisie colorée : le calque peint le texte, la saisie transparente le reçoit
function Editeur({ cle, texte, cache, aria, existe, ecrire, entrer, poser }: {
  cle: string; texte: string; cache: boolean; aria: string; existe: (chemin: string) => boolean;
  ecrire: (cle: string, v: string) => void; entrer: (cle: string) => void; poser: (cle: string, e: HTMLTextAreaElement | null) => void;
}) {
  return (
    <div className="ed saisie mono" hidden={cache}>
      <pre className="ed-calque" aria-hidden="true">{surligner(texte, analyser(texte), existe).map((m, i) => <span key={i} className={m.c}>{m.t}</span>)}</pre>
      <textarea className="ed-saisie" spellCheck={false} autoComplete="off" aria-label={aria} value={texte} onChange={(e) => ecrire(cle, e.target.value)} onFocus={() => entrer(cle)} ref={(e) => poser(cle, e)} />
    </div>
  );
}

// Largeur mini d'une colonne par zoom ; une carte = image 9:16, pied de 26 px et deux bords
const TZ = [0, 104, 136, 176, 236], ECART = 8, PIED = 28, TETE = 30, ENTRE = 14, HAUT_G = 10, BAS_G = 14, LIGNE = 32;

// Comme la galerie de Documents : seules les rangées à moins d'un écran de la vue existent
const Galerie = memo(function Galerie({ groupes, zoom, presents, ouvrir, basculer, image }: {
  groupes: [string, Carte[]][]; zoom: number; presents: Set<string>; ouvrir: (p: string) => void; basculer: (p: string) => void;
  image: (c: Carte) => string | undefined;
}) {
  const gal = useRef<HTMLDivElement>(null);
  const mesure = useRef(() => {});
  const [vue, setVue] = useState({ top: 0, haut: 0, large: 0 });
  useLayoutEffect(() => {
    const e = gal.current?.parentElement;
    if (!e) return;
    // La galerie défile dans son parent, mesuré par pas de 120 px et non à chaque pixel
    const mesurer = () => {
      const top = Math.floor(e.scrollTop / 120) * 120, haut = e.clientHeight, large = e.clientWidth - 24;
      setVue((v) => (v.top === top && v.haut === haut && v.large === large ? v : { top, haut, large }));
    };
    mesure.current = mesurer;
    mesurer();
    e.addEventListener('scroll', mesurer, { passive: true });
    const ro = new ResizeObserver(mesurer);
    ro.observe(e);
    return () => { e.removeEventListener('scroll', mesurer); ro.disconnect(); };
  }, []);
  // Une liste raccourcie ramène le défilement : la vue se remesure avant l'affichage
  useLayoutEffect(() => mesure.current(), [groupes, zoom]);
  const z0 = zoom === 0, ecart = z0 ? 0 : ECART;
  const cols = z0 ? 1 : Math.max(1, Math.floor((vue.large + ECART) / (TZ[zoom] + ECART)));
  const carte = z0 ? LIGNE : Math.round(((vue.large - (cols - 1) * ECART) / cols - 2) * 16 / 9) + PIED, pas = carte + ecart;
  const sansTete = groupes.length === 1 && !groupes[0][0];
  let y = 0;
  const places = groupes.map(([, l], i) => {
    const debut = y, tete = (i ? ENTRE : 0) + (sansTete ? 0 : TETE), rangees = Math.ceil(l.length / cols);
    y += tete + rangees * pas - ecart;
    return { debut, fin: y, tete, rangees };
  });
  const de = vue.top - HAUT_G - vue.haut, a = vue.top - HAUT_G + 2 * vue.haut;
  const vus = groupes.flatMap(([dossier, l], i) => (places[i].fin < de || places[i].debut > a ? [] : [{ dossier, l, i, ...places[i] }]));
  const avant = vus[0]?.debut ?? 0, apres = vus.length ? y - vus[vus.length - 1].fin : 0;
  return (
    <div ref={gal} className={`gal z${zoom} groupes bandes`} style={{ paddingTop: HAUT_G + avant, paddingBottom: BAS_G + apres, '--cols': cols, '--carte': `${carte}px` } as CSSProperties}>
      {vus.map(({ dossier, l, i, debut, tete, rangees }) => {
        const r0 = Math.max(0, Math.floor((de - debut - tete) / pas)), r1 = Math.min(rangees, Math.max(r0 + 1, Math.ceil((a - debut - tete) / pas)));
        return (
          <section key={dossier} className="gal-groupe" aria-label={dossier || 'Wildcards'} style={i ? { paddingTop: ENTRE } : undefined}>
            {!sansTete && <div className="bande-tete"><h4 className="gal-titre">{dossier || 'Wildcards'}</h4><span className="compteur">{fr(l.length)}</span></div>}
            <div className="gal-grille" style={{ paddingTop: r0 * pas, paddingBottom: (rangees - r1) * pas }}>
              {l.slice(r0 * cols, r1 * cols).map((c) => (
                <Tuile key={c.p} c={c} coche={presents.has(c.p)} src={image(c)} ouvrir={ouvrir} basculer={basculer} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
});

// Une carte ne se redessine que si sa coche ou son image change
const Tuile = memo(function Tuile({ c, coche, src, ouvrir, basculer }: {
  c: Carte; coche: boolean; src: string | undefined; ouvrir: (p: string) => void; basculer: (p: string) => void;
}) {
  const jeton = `__${c.p}__`, aide = coche ? 'Retirer du prompt' : 'Insérer dans le prompt';
  return (
    <article className={`tuile${coche ? ' coche' : ''}`} aria-label={jeton}>
      <button type="button" className="tu-ouvrir" title={jeton} aria-pressed={coche} aria-label={`${aide} ${jeton}`} onClick={() => basculer(c.p)}>
        <Apercu src={src} fond={c.fond} />
        <span className="tu-pied"><span className="tu-nom">{c.nom}</span><span className="tu-rel">{c.dossier}</span><span className="tu-n">{fr(c.vals.length)}</span></span>
      </button>
      <button type="button" className="tu-case" title="Éditer" aria-label={`Éditer ${jeton}`} onClick={() => ouvrir(c.p)}>{ICONES.crayon}</button>
    </article>
  );
});

// Son image, l'attente jusqu'à son décodage, ou le fond neutre sans image
function Apercu({ src, fond }: { src: string | undefined; fond: string }) {
  const [, rafraichir] = useState(0);
  const [chargee, setChargee] = useState('');
  if (!src || ILLISIBLES.has(src)) return <span className="vignette" style={{ background: fond }} />;
  return (
    <span className="vignette attente">
      {chargee !== src && <span className="barres vivant charge-apercu" role="status" aria-label="Aperçu en chargement"><i /><i /><i /><i /></span>}
      {/* eslint-disable-next-line @next/next/no-img-element -- image de ce PC, servie par le logiciel */}
      <img src={src} alt="" decoding="async" draggable={false} onLoad={() => setChargee(src)} onError={() => { ILLISIBLES.add(src); rafraichir((n) => n + 1); }} />
    </span>
  );
}

const ListeResultats = memo(function ListeResultats({ lignes, negDyn, negDynC, copie, copier }: {
  lignes: LigneVue[]; negDyn: boolean; negDynC: boolean[]; copie: string | null; copier: (texte: string, id: string) => void;
}) {
  return (
    <ol className="res-liste">
      {lignes.map(({ j, l, texte }) => {
        const copiee = copie === `r${j}`, aide = copiee ? 'Copié' : 'Copier le prompt';
        return (
          <li key={j}>
            <span className="res-n">{j + 1}</span>
            <div className="res-txt mono">
              <p className="res-pos">{segments(l.pos)}</p>
              {l.persos.map((p, k) => (
                <Fragment key={k}>
                  <p className="res-perso"><span className="res-qui">{`Personnage ${k + 1}`}</span>{segments(p.pos)}</p>
                  {negDynC[k] && p.neg.length > 0 && <p className="res-neg">{segments(p.neg)}</p>}
                </Fragment>
              ))}
              {negDyn && l.neg.length > 0 && <p className="res-neg">{segments(l.neg)}</p>}
            </div>
            <button type="button" className="f-btn" title={aide} aria-label={`${aide} ${j + 1}`} onClick={() => copier(texte, `r${j}`)}>{copiee ? ICONES.coche : ICONES.dupliquer}</button>
          </li>
        );
      })}
    </ol>
  );
});
