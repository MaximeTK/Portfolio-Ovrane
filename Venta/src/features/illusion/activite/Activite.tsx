'use client';

import './activite.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { appeler } from '../api';
import { Dock, Fenetre } from '../dock/Dock';
import { BoutonFermer, MarqueAdmin } from '../dock/Panneau';
import type { ProprietesPage } from '../pages/liste';
import { Verre } from '@/features/fenetres/Verre';
import { DUREES, ecrire, type Controle } from '../partage/glyphes';
import { ouvrirIllusion } from '../partage/LienIllusion';
import { useSondage } from './sondage';
import { adresseActivite, nomDuJour, phrase, useActivite, type DonneesActivite, type Evenement, type ReponseActivite, type Sorte } from './useActivite';
import { heure, message } from '../elements/format';

const TRAIT = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', viewBox: '0 0 24 24', 'aria-hidden': true } as const;

// Chaque sorte : sa tuile et son nom dans le fil
const SORTES: { sorte: Sorte; classes: string; tuile: string; nom: string; icone: React.ReactNode }[] = [
  { sorte: 'trouvees', classes: 's-trouvees', tuile: 'trouvées', nom: 'Trouvées', icone: <svg {...TRAIT}><rect x="3" y="7" width="18" height="13" /><path d="M9 7V3h6v4M3 13h18" /></svg> },
  { sorte: 'echec', classes: 's-echec', tuile: 'échec', nom: 'Échec', icone: <svg {...TRAIT}><path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z" /><path d="m15 9-6 6M9 9l6 6" /></svg> },
  { sorte: 'envoi', classes: 's-envoi t-envoi', tuile: 'envois', nom: 'Envoi', icone: <svg {...TRAIT}><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4z" /></svg> },
  { sorte: 'afaire', classes: 's-afaire t-faire', tuile: 'à faire', nom: 'À faire', icone: <svg {...TRAIT}><path d="M12 9v4M12 17h.01" /><path d="M12 3 2 21h20z" /></svg> },
  { sorte: 'entretien', classes: 's-entretien t-rep', tuile: 'entretien', nom: 'Entretien', icone: <svg {...TRAIT}><rect x="3" y="5" width="18" height="16" /><path d="M8 3v4M16 3v4M3 10h18" /></svg> },
  { sorte: 'arepondre', classes: 's-arepondre t-rep', tuile: 'à répondre', nom: 'À répondre', icone: <svg {...TRAIT}><rect x="3" y="5" width="18" height="14" /><path d="m3 7 9 6 9-6" /></svg> },
  { sorte: 'refus', classes: 's-refus', tuile: 'refus', nom: 'Refus', icone: <svg {...TRAIT}><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></svg> },
  { sorte: 'relance', classes: 's-relance', tuile: 'relance', nom: 'Relance', icone: <svg {...TRAIT}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg> },
];
const NOMS = Object.fromEntries(SORTES.map((s) => [s.sorte, s.nom])) as Record<Sorte, string>;
// Les périodes de l'historique, en jours avant aujourd'hui
const PERIODES = [{ jours: 0, nom: "Aujourd'hui" }, { jours: 6, nom: '7 jours' }, { jours: 29, nom: '30 jours' }, { jours: 89, nom: '90 jours' }];

type ProprietesActivite = {
  // Données fixes à la place du hook (banc d'essai)
  donnees?: DonneesActivite;
  // « Maintenant » ouvre une vue de la page, sinon l'admin va à En direct
  surMaintenant?: () => void;
  // Liens en plus de « Tout voir » et « Journal » dans la tête
  liens?: React.ReactNode;
  // Sortes cachées à l'arrivée
  cachees?: Sorte[];
  // Tableau de bord : le fil seul, sans tuiles, sous le nom de sa case
  compact?: boolean;
};

// Tuiles du bilan : chacune compte sa sorte et la montre ou la cache
function Tuiles({ bilan, masquees, basculer, label }: { bilan: Record<Sorte, number>; masquees: Sorte[]; basculer: (s: Sorte) => void; label: string }) {
  return (
    <div className="tuiles-sortes" role="group" aria-label={label}>
      {SORTES.map((s) => (
        <label key={s.sorte} className={`choix tuile-sorte ${s.classes}`}>
          <input type="checkbox" checked={!masquees.includes(s.sorte)} onChange={() => basculer(s.sorte)} />
          <span className="chiffre">{s.icone}<b data-sorte={s.sorte}>{bilan[s.sorte]}</b></span>
          <small>{s.tuile}</small>
        </label>
      ))}
    </div>
  );
}

// Sortes cachées d'un clic sur leur tuile, gardées d'une page à l'autre
let masqueesGardees: Sorte[] | null = null;

// Page Activité, en tête de la barre latérale : le bilan et le fil sur toute la page
export function PageActivite(_: ProprietesPage) {
  return (
    <Dock id="activite" arbre={{ id: 'principal' }}>
      <Fenetre id="principal" className="echos page-activite" aria-label="Activité" titre={false}>
        <CorpsActivite />
      </Fenetre>
    </Dock>
  );
}

// Les grosses actions, filtrées par les tuiles du bilan, la plus récente en bas
export function CorpsActivite({ donnees, surMaintenant, liens, cachees = [], compact }: ProprietesActivite) {
  const branchees = useActivite(!donnees);
  const [vue, setVue] = useState<'historique' | 'journal' | null>(null);
  const actuelles = donnees ?? branchees;
  const { bilan, fil, enCours, erreur } = actuelles;
  const toutVoir = donnees ? donnees.toutVoir : () => setVue('historique');
  const [masquees, setMasquees] = useState(() => (!donnees && masqueesGardees) || cachees);
  const basculer = (s: Sorte) => setMasquees((m) => {
    const n = m.includes(s) ? m.filter((x) => x !== s) : [...m, s];
    if (!donnees) masqueesGardees = n;
    return n;
  });

  const filRef = useRef<HTMLOListElement>(null);
  const vu = useRef<{ bilan: Record<Sorte, number>; ids: Set<string>; enCours: string | null } | null>(null);
  const signaux = useRef<Controle[]>([]);
  const couper = useCallback(() => {
    signaux.current.forEach((c) => c.annuler());
    signaux.current = [];
  }, []);
  useLayoutEffect(() => {
    if (!actuelles.lu) return;
    const avant = vu.current;
    vu.current = { bilan: actuelles.bilan, ids: new Set(actuelles.fil.map((e) => e.id)), enCours: actuelles.enCours };
    const ol = filRef.current, fen = ol?.closest('[data-fen]');
    if (!avant || !ol || !fen) return;
    const cibles: Element[] = [];
    for (const { sorte } of SORTES) {
      const b = actuelles.bilan[sorte] !== avant.bilan[sorte] && fen.querySelector(`.tuiles-sortes b[data-sorte="${sorte}"]`);
      if (b) cibles.push(b);
    }
    for (const e of actuelles.fil) {
      const li = !('jour' in e) && !avant.ids.has(e.id) && ol.querySelector(`li[data-id="${CSS.escape(e.id)}"]`);
      if (li) cibles.push(li);
    }
    const maintenant = actuelles.enCours && actuelles.enCours !== avant.enCours && ol.querySelector('.encours .phrase');
    if (maintenant) cibles.push(maintenant);
    if (!cibles.length) return;
    couper();
    signaux.current = cibles.map((c) => ecrire(c, { duree: DUREES.signal, texte: true }));
  }, [actuelles, couper]);
  useLayoutEffect(() => couper, [couper]);

  return (
    <>
      <div className="echos-tete">
        <span className="etiquette">{compact ? 'Activités' : 'Activité'}</span>
        <span className="liens-tete">
          {toutVoir && <button type="button" aria-haspopup="dialog" onClick={toutVoir}>Tout voir</button>}
          {!donnees && <button type="button" className="admin-seul" aria-haspopup="dialog" title="Journal technique de tout le pipeline" onClick={() => setVue('journal')}>Journal</button>}
          {liens}
        </span>
      </div>
      {!compact && <Tuiles bilan={bilan} masquees={masquees} basculer={basculer} label="Bilan du jour : chaque tuile montre ou cache sa sorte dans le fil" />}
      {erreur && <p className="avis-activite" role="alert">{erreur}</p>}
      <ol ref={filRef} className="fil-actions" aria-label="Dernières actions, la plus récente en bas">
        {enCours && (
          <li className="encours">
            <button type="button" className={`ouvre-li${surMaintenant ? '' : ' admin-seul'}`} aria-label="Ouvrir En direct" title="En direct"
              onClick={surMaintenant ?? (() => ouvrirIllusion('offres?panneau=direct'))} />
            <p className="etiquette">Maintenant</p>
            <p className="phrase">{enCours}</p>
          </li>
        )}
        {fil.map((e) =>
          'jour' in e ? (
            <li key={e.id} className="jour etiquette">{e.jour}</li>
          ) : (
            !masquees.includes(e.sorte) && (
              <li key={e.id} data-id={e.id} className={e.sorte}>
                <p className="etiquette">{e.heure} · {NOMS[e.sorte]}</p>
                <p className="phrase">{e.phrase}</p>
              </li>
            )
          ),
        )}
      </ol>
      {vue === 'historique' && <Historique fermer={() => setVue(null)} />}
      {vue === 'journal' && <Journal fermer={() => setVue(null)} />}
    </>
  );
}

// Fenêtre flottante dans .ov pour échapper à la découpe du verre
function Flottante({ titre, admin, fermer, children }: { titre: string; admin?: boolean; fermer: () => void; children: React.ReactNode }) {
  const [hote, setHote] = useState<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const boite = useRef<HTMLElement>(null);
  // Dans la racine de la page : thème et jetons la suivent
  useEffect(() => setHote(document.querySelector<HTMLElement>('.ov')), []);
  useEffect(() => {
    // Capturé sur la fenêtre : Échap ferme cette fenêtre avant le panneau
    const echap = (e: KeyboardEvent) => {
      // Une confirmation ouverte au-dessus prend Échap pour elle seule
      if (e.key !== 'Escape' || document.querySelector('dialog:modal')) return;
      e.stopPropagation();
      fermer();
    };
    window.addEventListener('keydown', echap, true);
    return () => window.removeEventListener('keydown', echap, true);
  }, [fermer]);
  const saisir = (e: React.PointerEvent) => {
    if (!hote || !boite.current || (e.target as HTMLElement).closest('button')) return;
    const r = boite.current.getBoundingClientRect(), o = hote.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const bouger = (m: PointerEvent) => setPos({
      x: Math.min(Math.max(m.clientX - dx - o.left, 0), o.width - r.width),
      y: Math.min(Math.max(m.clientY - dy - o.top, 0), o.height - 40),
    });
    const lacher = () => {
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
      window.removeEventListener('pointercancel', lacher);
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
    window.addEventListener('pointercancel', lacher);
  };
  if (!hote) return null;
  return createPortal(
    <Verre as="section" ref={boite} className="flottante activite-flottante" role="dialog" aria-label={titre} style={pos ? { left: pos.x, top: pos.y, right: 'auto' } : undefined}>
      <header className="f-barre" onPointerDown={saisir}>
        <span className="f-poignee" aria-hidden="true" />
        <h2 className="f-titre">{titre}{admin && <MarqueAdmin />}</h2>
        <BoutonFermer titre="Fermer" label={`Fermer ${titre}`} onClick={fermer} />
      </header>
      <div className="f-corps">{children}</div>
    </Verre>,
    hote,
  );
}

// « Tout voir » : l'historique par jour sur la période, filtré par sorte
function Historique({ fermer }: { fermer: () => void }) {
  const [jours, setJours] = useState(6);
  const [lu, setLu] = useState<Evenement[] | null>(null);
  const [erreur, setErreur] = useState('');
  const [masquees, setMasquees] = useState<Sorte[]>([]);
  useSondage(async () => {
    try {
      setLu((await appeler<ReponseActivite>(adresseActivite(jours, 500))).fil);
      setErreur('');
    } catch (e) {
      setErreur(message(e));
    }
  }, 5000, true, jours);
  const comptes = Object.fromEntries(SORTES.map((s) => [s.sorte, 0])) as Record<Sorte, number>;
  (lu ?? []).forEach((e) => (comptes[e.sorte] += e.nombre));
  const parJour: { jour: string; lignes: Evenement[] }[] = [];
  (lu ?? []).filter((e) => !masquees.includes(e.sorte)).forEach((e) => {
    const jour = nomDuJour(new Date(e.quand));
    if (parJour.at(-1)?.jour !== jour) parJour.push({ jour, lignes: [] });
    parJour.at(-1)!.lignes.push(e);
  });

  return (
    <Flottante titre="Activité · historique" fermer={fermer}>
      <div className="histo-filtres" role="group" aria-label="Période">
        {PERIODES.map((p) => (
          <button key={p.jours} type="button" className={`filtre${p.jours === jours ? ' actif' : ''}`} aria-pressed={p.jours === jours} onClick={() => { setJours(p.jours); setLu(null); }}>{p.nom}</button>
        ))}
      </div>
      <Tuiles bilan={comptes} masquees={masquees} label="Sortes montrées dans l'historique"
        basculer={(s) => setMasquees((m) => (m.includes(s) ? m.filter((x) => x !== s) : [...m, s]))} />
      {erreur && <p className="avis-activite" role="alert">{erreur}</p>}
      {lu === null && !erreur && <p className="texte-f">Lecture…</p>}
      {lu !== null && !parJour.length && <p className="texte-f">Aucune action sur cette période.</p>}
      {parJour.map((j) => (
        <section key={j.jour} className="histo-jour" aria-label={j.jour}>
          <h3 className="etiquette">{j.jour}</h3>
          <ol className="liste-histo">
            {j.lignes.map((e) => (
              <li key={e.id} className={e.sorte}>
                <span className="h">{heure(new Date(e.quand))}</span>
                <span className="s">{NOMS[e.sorte]}</span>
                <span className="p">{phrase(e)}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </Flottante>
  );
}

// Journal technique du pipeline, relu toutes les 5 s, le plus récent en haut
function Journal({ fermer }: { fermer: () => void }) {
  const [lignes, setLignes] = useState<string[] | null>(null);
  const [erreur, setErreur] = useState('');
  useSondage(async () => {
    try {
      setLignes((await appeler<{ journal: string[] }>('/pipeline')).journal);
      setErreur('');
    } catch (e) {
      setErreur(message(e));
    }
  }, 5000);
  return (
    <Flottante titre="Journal technique" admin fermer={fermer}>
      {erreur && <p className="avis-activite" role="alert">{erreur}</p>}
      {lignes !== null && !lignes.length && <p className="texte-f">Rien au journal pour l&apos;instant.</p>}
      <ol className="journal-lignes" aria-label="Lignes du journal, la plus récente en haut">
        {(lignes ?? []).map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}
      </ol>
    </Flottante>
  );
}
