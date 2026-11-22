'use client';

import './lapis.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';

import { Fenetre, usePanneau } from '../../dock/Dock';
import { Panneau, type Onglet } from '../../dock/Panneau';
import { ongletFicheOffre } from '../../partage/FicheOffre';
import { DUREES, ecrire, effacer, mouvementReduit, type Controle } from '../../partage/glyphes';
import { NOM_LAPIS, type ProprietesPage } from '../liste';
import { useEchap, useGeste, useLecture } from '../commun';
import { Action } from '../../elements/Action';
import { Champ, ChampSaisie, ChampListe, Interrupteur, OptionsModele, SectionFiche } from '../../elements/Champ';
import { ActionOnglet } from '../../elements/Groupes';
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
  urn: string; url: string; auteur: string; auteur_titre: string; photo: string; nature: string; entreprise: string; recherche: string; lu_le: string;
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
const initiales = (nom: string) => nom.split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join('').toUpperCase() || '?';


// Un lien qui ouvre LinkedIn ou le site dans un nouvel onglet, sans fenêtre
function Sortie({ href, children, className = 'lien', fleche = true }: { href?: string; children: React.ReactNode; className?: string; fleche?: boolean }) {
  const lien = lienSur(href);
  if (!lien) return null;
  return <a className={className} href={lien} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{children}{fleche && ICONES.sortie}</a>;
}

// La photo de LinkedIn, ses initiales derrière si le lien a expiré.
// La photo d'une carte et ce qui la décrit
function CartePhoto({ url, nom, children }: { url?: string; nom: string; children: React.ReactNode }) {
  return <div><Photo url={url} nom={nom} /><div className="qui">{children}</div></div>;
}

function Photo({ url, nom }: { url?: string; nom: string }) {
  const [vue, setVue] = useState(true);
  const lien = lienSur(url);
  return (
    <span className="initiales" aria-hidden="true">{initiales(nom)}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {vue && lien && <img src={lien} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setVue(false)} />}
    </span>
  );
}

export default function PageLapis({ compte }: ProprietesPage) {
  // Ce que LAPIS a trouvé est gardé d'une visite à l'autre et relu derrière.
  const { lu: donnees, erreur, relire } = useLecture<Lapis>('lapis', 'donnees', '/lapis');
  const { dire, vue: avis } = useAvis('avis-l', true);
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
  return (
    <PageDock id="lapis" principal="galerie" fenetres={{ galerie: { mini: [470, 260] } }} panneau={null}>
      <Galerie donnees={donnees} erreur={erreur} avis={avis} />
      <PanneauLapis admin={compte.admin} donnees={donnees} dire={dire} relire={relire} suivre={suivre} />
    </PageDock>
  );
}

type ProprietesGalerie = { donnees: Lapis | null; erreur: string; avis: React.ReactNode };

