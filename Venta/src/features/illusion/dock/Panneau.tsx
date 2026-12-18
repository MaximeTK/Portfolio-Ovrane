'use client';

import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Verre } from '@/features/fenetres/Verre';
import { useUIStore } from '@/lib/uiStore';
import { DUREES, ecrire } from '../partage/glyphes';
import { FILTRES, Fenetre, useModeDock, usePanneau, useVues, type Vue } from './Dock';
import { useReduites, type SousOnglet } from './reduites';
import { Action } from '../elements/Action';
import { Case } from '../elements/Case';
import { ICONES } from '../elements/icones';

export function MarqueAdmin() {
  return <span className="marque-admin">ADMIN</span>;
}

export type Onglet = {
  cle: string;
  titre: React.ReactNode;
  // Nom de la vue pour les lecteurs d'écran quand le titre n'est pas un texte
  label?: string;
  // Étiquette ADMIN, et onglet caché si le compte n'est pas admin
  admin?: boolean;
  corps: React.ReactNode;
  // `true` : un pied vide que le corps remplit par <AuPied>
  pied?: React.ReactNode;
  // Fenêtre de l'onglet : seuls ceux du même groupe partagent sa barre
  groupe?: string;
  // Hexagone de l'élément dans les onglets ouverts : initiales et teinte, ou tout fait
  pastille?: { initiales: string; classe?: string } | ReactElement;
};


// La croix d'une fenêtre : `titre` à l'infobulle, `label` aux lecteurs d'écran
export function BoutonFermer({ titre, label = titre, onClick }: { titre: string; label?: string; onClick: () => void }) {
  return <button type="button" className="f-btn" title={titre} aria-label={label} onClick={onClick}>{ICONES.croix_dock}</button>;
}

// Hexagone de focus : allumé sur la fenêtre qui reçoit le clic gauche
function Focus({ id }: { id: string }) {
  const { focus, focaliser } = useVues();
  return (
    <Case checked={focus === id} onChange={() => focaliser(id)} aria-label="Fenêtre en focus : le clic gauche y ouvre les fiches" title="Fenêtre en focus : le clic gauche y ouvre les fiches" />
  );
}

// Le pied de la vue : un corps y pose ses commandes, qui partagent son état
const Pied = createContext<HTMLElement | null>(null);
export function AuPied({ children }: { children: React.ReactNode }) {
  const pied = useContext(Pied);
  return pied ? createPortal(children, pied) : null;
}

// Corps et pied d'un onglet ; `serie` remonte le corps à chaque nouvel élément
function CorpsEtPied({ o, serie }: { o: Onglet; serie?: number }) {
  const [pied, setPied] = useState<HTMLElement | null>(null);
  return (
    <Pied.Provider value={pied}>
      <div key={serie} className="f-corps">{o.corps}</div>
      {o.pied && <footer ref={setPied} className="f-pied" data-porte={o.pied === true || undefined}>{o.pied}</footer>}
    </Pied.Provider>
  );
}

// Ce que la page sait montrer d'un élément, par sorte
export type Elements = Record<string, (objet: string) => Onglet | null>;
// L'onglet d'un élément d'une fenêtre, construit par la page vivante
const element = (elements: Elements | undefined, cle: string | null, objets: Record<string, string>) =>
  (cle && elements?.[cle] && objets[cle] !== undefined ? elements[cle](objets[cle]) : null);

