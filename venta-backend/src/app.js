/** Application Express : en-têtes, sonde, limites, secret de service, routes */
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { requireService, limite, sendError, sendInternalError } from './http.js';
import { ERROR_MESSAGES } from './messages.js';
import { setupHealthRoute } from './routes/health.js';
import { setupAuthRoutes } from './routes/auth.js';
import { setupCompteRoutes } from './routes/compte.js';
import { setupAdminRoutes } from './routes/admin.js';
import { setupOauthRoutes } from './routes/oauth.js';
import { setupChatRoutes } from './routes/chat.js';
import { setupPreferencesRoutes } from './routes/preferences.js';
import { setupRetoursRoutes } from './routes/retours.js';
import { setupTrackingRoutes } from './routes/tracking.js';
import { setupTTSRoutes } from './routes/tts.js';
import { setupIllusionRoutes } from './routes/illusion.js';
import { setupIllusionAppRoutes } from './routes/illusionApp.js';

export function createApp({ openai }) {
  const app = express();
  app.disable('x-powered-by');
  // X-Forwarded-For cru d'un proxy local ou privé seul ; Next relaie l'IP à part
  if (config.trustProxy) app.set('trust proxy', 'loopback, uniquelocal');
  app.use(helmet({ contentSecurityPolicy: false }));

  // Avant la limite et le secret : la sonde de Render passe toujours
  setupHealthRoute(app);
  // Avant la limite globale et le JSON : Illusion interroge souvent, corps brut
  setupIllusionAppRoutes(app);
  app.use(limite(15 * 60 * 1000, config.production ? 300 : 5000));
  app.use(requireService);
  app.use(express.json());

  setupAuthRoutes(app);
  setupCompteRoutes(app);
  setupAdminRoutes(app);
  setupOauthRoutes(app);
  setupChatRoutes(app, openai);
  setupPreferencesRoutes(app);
  setupRetoursRoutes(app);
  setupTrackingRoutes(app);
  setupTTSRoutes(app, openai);
  setupIllusionRoutes(app);

  app.use((req, res) => sendError(res, 404, ERROR_MESSAGES.notFound));
  app.use(sendInternalError);
  return app;
}
