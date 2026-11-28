'use client';

import './demande-code.css';
import { useCallback, useState } from 'react';
import { appeler } from '../api';
import { useSondage } from '../activite/sondage';
import { Action } from '../elements/Action';
import { message } from '../elements/format';

// Ce que /mails/envois?actifs=1 rend de chaque envoi en cours
type Actif = { id: string; etat: string };

// Ce que la fenêtre d'Ovrane attend de la personne, par état de l'envoi
const ATTENTES: Record<string, string> = {
  connexion: "Connecte-toi à ta boîte dans la fenêtre d'Ovrane",
  verification: "Vérification à faire dans la fenêtre d'Ovrane",
  compte: "La fenêtre d'Ovrane montre une autre boîte",
};

// Bandeau de toutes les pages : un envoi attend la personne dans sa boîte
export function AttenteBoite() {
  const [envois, setEnvois] = useState<Actif[]>([]);
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  const lire = useCallback(async () => {
    try {
      setEnvois((await appeler<{ envois?: Actif[] }>('/mails/envois?actifs=1', { signal: null })).envois ?? []);
    } catch {
      // Une panne passagère ne montre rien : la lecture suivante la rattrape
    }
  }, []);
  useSondage(lire, 5000);

  const envoi = envois.find((e) => ATTENTES[e.etat]);
  if (!envoi) return null;
  // Reprendre pendant l'attente « compte » : c'est bien la boîte de la personne
  const agir = async (quoi: 'reprendre' | 'annuler') => {
    if (occupe) return;
    setOccupe(true);
    try {
      await appeler(`/mails/envois/${encodeURIComponent(envoi.id)}/${quoi}`, { methode: 'POST' });
      setErreur('');
      await lire();
    } catch (e) {
      setErreur(message(e));
    } finally {
      setOccupe(false);
    }
  };
  return (
    <section className="demande-code" aria-label="Boîte mail en attente">
      <p className="texte-f">{ATTENTES[envoi.etat]}</p>
      <div className="actions">
        {envoi.etat === 'compte' && <Action plein disabled={occupe} onClick={() => void agir('reprendre')}>C&apos;est ma boîte</Action>}
        <Action disabled={occupe} onClick={() => void agir('annuler')}>Annuler</Action>
      </div>
      {erreur && <p className="aide-champ erreur" role="alert">{erreur}</p>}
    </section>
  );
}
