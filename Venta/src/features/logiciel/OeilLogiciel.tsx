'use client';

import { useEffect, useRef, useState } from 'react';
import { Confirmer } from '@/features/illusion/dock/Panneau';
import { ABSENT, pont, poser, useLogiciel, type EtatLogiciel } from './pont';
import './oeil.css';

// Les états de l'œil, ceux de l'icône près de l'horloge ; « clic » : où il mène
const ETATS = {
  connexion: { couleur: '#333333', libelle: 'Connexion au serveur…', trait: 'o-dort', oeil: '', regard: '', lueur: false, clic: null },
  pret: { couleur: '#93F4FF', libelle: 'Prêt', trait: '', oeil: 'o-appel', regard: '', lueur: true, clic: 'marche' },
  marche: { couleur: '#ffffff', libelle: 'En marche', trait: '', oeil: '', regard: 'o-regard', lueur: true, clic: 'pret' },
  attente: { couleur: '#FFF58D', libelle: "En attente d'offres", trait: '', oeil: 'o-souffle', regard: '', lueur: true, clic: 'pret' },
  erreur: { couleur: '#FF4B4B', libelle: 'Serveur injoignable', trait: '', oeil: '', regard: '', lueur: true, clic: null },
} as const;
// La mise à jour passe avant le pipeline : orange au téléchargement, puis vert
const MAJ = {
  en_cours: { couleur: '#FFAE45', libelle: 'Mise à jour…' },
  finie: { couleur: '#CEFF54', libelle: 'Mise à jour terminée, redémarrage…' },
} as const;
const FLASH_MS = 3200;
const HEXA = '0,-60.3 37.8,-31.6 37.8,31.6 0,60.3 -37.8,31.6 -37.8,-31.6';
const DETAIL_PROFIL =
  "Profil identique : tous vos cookies, sessions comprises, et votre historique sont copiés ; vos sites vous reconnaissent. Un site peut vous déconnecter s'il voit votre session ailleurs. Mots de passe et cartes restent chez vous.";

type Cle = keyof typeof ETATS;
type Maj = (typeof MAJ)[keyof typeof MAJ];
type Vu = Pick<EtatLogiciel, 'etat'> & Partial<EtatLogiciel>;

const animations = (o: Element, nom: string) => o.getAnimations().filter((a) => (a as CSSAnimation).animationName === nom);

