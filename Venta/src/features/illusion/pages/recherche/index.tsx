'use client';

import '../offres/offres.css';
import './recherche.css';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { appeler } from '../../api';
import { repris, useGarder } from '../../stockage';
import { Fenetre, usePanneau, type ArbreDepart } from '../../dock/Dock';
import { AuPied, BoutonFermer, Confirmer, Panneau, type Elements, type Onglet } from '../../dock/Panneau';
import { PageDock } from '../../activite/PageDock';
import { LienIllusion } from '../../partage/LienIllusion';
import { initialesDe } from '../../partage/FicheEntreprise';
import { Action, ActionSupprimer } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { BarreOutils } from '../../elements/BarreOutils';
import { ouvrable, useCoches } from '../../elements/Case';
import { Champ, ChampSaisie, Puces, LIMITES } from '../../elements/Champ';
import { ChoixCherche, Menu, OptionMenu, type OptionChoix } from '../../elements/Menu';
import { useOuvreur } from '../../elements/Groupes';
import { ICONES } from '../../elements/icones';
import { LANGUES, message, nomFichier, nomLangue, sansJson } from '../../elements/format';
import { useCartes, useParametresVeille, type ProfilRecherche } from '../offres/commun';
import { useGeste } from '../commun';
import type { ProprietesPage } from '../liste';

type ProfilDispo = { nom: string; chemin: string };
type Incomplets = Record<string, { cle: string; libelle: string }[]>;

// Un profil de recherche = une carte ; ses listes s'éditent en puces
type CarteRecherche = {
  id: number; enregistre: boolean; nom: string; actif: boolean; langue: string;
  mots_cles: string[]; mots_bannis: string[]; pays: string; lieux: string[]; profils_candidature: string[];
};
let numero = 0;
const carteRecherche = (p: Partial<ProfilRecherche>, enregistre: boolean): CarteRecherche => ({
  id: ++numero, enregistre, nom: p.nom ?? '', actif: p.actif !== false, langue: p.langue || 'fr', mots_cles: p.mots_cles ?? [],
  mots_bannis: p.mots_bannis ?? [], pays: p.pays || 'FR', lieux: p.lieux ?? [], profils_candidature: p.profils_candidature ?? [],
});
const lireRecherche = (c: CarteRecherche): ProfilRecherche => ({
  nom: c.nom.trim(), actif: c.actif, langue: c.langue, mots_cles: c.mots_cles, mots_bannis: c.mots_bannis,
  pays: c.pays, lieux: c.lieux, profils_candidature: c.profils_candidature,
});
// Une recherche s'enregistre avec un nom, un profil de CV et un poste cherché
const manque = (c: CarteRecherche) => (!c.nom.trim() ? 'Donnez un nom à la recherche.'
  : !c.profils_candidature.length ? 'Attachez au moins un profil de CV.'
    : !c.mots_cles.length ? 'Ajoutez au moins un poste cherché.' : undefined);
const pret = (c: CarteRecherche) => !manque(c);
const versProfil = (nom?: string) => `profil?${nom ? `fiche=${encodeURIComponent(nom)}` : 'nouveau=1'}`;

// Active, en pause quand aucun CV ne peut candidater, ou désactivée
type Etat = 'on' | 'pause' | 'off';
const ETATS: { cle: Etat; libelle: string; onglet: string; classe: string; eo: string; titre: string }[] = [
  { cle: 'on', libelle: 'Active', onglet: 'Actives', classe: 'r-on', eo: 'env', titre: 'La veille cherche ses postes et ses offres partent.' },
  { cle: 'pause', libelle: 'En pause', onglet: 'En pause', classe: 'r-pause', eo: 'main', titre: 'Active, mais aucun CV ne peut candidater : ses offres attendent.' },
  { cle: 'off', libelle: 'Désactivée', onglet: 'Désactivées', classe: 'eca', eo: 'eca', titre: 'La veille ne la cherche pas.' },
];
const etatDe = (c: CarteRecherche, incomplets: Incomplets) => ETATS.find((e) => e.cle === (!c.actif ? 'off'
  : c.profils_candidature.every((ch) => incomplets[nomFichier(ch)]) ? 'pause' : 'on'))!;