// Le panneau d'une page et ses onglets ; `vue` : une fenêtre du clic droit
export function Panneau({ onglets = [], elements, label = 'Panneau de la page', vue }: { onglets?: Onglet[]; elements?: Elements; label?: string; vue?: Vue }) {
  const { onglet, ouvrir, fermer: fermerPanneau } = usePanneau();
  const { vues, focus, focaliser, fermerVue, ailleurs } = useVues();
  const { fixe, cartes, cleDock, pageDock } = useModeDock();
  const objets = (vue ?? vues[0]).objets;
  // Une fenêtre en plus montre un élément, ou un onglet ouvert par son bouton
  const seul = vue ? element(elements, vue.cle, objets) ?? onglets.find((o) => o.cle === vue.cle && !elements?.[o.cle]) ?? null : null;
  const liste = vue ? (seul ? [seul] : []) : [
    ...Object.keys(elements ?? {}).map((cle) => element(elements, cle, objets)).filter((o): o is Onglet => !!o),
    // Les filtres jamais : ils ont leur flottante, sous leur bouton
    ...onglets.filter((o) => !elements?.[o.cle] && o.cle !== FILTRES),
  ];
  const id = vue?.id ?? 'panneau', ancre = vue?.ancre;
  const fermer = vue ? () => fermerVue(vue.id) : fermerPanneau;
  const ouvert = liste.some((o) => o.cle === onglet);
  // Fermé, il garde sa dernière vue le temps que la fenêtre se replie
  const [derniere, setDerniere] = useState(onglet);
  if (!vue && ouvert && derniere !== onglet) setDerniere(onglet);
  const montree = vue ? seul?.cle : ouvert ? onglet : derniere;
  const groupe = liste.find((o) => o.cle === montree)?.groupe;
  // Un onglet déjà montré par une fenêtre en plus n'a pas d'onglet en double ici
  // Mode fixe : les autres fiches attendent dans la barre latérale
  const ailleursMontre = (cle: string) => vues.slice(1).some((v) => v.cle === cle && !v.ferme) || (fixe && !!elements?.[cle]);
  // Un autre élément ouvert dans une fenêtre du clic droit s'y écrit
  const contenu = useRef<HTMLElement>(null);
  const serie = useRef(vue?.serie);
  useLayoutEffect(() => {
    if (serie.current === vue?.serie || !contenu.current) return;
    serie.current = vue?.serie;
    const c = ecrire(contenu.current, { duree: DUREES.contenu });
    return () => c.annuler();
  }, [vue?.serie]);
  // Dialogue en focus : Échap le ferme, où que soit le clavier, sauf sous une confirmation
  const fermerRef = useRef(fermer);
  useEffect(() => {
    fermerRef.current = fermer;
  });
  const dialogueEnFocus = !!vue?.dialogue && !vue.ferme && focus === id;
  useEffect(() => {
    if (!dialogueEnFocus) return;
    const echap = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog:modal')) return;
      e.preventDefault();
      fermerRef.current();
    };
    document.addEventListener('keydown', echap, true);
    return () => document.removeEventListener('keydown', echap, true);
  }, [dialogueEnFocus]);
  // Les onglets de la page et leur fenêtre, pour la barre latérale
  useLayoutEffect(() => {
    if (vue || !pageDock) return;
    useReduites.getState().poserSouvenir(pageDock, cleDock, cartes.flatMap((c): SousOnglet[] => {
      const o = c.objet !== undefined ? elements?.[c.cle]?.(c.objet) : onglets.find((x) => x.cle === c.cle && !elements?.[x.cle]);
      if (!o) return [];
      const fen = vues.find((v) => v.cle === c.cle && !v.ferme && v.objets[c.cle] === c.objet)?.id;
      return [{ k: `${c.cle} ${c.objet ?? ''}`, cle: c.cle, objet: c.objet, titre: o.titre, label: o.label, pastille: o.pastille, fen }];
    }));
  });

  return (
    <>
      <Fenetre id={id} as="aside" className="panneau" hidden={vue ? !!vue.ferme : !ouvert} passage={vue ? undefined : 'ecrit'} aria-label={vue ? seul?.label ?? 'Fiche' : label} data-sorte={montree ?? undefined}
        titrePrise={vue ? undefined : 'Glisser pour détacher le panneau'} flottante={vue?.dialogue} onFermer={fermer} titre={false}
        // Des filtres ne prennent jamais le focus : le clic gauche ouvre ailleurs
        onPointerDownCapture={ancre === undefined ? () => focaliser(id) : undefined} ancre={ancre}
        onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) fermer(); }}>
        <header className="p-tete">
          {!fixe && ancre === undefined && <Focus id={id} />}
          {vue ? (
            <div className="p-onglets">
              <span className="p-onglet actif">{seul?.titre}{seul?.admin && <MarqueAdmin />}</span>
            </div>
          ) : (
            <div className="p-onglets" role="tablist" aria-label="Sous-fenêtres">
              {liste.filter((o) => o.groupe === groupe && (o.cle === montree || !ailleursMontre(o.cle))).map((o) => (
                <button
                  key={o.cle}
                  type="button"
                  role="tab"
                  aria-selected={o.cle === onglet}
                  className={`p-onglet${o.cle === onglet ? ' actif' : ''}${o.admin ? ' admin-seul' : ''}`}
                  onClick={() => ouvrir(o.cle)}
                  // Clic droit sur l'onglet d'un élément : cet élément dans une nouvelle fenêtre
                  onContextMenu={(e) => {
                    if (fixe || !elements?.[o.cle]) return;
                    e.preventDefault();
                    ailleurs(o.cle, objets[o.cle]);
                  }}
                >
                  {o.titre}
                  {o.admin && <MarqueAdmin />}
                </button>
              ))}
            </div>
          )}
        </header>
        {liste.map((o) => (
          <section
            // Un autre objet de la même sorte repart de zéro, sans rien de l'ancien
            key={vue ? 'seul' : `${o.cle} ${elements?.[o.cle] ? objets[o.cle] : ''}`}
            ref={vue ? contenu : undefined}
            role={vue ? undefined : 'tabpanel'}
            className={`p-vue${o.cle === montree ? ' ouverte' : ''}`}
            aria-label={o.label ?? (typeof o.titre === 'string' ? o.titre : undefined)}
          >
            <CorpsEtPied o={o} serie={vue?.serie} />
          </section>
        ))}
      </Fenetre>
      {!vue && vues.slice(1).map((v) => <Panneau key={v.id} vue={v} elements={elements} onglets={onglets} />)}
    </>
  );
}

