/** Textes de l'interface, réunis pour les relire d'un coup d'œil */
/** Seul message d'erreur montré si le backend ou le relai échoue */
export const INDISPONIBLE = 'Ovrane ne répond pas pour le moment. Réessayez dans un instant.';

export const CHAT_UI = {
  youLabel: 'Vous',
  // Chaque réponse se signe comme IA dès le premier message (AI Act, art. 50)
  assistantLabel: 'Ovrane · IA',
  noMessagesYet: 'Aucun message pour le moment…',
  viewingOldMessages: "Vous consultez d'anciens messages",
  backToLatest: 'Revenir aux messages les plus récents',
  today: "Aujourd'hui",
  yesterday: 'Hier',
  applyRequestFallback: "D'accord, j'applique votre demande.",
  thinking: 'Ovrane réfléchit…',
  messagingHint: "Cliquez sur l'œil au centre pour ouvrir la messagerie",
  retry: 'Réessayer',
} as const;

/** Fournisseurs de connexion, par le nom que leur donne le serveur */
export const FOURNISSEURS: Record<string, string> = { google: 'Google', microsoft: 'Microsoft' };
