'use client';

import { useEffect, useState } from 'react';
import { BOUTON_CREUX, BOUTON_PLEIN, Info, PageSite } from '@/features/site/elements';
import { Verre } from '@/features/fenetres/Verre';
import { INDISPONIBLE } from '@/lib/messages';
import { lireJson, posterJson } from '@/lib/reseau';
import { garderRetour } from '@/lib/retour';

// Ce qu'envoie Ovrane.exe : défi PKCE, état, port local et nom du poste
type Demande = { challenge: string; etat: string; port: number; appareil: string };

// Contrôlée avant tout : une demande invalide ne renvoie nulle part
function lireDemande(recherche: string): Demande | null {
  const q = new URLSearchParams(recherche);
  const challenge = q.get('challenge') ?? '', etat = q.get('etat') ?? '', port = q.get('port') ?? '', appareil = q.get('appareil') ?? '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || !/^[A-Za-z0-9_.~-]{16,128}$/.test(etat) || !/^\d{4,5}$/.test(port) || appareil.length > 60) return null;
  const n = Number(port);
  return n >= 1024 && n <= 65535 ? { challenge, etat, port: n, appareil } : null;
}

// Seule adresse de retour : la boucle locale d'Ovrane.exe, hôte et chemin fixes
const versLogiciel = ({ port, etat }: Demande, reponse: Record<string, string>) =>
  window.location.replace(`http://127.0.0.1:${port}/retour?${new URLSearchParams({ ...reponse, etat })}`);

// Ovrane.exe connecté par le navigateur : la personne autorise ce poste ou refuse
export default function AutoriserLogiciel() {
  // undefined tant que l'adresse n'est pas lue, null si elle est invalide
  const [demande, setDemande] = useState<Demande | null>();
  const [email, setEmail] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    const lue = lireDemande(window.location.search);
    setDemande(lue);
    if (!lue) return;
    lireJson<{ compte?: { email: string; emailVerifie?: boolean } | null }>('/api/auth/compte').then((data) => {
      if (!data) return setErreur(INDISPONIBLE);
      // Pas connecté, ou adresse à prouver : la connexion d'abord, puis retour ici
      if (!data.compte || data.compte.emailVerifie === false) {
        garderRetour(window.location.pathname + window.location.search);
        window.location.replace('/connexion');
      } else setEmail(data.compte.email);
    }, () => setErreur(INDISPONIBLE));
  }, []);

  const autoriser = async () => {
    if (!demande || envoi) return;
    setEnvoi(true);
    setErreur('');
    try {
      const res = await posterJson('/api/auth/logiciel/autoriser', { challenge: demande.challenge, appareil: demande.appareil });
      const data = await res.json().catch(() => null);
      if (!res.ok || typeof data?.code !== 'string' || !data.code) throw new Error(data?.error || INDISPONIBLE);
      versLogiciel(demande, { code: data.code });
    } catch (e) {
      setErreur(e instanceof Error ? e.message : INDISPONIBLE);
      setEnvoi(false);
    }
  };

  const titre = demande === null ? 'Connexion d’Ovrane.exe' : `Connecter Ovrane.exe${demande?.appareil ? ` (${demande.appareil})` : ''} à votre compte ?`;
  return (
    <PageSite id="logiciel-titre" etiquette="Compte Ovrane" titre={titre} etroite classeTitre="md:text-4xl">
      {demande === null && <p role="alert" className="mt-6 text-sm text-red-300">Lien de connexion invalide : relancez la connexion depuis Ovrane.exe.</p>}
      {demande && email && (
        <Verre as="section" aria-label="Autoriser Ovrane.exe" className="mt-8 space-y-6 p-6">
          <dl>
            <Info libelle="Compte" classeValeur="break-all">{email}</Info>
          </dl>
          {erreur && <p role="alert" className="text-sm text-red-300">{erreur}</p>}
          <button type="button" disabled={envoi} onClick={autoriser} className={BOUTON_PLEIN}>{envoi ? '…' : 'Autoriser'}</button>
          <button type="button" disabled={envoi} onClick={() => versLogiciel(demande, { erreur: 'refuse' })} className={BOUTON_CREUX}>Refuser</button>
        </Verre>
      )}
      {demande && !email && erreur && <p role="alert" className="mt-6 text-sm text-red-300">{erreur}</p>}
    </PageSite>
  );
}
