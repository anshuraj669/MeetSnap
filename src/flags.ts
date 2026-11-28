// Feature flags from Flagsmith: new features ship turned off and are switched on (or off again) without a release.
import flagsmith from 'flagsmith';

const env = import.meta.env;
export const flagsEnabled = Boolean(env.VITE_FLAGSMITH_ENVIRONMENT_ID);

export async function initFlags(): Promise<void> {
  if (!flagsEnabled) return;
  try {
    await flagsmith.init({
      environmentID: env.VITE_FLAGSMITH_ENVIRONMENT_ID,
      api: env.VITE_FLAGSMITH_API || 'https://edge.api.flagsmith.com/api/v1/',
      cacheFlags: false,
      enableAnalytics: false,
    });
    flagsmith.startListening(5000); // pick up a change (or a kill switch) within seconds
  } catch (e) {
    console.warn('[MeetSnap] feature flags unavailable, using defaults', e);
  }
}

export { flagsmith };
