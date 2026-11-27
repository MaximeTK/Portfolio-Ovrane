'use client';

import './accueil.css';
import { useEffect, useState } from 'react';
import { useLogiciel } from '@/features/logiciel/pont';
import { appeler } from '../../api';
import { CorpsActivite } from '../../activite/Activite';
import { PageDock } from '../../activite/PageDock';
import { Fenetre } from '../../dock/Dock';
import type { DefFenetre } from '../../dock/moteur';
import { Action } from '../../elements/Action';
import { useAvis } from '../../elements/Avis';
import { heure, jourMois } from '../../elements/format';
import { ICONES } from '../../elements/icones';
import { ouvrirIllusion } from '../../partage/LienIllusion';
import { useGeste } from '../commun';
import type { ProprietesPage } from '../liste';
import { Tuiles, type Tuile } from '../offres';

type Entretien = { offre_cle: string; employeur: string; poste: string; quand: string; confirme_le: string };
type Tableau = {
  file: boolean; manques: string[]; etapes: Record<string, number>;
  prets: number; semaine: number[]; entretiens: Entretien[];
};

// Ce qui manque au compte : son nom, puis la page où il se remplit
const MANQUES: Record<string, [string, string]> = {
  profil: ['profil de CV', 'profil'], recherche: ['profil de recherche', 'recherche'],
  identifiants: ['identifiants', 'jobboards'], mail: ['mail', 'reglages'],
};
// Les tuiles d'Offres qui attendent l'utilisateur
const TUILES: Tuile[] = [
  { passe: { cle: 'A_REPONDRE', libelle: 'À répondre' }, libelle: 'À répondre', classe: 't-arep' },
  { passe: { cle: 'ENTRETIEN', libelle: 'Entretien' }, libelle: 'Entretien', classe: 't-entretien' },
  { passe: { cle: 'A_LA_MAIN', libelle: 'À la main' }, libelle: 'À la main', classe: 't-faire' },
  { passe: { cle: 'ECHEC', libelle: 'Échecs' }, libelle: 'Échecs', classe: 't-rouge' },
];
const PROFIL: Tuile = { passe: { cle: 'profil', libelle: 'À compléter' }, libelle: 'À compléter', classe: 't-orange' };

// Une seule fenêtre : sans minimum de largeur, elle tient au téléphone
const TAILLES: Record<string, DefFenetre> = { tableau: { mini: [0, 240] } };

// Tableau de bord en une fenêtre : file, à faire, fil, semaine, entretiens
export default function PageAccueil(_: ProprietesPage) {
  const oeil = useLogiciel((s) => s.etat?.etat);
  const [lu, setLu] = useState<Tableau | null>(null);
  const [tour, setTour] = useState(0);
  // Relu toutes les 8 s, après un geste, et dès que l'œil du logiciel change
  useEffect(() => {
    let actif = true;
    const lire = () => {
      const minuit = new Date();
      minuit.setHours(0, 0, 0, 0);
      // Un serveur pas encore relancé ne rend que la file et les manques : le reste vaut zéro
      void appeler<Partial<Tableau>>(`/tableau?jour=${encodeURIComponent(minuit.toISOString())}`)
        .then((t) => actif && setLu({ file: false, manques: [], etapes: {}, prets: 0, semaine: [0, 0, 0, 0, 0, 0, 0], entretiens: [], ...t }))
        .catch(() => undefined);
    };
    lire();
    const minuteur = window.setInterval(lire, 8000);
    return () => {
      actif = false;
      clearInterval(minuteur);
    };
  }, [oeil, tour]);
  return (
    <PageDock id="accueil" principal="tableau" arbre={{ id: 'tableau' }} fenetres={TAILLES}>
      <Fenetre id="tableau" aria-label="Tableau de bord" titre="Tableau de bord">
        {/* La file d'abord ; la grille place les cases selon la largeur */}
        <div className="tb-grille">
          <section className="tb-case" data-case="file">
            <h3 className="tb-titre">File de candidatures</h3>
            <File lu={lu} relire={() => setTour((t) => t + 1)} />
          </section>
          <section className="tb-case" data-case="afaire">
            <h3 className="tb-titre">À faire</h3>
            <AFaire lu={lu} />
          </section>
          <section className="tb-case" data-case="activites" aria-label="Activités">
            <div className="echos"><CorpsActivite compact /></div>
          </section>
          <section className="tb-case" data-case="semaine">
            <h3 className="tb-titre">Cette semaine</h3>
            <Semaine lu={lu} />
          </section>
          <section className="tb-case" data-case="entretiens">
            <h3 className="tb-titre">Entretiens</h3>
            <Entretiens lu={lu} />
          </section>
        </div>
      </Fenetre>
    </PageDock>
  );
}

