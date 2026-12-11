'use client';

import './hub.css';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Verre } from '@/features/fenetres/Verre';
import { lireApparence } from '@/features/illusion/apparence';
import { PC } from '@/features/illusion/dock/mode';
import { ICONES, LOGO_PROMPT } from '@/features/illusion/elements/icones';
import { mouvementReduit } from '@/features/illusion/partage/glyphes';
import { partiesIllusion, useUIStore, vueIllusion } from '@/lib/uiStore';
import { useBandeActive } from './BandeLogiciel';
import { useHub, type PhaseHub } from './contexte';
import { OeilLogiciel } from './OeilLogiciel';

type Logo = { vb: string; trait: number; d: string[]; masques?: string[] };
// Les logos des briques (Figma 1019-2), tracés au trait
const LOGOS: Record<string, Logo> = {
  illusion: { vb: '0 0 325.934 274.525', trait: 30.72, d: ['M9.4632 262.426L112.954 181.479V19.5844', 'M316.471 262.426L212.98 181.479V19.5844', 'M163.063 262.272V161.894V0'] },
  paria: {
    vb: '0 0 443.631 469.8', trait: 81, masques: ['hub-los-a', 'hub-los-b'],
    d: ['M443.631 170.996L235.477 0L284.651 170.996L235.477 469.8L443.631 170.996Z', 'M0 170.996L208.154 0L158.98 170.996L208.154 469.8L0 170.996Z'],
  },
  musique: {
    vb: '0 0 363.411 417.986', trait: 46.475,
    d: ['M181.715 132.492L23.2578 40.3856V293.998', 'M181.715 132.492L234.255 163.032V383.768', 'M181.715 132.492L340.173 40.3853V417.985', 'M181.715 132.492L129.177 163.031V338.279'],
  },
  drive: {
    vb: '0 0 432.214 475.872', trait: 46.475,
    d: ['M367.602 147.826L215.895 29.4863L64.605 147.82', 'M367.602 147.826L372.886 151.948V396.872', 'M367.602 147.826L417.897 108.486', 'M367.602 147.826L261.331 230.948V475.872',
      'M64.605 147.82L59.3278 151.948V396.872', 'M64.605 147.82L14.3165 108.486', 'M64.605 147.82L170.883 230.948V475.872'],
  },
  video: { vb: '0 0 424 508', trait: 46.475, d: ['M62.0234 23.2373H379.398L62.0234 477.206', 'M361.566 23.8205H44.5999L361.566 477.206', 'M211.598 507.206V355.349V110.426'] },
  prompt: LOGO_PROMPT,
};
// En hauteurs d'œil : une rangée sous lui, Illusion au centre ; d, le délai
// Prompt, réservée aux admins, ferme la rangée à droite
const BRIQUES = ([
  ['illusion', 'Système Illusion', 0, 0.85, 0],
  ['paria', 'Système Paria', -0.8, 0.85, 50],
  ['musique', 'Musique', -1.6, 0.85, 100],
  ['drive', 'Drive', 0.8, 0.85, 50],
  ['video', 'Video', 1.6, 0.85, 100],
  ['prompt', 'Prompt', 2.4, 0.85, 150],
] as const).map(([cle, nom, x, y, d]) => (
  // Elles sortent de l'œil vers leur place
  { cle, nom, ouverte: cle === 'illusion' || cle === 'prompt', style: { '--x': x, '--y': y, '--sx': 0.45 * x, '--sy': 0.45 * y, '--d': d } as CSSProperties }
));
const SANS_PROMPT = BRIQUES.filter((b) => b.cle !== 'prompt');
const HEXA = '0,-61.07 37.8,-31.51 37.8,31.51 0,61.07 -37.8,31.51 -37.8,-31.51';
const DANS = 'ph-ok ph-fond ph-illusion';
// Fenêtres posées, le logo du centre passe à la barre ; au retour, plus de logo
const SANS_LOGO = `${DANS} ph-sans-logo`;
const PHASES: Record<PhaseHub, string> = {
  ok: 'ph-ok', fond: 'ph-ok ph-fond', hub: 'ph-ok ph-fond ph-hub', ouvre: 'ph-ok ph-fond ph-hub ph-ouvre',
  barre: DANS, fenetres: DANS, colle: DANS, passe: SANS_LOGO, brique: SANS_LOGO,
  ecarte: SANS_LOGO, ferme: SANS_LOGO, depart: SANS_LOGO, retour: 'ph-ok ph-fond ph-retour ph-sans-logo', efface: 'ph-ok ph-fond ph-retour ph-efface',
};
// Étapes minutées de l'entrée et du retour : la suivante, après combien de ms
const SUITE: Partial<Record<PhaseHub, [PhaseHub, number]>> = {
  barre: ['fenetres', 550], fenetres: ['colle', 400], colle: ['passe', 360],
  ecarte: ['ferme', 360], ferme: ['depart', 360], depart: ['retour', 400], retour: ['efface', 780], efface: ['hub', 450],
};