type ProprietesConfirmer = {
  // La question, en gras et pour les lecteurs d'écran : « Supprimer 2 offres ? »
  question: string;
  detail?: React.ReactNode;
  action: string;
  // Le bouton qui renonce, « Annuler » sauf mention contraire
  annuler?: string;
  admin?: boolean;
  // État partagé avec la page ; sinon le geste en cours suffit à griser
  occupe?: boolean;
  onConfirmer: () => void | Promise<unknown>;
  onAnnuler: () => void;
  // Saisies exigées par le geste (mot de passe, code) ; Entrée confirme
  children?: React.ReactNode;
};

// Confirmation : fenêtre modale au centre de l'écran, la page attend derrière
export function Confirmer({ question, detail, action, annuler = 'Annuler', admin, occupe, onConfirmer, onAnnuler, children }: ProprietesConfirmer) {
  const [enCours, setEnCours] = useState(false);
  const [hote, setHote] = useState<HTMLElement | null>(null);
  const boite = useRef<HTMLDialogElement>(null);
  // Vrai si le geste part du voile : un glisser parti de la fenêtre n'annule rien
  const debut = useRef(false);
  const id = useId();
  // La vue qui se ferme (retour à l'accueil du site) emporte la confirmation
  const annulerVue = useRef(onAnnuler);
  useEffect(() => {
    annulerVue.current = onAnnuler;
  });
  useEffect(() => useUIStore.subscribe((s, avant) => {
    if (avant.page && !s.page) annulerVue.current();
  }), []);
  // Dans la racine de la page : thème et jetons la suivent
  useEffect(() => setHote(document.querySelector<HTMLElement>('.ov') ?? document.body), []);
  // Modale : le reste devient inerte ; fermée, le focus revient où il était
  useLayoutEffect(() => {
    const d = boite.current;
    if (!d) return;
    d.showModal();
    d.style.setProperty('--fw', `${d.offsetWidth}px`);
    d.style.setProperty('--fh', `${d.offsetHeight}px`);
    d.querySelector<HTMLElement>('.confirmer-champs input, .confirmer-gestes button')?.focus();
    return () => d.close();
  }, [hote]);
  const confirmer = async () => {
    setEnCours(true);
    try {
      await onConfirmer();
    } finally {
      setEnCours(false);
    }
  };
  if (!hote) return null;
  return createPortal(
    <Verre as="dialog" ref={boite} className="confirmer-f" role="alertdialog" aria-labelledby={`${id}q`} aria-describedby={detail ? `${id}d` : undefined}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // Échap ferme la fenêtre seule, pas le panneau qui l'a ouverte
        e.preventDefault();
        onAnnuler();
      }}
      // Échap qu'un autre écouteur a arrêté : le navigateur ferme la modale, Annuler
      onCancel={(e) => {
        e.preventDefault();
        onAnnuler();
      }}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        debut.current = e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
      }}
      onClick={(e) => {
        // Seul un clic commencé et fini sur le voile, hors de la fenêtre, vaut Annuler
        if (!debut.current || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onAnnuler();
      }}>
      <span className="ouv-ligne" aria-hidden="true" />
      <span className="ouv-ligne" aria-hidden="true" />
      <h2 id={`${id}q`} className="confirmer-titre">
        <span className="confirmer-signe">{ICONES.attention}</span>
        <span>{question}{admin && <MarqueAdmin />}</span>
      </h2>
      {detail && <p id={`${id}d`} className="confirmer-detail">{detail}</p>}
      {children && (
        <form className="confirmer-champs" onSubmit={(e) => {
          // Portée hors de la page, mais l'événement remonterait jusqu'à son formulaire
          e.preventDefault();
          e.stopPropagation();
          if (!occupe && !enCours) void confirmer();
        }}>
          {children}
          <button type="submit" hidden />
        </form>
      )}
      <div className="confirmer-gestes">
        <Action onClick={onAnnuler}>{annuler}</Action>
        <Action className="rouge-plein" onClick={confirmer} disabled={occupe || enCours}>{action}</Action>
      </div>
    </Verre>,
    hote,
  );
}