// L'œil du logiciel dans l'en-tête : couleurs, ondes et clic de sa fenêtre
export function OeilLogiciel() {
  const bouton = useRef<HTMLButtonElement>(null);
  const statut = useRef<HTMLSpanElement>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [refus, setRefus] = useState('');
  // Mémoire d'un passage à l'autre, comme les variables de la page locale
  const memoire = useRef({ etat: 'connexion' as Cle, envois: null as number | null, flashJusqua: 0, dortDes: 0, rx: 0, ry: 0, majVue: null as Maj | null });

  useEffect(() => {
    const b = bouton.current;
    if (!b) return;
    const s = memoire.current;
    const q = (nom: string) => b.querySelector<SVGElement>(`[data-o="${nom}"]`)!;
    // Applique l'état reçu du logiciel : couleur, animation, libellé et action
    const appliquer = (vu: Vu) => {
      const avant = s.etat;
      s.etat = vu.etat in ETATS ? vu.etat : 'connexion';
      // Le gris d'une tentative arrive en 200 ms ; son clignotement attend la fin
      if (s.etat === 'connexion' && avant !== 'connexion') s.dortDes = Date.now() + 200;
      const e = ETATS[s.etat];
      const maj = vu.maj === 'en_cours' || vu.maj === 'finie' ? MAJ[vu.maj] : null;
      const ondes = q('ondes');
      // Au passage au vert, le logo bat une fois, à la taille du survol
      if (maj === MAJ.finie && s.majVue !== maj) {
        b.animate([{ offset: 0.5, transform: 'scale(1.05)' }], { duration: 500, easing: 'ease-in-out' });
        // Plus d'onde nouvelle : celles en route finissent, puis le logiciel redémarre
        const enRoute: Promise<unknown>[] = [];
        for (const o of ondes.querySelectorAll('.o-onde')) {
          for (const a of animations(o, 'oeil-entrante')) {
            const tour = a.effect?.getComputedTiming().currentIteration;
            a.effect?.updateTiming({ iterations: tour == null ? 0 : tour + 1 });
            enRoute.push(a.finished.catch(() => null));
          }
        }
        void Promise.all(enRoute).then(() => pont()).then((api) => api.ondes_finies()).catch(() => undefined);
      }
      s.majVue = maj;
      if (s.envois !== null && vu.envois !== undefined && vu.envois > s.envois && s.etat === 'marche') s.flashJusqua = Date.now() + FLASH_MS;
      s.envois = vu.envois ?? null;
      const flash = !maj && s.etat === 'marche' && Date.now() < s.flashJusqua;
      const trait = maj ? '' : `${Date.now() < s.dortDes ? '' : e.trait}${flash ? ' o-flash' : ''}`.trim();
      for (const id of ['exterieur', 'interieur']) {
        const p = q(id);
        const cible = maj ? maj.couleur : e.couleur;
        // Le gris qui respire est une animation : la couleur part de celle affichée
        const depart = p.classList.contains('o-dort') && !trait.split(' ').includes('o-dort') ? getComputedStyle(p).stroke : null;
        p.style.stroke = cible;
        p.setAttribute('class', [id === 'exterieur' ? 'o-ext' : '', trait, maj || e.lueur ? 'o-lueur' : ''].filter(Boolean).join(' '));
        // L'orange passe au vert en 200 ms, le rouge au gris d'une tentative aussi
        p.style.transition = `${id === 'exterieur' ? 'transform .15s ease-out, ' : ''}stroke ${depart ? '0s' : maj || s.etat === 'connexion' ? '.2s' : '.5s'}`;
        if (depart) p.animate([{ stroke: depart }, { stroke: cible }], { duration: 200, easing: 'ease' });
      }
      q('corps').setAttribute('class', maj ? '' : e.oeil);
      const pupille = q('pupille');
      pupille.setAttribute('class', maj ? '' : e.regard);
      pupille.style.transform = s.etat === 'pret' && !maj ? `translate(${s.rx}px, ${s.ry}px) scale(.25)` : 'scale(.25)';
      // Pendant le téléchargement, le logo à demi éteint se rallume par le bas
      const telecharge = vu.maj === 'en_cours';
      const part = Math.max(0, Math.min(100, vu.progression || 0)) / 100;
      q('fond').style.opacity = telecharge ? '.5' : '';
      q('plein').style.display = telecharge ? '' : 'none';
      // La lueur déborde du logo d'environ 20 : la découpe la garde dessous
      const haut = 67.3 - 134.6 * part - (part >= 1 ? 20 : 0), bas = part > 0 ? 87.3 : 67.3;
      q('niveau').style.setProperty('y', `${haut}px`);
      q('niveau').style.height = `${bas - haut}px`;
      // Au vert, les ondes entrantes déjà lancées restent pour finir leur course
      const finir = vu.maj === 'finie' && ondes.getAttribute('class') === 'o-entrantes';
      const classe = telecharge || finir ? 'o-entrantes' : flash ? 'o-actives' : '';
      const envoi = classe === 'o-actives' && ondes.getAttribute('class') !== 'o-actives';
      ondes.setAttribute('class', classe);
      // Les ondes d'un envoi ont tourné cachées : elles repartent de zéro
      if (envoi) for (const o of ondes.querySelectorAll('.o-onde')) for (const a of animations(o, 'oeil-onde')) a.currentTime = 0;
      ondes.style.stroke = (telecharge || finir) && maj ? maj.couleur : '';
      const libelle = maj ? maj.libelle : flash ? 'Candidature envoyée' : vu.libelle || e.libelle;
      // Serveur injoignable : le temps avant la prochaine tentative, faite seule
      const attente = s.etat === 'erreur' && !maj ? vu.relance_dans || 0 : 0;
      const decompte = attente ? `Reconnexion dans ${attente >= 60 ? `${Math.floor(attente / 60)} min ${String(attente % 60).padStart(2, '0')}` : `${attente} sec`}` : '';
      const action = maj ? maj.libelle : decompte || (e.clic === null ? 'Connexion en cours' : e.clic === 'marche' ? 'Démarrer' : 'Arrêter');
      // Pendant une tentative ou serveur injoignable, le logo n'est pas cliquable
      b.classList.toggle('o-inerte', !maj && e.clic === null);
      const titre = libelle === action ? action : `${libelle} · ${action}`;
      b.setAttribute('aria-label', titre);
      b.title = titre;
      b.setAttribute('aria-disabled', String(e.clic === null || !!maj));
      if (statut.current && statut.current.textContent !== libelle) statut.current.textContent = libelle;
    };
    const voir = ({ etat, absent }: { etat: EtatLogiciel | null; absent: boolean }) =>
      appliquer(absent ? { etat: 'erreur', envois: s.envois ?? undefined } : etat ?? { etat: 'connexion' });
    voir(useLogiciel.getState());
    return useLogiciel.subscribe(voir);
  }, []);

  // Prêt, l'œil suit la souris comme sur le portfolio
  useEffect(() => {
    const suivre = (ev: MouseEvent) => {
      const s = memoire.current, b = bouton.current;
      if (s.etat !== 'pret' || !b) return;
      const r = b.getBoundingClientRect();
      const portee = r.width * 1.3 || 1;
      const dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2);
      s.rx = Math.min(Math.abs(dx) / portee, 1) * 9 * Math.sign(dx);
      s.ry = Math.min(Math.abs(dy) / portee, 1) * 18 * Math.sign(dy);
      b.querySelector<SVGElement>('[data-o="pupille"]')!.style.transform = `translate(${s.rx}px, ${s.ry}px) scale(.25)`;
    };
    window.addEventListener('mousemove', suivre);
    return () => {
      window.removeEventListener('mousemove', suivre);
      clearTimeout(minuteur.current);
    };
  }, []);

  // Un refus du serveur se lit sous l'œil six secondes ; l'œil garde son état
  const cliquer = async () => {
    const s = memoire.current;
    if (ETATS[s.etat].clic === null || s.majVue) return;
    try {
      const vu = await (await pont()).basculer();
      await poser(() => vu);
      setRefus(vu.erreur ?? '');
      clearTimeout(minuteur.current);
      if (vu.erreur) minuteur.current = setTimeout(() => setRefus(''), 6000);
    } catch {
      useLogiciel.setState({ absent: true });
    }
  };

  return (
    <div className="oeil-hote">
      <button ref={bouton} type="button" className="oeil-l o-inerte" aria-label="Connexion en cours" title="Connexion en cours" aria-disabled="true" onClick={cliquer}>
        <svg viewBox="-50 -60.3 100 120.6" width="24" height="29" fill="none" aria-hidden="true" style={{ overflow: 'visible' }}>
          <defs>
            <filter id="oeil-lueur" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur in="SourceGraphic" stdDeviation="6.5" result="flou" />
              <feMerge>
                <feMergeNode in="flou" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <clipPath id="oeil-remplissage">
              <rect data-o="niveau" x="-80" y="67.3" width="160" height="0" />
            </clipPath>
            <mask id="oeil-hors-logo" maskUnits="userSpaceOnUse" x="-1000" y="-1000" width="2000" height="2000">
              <rect x="-1000" y="-1000" width="2000" height="2000" fill="#fff" />
              <polygon points={HEXA} fill="#000" stroke="#000" strokeWidth="13" />
            </mask>
          </defs>
          {/* Les ondes passent sous le logo : le masque les efface sur sa surface */}
          <g data-o="ondes" mask="url(#oeil-hors-logo)">
            <polygon className="o-onde" points={HEXA} />
            <polygon className="o-onde o-b" points={HEXA} />
            <polygon className="o-onde o-c" points={HEXA} />
          </g>
          <g data-o="fond">
            <g id="oeil-corps" data-o="corps">
              <polygon data-o="exterieur" className="o-ext o-dort" points={HEXA} strokeWidth="13" style={{ stroke: '#333' }} />
              <g data-o="pupille" style={{ transform: 'scale(.25)' }}>
                <polygon data-o="interieur" className="o-dort" points="0,-67 42,-35 42,35 0,67 -42,35 -42,-35" strokeWidth="40" style={{ stroke: '#333', transition: 'stroke .5s' }} />
              </g>
            </g>
          </g>
          <use data-o="plein" href="#oeil-corps" clipPath="url(#oeil-remplissage)" style={{ display: 'none' }} />
        </svg>
      </button>
      <span ref={statut} className="sr-only" role="status" />
      {refus && (
        <span role="alert" className="oeil-refus">
          {refus}
        </span>
      )}
    </div>
  );
}