function Trace({ cle, vu }: { cle: string; vu?: boolean }) {
  const l = LOGOS[cle];
  return (
    <svg viewBox={l.vb} fill="none" stroke="currentColor" aria-hidden="true" className={vu ? 'vu' : undefined}>
      {l.d.map((d, i) => <path key={d} d={d} strokeWidth={l.trait} pathLength={1} mask={l.masques ? `url(#${l.masques[i]})` : undefined} />)}
    </svg>
  );
}

// Le hub du logiciel : l'œil au centre, les briques autour ; Illusion s'y ouvre
export function Hub({ pret, panne, charge }: { pret: boolean; panne: boolean; charge: boolean }) {
  const phase = useHub((s) => s.phase);
  const bande = useBandeActive();
  const [survol, setSurvol] = useState('');
  const [gris, setGris] = useState(true);
  const [bat, setBat] = useState(false);
  const [menu, setMenu] = useState(false);
  const racine = useRef<HTMLDivElement>(null);
  const comete = useRef<SVGPolygonElement>(null);
  const briques = useUIStore((s) => s.compteIllusion?.admin) ? BRIQUES : SANS_PROMPT;
  // Hors du hub, ses briques ne se prennent pas et l'œil n'est pas là
  const ailleurs = phase !== 'ok' && phase !== 'fond' && phase !== 'hub';
  // Ouverte, la brique garde son logo au centre jusqu'au retour au hub ; en panne, l'œil
  const montre = panne && !ailleurs ? '' : survol;

  useLayoutEffect(() => {
    // Le noir s'ouvre depuis l'œil jusqu'à couvrir les coins de l'écran
    const W = window.innerWidth, H = window.innerHeight;
    const k = Math.max(W / 2 / 37.8, (H / 2 + (28.7 / 37.8) * (W / 2)) / 60.3) * 1.18;
    racine.current?.style.setProperty('--ms-fin', `${Math.round(k * 140)}px`);
    // La comète repart où la page locale l'a laissée : même horloge
    comete.current?.style.setProperty('stroke-dashoffset', String(-(Date.now() % 1250) / 1250));
  }, []);

  // Tant que tout se charge, la comète tourne au rythme de la page locale
  useEffect(() => {
    if (charge || mouvementReduit()) return;
    let image = 0;
    const tourner = () => {
      comete.current?.style.setProperty('stroke-dashoffset', String(-(Date.now() % 1250) / 1250));
      image = requestAnimationFrame(tourner);
    };
    image = requestAnimationFrame(tourner);
    return () => cancelAnimationFrame(image);
  }, [charge]);

  // Tout chargé : la comète boucle, l'œil s'allume, le fond s'ouvre, puis le hub
  useEffect(() => {
    if (!charge || useHub.getState().phase !== 'ok') return;
    const reduit = mouvementReduit();
    let t: number[] = [];
    // Après une image peinte : la comète se voit toujours avant l'œil allumé
    const image = requestAnimationFrame(() => {
      t = [
        window.setTimeout(() => {
          setGris(false);
          setBat(!reduit);
        }, reduit ? 0 : 350),
        window.setTimeout(() => setBat(false), reduit ? 0 : 1350),
        window.setTimeout(() => useHub.setState({ phase: 'fond' }), reduit ? 0 : 550),
        window.setTimeout(() => useHub.setState({ phase: 'hub' }), reduit ? 0 : 2900),
      ];
    });
    return () => {
      cancelAnimationFrame(image);
      t.forEach(clearTimeout);
    };
  }, [charge]);

  // Les briques rentrées et Illusion monté : le logo reste, la barre glisse
  useEffect(() => {
    if (phase !== 'ouvre') return;
    let fini = false, image = 0;
    const t = window.setTimeout(() => (fini = true), mouvementReduit() ? 0 : 480);
    const attendre = () => {
      if (!fini || !pret || !document.querySelector('.hub-illusion .ov')) {
        image = requestAnimationFrame(attendre);
        return;
      }
      // Chaque brique ouvre sa page de départ : Prompt la sienne, Illusion le tableau
      const depart = survol === 'prompt' ? 'prompt' : 'accueil';
      const { page, setPage } = useUIStore.getState();
      if (partiesIllusion(page)?.slug !== depart) setPage(vueIllusion(depart));
      useHub.setState({ phase: 'barre' });
    };
    image = requestAnimationFrame(attendre);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(image);
    };
  }, [phase, pret, survol]);

  // Puis chaque étape après la précédente ; au bout du retour, l'œil revient
  useEffect(() => {
    const s = SUITE[phase];
    if (!s) return;
    // Écart voulu, ou pas de place pour lui : rien à écarter ni à coller
    const colle = window.matchMedia(PC).matches && lireApparence.getState().disposition !== 'ecart';
    const t = window.setTimeout(() => {
      if (s[0] === 'hub') setSurvol('');
      useHub.setState({ phase: s[0] });
    }, mouvementReduit() || ((phase === 'ecarte' || phase === 'colle') && !colle) ? 0 : s[1]);
    return () => clearTimeout(t);
  }, [phase]);

  // Le logo du centre vraiment effacé, celui de la barre peut paraître
  useEffect(() => {
    if (phase !== 'passe') return;
    const suite = () => useHub.setState({ phase: 'brique' });
    const logo = racine.current?.querySelector('.hub-apercu svg.vu');
    if (!logo || mouvementReduit()) return suite();
    const fin = (e: Event) => (e as TransitionEvent).propertyName === 'opacity' && suite();
    logo.addEventListener('transitionend', fin);
    // Filet : une transition jamais lancée ne bloque pas l'entrée
    const t = window.setTimeout(suite, 1200);
    return () => {
      logo.removeEventListener('transitionend', fin);
      clearTimeout(t);
    };
  }, [phase]);

  // Menu ouvert : Échap le referme
  useEffect(() => {
    if (!menu) return;
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', echap);
    return () => window.removeEventListener('keydown', echap);
  }, [menu]);

  // Le logo du centre ne change qu'au clic sur une brique, jamais au survol
  const ouvrir = (cle: string) => {
    if (!briques.find((b) => b.cle === cle)?.ouverte || useHub.getState().phase !== 'hub') return;
    setSurvol(cle);
    useHub.setState({ phase: 'ouvre' });
  };
  // Sans survol : la brique choisie au menu montre son logo, puis s'ouvre
  const choisir = (cle: string) => {
    if (!briques.find((b) => b.cle === cle)?.ouverte) return;
    setMenu(false);
    setSurvol(cle);
    window.setTimeout(() => ouvrir(cle), mouvementReduit() ? 0 : 450);
  };

  return (
    <div ref={racine} inert={ailleurs || undefined}
      className={`hub ${PHASES[phase]}${charge ? ' charge' : ''}${gris ? ' gris' : ''}${bat ? ' bat' : ''}${montre ? ' survol' : ''}${menu ? ' menu-ouvert' : ''}${bande ? ' avec-bande' : ''}${panne ? ' panne' : ''}`}>
      <svg className="hub-defs" width="0" height="0" aria-hidden="true">
        <defs>
          <mask id="hub-los-a" maskUnits="userSpaceOnUse" x="0" y="0" width="443.631" height="469.8">
            <path d="M235.477 0L443.631 170.996L235.477 469.8L284.651 170.996L235.477 0Z" fill="#fff" />
          </mask>
          <mask id="hub-los-b" maskUnits="userSpaceOnUse" x="0" y="0" width="443.631" height="469.8">
            <path d="M208.154 0L0 170.996L208.154 469.8L158.98 170.996L208.154 0Z" fill="#fff" />
          </mask>
        </defs>
      </svg>
      <div className="hub-nuit" />
      {briques.map((b) => (
        <button key={b.cle} type="button" className="hub-b" style={b.style} aria-disabled={!b.ouverte || undefined} tabIndex={phase === 'hub' ? undefined : -1}
          onClick={() => ouvrir(b.cle)}>
          <Trace cle={b.cle} />
          <span className="hub-n">{b.nom}</span>
        </button>
      ))}
      {/* data-cache : l'œil parti, le fond vivant ne le protège plus */}
      <div className="hub-oeil" data-cache={ailleurs || undefined}>
        <OeilLogiciel />
        <svg className="hub-comete" viewBox="-50 -60.3 100 120.6" aria-hidden="true">
          <polygon ref={comete} points={HEXA} pathLength={1} />
        </svg>
      </div>
      <span className="hub-libelle" aria-hidden="true">Vérification de la version…</span>
      <div className="hub-apercu" aria-hidden="true">
        {briques.map((b) => <Trace key={b.cle} cle={b.cle} vu={montre === b.cle} />)}
      </div>
      <button type="button" className="hub-menu-b" title="Briques" aria-label="Briques" aria-expanded={menu} onClick={() => setMenu(!menu)}>
        {ICONES.menu}
      </button>
      <div className="hub-voile" aria-hidden="true" onClick={() => setMenu(false)} />
      <Verre as="nav" className="hub-menu" aria-label="Briques d'Ovrane" inert={!menu || undefined}>
        {briques.map((b) => (
          <button key={b.cle} type="button" className="hub-menu-l" aria-disabled={!b.ouverte || undefined} onClick={() => choisir(b.cle)}>
            <Trace cle={b.cle} />
            <span>{b.nom}</span>
          </button>
        ))}
      </Verre>
    </div>
  );
}
