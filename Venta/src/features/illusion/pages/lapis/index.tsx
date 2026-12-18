'use client';

import './lapis.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';

import { Fenetre, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { Panneau, type Onglet } from '../../dock/Panneau';
import { ongletFicheOffre } from '../../partage/FicheOffre';
import { initialesDe, sansProtocole } from '../../partage/FicheEntreprise';
import { DUREES, ecrire, effacer, mouvementReduit, type Controle } from '../../partage/glyphes';
import { NOM_LAPIS, type ProprietesPage } from '../liste';
import { useEchap, useGeste, useLecture } from '../commun';
import { Action, Repli } from '../../elements/Action';
import { BarreOutils, BarreSelection } from '../../elements/BarreOutils';
import { ouvrable, useCoches } from '../../elements/Case';
import { Champ, ChampSaisie, ChampListe, Interrupteur, LibelleValeur, OptionsModele, SectionFiche, LIMITES } from '../../elements/Champ';
import { useOuvreur } from '../../elements/Groupes';
import { Menu, OptionMenu } from '../../elements/Menu';
import { ICONES } from '../../elements/icones';
import { useAvis, type Dire } from '../../elements/Avis';
import { jourMoisIso, lienSur, message, parVirgules } from '../../elements/format';
import { PageDock } from '../../activite/PageDock';

// Ce que /lapis rend : personnes, offres, événements et derniers posts lus.
type Degre = '1' | '2' | '3';
type Personne = {
  profil_url: string; nom: string; titre: string; photo: string; entreprise: string; poste: string; relation: Degre | ''; recherche: string;
  origine: { genre?: 'post' | 'offre'; url?: string; cle?: string; texte?: string };
};
type Post = {
  urn: string; url: string; auteur: string; auteur_titre: string; auteur_url?: string; photo: string; nature: string; entreprise: string; recherche: string; lu_le: string;
  resume: string; texte?: string; offre: { intitule?: string; entreprise?: string; lieu?: string; lien?: string }; evenement: { nom?: string; date?: string; lieu?: string; lien?: string };
};
type Lapis = { personnes: Personne[]; offres: Post[]; evenements: Post[]; posts: Post[]; recherches: string[] };
type Sorte = 'personnes' | 'offres' | 'evenements' | 'posts';
// Une recherche du compte : personnes d'une cible, ou offres lues en posts
type RechercheLapis = {
  type: 'personnes' | 'offres'; actif: boolean; entreprise: string; secteur: number; postes: string[]; profils_max: number;
  relations: Degre[]; mots_cles: string; posts_max: number;
};
type OptionsLapis = { secteurs: { id: number; nom: string; groupe: string }[]; postes_rh: string[] };
type Parametres = { lapis_recherches: RechercheLapis[]; lapis_garder: boolean; lapis_modele: string; modeles?: { nom: string }[] };

const SORTES: [Sorte, string][] = [['personnes', 'Personnes'], ['offres', 'Offres repérées'], ['evenements', 'Événements'], ['posts', 'Posts lus']];
const VIDES: Record<Sorte, string> = {
  personnes: 'Aucune personne trouvée : ajoutez une recherche Personnes par « Nouvelle recherche », ou « Chercher des contacts » sur une offre repérée.',
  offres: 'Aucune offre repérée dans les posts lus.',
  evenements: 'Aucun événement repéré dans les posts lus.',
  posts: 'Aucun post lu : lancez une recherche.',
};
const NATURES: Record<string, string> = { offre: 'Offre', evenement: 'Événement', autre: 'Autre' };
const DEGRES: Record<Degre, string> = { '1': '1er', '2': '2e', '3': '3e et +' };
const RELATIONS = Object.keys(DEGRES) as Degre[];
// Le rôle d'une personne, lu dans le poste cherché, sinon dans son titre
const ROLES = [
  { cle: 'rec', libelle: 'Recrutement', motif: /recrut|talent|sourc|acquisition/ },
  { cle: 'rh', libelle: 'RH', motif: /\brh\b|\bhr\b|\bdrh\b|ressources humaines|people/ },
  { cle: 'dir', libelle: 'Direction', motif: /direct|\bcto\b|\bceo\b|fondat|manager|\blead\b|\bhead\b|\bvp\b|equipe/ },
];
const AUTRE = { cle: 'autre', libelle: 'Autre', motif: /$^/ };
// Teinte d'un post selon sa nature : offre violette, événement cyan
const TEINTES: Record<string, string> = { offre: 'rd-offre', evenement: 'rd-ev' };
const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const MARGE = 8;
const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
const nombre = (n = 0) => n.toLocaleString('fr-FR');
// Sans accents ni casse : « energie » trouve « Énergie »
const plat = (texte: string) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const roleDe = (p: Personne) => ROLES.find((r) => r.motif.test(plat(p.poste || p.titre))) ?? AUTRE;
// Un profil LinkedIn se reconnaît à son adresse « /in/… », sinon à son nom
const profilDe = (url?: string) => /\/in\/([^/?#]+)/.exec(url ?? '')?.[1]?.toLowerCase() ?? '';
const deLui = (p: Personne, x: Post) => (profilDe(x.auteur_url) ? profilDe(x.auteur_url) === profilDe(p.profil_url) : !!x.auteur && plat(x.auteur) === plat(p.nom));

// Fiches et panneau partagent leur rangée ; au téléphone, la fiche prend tout
const ARBRE: ArbreDepart = (zone, style, { ecart, fixe }) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  if (fixe && window.matchMedia(TEL).matches) return { dir: 'row', enfants: [{ id: 'galerie' }, { id: 'panneau' }], parts: [0, zone.w] };
  return { dir: 'row', enfants: [{ id: 'galerie' }, { id: 'panneau' }], parts: [Math.max(zone.w - lp - ecart, 470), lp] };
};

// Le jour d'un événement, écrit par le modèle ; l'année manquante suit sa lecture
function jourDe(texte: string, lu: string) {
  const t = plat(texte), an = Number(lu.slice(0, 4)) || new Date().getFullYear();
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]);
  const chiffres = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(t);
  const lettres = new RegExp(`\\b(\\d{1,2})(?:er)?\\s+(${MOIS.join('|')})(?:\\s+(\\d{4}))?`).exec(t);
  const m = chiffres ? [chiffres[1], Number(chiffres[2]) - 1, chiffres[3]] as const : lettres ? [lettres[1], MOIS.indexOf(lettres[2]), lettres[3]] as const : null;
  if (!m || m[1] < 0 || m[1] > 11 || Number(m[0]) < 1 || Number(m[0]) > 31) return null;
  const annee = m[2] ? (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) : an + (m[1] < Number(lu.slice(5, 7)) - 1 ? 1 : 0);
  return new Date(annee, m[1], Number(m[0]));
}

// Un lien qui ouvre LinkedIn ou le site dans un nouvel onglet, sans fenêtre
function Sortie({ href, children, className = 'lien', fleche = true, titre }: { href?: string; children: React.ReactNode; className?: string; fleche?: boolean; titre?: string }) {
  const lien = lienSur(href);
  if (!lien) return null;
  return <a className={className} href={lien} target="_blank" rel="noopener noreferrer" title={titre} aria-label={titre} onClick={(e) => e.stopPropagation()}>{children}{fleche && ICONES.sortie}</a>;
}