// Fenêtre principale : quatre onglets, ce que la passe cherche, la galerie.
function Galerie({ donnees, erreur, avis }: ProprietesGalerie) {
  const { onglet, objet, ouvrir, fermer } = usePanneau();
  const [sorte, setSorte] = useState(() => repris<Sorte>('lapis:sorte', 'personnes'));
  useGarder('lapis', { sorte });
  const galerie = useRef<HTMLDivElement>(null);
  const grille = useRef<HTMLDivElement>(null);

  // Échap ferme le panneau
  useEchap(fermer);

  const cartes = donnees?.[sorte] ?? [];
  // Tout est lu d'un coup ; seules les rangées proches de l'écran existent
  const forme = useRef({ cols: 1, pas: 144 });
  const [vue, setVue] = useState({ cols: 1, pas: 144, haut: 0, rangee: 0 });
  const mesurer = useCallback(() => {
    const el = galerie.current;
    if (!el) return;
    // Un rendu par rangée franchie, pas un par pixel défilé
    const { cols, pas } = forme.current;
    const rangee = Math.floor(el.scrollTop / pas), haut = el.clientHeight;
    setVue((v) => (v.cols === cols && v.pas === pas && v.rangee === rangee && v.haut === haut ? v : { cols, pas, haut, rangee }));
  }, []);
  useLayoutEffect(() => {
    const el = galerie.current, g = grille.current;
    if (!el || !g) return;
    // Colonnes et pas des rangées : le CSS de la grille les fixe, on les y lit
    const poser = () => {
      const s = getComputedStyle(g);
      const cols = s.gridTemplateColumns.split(' ').filter((p) => parseFloat(p) > 0).length;
      forme.current = { cols: Math.max(1, cols), pas: parseFloat(s.gridAutoRows) + parseFloat(s.rowGap) || 144 };
      mesurer();
    };
    poser();
    const obs = new ResizeObserver(poser);
    obs.observe(el);
    return () => obs.disconnect();
  }, [mesurer]);
  const { cols, pas } = vue;
  const rangees = Math.ceil(cartes.length / cols);
  // Liste raccourcie par une passe sous le défilé : sa fin reste montrée
  const rangee = Math.min(vue.rangee, rangees);
  const premiere = Math.max(0, rangee - 2);
  const derniere = Math.min(rangees, rangee + Math.ceil(vue.haut / pas) + 3);
  const visibles = cartes.slice(premiere * cols, derniere * cols);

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
    // Une autre liste se lit depuis son début
    setSorte(s);
    setVue((v) => ({ ...v, rangee: 0 }));
    galerie.current?.scrollTo({ top: 0 });
  };
  const changerSorte = (s: Sorte) => {
    if (s === sorte) return;
    arreterPassage();
    const p = passage.current;
    if (!galerie.current || mouvementReduit()) return montrer(s);
    p.efface = effacer(galerie.current, { duree: DUREES.effacer });
    p.minuteur = window.setTimeout(() => {
      p.aEcrire = true;
      montrer(s);
    }, DUREES.effacer);
  };
  useLayoutEffect(() => {
    const p = passage.current;
    if (!p.aEcrire || !galerie.current) return;
    p.aEcrire = false;
    // Les cartes effacées sont parties : la section suivante s'écrit à leur place
    p.efface?.annuler();
    p.efface = null;
    p.ecrit = ecrire(galerie.current, { duree: DUREES.contenu - DUREES.effacer });
  }, [sorte]);

  const ouvrirOffre = (u: string) => ouvrir('offre', u);

  const libelle = SORTES.find(([s]) => s === sorte)?.[1] ?? '';
  return (
    <Fenetre id="galerie" as="main" className="tableau lapis" aria-label={NOM_LAPIS} titrePrise={`Glisser pour détacher la galerie de ${NOM_LAPIS}`}>
      <div className="outils">
        <div className="onglets-l" role="tablist" aria-label={`Ce que ${NOM_LAPIS} a trouvé`}>
          {SORTES.map(([s, nom]) => (
            <button key={s} type="button" role="tab" aria-selected={s === sorte} className={`filtre${s === sorte ? ' actif' : ''}`} onClick={() => changerSorte(s)}>
              {nom}<span className="compteur">{donnees ? donnees[s].length : ''}</span>
            </button>
          ))}
        </div>
        {donnees && (
          <p className="resume">
            <span title={donnees.recherches.join(', ')}>Recherches : <b>{donnees.recherches.join(', ') || 'aucune'}</b></span>
          </p>
        )}
        <div className="actions" role="group" aria-label="Actions">
          {/* La passe s'ouvre sur ses recherches : on les règle, puis on la lance */}
          <ActionOnglet cle="reglages" plein iconeApres={ICONES.plus} title={`Régler puis lancer les recherches de ${NOM_LAPIS} ; personne n'est contacté`}>
            Nouvelle recherche
          </ActionOnglet>
        </div>
      </div>
      <div ref={galerie} className="galerie" role="tabpanel" aria-label={libelle} onScroll={mesurer}>
        {(erreur || (donnees && !cartes.length)) && (
          <p className={`vide-l${erreur ? ' erreur' : ''}`} role={erreur ? 'alert' : undefined}>
            {/* Des recherches actives qui n'ont rien ramené : aucun résultat */}
            {erreur ? `${NOM_LAPIS} illisible : ${erreur}` : donnees?.recherches.length ? 'Aucun résultat.' : VIDES[sorte]}
          </p>
        )}
        <div ref={grille} className="grille-l" style={{ paddingTop: premiere * pas, paddingBottom: (rangees - derniere) * pas }}>
          {sorte === 'personnes' && (visibles as Personne[]).map((p) => (
            <article key={p.profil_url} className="personne">
              <CartePhoto url={p.photo} nom={p.nom}>
                <b title={p.nom}>{p.relation && <span className="nature" title="Degré de relation LinkedIn">{DEGRES[p.relation]}</span>}{p.nom || '—'}</b>
                <span className="titre-p" title={p.titre}>{p.titre}</span>
                <span className="poste" title={`${p.entreprise} · poste cherché : ${p.poste}`}>{p.entreprise || '—'} · <i>poste cherché :</i> {p.poste || '—'}</span>
                <Sortie href={p.profil_url}>Profil LinkedIn</Sortie>
                {p.recherche && <span className="origine" title={p.recherche}>Recherche « {p.recherche} »</span>}
                {p.origine.genre === 'post' && <span className="origine" title={p.origine.texte}>Vue dans un post · <Sortie href={p.origine.url} className="" fleche={false}>voir le post</Sortie></span>}
                {p.origine.genre === 'offre' && p.origine.cle && (
                  <span className="origine">Cherchée pour l&apos;offre <button type="button" aria-haspopup="dialog" title={p.origine.texte} data-ouvre="fiche-offre" data-objet={p.origine.cle} onClick={() => ouvrir('fiche-offre', p.origine.cle!)}>{p.origine.texte}</button></span>
                )}
              </CartePhoto>
            </article>
          ))}
          {sorte === 'offres' && (visibles as Post[]).map((o) => {
            const entreprise = o.offre.entreprise || o.entreprise;
            return (
              <article key={o.urn} className={`personne cliquable${onglet === 'offre' && objet === o.urn ? ' ouverte' : ''}`} data-ouvre="offre" data-objet={o.urn} onClick={() => ouvrirOffre(o.urn)}>
                <CartePhoto url={o.photo} nom={o.auteur}>
                  <b><button type="button" className="titre-c" aria-haspopup="dialog" title={o.offre.intitule || o.resume} data-ouvre="offre" data-objet={o.urn} onClick={(e) => { e.stopPropagation(); ouvrirOffre(o.urn); }}>{o.offre.intitule || o.resume}</button></b>
                  <span className="titre-p">{[entreprise, o.offre.lieu].filter(Boolean).join(' · ') || '—'}</span>
                  <span className="poste" title={[o.auteur, o.auteur_titre].filter(Boolean).join(', ')}><i>Publiée par</i> {o.auteur || '—'}</span>
                  <Sortie href={o.url}>Voir le post</Sortie>
                  <span className="origine">Lue le {jourMoisIso(o.lu_le)} · « {o.recherche} »</span>
                </CartePhoto>
              </article>
            );
          })}
          {sorte === 'evenements' && (visibles as Post[]).map((e) => (
            <article key={e.urn} className="personne">
              <CartePhoto url={e.photo} nom={e.auteur}>
                <b title={e.evenement.nom || e.resume}>{e.evenement.nom || e.resume}</b>
                <span className="titre-p">{[e.evenement.date, e.evenement.lieu].filter(Boolean).join(' · ') || 'date et lieu non précisés'}</span>
                <span className="poste">{e.entreprise || e.auteur || '—'}</span>
                <span className="liens"><Sortie href={e.url}>Voir le post</Sortie><Sortie href={e.evenement.lien}>Page de l&apos;événement</Sortie></span>
                <span className="resume-c" title={e.resume}>{e.resume}</span>
              </CartePhoto>
            </article>
          ))}
          {sorte === 'posts' && (visibles as Post[]).map((p) => (
            <article key={p.urn} className="personne">
              <CartePhoto url={p.photo} nom={p.auteur}>
                <b title={p.auteur}>{p.auteur || '—'}</b>
                <span className="titre-p" title={p.auteur_titre}>{p.auteur_titre}</span>
                <span className="poste"><span className="nature">{NATURES[p.nature] ?? p.nature}</span>« {p.recherche} », lu le {jourMoisIso(p.lu_le)}</span>
                <Sortie href={p.url}>Voir le post</Sortie>
                <span className="resume-c" title={p.resume}>{p.resume}</span>
              </CartePhoto>
            </article>
          ))}
        </div>
      </div>
      {avis}
    </Fenetre>
  );
}

