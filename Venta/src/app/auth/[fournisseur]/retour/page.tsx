'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { LIEN, PageSite } from '@/features/site/elements';
import { FOURNISSEURS, INDISPONIBLE } from '@/lib/messages';
import { posterJson } from '@/lib/reseau';
import { reprendreRetour } from '@/lib/retour';

type Retour = {
  error?: string; erreur?: string; compte?: { emailVerifie?: boolean }; lier?: string; email?: string; rattache?: boolean;
  deuxiemeFacteur?: boolean; etape?: string;
};

// Retour de Google ou Microsoft : le relai pose la session, puis le site reprend
export default function RetourFournisseur() {
  const { fournisseur } = useParams<{ fournisseur: string }>();
  // 409 : aucun compte Ovrane et conditions pas acceptées, l'inscription y répond
  const [refus, setRefus] = useState<{ texte: string; inscription: boolean } | null>(null);
  const parti = useRef(false);

  useEffect(() => {
    // Le code ne sert qu'une fois, même quand le développement rejoue l'effet
    if (parti.current) return;
    parti.current = true;
    const recu = new URLSearchParams(window.location.search);
    window.history.replaceState(null, '', window.location.pathname);
    const code = recu.get('code'), state = recu.get('state');
    if (!code || !state) {
      setRefus({ texte: recu.get('error') === 'access_denied' ? 'Connexion annulée.' : INDISPONIBLE, inscription: false });
      return;
    }
    posterJson('/api/auth/oauth/retour', { fournisseur, code, state })
      .then(async (res) => {
        const data: Retour | null = await res.json().catch(() => null);
        if (!res.ok || !data) {
          // Seul le refus des conditions porte `erreur` ; autre compte ou autre méthode, non
          setRefus({ texte: data?.erreur || data?.error || INDISPONIBLE, inscription: res.status === 409 && !!data?.erreur });
          return;
        }
        // Double authentification active : son code, comme après un mot de passe
        if (data.deuxiemeFacteur) window.location.replace(`/connexion#${new URLSearchParams({ etape: data.etape ?? '' })}`);
        // Adresse déjà inscrite : son mot de passe, demandé une fois, rattache ce compte
        else if (data.lier) window.location.replace(`/connexion#${new URLSearchParams({ lier: data.lier, adresse: data.email ?? '', fournisseur })}`);
        else if (data.rattache) window.location.replace('/illusion/compte');
        else if (data.compte?.emailVerifie === false) window.location.replace('/connexion');
        else window.location.replace(reprendreRetour() ?? '/illusion');
      })
      .catch(() => setRefus({ texte: INDISPONIBLE, inscription: false }));
  }, [fournisseur]);

  return (
    <PageSite id="retour-titre" etiquette="Compte Ovrane" titre={`Connexion avec ${FOURNISSEURS[fournisseur] ?? fournisseur}`} etroite classeTitre="md:text-4xl">
      <p role={refus ? 'alert' : 'status'} className={`mt-6 text-sm ${refus ? 'text-red-300' : 'text-white/70'}`}>{refus?.texte || 'Connexion…'}</p>
      {refus && (
        // Page rechargée : /connexion choisit sa vue et son onglet à l'arrivée
        <button type="button" className={`mt-5 ${LIEN}`} onClick={() => window.location.assign(refus.inscription ? '/connexion#inscription' : '/connexion')}>
          {refus.inscription ? 'Créer un compte' : 'Retour à la connexion'}
        </button>
      )}
    </PageSite>
  );
}