// L'offre d'un post rejoint la file ; vrai si elle n'y était pas encore
const versLaFile = async (post: Post) => (await appeler<{ neuve: boolean }>('/offres', { methode: 'POST', corps: {
  url: post.offre.lien, entreprise: post.offre.entreprise || post.entreprise || '', titre: post.offre.intitule || '', lieu: post.offre.lieu || '' } })).neuve;

type Filtres = { rel: string; role: string; par: string | null };
const SANS_FILTRE: Filtres = { rel: '', role: '', par: null };

export default function PageLapis({ compte }: ProprietesPage) {
  // Ce que LAPIS a trouvé est gardé d'une visite à l'autre et relu derrière.
  const { lu: donnees, erreur, relire } = useLecture<Lapis>('lapis', 'donnees', '/lapis');
  const { dire, vue: avis } = useAvis('avis-l', true);
  // La section, la recherche et les filtres restent d'une visite à l'autre
  const [sorte, setSorte] = useState(() => repris<Sorte>('lapis:sorte', 'personnes'));
  const [saisie, setSaisie] = useState(() => repris('lapis:saisie', ''));
  const [filtres, setFiltres] = useState(() => repris<Filtres>('lapis:filtres', SANS_FILTRE));
  useGarder('lapis', { sorte, saisie, filtres });
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  useEffect(() => {
    void relire();
  }, [relire]);
  // Le serveur ne répond qu'à la fin de la passe : la galerie se relit à ce moment-là
  const suivre = useCallback(async () => {
    try {
      let fini = false;
      while (!fini) fini = (await appeler<{ fini: boolean }>('/lapis/attendre')).fini;
    } catch {
      // Serveur coupé : la galerie se relira à la prochaine visite
      return;
    }
    await relire();
  }, [relire]);

  // La section montrée, sous la recherche ; les filtres ne visent que les personnes
  const q = plat(saisie.trim());
  const dedans = (...textes: (string | undefined)[]) => !q || plat(textes.join(' ')).includes(q);
  const toutes = donnees?.[sorte] ?? [];
  const lignes = sorte === 'personnes'
    ? (toutes as Personne[]).filter((p) => (!filtres.rel || p.relation === filtres.rel) && (!filtres.role || roleDe(p).cle === filtres.role)
      && (filtres.par === null || p.recherche === filtres.par) && dedans(p.nom, p.titre, p.entreprise, p.poste))
    : (toutes as Post[]).filter((x) => dedans(x.offre.intitule, x.evenement.nom, x.resume, x.auteur, x.auteur_titre, x.entreprise, x.offre.lieu, x.evenement.lieu));

  // Filtres des personnes : un choix par groupe, chacun compté sur toutes
  const tous = donnees?.personnes ?? [];
  const roles = [...ROLES, AUTRE].filter((r) => r !== AUTRE || tous.some((p) => roleDe(p) === AUTRE));
  const pars = [...new Set(tous.map((p) => p.recherche))].sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b, 'fr'));
  const groupes: { cap: string; choix: { cle: string; libelle: string; n: number; actif: boolean; trait?: string; choisir: () => void }[] }[] = [
    { cap: 'Relation', choix: RELATIONS.map((d) => ({ cle: d, libelle: DEGRES[d], n: tous.filter((p) => p.relation === d).length, actif: filtres.rel === d,
      choisir: () => setFiltres({ ...filtres, rel: filtres.rel === d ? '' : d }) })) },
    { cap: 'Rôle', choix: roles.map((r) => ({ cle: r.cle, libelle: r.libelle, n: tous.filter((p) => roleDe(p) === r).length, actif: filtres.role === r.cle, trait: `rd-${r.cle}`,
      choisir: () => setFiltres({ ...filtres, role: filtres.role === r.cle ? '' : r.cle }) })) },
    { cap: 'Trouvée par', choix: pars.map((r) => ({ cle: r || '-', libelle: r || 'Posts et offres', n: tous.filter((p) => p.recherche === r).length, actif: filtres.par === r,
      choisir: () => setFiltres({ ...filtres, par: filtres.par === r ? null : r }) })) },
  ];
  const ongletFiltres: Onglet = {
    cle: 'filtres', titre: 'Filtres', label: 'Filtres des personnes', groupe: 'filtres',
    corps: (
      <div className="filtres-l">
        {groupes.map((g) => (
          <div key={g.cap} className="groupe-f">
            <span className="cap" aria-hidden="true">{g.cap}</span>
            <div className="rangee" role="group" aria-label={g.cap}>
              {g.choix.map((c) => (
                <button key={c.cle} type="button" className={`choix${c.actif ? ' actif' : ''}`}
                  aria-pressed={c.actif} onClick={c.choisir}>
                  {c.trait && <span className={`trait ${c.trait}`} aria-hidden="true" />}
                  {c.libelle}<b>{nombre(c.n)}</b>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    ),
  };
  return (
    <PageDock id="lapis" principal="galerie" arbre={ARBRE} fenetres={{ galerie: { mini: [tel ? 0 : 470, 220] } }} panneau={null}>
      <Galerie admin={compte.admin} donnees={donnees} erreur={erreur} avis={avis} dire={dire} sorte={sorte} setSorte={setSorte}
        saisie={saisie} setSaisie={setSaisie} filtres={filtres} lignes={lignes} />
      <PanneauLapis admin={compte.admin} donnees={donnees} dire={dire} relire={relire} suivre={suivre}
        filtres={ongletFiltres} />
    </PageDock>
  );
}

type ProprietesGalerie = {
  admin: boolean; donnees: Lapis | null; erreur: string; avis: React.ReactNode; dire: Dire; sorte: Sorte; setSorte: (s: Sorte) => void;
  saisie: string; setSaisie: (s: string) => void; filtres: Filtres; lignes: (Personne | Post)[];
};

// Fenêtre principale : la barre d'outils, les sections, puis leurs lignes
function Galerie({ admin, donnees, erreur, avis, dire, sorte, setSorte, saisie, setSaisie, filtres, lignes }: ProprietesGalerie) {
  const { onglet, objet, ouvrir, fermer, estOuvert } = usePanneau();
  const ouvreur = useOuvreur();
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const defile = useRef<HTMLDivElement>(null);

  // Échap ferme le panneau
  useEchap(fermer);

  // Tout est lu d'un coup ; seules les lignes proches de l'écran existent
  const [hauteur, setHauteur] = useState(60);
  const [ecran, setEcran] = useState({ haut: 0, rang: 0 });
  const mesurer = useCallback(() => {
    const el = defile.current;
    if (!el) return;
    // Un rendu par ligne franchie, pas un par pixel défilé
    const r = Math.floor(el.scrollTop / hauteur), haut = el.clientHeight;
    setEcran((v) => (v.rang === r && v.haut === haut ? v : { haut, rang: r }));
  }, [hauteur]);
  useLayoutEffect(() => {
    const el = defile.current;
    if (!el) return;
    mesurer();
    const obs = new ResizeObserver(mesurer);
    obs.observe(el);
    return () => obs.disconnect();
  }, [mesurer]);
  // Remesurée quand des lignes arrivent ou que la section change
  useLayoutEffect(() => {
    const h = defile.current?.querySelector('.rd-ligne')?.getBoundingClientRect().height;
    if (h && Math.abs(h - hauteur) > 0.5) setHauteur(h);
  }, [hauteur, lignes, sorte]);
  const total = sorte === 'evenements' ? 0 : lignes.length;
  // Liste raccourcie par une relecture sous le défilé : sa fin reste montrée
  const rang = Math.min(ecran.rang, total);
  const premiere = Math.max(0, rang - MARGE);
  const derniere = Math.min(total, rang + Math.ceil(ecran.haut / hauteur) + MARGE);

  // Autre section : celle montrée s'efface, puis la nouvelle s'écrit en glyphes
  const passage = useRef<{ efface: Controle | null; ecrit: Controle | null; minuteur: number; aEcrire: boolean }>({ efface: null, ecrit: null, minuteur: 0, aEcrire: false });
  const arreterPassage = useCallback(() => {
    const p = passage.current;
    clearTimeout(p.minuteur);
    p.efface?.annuler();
    p.ecrit?.annuler();
    Object.assign(p, { efface: null, ecrit: null, aEcrire: false });
  }, []);
  useLayoutEffect(() => arreterPassage, [arreterPassage]);
  const montrer = (s: Sorte) => {
    // Une autre liste se lit depuis son début, sans la sélection d'avant
    setSorte(s);
    setSelection(new Set());
    setEcran((v) => ({ ...v, rang: 0 }));
    defile.current?.scrollTo({ top: 0 });
  };
  const changerSorte = (s: Sorte) => {
    if (s === sorte) return;
    arreterPassage();
    const p = passage.current;
    if (!defile.current || mouvementReduit()) return montrer(s);
    p.efface = effacer(defile.current, { duree: DUREES.effacer });
    p.minuteur = window.setTimeout(() => {
      p.aEcrire = true;
      montrer(s);
    }, DUREES.effacer);
  };
  useLayoutEffect(() => {
    const p = passage.current;
    if (!p.aEcrire || !defile.current) return;
    p.aEcrire = false;
    // Les lignes effacées sont parties : la section suivante s'écrit à leur place
    p.efface?.annuler();
    p.efface = null;
    p.ecrit = ecrire(defile.current, { duree: DUREES.contenu - DUREES.effacer });
  }, [sorte]);

  // Une personne connue ouvre sa fiche depuis un post, sinon son nom reste nu
  const personnes = donnees?.personnes ?? [];
  const auteur = (x: Post) => {
    const p = personnes.find((y) => deLui(y, x)), qui = [x.auteur, x.auteur_titre].filter(Boolean).join(', ');
    const contenu = <><span className={`hexa ${p ? `rd-${roleDe(p).cle}` : 'rd-autre'}`} aria-hidden="true">{initialesDe(x.auteur || '?')}</span><span>{x.auteur || '—'}</span></>;
    return p ? (
      <button type="button" className="rd-par" title={qui} aria-haspopup="dialog" data-ouvre="personne" data-objet={p.profil_url}
        onClick={(e) => {
          e.stopPropagation();
          ouvrir('personne', p.profil_url);
        }}>{contenu}</button>
    ) : lienSur(x.auteur_url) ? (
      // Inconnue, la personne ou la page s'ouvre sur LinkedIn par son nom
      <Sortie href={x.auteur_url} className="rd-par" fleche={false} titre={qui}>{contenu}</Sortie>
    ) : <span className="rd-par" title={qui}>{contenu}</span>;
  };
  // Dernier post lu de chaque auteur, par son profil ou à défaut par son nom
  const derniers = useMemo(() => {
    const m = new Map<string, Post>();
    const tous = donnees ? [...donnees.posts, ...donnees.offres, ...donnees.evenements] : [];
    for (const x of tous.sort((a, b) => b.lu_le.localeCompare(a.lu_le))) {
      const cle = profilDe(x.auteur_url) || `nom:${plat(x.auteur)}`;
      if (!m.has(cle)) m.set(cle, x);
    }
    return m;
  }, [donnees]);
  const dernierDe = (p: Personne) => derniers.get(profilDe(p.profil_url)) ?? derniers.get(`nom:${plat(p.nom)}`);

  const cles = lignes.map((l) => ('profil_url' in l ? l.profil_url : l.urn));
  const { toutes, cocher } = useCoches(selection, setSelection, cles);
  const n = selection.size;
  // Les offres cochées à lien partent une à une ; les autres restent cochées
  const aFiler = sorte === 'personnes' ? [] : (lignes as Post[]).filter((x) => selection.has(x.urn) && x.nature === 'offre' && lienSur(x.offre.lien));
  const filer = () => {
    const reste = new Set(selection);
    let neuves = 0;
    return geste(async () => {
      for (const x of aFiler) {
        neuves += Number(await versLaFile(x));
        reste.delete(x.urn);
      }
      dire(`${neuves} offre${neuves > 1 ? 's' : ''} ajoutée${neuves > 1 ? 's' : ''} à la file${aFiler.length > neuves ? `, ${aFiler.length - neuves} déjà en base` : ''}.`);
    }, () => setSelection(reste));
  };
  const filerUne = (x: Post) => geste(async () => dire((await versLaFile(x)) ? 'Offre ajoutée à la file.' : 'Cette offre était déjà en base.'));

  const nFiltres = [filtres.rel, filtres.role, filtres.par !== null].filter(Boolean).length;

  // Événements par mois, du plus proche au plus lointain ; sans date à la fin
  const mois = sorte !== 'evenements' ? [] : Object.values((lignes as Post[]).reduce<Record<string, { cle: string; titre: string; evs: { x: Post; d: Date | null }[] }>>((acc, x) => {
    const d = jourDe(x.evenement.date ?? '', x.lu_le);
    const cle = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : '~';
    const titre = d ? d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase()) : 'Date à préciser';
    (acc[cle] ??= { cle, titre, evs: [] }).evs.push({ x, d });
    return acc;
  }, {})).sort((a, b) => (a.cle < b.cle ? -1 : 1)).map((m) => ({ ...m, evs: m.evs.sort((a, b) => (a.d?.getTime() ?? 0) - (b.d?.getTime() ?? 0)) }));

  const vide = erreur || (donnees && !lignes.length);
  const teteLignes = { personnes: ['Personne', 'Poste', 'Dernier post', 'Rôle'], offres: ['Offre', 'Publiée par', 'Lue', ''], posts: ['Post', 'Auteur', 'Lu', ''], evenements: [] }[sorte];
  return (
    <Fenetre id="galerie" as="main" className="tableau lapis" aria-label={NOM_LAPIS} titrePrise={`Glisser pour détacher la liste de ${NOM_LAPIS}`}>
      <BarreOutils recherche={{ section: 'lapis', suggestions: lignes.slice(0, 200).flatMap((l) => ('profil_url' in l ? [l.nom, l.entreprise] : [l.offre.intitule ?? l.evenement.nom ?? '', l.auteur, l.entreprise])),
        valeur: saisie, changer: setSaisie, placeholder: 'Nom, poste, entreprise…', 'aria-label': `Rechercher dans ${NOM_LAPIS}` }}
        filtre={sorte === 'personnes' ? (
          <Action icone={ICONES.filtres} allume={estOuvert('filtres') || nFiltres > 0}
            aria-haspopup="dialog" aria-expanded={estOuvert('filtres')} aria-label="Filtres"
            title={nFiltres ? `Filtres · ${nFiltres}` : 'Filtres'} {...ouvreur('filtres')} />
        ) : undefined}
        ajout={{ libelle: 'Nouvelle recherche', title: `Régler puis lancer les recherches de ${NOM_LAPIS} ; personne n'est contacté`, 'aria-haspopup': 'dialog', 'aria-expanded': estOuvert('reglages'), ...ouvreur('reglages') }}>
        {admin && (
          <Action icone={ICONES.reglages} allume={onglet === 'admin'} aria-pressed={onglet === 'admin'} title="Administration" aria-label="Administration"
            onClick={() => (onglet === 'admin' ? fermer() : ouvrir('admin'))} />
        )}
      </BarreOutils>
      <div className="onglets-fe rd-ong" role="tablist" aria-label={`Ce que ${NOM_LAPIS} a trouvé`}>
        {SORTES.map(([s, nom]) => (
          <button key={s} type="button" role="tab" aria-selected={s === sorte} className="onglet-fe" onClick={() => changerSorte(s)}>
            {nom}<b>{donnees ? nombre(donnees[s].length) : ''}</b>
          </button>
        ))}
      </div>
      <BarreSelection n={n} feminin toutes={toutes} toutSelectionner={() => cocher(cles, true)}
        vider={() => setSelection(new Set())}>
        {aFiler.length > 0 && (
          <Action icone={ICONES.plus_pages} disabled={occupe} onClick={() => void filer()}>
            <Repli libelle="Ajouter à la file" />
          </Action>
        )}
      </BarreSelection>
      <div className={`liste-l l-${sorte}`}>
        {teteLignes.length > 0 && total > 0 && (
          <div className="rd-tete">
            <button type="button" role="checkbox" aria-checked={toutes} className="hexa"
              title="Tout sélectionner" aria-label="Tout sélectionner"
              onClick={() => cocher(cles, !toutes)}>{ICONES.coche}</button>
            {teteLignes.map((t, i) => <span key={i} aria-hidden="true">{t}</span>)}
          </div>
        )}
        <div ref={defile} className="defile" role="tabpanel" aria-label={SORTES.find(([s]) => s === sorte)?.[1]} onScroll={mesurer}>
          {vide && (
            <p className={`vide-l${erreur ? ' erreur' : ''}`} role={erreur ? 'alert' : undefined}>
              {/* Des recherches actives qui n'ont rien ramené : aucun résultat */}
              {erreur ? `${NOM_LAPIS} illisible : ${erreur}` : saisie.trim() || (sorte === 'personnes' && nFiltres) || donnees?.recherches.length ? 'Aucun résultat.' : VIDES[sorte]}
            </p>
          )}
          {premiere > 0 && <div className="espaceur" aria-hidden="true" style={{ height: premiere * hauteur }} />}
          {sorte === 'personnes' && (lignes as Personne[]).slice(premiere, derniere).map((p) => {
            const r = roleDe(p), coche = selection.has(p.profil_url), dernier = dernierDe(p);
            return (
              <div key={p.profil_url} role="button" aria-label={p.nom} className={`rd-ligne rd-p${coche ? ' coche' : ''}${onglet === 'personne' && objet === p.profil_url ? ' ouverte' : ''}`}
                {...ouvrable('personne', p.profil_url, () => ouvrir('personne', p.profil_url))}>
                <button type="button" role="checkbox" aria-checked={coche} className={`hexa rd-${r.cle}`} title="Sélectionner" aria-label={`Sélectionner ${p.nom}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    cocher([p.profil_url], !coche);
                  }}>
                  <span className="h-ini">{initialesDe(p.nom || '?')}</span>{ICONES.coche}
                </button>
                <span className="rd-id"><span className="rd-nom" title={p.nom}>{p.nom || '—'}</span>
                  <span className={`rd-rel${p.relation ? '' : ' hors'}`} title={p.relation ? `Relation de ${DEGRES[p.relation]} niveau` : 'Hors réseau'}>{p.relation ? DEGRES[p.relation] : '—'}</span></span>
                <span className="rd-titre" title={p.titre}>{p.titre || p.entreprise || '—'}</span>
                <span className="rd-post" title={dernier?.resume}>{dernier ? <><time className="mono">{jourMoisIso(dernier.lu_le)}</time>{dernier.resume}</> : '—'}</span>
                <span className={`eo rd-${r.cle} col-etat`}>{r.libelle}</span>
              </div>
            );
          })}
          {sorte !== 'personnes' && sorte !== 'evenements' && (lignes as Post[]).slice(premiere, derniere).map((x) => {
            const coche = selection.has(x.urn), entreprise = x.offre.entreprise || x.entreprise, offre = sorte === 'offres', fiche = x.nature === 'offre';
            // Seul un post d'offre a sa fiche ; les autres se lisent sur LinkedIn
            return (
              <div key={x.urn} role={fiche ? 'button' : undefined} aria-label={offre ? x.offre.intitule || x.resume : x.resume}
                className={`rd-ligne rd-o${fiche ? '' : ' inerte'}${coche ? ' coche' : ''}${onglet === 'offre' && objet === x.urn ? ' ouverte' : ''}`}
                {...ouvrable('offre', fiche ? x.urn : null, () => ouvrir('offre', x.urn))}>
                <button type="button" role="checkbox" aria-checked={coche} className={`hexa ${TEINTES[x.nature] ?? 'rd-autre'}`} title="Sélectionner" aria-label={`Sélectionner ${x.offre.intitule || x.auteur}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    cocher([x.urn], !coche);
                  }}>
                  <span className="h-ini">{initialesDe((offre ? entreprise : x.auteur) || '?')}</span>{ICONES.coche}
                </button>
                <span className="rd-id rd-pile">
                  <span className="rd-nom" title={offre ? x.offre.intitule || x.resume : x.resume}>{offre ? x.offre.intitule || x.resume : x.resume}</span>
                  <span className="rd-sous">{offre ? [entreprise, x.offre.lieu].filter(Boolean).join(' · ') || '—' : <><span className={`eo ${TEINTES[x.nature] ?? 'rd-autre'}`}>{NATURES[x.nature] ?? x.nature}</span>« {x.recherche} »</>}</span>
                </span>
                {auteur(x)}
                <time className="rd-lu mono">{jourMoisIso(x.lu_le)}</time>
                <span className="rd-act">
                  <Sortie href={x.url} className="f-btn" fleche={false} titre="Voir le post">{ICONES.sortie}</Sortie>
                  {x.nature === 'offre' && lienSur(x.offre.lien) && (
                    <button type="button" className="f-btn" title="Ajouter à la file" aria-label="Ajouter à la file" disabled={occupe}
                      onClick={(e) => {
                        e.stopPropagation();
                        void filerUne(x);
                      }}>{ICONES.plus}</button>
                  )}
                </span>
              </div>
            );
          })}
          {derniere < total && <div className="espaceur" aria-hidden="true" style={{ height: (total - derniere) * hauteur }} />}
          {mois.map((m) => (
            <section key={m.cle} className="rd-mois" aria-label={m.titre}>
              <h3 className="cap">{m.titre}</h3>
              <div className="rd-evs">
                {m.evs.map(({ x, d }) => (
                  <article key={x.urn}
                    className={`rd-carte${selection.has(x.urn) ? ' coche' : ''}`}>
                    <button type="button" role="checkbox" aria-checked={selection.has(x.urn)}
                      className="hexa rd-ev" title="Sélectionner"
                      aria-label={`Sélectionner ${x.evenement.nom || x.auteur}`}
                      onClick={() => cocher([x.urn], !selection.has(x.urn))}>
                      <span className="h-ini">{initialesDe(x.auteur || '?')}</span>{ICONES.coche}
                    </button>
                    <span className="rd-jour" title={x.evenement.date || undefined}>
                      <b className="mono">{d ? String(d.getDate()).padStart(2, '0') : '—'}</b>
                      <span className="cap">{d ? d.toLocaleDateString('fr-FR', { weekday: 'short' }) : ''}</span>
                    </span>
                    <span className="rd-id rd-pile">
                      <span className="rd-nom" title={x.evenement.nom || x.resume}>{x.evenement.nom || x.resume}</span>
                      <span className="rd-sous">{[x.evenement.lieu || 'Lieu à préciser', x.entreprise].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="rd-act">
                      <Sortie href={x.url} className="f-btn" fleche={false} titre="Voir le post">{ICONES.sortie}</Sortie>
                      <Sortie href={x.evenement.lien} className="f-btn" fleche={false} titre="Page de l'événement">{ICONES.fleche}</Sortie>
                    </span>
                    {auteur(x)}
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
      {avis}
    </Fenetre>
  );
}

// Tête d'une fiche : nom, sous-titre, puis précédente, suivante, fermer
function TeteFiche({ cle, objet, classe, titre, meta }: { cle: string; objet: string; classe: string; titre: string; meta: React.ReactNode }) {
  const { ouvrir } = usePanneau();
  const tete = useRef<HTMLDivElement>(null);
  // La ligne voisine dans la liste montrée, dans le dock de cette fiche
  const voisine = (pas: number) => {
    const lignes = [...(tete.current?.closest('.dock')?.querySelectorAll<HTMLElement>(`.rd-ligne[data-ouvre="${cle}"][data-objet]`) ?? [])];
    const i = lignes.findIndex((l) => l.dataset.objet === objet);
    const l = i < 0 ? undefined : lignes[i + pas];
    if (!l?.dataset.objet) return;
    l.scrollIntoView({ block: 'nearest' });
    ouvrir(cle, l.dataset.objet);
  };
  return (
    <div ref={tete} className={`fe-tete ${classe}`}>
      <div className="fe-titre"><h3 title={titre}>{titre}</h3><div className="fe-meta">{meta}</div></div>
      <div className="fe-nav">
        <button type="button" className="f-btn fe-haut" title="Précédente" aria-label="Fiche précédente" onClick={() => voisine(-1)}>{ICONES.suite}</button>
        <button type="button" className="f-btn" title="Suivante" aria-label="Fiche suivante" onClick={() => voisine(1)}>{ICONES.suite}</button>
      </div>
    </div>
  );
}

// Une personne : comment la joindre, d'où elle vient, ce qu'elle a publié
function FichePersonne({ p, donnees }: { p: Personne; donnees: Lapis }) {
  const { ouvrir } = usePanneau();
  const r = roleDe(p);
  const vus = new Set<string>();
  const posts = [...donnees.posts, ...donnees.offres, ...donnees.evenements].filter((x) => deLui(p, x) && !vus.has(x.urn) && vus.add(x.urn))
    .sort((a, b) => b.lu_le.localeCompare(a.lu_le));
  const offres = donnees.offres.filter((x) => deLui(p, x));
  const trouvee = p.origine.genre === 'post'
    ? <>Un post{lienSur(p.origine.url) && (
      <> · <Sortie href={p.origine.url}>voir le post</Sortie></>
    )}</>
    : p.origine.genre === 'offre' && p.origine.cle ? (
      <button type="button" className="lien-d" aria-haspopup="dialog" title={p.origine.texte} data-ouvre="fiche-offre" data-objet={p.origine.cle} onClick={() => ouvrir('fiche-offre', p.origine.cle!)}>L&apos;offre « {p.origine.texte} »</button>
    ) : p.recherche ? `Recherche « ${p.recherche} »` : '—';
  return (
    <div className="fiche-ent rd-fiche">
      <TeteFiche cle="personne" objet={p.profil_url} classe={`rd-${r.cle}`} titre={p.nom || '—'}
        meta={<><span className={`rd-rel${p.relation ? '' : ' hors'}`}>{p.relation ? DEGRES[p.relation] : '—'}</span><span className={`eo rd-${r.cle}`}>{r.libelle}</span></>} />
      <div className="rd-actions">
        <Sortie href={p.profil_url} className="action" fleche={false}><span className="ico">{ICONES.sortie}</span>Ouvrir dans LinkedIn</Sortie>
      </div>
      <div className="vue-fe">
        <div className="rd-fg">
          <SectionFiche titre="Fiche" className="rd-s-fiche">
            <ul className="liste-f rangs-fe">
              <LibelleValeur as="li" libelle="Poste" d>{p.titre || '—'}</LibelleValeur>
              <LibelleValeur as="li" libelle="Entreprise" d>{p.entreprise || '—'}</LibelleValeur>
              <LibelleValeur as="li" libelle="Poste cherché" d>{p.poste || '—'}</LibelleValeur>
              <LibelleValeur as="li" libelle="Relation" d>{p.relation ? `${DEGRES[p.relation]} niveau` : 'Hors réseau'}</LibelleValeur>
              <LibelleValeur as="li" libelle="Trouvée par" d>{trouvee}</LibelleValeur>
              <LibelleValeur as="li" libelle="Profil"><Sortie href={p.profil_url} className="d lien" fleche={false}>{sansProtocole(p.profil_url)}</Sortie></LibelleValeur>
            </ul>
          </SectionFiche>
          <SectionFiche titre={<>Posts récents<b>{posts.length}</b></>} className="rd-s-posts">
            {posts.length ? (
              <ol className="rd-posts">
                {posts.map((x) => (
                  <li key={x.urn} className={TEINTES[x.nature] ?? 'rd-autre'}>
                    <span className="rd-post-tete"><span>{NATURES[x.nature] ?? 'Post'}</span><time className="mono">{jourMoisIso(x.lu_le)}</time><Sortie href={x.url} className="lien-post" fleche={false} titre="Voir le post">{ICONES.sortie}</Sortie></span>
                    <p>{x.resume}</p>
                  </li>
                ))}
              </ol>
            ) : <p className="texte-f">Aucun post lu.</p>}
          </SectionFiche>
          <SectionFiche titre={<>Offres publiées<b>{offres.length}</b></>} className="rd-s-offres">
            {offres.length ? (
              <ul className="rd-pub">
                {offres.map((x) => (
                  <li key={x.urn}>
                    <button type="button" aria-haspopup="dialog" data-ouvre="offre" data-objet={x.urn} onClick={() => ouvrir('offre', x.urn)}>
                      <span className="o-titre">{x.offre.intitule || x.resume}</span>
                      <span className="o-meta">{[x.offre.entreprise || x.entreprise, x.offre.lieu].filter(Boolean).join(' · ')}</span>
                      <time className="o-date mono">{jourMoisIso(x.lu_le)}</time>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="texte-f">Aucune offre.</p>}
          </SectionFiche>
        </div>
      </div>
    </div>
  );
}

// Panneau : personnes, offres repérées, fiches d'offres, puis Réglages.
function PanneauLapis({ admin, donnees, dire, relire, suivre, filtres }: { admin: boolean; donnees: Lapis | null; dire: Dire; relire: () => Promise<void>; suivre: () => Promise<void>;
  filtres: Onglet; }) {
  const { estOuvert, fermer } = usePanneau();
  const reglages = useOngletReglages({ actif: estOuvert('reglages') || estOuvert('admin'), fermer, dire, relire, suivre });
  const elements = {
    personne: (url: string) => ongletPersonne(url, donnees),
    offre: (urn: string) => ongletOffre(urn, donnees, dire, suivre),
    'fiche-offre': (cle: string) => ongletFicheOffre(cle),
  };
  return <Panneau elements={elements} onglets={[...(admin ? [reglages.admin] : []), reglages.onglet,
    ...(estOuvert('filtres') ? [filtres] : [])]} />;
}

// Une personne trouvée ; pas encore relue, la fenêtre attend
function ongletPersonne(url: string, donnees: Lapis | null): Onglet | null {
  if (!donnees) return { cle: 'personne', titre: 'Personne', label: 'Personne trouvée', corps: <p className="texte-f" aria-busy>Lecture de {NOM_LAPIS}…</p> };
  const p = donnees.personnes.find((x) => x.profil_url === url);
  if (!p) return null;
  return {
    cle: 'personne', titre: p.nom || 'Personne', label: `Personne · ${p.nom}${p.entreprise ? ` chez ${p.entreprise}` : ''}`,
    pastille: { initiales: initialesDe(p.nom || '?'), classe: `rd-${roleDe(p).cle}` },
    corps: <FichePersonne p={p} donnees={donnees} />,
  };
}

type Cible = 'tout' | 'entreprise' | 'secteur';
// Une recherche en saisie : sa cible, ses postes et ses nombres en texte
type Carte = Omit<RechercheLapis, 'postes' | 'profils_max' | 'posts_max'> & { cible: Cible; postes: string; profils_max: string; posts_max: string };
type Formulaire = { recherches: Carte[]; garder: boolean; modele: string };

type Secteur = OptionsLapis['secteurs'][number];

// Secteur choisi dans sa liste, filtrée à mesure qu'on tape
function ChoixSecteur({ id, secteurs, valeur, changer }: { id: string; secteurs: Secteur[]; valeur: number; changer: (secteur: number) => void }) {
  const [q, setQ] = useState('');
  const [ouvert, setOuvert] = useState(false);
  const choisi = secteurs.find((s) => s.id === valeur);
  const trouves = secteurs.filter((s) => plat(`${s.nom} ${s.groupe}`).includes(plat(q.trim())));
  const prendre = (s: Secteur) => {
    changer(s.id);
    setQ('');
    setOuvert(false);
  };
  return (
    <Champ pour={id} libelle="Secteur">
      <div className="menu-hote secteur-hote">
        <input
          id={id} className={`saisie${ouvert && trouves.length > 0 ? ' ouvert' : ''}`} type="search" role="combobox" autoComplete="off" maxLength={LIMITES.ligne} placeholder={choisi?.nom ?? 'Chercher un secteur…'}
          value={ouvert ? q : choisi?.nom ?? ''} aria-autocomplete="list" aria-expanded={ouvert && trouves.length > 0} aria-controls={`${id}-liste`}
          onFocus={() => setOuvert(true)}
          onBlur={() => { setOuvert(false); setQ(''); }}
          onChange={(e) => { setQ(e.target.value); setOuvert(true); }}
          onKeyDown={(e) => {
            // Entrée prend le premier secteur trouvé, sans remonter plus haut
            if (e.key === 'Enter' && ouvert && trouves[0]) {
              e.preventDefault();
              e.stopPropagation();
              prendre(trouves[0]);
            } else if (e.key === 'Escape' && ouvert) {
              e.preventDefault();
              e.stopPropagation();
              setOuvert(false);
              setQ('');
            }
          }}
        />
        {ouvert && trouves.length > 0 && (
          // Au-dessus de la page, comme les listes natives : son verre floute ce qu'il couvre
          <Menu id={`${id}-liste`} role="listbox" aria-label="Secteurs LinkedIn" className="menu-secteurs" popover="manual"
            ref={(menu) => { if (menu && !menu.matches(':popover-open')) menu.showPopover(); }}>
            <div className="menu-liste">
              {trouves.map((s) => (
                <OptionMenu key={s.id} actif={s.id === valeur} onMouseDown={(e) => e.preventDefault()} onClick={() => prendre(s)}>
                  <span className="nom">{s.nom}</span><span className="groupe">{s.groupe}</span>
                </OptionMenu>
              ))}
            </div>
          </Menu>
        )}
      </div>
    </Champ>
  );
}

// La passe : ses recherches, réglées puis lancées ; le modèle est à l'admin
export function useOngletReglages({ actif, fermer, dire, relire, suivre }: {
  actif: boolean; fermer: () => void; dire: Dire; relire: () => Promise<void>; suivre: () => Promise<void>;
}): { onglet: Onglet; admin: Onglet } {
  // Réglages gardés d'une visite à l'autre, relus à la première ouverture.
  const [lu, setLu] = useState(() => repris<Formulaire | null>('lapis:reglages2', null));
  const [f, setF] = useState<Formulaire | null>(lu);
  const [modeles, setModeles] = useState(() => repris<{ nom: string }[]>('lapis:modeles', []));
  const [options, setOptions] = useState(() => repris<OptionsLapis>('lapis:options', { secteurs: [], postes_rh: [] }));
  useGarder('lapis', { reglages2: lu, modeles, options });
  const [erreur, setErreur] = useState('');
  const { occupe, geste } = useGeste(setErreur);
  const relu = useRef(false);
  const finie = useRef(false);
  // Formulaire de départ ; un enregistrement rendu dépasse la lecture d'ouverture
  const depart = useRef(lu);
  const ecrit = useRef(false);
  const lire = useCallback(async (ouverture = false) => {
    try {
      // Secteurs et postes RH par défaut : lus à l'ouverture seulement
      const [p, o] = await Promise.all([appeler<Parametres>('/parametres'), ouverture ? appeler<OptionsLapis>('/lapis/options') : null]);
      const forme = {
        recherches: p.lapis_recherches.map((r): Carte => ({ ...r, cible: r.entreprise ? 'entreprise' : r.secteur ? 'secteur' : 'tout',
          postes: r.postes.join(', '), profils_max: String(r.profils_max), posts_max: String(r.posts_max) })),
        garder: !!p.lapis_garder,
        modele: p.lapis_modele ?? '',
      };
      if (!ecrit.current) {
        setLu(forme);
        // Une saisie pas encore enregistrée l'emporte sur la lecture
        setF((actuel) => (JSON.stringify(actuel) !== JSON.stringify(depart.current) ? actuel : forme));
      }
      setModeles(p.modeles ?? []);
      if (o) setOptions(o);
      setErreur('');
      finie.current = true;
    } catch (e) {
      // Une lecture ratée se retente à la prochaine ouverture
      relu.current = false;
      setErreur(message(e));
    }
  }, []);
  useEffect(() => {
    if (!actif || relu.current) return;
    relu.current = true;
    void lire(true);
    // Une lecture coupée avec la section ne finit jamais : elle se refait
    return () => {
      if (!finie.current) relu.current = false;
    };
  }, [actif, lire]);
  // Le modèle se règle dans l'onglet Admin ; chaque onglet envoie ses champs
  const sansModele = (x: Formulaire | null) => JSON.stringify(x && { ...x, modele: '' });
  const change = !!f && sansModele(f) !== sansModele(lu);
  // Envois en file : un enregistrement ancien ne passe jamais après un neuf
  const envoi = useRef<Promise<unknown>>(Promise.resolve());
  // Envoie recherches ou modèle ; le formulaire n'est pas relu, la frappe reste
  const sauver = useCallback((form: Formulaire, modele: boolean) => {
    const suite = envoi.current.catch(() => undefined).then(async () => {
      await appeler('/parametres', { methode: 'PUT', corps: modele ? { lapis_modele: form.modele } : {
        lapis_recherches: form.recherches.map((r): RechercheLapis => ({
          type: r.type, actif: r.actif, entreprise: r.entreprise.trim(), secteur: r.secteur, postes: parVirgules(r.postes),
          profils_max: parseInt(r.profils_max, 10) || 0, relations: r.relations, mots_cles: r.mots_cles.trim(), posts_max: parseInt(r.posts_max, 10) || 0,
        })),
        lapis_garder: !!form.garder,
      } });
      ecrit.current = true;
      setLu((v) => v && (modele ? { ...v, modele: form.modele } : { ...form, modele: v.modele }));
      setErreur('');
      await relire();
    });
    envoi.current = suite;
    return suite;
  }, [relire]);
  // Chaque changement s'enregistre seul, une fois la frappe posée
  const enAttente = useRef<{ form: Formulaire | null }>({ form: null });
  useEffect(() => {
    if (!f || !change) return;
    enAttente.current.form = f;
    const minuteur = window.setTimeout(() => {
      enAttente.current.form = null;
      sauver(f, false).catch((e) => setErreur(message(e)));
    }, 800);
    return () => window.clearTimeout(minuteur);
  }, [f, change, sauver]);
  // Page quittée avant l'envoi : le dernier changement part quand même
  useEffect(() => {
    const attente = enAttente.current;
    return () => {
      if (attente.form) sauver(attente.form, false).catch(() => undefined);
    };
  }, [sauver]);
  // Le modèle choisi s'enregistre aussitôt
  const changerModele = (modele: string) => {
    if (!f) return;
    setF({ ...f, modele });
    sauver({ ...f, modele }, true).catch((e) => setErreur(message(e)));
  };
  // La recherche part avec le formulaire affiché, enregistré juste avant
  const lancer = () => geste(async () => {
    enAttente.current.form = null;
    if (f && change) await sauver(f, false);
    const r = await appeler<{ lancee: boolean }>('/briques/lapis/lancer', { methode: 'POST' });
    dire(r.lancee ? `Recherche lancée : ${NOM_LAPIS} lit LinkedIn, sans contacter personne.` : `Une recherche de ${NOM_LAPIS} tourne déjà.`);
    fermer();
    void suivre();
  });
  const modifier = (i: number, champs: Partial<Carte>) => setF((v) => (v ? { ...v, recherches: v.recherches.map((r, j) => (j === i ? { ...r, ...champs } : r)) } : v));
  // Une recherche neuve : active, sur tout LinkedIn, aux volumes par défaut
  const ajouter = (type: RechercheLapis['type']) => setF((v) => (v ? { ...v, recherches: [...v.recherches, {
    type, actif: true, cible: 'tout', entreprise: '', secteur: 0, postes: type === 'personnes' ? options.postes_rh.join(', ') : '',
    profils_max: '25', relations: RELATIONS, mots_cles: '', posts_max: '10',
  }] } : v));
  const onglet: Onglet = {
    cle: 'reglages', titre: 'Nouvelle recherche', label: `Recherches de la passe · ${NOM_LAPIS}`, groupe: 'reglages',
    corps: (
      <div className="section-f lapis-reglages">
        <div className="cartes">
          {f?.recherches.map((r, i) => (
            <article key={i} className="carte-f">
              <div className="carte-tete">
                <h3>{r.type === 'personnes' ? 'Personnes' : 'Offres dans les posts'}</h3>
                <Interrupteur libelle="Active" title="Décochée, la recherche reste dans la liste sans être menée." checked={r.actif} onChange={(e) => modifier(i, { actif: e.target.checked })} />
                <button type="button" className="lien-d" aria-label={`Retirer la recherche ${i + 1}`} onClick={() => setF((v) => (v ? { ...v, recherches: v.recherches.filter((_, j) => j !== i) } : v))}>Retirer</button>
              </div>
              {r.type === 'personnes' ? (
                <>
                  {/* Le serveur refuse une entreprise et un secteur ensemble */}
                  <ChampListe id={`l${i}-cible`} libelle="Cible" value={r.cible} onChange={(e) => modifier(i, { cible: e.target.value as Cible, entreprise: '', secteur: 0 })}>
                    <option value="tout">Tout LinkedIn</option>
                    <option value="entreprise">Une entreprise</option>
                    <option value="secteur">Un secteur</option>
                  </ChampListe>
                  {r.cible === 'entreprise' && (
                    <ChampSaisie id={`l${i}-ent`} libelle="Entreprise" aide="Nom ou lien LinkedIn de l'entreprise." maxLength={200} value={r.entreprise} onChange={(e) => modifier(i, { entreprise: e.target.value })} />
                  )}
                  {r.cible === 'secteur' && (
                    <ChoixSecteur id={`l${i}-sect`} secteurs={options.secteurs} valeur={r.secteur} changer={(secteur) => modifier(i, { secteur })} />
                  )}
                  <ChampSaisie id={`l${i}-postes`} libelle="Postes recherchés" aide="Séparés par des virgules. Vide : les postes RH par défaut." maxLength={LIMITES.adresse} value={r.postes} onChange={(e) => modifier(i, { postes: e.target.value })} />
                  <label className="reglage">Profils maximum<input className="saisie" type="number" min={1} max={100} value={r.profils_max} onChange={(e) => modifier(i, { profils_max: e.target.value })} /></label>
                  <Champ groupe libelle="Relations" titre="Au moins un degré reste coché." role="group" aria-label="Relations">
                    <span className="puces">
                      {RELATIONS.map((d) => (
                        <label key={d} className="choix puce-p">
                          <input type="checkbox" className="cache" checked={r.relations.includes(d)} onChange={(e) => {
                            const relations = RELATIONS.filter((x) => (x === d ? e.target.checked : r.relations.includes(x)));
                            if (relations.length) modifier(i, { relations });
                          }} />
                          {DEGRES[d]}
                        </label>
                      ))}
                    </span>
                  </Champ>
                </>
              ) : (
                <>
                  <ChampSaisie id={`l${i}-mots`} libelle="Mots-clés" aide="Comme les recherches de la veille. Vide : les intitulés cherchés des profils de recherche menés." maxLength={200} value={r.mots_cles} onChange={(e) => modifier(i, { mots_cles: e.target.value })} />
                  <label className="reglage">Posts maximum<input className="saisie" type="number" min={1} max={50} value={r.posts_max} onChange={(e) => modifier(i, { posts_max: e.target.value })} /></label>
                </>
              )}
            </article>
          ))}
          {f && !f.recherches.length && <p className="texte-f">Aucune recherche : une passe ne lit rien.</p>}
        </div>
        <div className="actions ajouts-l" role="group" aria-label="Ajouter une recherche">
          <Action icone={ICONES.plus_pages} disabled={!f} title="Ajouter une recherche de personnes" onClick={() => ajouter('personnes')}>Personnes</Action>
          <Action icone={ICONES.plus_pages} disabled={!f} title="Ajouter une recherche d'offres dans les posts" onClick={() => ajouter('offres')}>Offres dans les posts</Action>
        </div>
        <Interrupteur libelle="Garder les résultats précédents" checked={!!f?.garder} disabled={!f} onChange={(e) => setF((v) => (v ? { ...v, garder: e.target.checked } : v))} />
        <p className="aide-champ">Désactivé, chaque passe remplace les personnes trouvées par les passes d&apos;avant ; activé, elle les ajoute.</p>
        {erreur && <p className="erreur-f" role="alert">{erreur}</p>}
      </div>
    ),
    pied: (
      <Action plein iconeApres={ICONES.jouer} disabled={!f?.recherches.some((r) => r.actif) || occupe}
        title={`Lance chaque recherche active de ${NOM_LAPIS} ; personne n'est contacté`} onClick={() => void lancer()}>Lancer la recherche</Action>
    ),
  };
  // L'admin a son onglet, comme dans Offres : le modèle qui lit les posts
  return {
    onglet,
    admin: {
      cle: 'admin', titre: 'Admin', label: `Administration de la page ${NOM_LAPIS}`, admin: true, groupe: 'reglages',
      corps: (
        <>
          <SectionFiche titre="Serveur">
            <ChampListe id="l-modele" libelle="Modèle" aide="Il lit les posts des recherches Offres ; vide : celui des mails." value={f?.modele ?? ''} disabled={!f} onChange={(e) => changerModele(e.target.value)}>
              <OptionsModele modeles={modeles} vide="Aucun" valeur={f?.modele ?? ''} detail={false} />
            </ChampListe>
          </SectionFiche>
          {erreur && <p className="erreur-f" role="alert">{erreur}</p>}
        </>
      ),
    },
  };
}

// Offre repérée : son post, contacts chez l'employeur ou file ; aucun contact.
function ongletOffre(urn: string, donnees: Lapis | null, dire: Dire, suivre: () => Promise<void>): Onglet | null {
  const post = donnees?.offres.find((o) => o.urn === urn);
  // Pas encore relu : la fenêtre attend ; relu sans ce post, elle est vide.
  if (!post) return donnees ? null : { cle: 'offre', titre: 'Offre', label: 'Offre repérée', corps: <p className="texte-f" aria-busy>Lecture de {NOM_LAPIS}…</p> };
  const o = post.offre;
  const entreprise = o.entreprise || post.entreprise;
  const auteur = donnees?.personnes.find((p) => deLui(p, post));
  return {
    cle: 'offre', titre: `Offre · ${entreprise || '—'}`, label: `Offre repérée · ${o.intitule || post.resume}${entreprise ? ` chez ${entreprise}` : ''}`,
    pastille: { initiales: initialesDe(entreprise || o.intitule || '?'), classe: 'rd-offre' },
    corps: <FicheOffreReperee key={urn} post={post} auteur={auteur} dire={dire} suivre={suivre} />,
  };
}

// Chaque geste d'une offre repérée occupe sa fiche le temps de son appel.
function FicheOffreReperee({ post, auteur, dire, suivre }: { post: Post; auteur?: Personne; dire: Dire; suivre: () => Promise<void> }) {
  const { ouvrir } = usePanneau();
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const o = post.offre;
  const entreprise = o.entreprise || post.entreprise;
  const contacts = () => geste(async () => {
    dire((await appeler<{ lancee: boolean }>('/lapis/contacts', { methode: 'POST', corps: { post_urn: post.urn } })).lancee
      ? `${NOM_LAPIS} cherche des contacts chez cet employeur ; personne n'est contacté.` : `Une recherche de ${NOM_LAPIS} tourne déjà.`);
    void suivre();
  });
  const ajouter = () => geste(async () => dire((await versLaFile(post)) ? 'Offre ajoutée à la file.' : 'Cette offre était déjà en base.'));
  return (
    <div className="fiche-ent rd-fiche lapis-offre">
      <TeteFiche cle="offre" objet={post.urn} classe="rd-offre"
        titre={o.intitule || post.resume} meta={<span>{[entreprise, o.lieu].filter(Boolean).join(' · ') || '—'}</span>} />
      <div className="rd-actions">
        {entreprise && <Action icone={ICONES.contacts} disabled={occupe} onClick={() => void contacts()}>Chercher des contacts</Action>}
        {o.lien && <Action plein iconeApres={ICONES.plus_pages} disabled={occupe} onClick={() => void ajouter()}>Ajouter à la file</Action>}
      </div>
      <div className="vue-fe">
        <p className="resume-offre">{post.resume}</p>
        <ul className="liste-f rangs-fe">
          <LibelleValeur as="li" libelle="Publiée par">
            {auteur ? (
              <button type="button" className="d lien-d" aria-haspopup="dialog" data-ouvre="personne" data-objet={auteur.profil_url} onClick={() => ouvrir('personne', auteur.profil_url)}>
                {[post.auteur, post.auteur_titre].filter(Boolean).join(', ')}
              </button>
            ) : <span className="d">{[post.auteur, post.auteur_titre].filter(Boolean).join(', ') || '—'}</span>}
          </LibelleValeur>
          <LibelleValeur as="li" libelle="Lue le" d>{jourMoisIso(post.lu_le)}, recherche « {post.recherche} »</LibelleValeur>
          {o.lien && <LibelleValeur as="li" libelle="Lien de l'offre"><Sortie href={o.lien} className="d lien">{o.lien.replace(/^https?:\/\//i, '')}</Sortie></LibelleValeur>}
          {lienSur(post.url) && (
            <LibelleValeur as="li" libelle="Post">
              <Sortie href={post.url} className="d lien">Voir le post</Sortie>
            </LibelleValeur>
          )}
        </ul>
        {post.texte && <p className="resume-offre texte-post">{post.texte}</p>}
      </div>
    </div>
  );
}