// Les offres prêtes, la file et le profil, puis Rejoindre ou Quitter la file
function File({ lu, relire }: { lu: Tableau | null; relire: () => void }) {
  const { dire, vue } = useAvis();
  const { occupe, geste } = useGeste((t) => dire(t, true));
  const dans = !!lu?.file;
  const manques = lu?.manques ?? [];
  // Rejoindre la file confie le navigateur : aucune autorisation à part
  const basculer = () => geste(() => appeler(dans ? '/candidatures/ecoute/arreter' : '/candidatures/ecoute', { methode: 'POST' }), relire);
  const etats: [boolean, string][] = [
    [dans, dans ? 'Dans la file' : 'Hors de la file'],
    [!!lu && !manques.length, manques.length ? `À compléter : ${manques.map((m) => MANQUES[m]?.[0] ?? m).join(', ')}` : 'Profil complet'],
  ];
  return (
    <section className="tb-file">
      <p className="tb-chiffre">
        <b>{lu ? lu.prets.toLocaleString('fr-FR') : '—'}</b>
        <span>{lu?.prets === 1 ? 'offre prête à partir' : 'offres prêtes à partir'}</span>
      </p>
      <ul className="tb-etats">
        {etats.map(([oui, texte]) => (
          <li key={texte} className={oui ? 'oui' : undefined}><span className="carre" aria-hidden="true" />{texte}</li>
        ))}
      </ul>
      <Action plein iconeApres={ICONES.fleche} disabled={occupe} onClick={() => void basculer()}>
        {dans ? 'Quitter la file' : 'Rejoindre la file'}
      </Action>
      {vue}
    </section>
  );
}

// Les tuiles d'Offres en attente ; chacune ouvre Offres sur elle-même
function AFaire({ lu }: { lu: Tableau | null }) {
  const manques = lu?.manques ?? [];
  const n = (cle: string) => (cle === 'profil' ? manques.length : lu?.etapes[cle] ?? 0);
  // Comme dans Offres : le nombre des Échecs prend sa couleur
  const tuiles = [...TUILES, ...(manques.length ? [PROFIL] : [])].map((t) => (t.passe.cle === 'ECHEC' && n('ECHEC') ? { ...t, classe: 't-rouge urgent' } : t));
  return (
    <Tuiles tuiles={tuiles} label="À faire" passe="" groupeActif={false} compte={(p) => n(p.cle)}
      choisir={(cle) => ouvrirIllusion(cle === 'profil' ? MANQUES[manques[0]]?.[1] ?? 'profil' : `offres?etape=${cle}`)} />
  );
}

// Les envois des sept derniers jours, aujourd'hui éclairé
function Semaine({ lu }: { lu: Tableau | null }) {
  const jours = lu?.semaine ?? [0, 0, 0, 0, 0, 0, 0];
  const total = jours.reduce((a, b) => a + b, 0), max = Math.max(1, ...jours);
  return (
    <section className="tb-semaine">
      <p className="tb-chiffre">
        <b>{lu ? total.toLocaleString('fr-FR') : '—'}</b>
        <span>{total === 1 ? 'candidature envoyée en 7 jours' : 'candidatures envoyées en 7 jours'}</span>
      </p>
      <ol className="tb-barres" aria-label="Envois par jour">
        {jours.map((nombre, i) => {
          const d = new Date();
          d.setDate(d.getDate() - 6 + i);
          return (
            <li key={i} className={i === 6 ? 'auj' : undefined} title={`${d.toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: '2-digit' })} : ${nombre}`}>
              <i style={{ '--h': nombre / max } as React.CSSProperties} />
              <span>{d.toLocaleDateString('fr-FR', { weekday: 'narrow' })}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// Le jour d'un entretien à l'heure du poste : « Demain 10:00 », « Jeudi 27/11 »
function jourEntretien(q: string) {
  const d = new Date(q.length <= 10 ? `${q}T00:00` : q);
  const ecart = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  const jour = ecart === 0 ? "Aujourd'hui" : ecart === 1 ? 'Demain' : d.toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: '2-digit' });
  const libelle = jour.charAt(0).toUpperCase() + jour.slice(1);
  return q.length <= 10 ? libelle : `${libelle} ${heure(d)}`;
}

// Les entretiens confirmés, le prochain d'abord ; un clic ouvre Offres sur eux
function Entretiens({ lu }: { lu: Tableau | null }) {
  const liste = lu?.entretiens ?? [], reste = (lu?.etapes.ENTRETIEN ?? 0) - liste.length;
  if (lu && !liste.length) return <p className="vide-liste">Aucun entretien prévu.</p>;
  return (
    <ul className="tb-entretiens">
      {liste.map((e) => (
        <li key={e.offre_cle}>
          <button type="button" onClick={() => ouvrirIllusion('offres?etape=ENTRETIEN')}>
            <span className="tb-quand">{e.quand ? jourEntretien(e.quand) : `Confirmé le ${jourMois(e.confirme_le)}`}</span>
            <span className="tb-qui">{[e.employeur, e.poste].filter(Boolean).join(' · ') || 'Entretien'}</span>
          </button>
        </li>
      ))}
      {reste > 0 && <li className="tb-autres">+{reste} {reste > 1 ? 'autres' : 'autre'}</li>}
    </ul>
  );
}