// Panneau : offres repérées, fiches des offres cherchées, puis Réglages.
function PanneauLapis({ admin, donnees, dire, relire, suivre }: { admin: boolean; donnees: Lapis | null; dire: Dire; relire: () => Promise<void>; suivre: () => Promise<void> }) {
  const { estOuvert, fermer } = usePanneau();
  const reglages = useOngletReglages({ actif: estOuvert('reglages') || estOuvert('admin'), fermer, dire, relire, suivre });
  const elements = {
    offre: (urn: string) => ongletOffre(urn, donnees, dire, suivre),
    'fiche-offre': (cle: string) => ongletFicheOffre(cle),
  };
  return <Panneau elements={elements} onglets={[...(admin ? [reglages.admin] : []), reglages.onglet]} />;
}

type Cible = 'tout' | 'entreprise' | 'secteur';
// Une recherche en saisie : sa cible, ses postes et ses nombres en texte
type Carte = Omit<RechercheLapis, 'postes' | 'profils_max' | 'posts_max'> & { cible: Cible; postes: string; profils_max: string; posts_max: string };
type Formulaire = { recherches: Carte[]; garder: boolean; modele: string };

type Secteur = OptionsLapis['secteurs'][number];
// Sans accents ni casse : « energie » trouve « Énergie »
const plat = (texte: string) => texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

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
          id={id} className={`saisie${ouvert && trouves.length > 0 ? ' ouvert' : ''}`} type="search" role="combobox" autoComplete="off" placeholder={choisi?.nom ?? 'Chercher un secteur…'}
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
      setLu(forme);
      setF(forme);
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
                    <ChampSaisie id={`l${i}-ent`} libelle="Entreprise" aide="Nom ou lien LinkedIn de l'entreprise." value={r.entreprise} onChange={(e) => modifier(i, { entreprise: e.target.value })} />
                  )}
                  {r.cible === 'secteur' && (
                    <ChoixSecteur id={`l${i}-sect`} secteurs={options.secteurs} valeur={r.secteur} changer={(secteur) => modifier(i, { secteur })} />
                  )}
                  <ChampSaisie id={`l${i}-postes`} libelle="Postes recherchés" aide="Séparés par des virgules. Vide : les postes RH par défaut." value={r.postes} onChange={(e) => modifier(i, { postes: e.target.value })} />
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
                  <ChampSaisie id={`l${i}-mots`} libelle="Mots-clés" aide="Comme les recherches de la veille. Vide : les intitulés cherchés des profils de recherche menés." value={r.mots_cles} onChange={(e) => modifier(i, { mots_cles: e.target.value })} />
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
  return {
    cle: 'offre', titre: `Offre · ${entreprise || '—'}`, label: `Offre repérée · ${o.intitule || post.resume}${entreprise ? ` chez ${entreprise}` : ''}`,
    corps: (
      <div className="lapis-offre">
        <div className="auteur"><Photo url={post.photo} nom={post.auteur} /><p><b>{o.intitule || '—'}</b>{[entreprise, o.lieu].filter(Boolean).join(' · ')}</p></div>
        <p className="resume-offre">{post.resume}</p>
        <ul className="liste-f">
          <li>Publiée par<span className="d">{[post.auteur, post.auteur_titre].filter(Boolean).join(', ') || '—'}</span></li>
          <li>Lue le<span className="d">{jourMoisIso(post.lu_le)}, recherche « {post.recherche} »</span></li>
          {o.lien && <li>Lien de l&apos;offre<Sortie href={o.lien} className="d">{o.lien.replace(/^https?:\/\//i, '')}</Sortie></li>}
          <li>Post<Sortie href={post.url} className="d">Voir le post</Sortie></li>
        </ul>
        {post.texte && <p className="resume-offre texte-post">{post.texte}</p>}
      </div>
    ),
    pied: <PiedOffre key={urn} post={post} dire={dire} suivre={suivre} />,
  };
}

// Chaque geste d'une offre repérée occupe sa fenêtre le temps de son appel.
function PiedOffre({ post, dire, suivre }: { post: Post; dire: Dire; suivre: () => Promise<void> }) {
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const o = post.offre;
  const entreprise = o.entreprise || post.entreprise;
  const contacts = () => geste(async () => {
    dire((await appeler<{ lancee: boolean }>('/lapis/contacts', { methode: 'POST', corps: { post_urn: post.urn } })).lancee
      ? `${NOM_LAPIS} cherche des contacts chez cet employeur ; personne n'est contacté.` : `Une recherche de ${NOM_LAPIS} tourne déjà.`);
    void suivre();
  });
  const ajouter = () => geste(async () => dire((await appeler<{ neuve: boolean }>('/offres', { methode: 'POST', corps: {
    url: o.lien, entreprise: entreprise || '', titre: o.intitule || '', lieu: o.lieu || '' } })).neuve ? 'Offre ajoutée à la file.' : 'Cette offre était déjà en base.'));
  return (
    <>
      {entreprise && <Action icone={ICONES.contacts} disabled={occupe} onClick={() => void contacts()}>Chercher des contacts</Action>}
      {o.lien && <Action plein iconeApres={ICONES.plus_pages} disabled={occupe} onClick={() => void ajouter()}>Ajouter à la file</Action>}
    </>
  );
}