// La proposition unique de la page locale, posée dans la page d'Illusion
export function PropositionProfil() {
  // Proposée une seule fois, prêt et connecté, avant le premier navigateur piloté
  const proposer = useLogiciel((s) => {
    const v = s.etat;
    return !!v && !s.absent && v.profil.proposer && !v.maj && v.etat === 'pret' && !v.besoin_connexion;
  });
  const navigateur = useLogiciel((s) => s.etat?.profil.navigateur || 'de navigateur');
  const [erreur, setErreur] = useState('');
  if (!proposer) return null;
  // Écartée aussitôt ; un relevé parti avant le choix ne la ramène pas
  const ecarter = (mode?: string) => (e: EtatLogiciel) => ({ ...e, profil: { ...e.profil, proposer: false, mode: mode ?? e.profil.mode } });
  return (
    <Confirmer question={`Partir de votre profil ${navigateur} ?`} action="Copier" annuler="Non merci"
      detail={<>{DETAIL_PROFIL}{erreur && <span role="alert" style={{ display: 'block', marginTop: 8, color: 'var(--erreur)' }}>{erreur}</span>}</>}
      onAnnuler={() => void poser(ecarter(), pont().then((api) => api.ignorer_profil())).catch(() => undefined)}
      onConfirmer={async () => {
        setErreur('');
        // L'alignement copie les cookies : quelques secondes, le bouton attend
        try {
          const rendu = await (await pont()).choisir_profil('identique');
          if (rendu.ok) await poser(ecarter('identique'));
          else setErreur(rendu.erreur || 'Profil inchangé');
        } catch (e) {
          setErreur(e instanceof Error && e.message ? e.message : ABSENT);
        }
      }} />
  );
}
