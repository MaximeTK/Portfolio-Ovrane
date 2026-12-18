import { envoyerReglages } from '@/features/illusion/api';

// Appels JSON du navigateur vers le relais ; chacun garde sa gestion d'erreur
export const posterJson = async (chemin: string, corps: unknown = {},
  init?: Pick<RequestInit, 'signal'>) => {
  // Les réglages d'Illusion en attente partent avant que la session se ferme
  if (chemin === '/api/auth/logout') await envoyerReglages();
  return fetch(chemin, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corps), ...init,
  });
};

export const lireJson = <T,>(chemin: string, init?: Pick<RequestInit, 'signal'>): Promise<T | null> =>
  fetch(chemin, init).then((res) => (res.ok ? (res.json() as Promise<T>) : null));