// Sans accents ni casse : « developpeur » trouve « Développeur »
const plat = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const TEL = '(max-width: 599px)';
const suivreTel = (f: () => void) => {
  const m = window.matchMedia(TEL);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
// La liste | la fiche ; au téléphone, la fiche prend toute la largeur
const ARBRE: ArbreDepart = (zone, style, { ecart, fixe }) => {
  const lp = parseFloat(style.getPropertyValue('--panneau')) || 440;
  const tel = fixe && window.matchMedia(TEL).matches;
  return { dir: 'row', enfants: [{ id: 'recherche' }, { id: 'panneau' }], parts: tel ? [0, zone.w] : [Math.max(zone.w - lp - ecart, 470), lp] };
};

export default function PageRecherche({ recherche }: ProprietesPage) {
  // Sans minimum au téléphone : la liste s'efface derrière la fiche ouverte
  const tel = useSyncExternalStore(suivreTel, () => window.matchMedia(TEL).matches, () => false);
  return (
    <PageDock id="recherche" principal="recherche" arbre={ARBRE} fenetres={{ recherche: { mini: [tel ? 0 : 470, 220] } }} panneau={null}>
      <Recherche voulu={new URLSearchParams(recherche).get('profil')} />
    </PageDock>
  );
}

function Recherche({ voulu }: { voulu: string | null }) {
  const { onglet, objet, estOuvert, ouvrir, fermer } = usePanneau();
  const ouvreur = useOuvreur();
  const { dire, vue: avis } = useAvis('avis', true);
  const { occupe, geste } = useGeste((t) => dire(t, true));

  // Les CV qu'on peut attacher, et ceux à compléter : gardés, le retour ne clignote pas
  const [profils, setProfils] = useState(() => repris<ProfilDispo[]>('recherche:profils', []));
  const [incomplets, setIncomplets] = useState(() => repris<Incomplets>('recherche:incomplets', {}));
  // Recherche et onglet gardés d'une visite à l'autre
  const [saisie, setSaisie] = useState(() => repris('recherche:saisie', ''));
  const [filtre, setFiltre] = useState<'toutes' | Etat>(() => repris('recherche:filtre', 'toutes'));
  useGarder('recherche', { saisie, filtre });
  useGarder('recherche', { profils, incomplets }, true);
  const lireProfils = useCallback(async () => {
    try {
      const [p, i] = await Promise.all([appeler<ProfilDispo[]>('/profils-candidature'), appeler<{ profils: Incomplets }>('/profils-incomplets')]);
      setProfils(p);
      setIncomplets(i.profils ?? {});
    } catch (e) {
      dire(message(e), true);
    }
  }, [dire]);
  useEffect(() => {
    void lireProfils();
  }, [lireProfils]);
  const { parametres, enregistrer } = useParametresVeille('recherche', dire, lireProfils);
  const { cartes } = useCartes({ source: parametres?.profils_recherche, carte: carteRecherche, lire: lireRecherche, sauver: async () => true });
  const [choix, setChoix] = useState<Set<string>>(new Set());
  const [suppression, setSuppression] = useState<string[] | null>(null);
  // Une recherche renommée garde sa fiche le temps qu'elle passe au nouveau nom
  const renomme = useRef<Record<string, string>>({});
  // Le profil demandé par l'adresse (fiche d'une offre) s'ouvre une fois lu
  const ouvertPour = useRef<string | null>(null);
  useEffect(() => {
    if (!voulu || ouvertPour.current === voulu || !cartes.some((c) => c.nom === voulu)) return;
    ouvertPour.current = voulu;
    ouvrir('recherche', voulu);
  }, [voulu, cartes, ouvrir]);

  // Une carte s'enregistre seule : les autres restent telles que la base les garde
  const ranger = (changer: (cs: CarteRecherche[]) => CarteRecherche[], texte: string, apres?: () => void) => geste(async () => {
    if (!(await enregistrer({ profils_recherche: changer(cartes.filter((x) => x.enregistre)).map(lireRecherche).filter((x) => x.nom) }))) return;
    dire(texte);
    apres?.();
  });
  const basculer = (c: CarteRecherche) => ranger((cs) => cs.map((x) => (x.id === c.id ? { ...x, actif: !x.actif } : x)),
    c.actif ? `« ${c.nom} » désactivée : la veille ne la cherche plus.` : `« ${c.nom} » activée : la veille la cherche de nouveau.`);
  const supprimer = (noms: string[]) => ranger((cs) => cs.filter((x) => !noms.includes(x.nom)), noms.length > 1 ? `${noms.length} recherches supprimées.` : `« ${noms[0]} » supprimée.`, () => {
    setChoix((s) => new Set([...s].filter((n) => !noms.includes(n))));
    if (onglet === 'recherche' && objet !== null && noms.includes(objet)) fermer();
  });
  // Le brouillon gardé d'une fiche ; l'interrupteur, lui, part tout de suite
  const sauver = (c: CarteRecherche, b: CarteRecherche) => {
    const nom = b.nom.trim();
    if (nom !== c.nom && cartes.some((x) => x.nom === nom)) return dire(`« ${nom} » existe déjà.`, true);
    if (nom !== c.nom) renomme.current[c.nom] = nom;
    return ranger((cs) => cs.map((x) => (x.id === c.id ? { ...b, actif: x.actif } : x)), `« ${nom} » enregistrée.`, () => {
      if (nom !== c.nom) ouvrir('recherche', nom);
    });
  };
  // Une nouvelle recherche, vierge ou copiée, s'écrit dans son dialogue
  const [neuf, setNeuf] = useState(() => carteRecherche({ actif: true }, false));
  const nouvelle = (p: Partial<ProfilRecherche>) => ouvreur('nouvelle', () => setNeuf(carteRecherche(p, false))).onClick();
  const creer = () => {
    if (!pret(neuf) || occupe) return;
    if (cartes.some((x) => x.nom === neuf.nom.trim())) return dire(`« ${neuf.nom.trim()} » existe déjà.`, true);
    void ranger((cs) => [...cs, neuf], `« ${neuf.nom.trim()} » enregistrée.`, fermer);
  };

  const q = plat(saisie.trim());
  const vues = cartes.filter((c) => !q || plat(`${c.nom} ${c.mots_cles.join(' ')} ${c.lieux.join(' ')} ${nomPays(c.pays)}`).includes(q));
  const montrees = vues.filter((c) => filtre === 'toutes' || etatDe(c, incomplets).cle === filtre);
  const onglets = [
    { cle: 'toutes', libelle: 'Toutes', classe: '', n: vues.length },
    ...ETATS.map((e) => ({ cle: e.cle, libelle: e.onglet, classe: e.classe, n: vues.filter((c) => etatDe(c, incomplets).cle === e.cle).length })),
  ];
  const { toutes, cocher } = useCoches(choix, setChoix, montrees.map((c) => c.nom));
  const n = choix.size;
  const suggestions = cartes.flatMap((c) => [c.nom, ...c.mots_cles, ...c.lieux]);

  const elements: Elements = {
    recherche: (nom) => {
      const c = cartes.find((x) => x.nom === nom) ?? (nom === objet ? cartes.find((x) => x.nom === renomme.current[nom]) : undefined);
      if (!c) return null;
      const e = etatDe(c, incomplets);
      return {
        cle: 'recherche', titre: `Recherche · ${c.nom}`, label: `Recherche ${c.nom}`,
        pastille: { initiales: initialesDe(c.nom), classe: e.classe },
        corps: <FicheRecherche c={c} etat={e} profils={profils} incomplets={incomplets} occupe={occupe} basculer={() => void basculer(c)}
          dupliquer={() => nouvelle({ ...lireRecherche(c), nom: `${c.nom} (copie)` })} supprimer={() => setSuppression([c.nom])} sauver={(b) => sauver(c, b)} />,
      };
    },
  };
  const ajout: Onglet[] = [{
    cle: 'nouvelle', titre: 'Nouvelle recherche', label: 'Nouvelle recherche', groupe: 'nouvelle', pied: true,
    corps: <FormNouvelle neuf={neuf} poser={(champs) => setNeuf((x) => ({ ...x, ...champs }))} profils={profils} incomplets={incomplets} occupe={occupe} creer={creer} />,
  }];

  return (
    <>
      <Fenetre id="recherche" as="main" className="tableau" aria-label="Recherches" titrePrise="Glisser pour détacher vos recherches">
        <BarreOutils recherche={{ section: 'recherche', suggestions, valeur: saisie, changer: setSaisie, placeholder: 'Poste, lieu, pays…', 'aria-label': 'Rechercher dans les recherches' }}
          ajout={{ libelle: 'Nouvelle recherche', title: 'Nouvelle recherche', 'aria-haspopup': 'dialog', 'aria-expanded': estOuvert('nouvelle'),
            ...ouvreur('nouvelle', () => setNeuf(carteRecherche({ actif: true }, false))) }} />
        <div className="onglets-fe re-filtres" role="tablist" aria-label="États des recherches">
          {onglets.map((o) => (
            <button key={o.cle} type="button" role="tab" aria-selected={filtre === o.cle} className="onglet-fe" onClick={() => setFiltre(o.cle as 'toutes' | Etat)}>
              {o.classe && <span className={`trait ${o.classe}`} aria-hidden="true" />}
              {o.libelle}
              <b>{o.n}</b>
            </button>
          ))}
        </div>
        {n > 0 && (
          <div className="bande-sel" role="group" aria-label="Sélection">
            <span className="bs-n">{n} sélectionnée{n > 1 ? 's' : ''}</span>
            {!toutes && <Action className="bs-tout" onClick={() => cocher(montrees.map((c) => c.nom), true)}>Tout sélectionner</Action>}
            <ActionSupprimer n={n} title={`Supprimer ${n} recherche(s)`} aria-haspopup="dialog" onClick={() => setSuppression([...choix])} />
            <BoutonFermer titre="Tout désélectionner" onClick={() => setChoix(new Set())} />
          </div>
        )}
        {suppression && (
          <Confirmer question={suppression.length > 1 ? `Supprimer ${suppression.length} recherches ?` : `Supprimer « ${suppression[0]} » ?`}
            detail="La veille ne cherchera plus leurs postes. Cette action ne s'annule pas." action="Supprimer" occupe={occupe}
            onAnnuler={() => setSuppression(null)} onConfirmer={async () => {
              await supprimer(suppression);
              setSuppression(null);
            }} />
        )}
        <div className="liste-re">
          <div className="lignes-tete" aria-hidden="true"><span /><span /><span>Recherche</span><span>Lieux</span><span>CV</span><span className="col-etat">État</span></div>
          <div className="defile">
            {montrees.map((c) => {
              const e = etatDe(c, incomplets);
              const coche = choix.has(c.nom);
              return (
                <div key={c.nom} role="button" aria-label={c.nom} className={`rch ${e.classe}${coche ? ' coche' : ''}${onglet === 'recherche' && objet === c.nom ? ' ouverte' : ''}`}
                  {...ouvrable('recherche', c.nom, () => ouvrir('recherche', c.nom))}>
                  <button type="button" role="checkbox" aria-checked={coche} className={`hexa ${e.classe}`} title="Sélectionner" aria-label={`Sélectionner ${c.nom}`} onClick={(ev) => {
                    ev.stopPropagation();
                    cocher([c.nom], !coche);
                  }}>
                    <span className="h-ini">{initialesDe(c.nom)}</span>{ICONES.coche}
                  </button>
                  <label className="inter seul" title="Active" onClick={(ev) => ev.stopPropagation()}>
                    <input type="checkbox" aria-label={`Recherche ${c.nom} active`} checked={c.actif} disabled={occupe} onChange={() => void basculer(c)} />
                  </label>
                  <span className="rch-id"><span className="rch-nom" title={c.nom}>{c.nom}</span><span className="rch-postes" title={c.mots_cles.join(' · ')}>{c.mots_cles.join(' · ') || '—'}</span></span>
                  <span className="rch-lieux">
                    {ICONES.carte}<span className="rch-txt" title={c.lieux.join(', ')}>{c.lieux.length ? c.lieux.join(', ') : 'Tout le pays'}</span>
                    <span className="lg mono" title={`${nomLangue(c.langue)} · ${nomPays(c.pays)}`}>{c.langue.toUpperCase()}</span>
                  </span>
                  <span className="rch-cv">
                    {c.profils_candidature.map((ch) => nomFichier(ch)).map((cv) => (
                      <span key={cv} className={incomplets[cv] ? 'ko' : undefined} title={incomplets[cv] ? `Ne peut pas candidater : ${incomplets[cv].length} champ(s) vide(s)` : undefined}>{sansJson(cv)}</span>
                    ))}
                    {!c.profils_candidature.length && '—'}
                  </span>
                  <span className={`eo ${e.eo} col-etat`} title={e.titre}>{e.libelle}</span>
                </div>
              );
            })}
            {!montrees.length && <p className="vide-liste">{parametres ? 'Aucune recherche' : 'Lecture des recherches…'}</p>}
          </div>
        </div>
        {avis}
      </Fenetre>
      <Panneau elements={elements} onglets={ajout} />
    </>
  );
}

// La nouvelle recherche, en dialogue : ses champs, puis Annuler et Créer au pied
function FormNouvelle({ neuf, poser, profils, incomplets, occupe, creer }: {
  neuf: CarteRecherche; poser: (champs: Partial<CarteRecherche>) => void; profils: ProfilDispo[]; incomplets: Incomplets; occupe: boolean; creer: () => void;
}) {
  const { fermer } = usePanneau();
  // Le panneau garde une copie cachée de l'onglet : chaque copie a ses propres id
  const id = useId();
  return (
    <form id={id} className="re-form" onSubmit={(e) => {
      e.preventDefault();
      creer();
    }}>
      <ChampSaisie id={`${id}-nom`} libelle="Nom" required autoComplete="off" placeholder="Back-end Annecy" value={neuf.nom} onChange={(e) => poser({ nom: e.target.value })} />
      <Champ pour={`${id}-postes`} libelle="Postes cherchés">
        <Puces id={`${id}-postes`} libelle="Postes cherchés" requis valeurs={neuf.mots_cles} changer={(mots_cles) => poser({ mots_cles })} invite="Ajouter un poste" />
      </Champ>
      <Langues valeur={neuf.langue} changer={(langue) => poser({ langue })} />
      <Cvs b={neuf} poser={poser} profils={profils} incomplets={incomplets} />
      <AuPied>
        <Action onClick={fermer}>Annuler</Action>
        <Action plein type="submit" form={id} iconeApres={ICONES.fleche_pages} title={manque(neuf)} disabled={occupe || !pret(neuf)}>Créer la recherche</Action>
      </AuPied>
    </form>
  );
}

// En-tête d'une fiche : titre et sous-titre, voisines, croix
function TeteFiche({ objet, classe, titre, sous }: { objet: string; classe: string; titre: string; sous: React.ReactNode }) {
  const { ouvrir } = usePanneau();
  // Précédente ou suivante : la voisine dans la liste montrée
  const voisine = (pas: number) => {
    const lignes = [...document.querySelectorAll<HTMLElement>('[data-fen=recherche] [data-ouvre="recherche"][data-objet]')];
    const i = lignes.findIndex((l) => l.dataset.objet === objet);
    const l = i < 0 ? undefined : lignes[i + pas];
    if (!l?.dataset.objet) return;
    l.scrollIntoView({ block: 'nearest' });
    ouvrir('recherche', l.dataset.objet);
  };
  return (
    <div className={`fe-tete ${classe}`}>
      <div className="fe-titre">
        <h3 title={titre}>{titre}</h3>
        <div className="fe-meta">{sous}</div>
      </div>
      <div className="fe-nav">
        <button type="button" className="f-btn fe-haut" title="Précédente" aria-label="Recherche précédente" onClick={() => voisine(-1)}>{ICONES.suite}</button>
        <button type="button" className="f-btn" title="Suivante" aria-label="Recherche suivante" onClick={() => voisine(1)}>{ICONES.suite}</button>
      </div>
    </div>
  );
}

// Fiche d'une recherche : Active, gestes, puis ses critères en brouillon
function FicheRecherche({ c, etat, profils, incomplets, occupe, basculer, dupliquer, supprimer, sauver }: {
  c: CarteRecherche; etat: (typeof ETATS)[number]; profils: ProfilDispo[]; incomplets: Incomplets; occupe: boolean;
  basculer: () => void; dupliquer: () => void; supprimer: () => void; sauver: (b: CarteRecherche) => unknown;
}) {
  const [b, setB] = useState(c);
  const poser = (champs: Partial<CarteRecherche>) => setB((x) => ({ ...x, ...champs }));
  // L'interrupteur part seul : le brouillon ne compare que les critères
  const change = JSON.stringify(lireRecherche({ ...b, actif: c.actif })) !== JSON.stringify(lireRecherche(c));
  const pays = usePays();
  const id = useId();
  return (
    <div className="re">
      <TeteFiche objet={c.nom} classe={etat.classe} titre={c.nom}
        sous={<><span className={`eo ${etat.eo}`} title={etat.titre}>{etat.libelle}</span><span className="mono re-meta">{c.langue.toUpperCase()} · {nomPays(c.pays)}</span></>} />
      <div className="re-actions">
        <label className="inter re-active" title={etat.titre}><input type="checkbox" checked={c.actif} disabled={occupe} onChange={basculer} /><span>Active</span></label>
        <Action className="re-carre" icone={ICONES.dupliquer} title="Dupliquer" aria-label={`Dupliquer ${c.nom}`} onClick={dupliquer} />
        <Action className="re-carre" icone={ICONES.supprimer} title="Supprimer" aria-label={`Supprimer ${c.nom}`} aria-haspopup="dialog" onClick={supprimer} />
        <Action plein className="re-enreg enregistrer" type="submit" form={id} title={manque(b)} disabled={occupe || !pret(b) || !change}>Enregistrer</Action>
      </div>
      <form id={id} className="re-corps" aria-label={`Critères de ${c.nom}`} onSubmit={(e) => {
        e.preventDefault();
        if (pret(b) && !occupe) void sauver(b);
      }}>
        <ChampSaisie id={`${id}-nom`} libelle="Nom" required autoComplete="off" value={b.nom} onChange={(e) => poser({ nom: e.target.value })} />
        <Champ pour={`${id}-postes`} libelle="Postes cherchés">
          <Puces id={`${id}-postes`} libelle="Postes cherchés" requis valeurs={b.mots_cles} changer={(mots_cles) => poser({ mots_cles })} invite="Ajouter un poste" />
        </Champ>
        <Champ pour={`${id}-bannis`} libelle="Termes à éviter">
          <Puces id={`${id}-bannis`} libelle="Termes à éviter" classe="banni" valeurs={b.mots_bannis} changer={(mots_bannis) => poser({ mots_bannis })} invite="Ajouter un terme" />
        </Champ>
        <Champ pour={`${id}-lieux`} libelle={`Lieux · ${nomPays(b.pays)}`}>
          <ChampLieux id={`${id}-lieux`} pays={b.pays} valeurs={b.lieux} changer={(lieux) => poser({ lieux })} />
        </Champ>
        {/* Un autre pays repart sans lieu : ceux d'avant n'y sont pas */}
        <ChoixCherche id={`${id}-pays`} libelle="Pays" valeur={b.pays}
          options={pays.some((p) => p.valeur === b.pays) ? pays : [{ valeur: b.pays, nom: nomPays(b.pays) }, ...pays]}
          choisir={(code) => code && code !== b.pays && poser({ pays: code, lieux: [] })} />
        <Langues valeur={b.langue} changer={(langue) => poser({ langue })} />
        <Cvs b={b} poser={poser} profils={profils} incomplets={incomplets} />
      </form>
    </div>
  );
}

// Langue des offres : un choix par langue, plus celle posée hors de la liste
function Langues({ valeur, changer }: { valeur: string; changer: (v: string) => void }) {
  const codes = valeur in LANGUES ? LANGUES : { ...LANGUES, [valeur]: valeur };
  return (
    <Champ groupe libelle="Langue des offres">
      <div className="re-choix" role="radiogroup" aria-label="Langue des offres">
        {Object.entries(codes).map(([code, nom]) => (
          <button key={code} type="button" role="radio" aria-checked={code === valeur} className={`choix${code === valeur ? ' actif' : ''}`} onClick={() => changer(code)}>{nom}</button>
        ))}
      </div>
    </Champ>
  );
}

// Profils de CV : un par rangée, coché s'il postule ; son lien ouvre sa fiche
function Cvs({ b, poser, profils, incomplets }: { b: CarteRecherche; poser: (champs: Partial<CarteRecherche>) => void; profils: ProfilDispo[]; incomplets: Incomplets }) {
  const attache = (nom: string) => b.profils_candidature.find((ch) => nomFichier(ch) === nom);
  // Un CV attaché mais disparu reste montré : on peut encore le retirer
  const tous = [...profils, ...b.profils_candidature.filter((ch) => !profils.some((p) => p.nom === nomFichier(ch))).map((ch) => ({ nom: nomFichier(ch), chemin: ch }))];
  return (
    <Champ groupe libelle="Profil de CV">
      <div className="re-cvs" data-requis>
        {tous.map((p) => {
          const ch = attache(p.nom);
          const vides = incomplets[p.nom];
          return (
            <div key={p.nom} className="re-cv">
              <button type="button" className={`cv-b ${vides ? 'r-ko' : 'r-cv'}`} aria-pressed={!!ch} title={vides ? `Champs vides : ${vides.map((m) => m.libelle).join(', ')}` : undefined}
                onClick={() => poser({ profils_candidature: ch ? b.profils_candidature.filter((x) => x !== ch) : [...b.profils_candidature, p.chemin] })}>
                <span className="hexa carre" aria-hidden="true">{initialesDe(sansJson(p.nom))}</span>
                <span className="cv-slug mono">{sansJson(p.nom)}</span>
                {vides && <span className="cv-ko">Non exploitable</span>}
                <span className="cv-coche" aria-hidden="true">{ICONES.coche}</span>
              </button>
              <LienIllusion className="action re-cv-lien" vers={versProfil(p.nom)} title={vides ? 'Compléter le CV' : 'Ouvrir ce profil de CV'} aria-label={`${vides ? 'Compléter' : 'Ouvrir'} ${sansJson(p.nom)}`}>{ICONES.sortie}</LienIllusion>
            </div>
          );
        })}
        {tous.every((p) => attache(p.nom)) && <LienIllusion className="puce ajout" vers={versProfil()} title="Ouvre un profil vierge sur la page Profil.">+ Nouveau CV</LienIllusion>}
      </div>
    </Champ>
  );
}

// Les noms des pays en français, par leur code ISO ; le code s'il est inconnu
const NOMS_PAYS = new Intl.DisplayNames(['fr'], { type: 'region' });
const nomPays = (code: string) => {
  try {
    return NOMS_PAYS.of(code) ?? code;
  } catch {
    return code;
  }
};

// Les pays proposés, lus une fois : la France d'abord, puis par leur nom
let PAYS: OptionChoix[] = [];
function usePays() {
  const [pays, setPays] = useState(PAYS);
  useEffect(() => {
    if (PAYS.length) return;
    appeler<string[]>('/lieux/pays').then((codes) => {
      PAYS = codes.map((c) => ({ valeur: c, nom: nomPays(c) }))
        .sort((a, b) => (a.valeur === 'FR' ? -1 : b.valeur === 'FR' ? 1 : a.nom.localeCompare(b.nom, 'fr')));
      setPays(PAYS);
    }).catch(() => undefined);
  }, []);
  return pays;
}

type Lieu = { libelle: string; sorte: string };
const SORTES_LIEU: Record<string, string> = { region: 'région', departement: 'département', ville: 'ville' };

// Lieux en puces ; la saisie propose régions, départements et villes du pays
function ChampLieux({ id, pays, valeurs, changer }: { id: string; pays: string; valeurs: string[]; changer: (v: string[]) => void }) {
  const [saisie, setSaisie] = useState('');
  const [propositions, setPropositions] = useState<Lieu[]>([]);
  const rang = useRef(0);
  // Sans saisie, les plus grands lieux du pays ; chaque frappe relit la liste
  const proposer = async (v: string) => {
    const n = ++rang.current;
    const lus = await appeler<Lieu[]>(`/lieux/propositions?pays=${pays}&q=${encodeURIComponent(v.trim())}`).catch(() => []);
    if (n === rang.current) setPropositions(lus.filter((l) => !valeurs.includes(l.libelle)));
  };
  const ajouter = (libelle: string) => {
    rang.current++;
    const propre = libelle.trim();
    if (propre && !valeurs.includes(propre)) changer([...valeurs, propre]);
    setSaisie('');
    setPropositions([]);
  };
  return (
    <span className="saisie saisie-puces champ-lieu-r">
      {valeurs.map((v) => (
        <span key={v} className="puce">{v}<button type="button" aria-label={`Retirer ${v}`} onClick={() => changer(valeurs.filter((x) => x !== v))}>×</button></span>
      ))}
      <input id={id} className="ajout-puce" maxLength={LIMITES.ligne} value={saisie} placeholder="Ville, région ou département" autoComplete="off" role="combobox" aria-autocomplete="list"
        aria-expanded={propositions.length > 0} aria-controls={`${id}-lieux`} onFocus={() => void proposer(saisie)}
        onChange={(e) => {
          setSaisie(e.target.value);
          void proposer(e.target.value);
        }}
        onBlur={() => setTimeout(() => setPropositions([]), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            // Le premier lieu proposé, sinon le lieu tapé tel quel
            if (saisie.trim()) ajouter(propositions[0]?.libelle ?? saisie);
          } else if (e.key === 'Escape' && propositions.length) {
            e.preventDefault();
            e.stopPropagation();
            setPropositions([]);
          } else if (e.key === 'Backspace' && !saisie && valeurs.length) changer(valeurs.slice(0, -1));
        }} />
      {propositions.length > 0 && (
        <Menu id={`${id}-lieux`} className="lieux" role="listbox" aria-label="Lieux proposés">
          <div className="menu-liste">
            {propositions.map((p) => (
              <OptionMenu key={p.libelle} onMouseDown={(e) => e.preventDefault()} onClick={() => ajouter(p.libelle)}>
                {p.libelle}<span className="sorte-l">{SORTES_LIEU[p.sorte] ?? ''}</span>
              </OptionMenu>
            ))}
          </div>
        </Menu>
      )}
    </span>
  );
}
