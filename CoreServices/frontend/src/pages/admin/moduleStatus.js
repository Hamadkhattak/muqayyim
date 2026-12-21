// Admin dashboard "Module Status": the ten modules, each Active / Degraded / Unavailable from the existing health check
// (GET /api/admin/system/health). Pure; unit-tested. A module is Unavailable when a service its main function needs is
// down, Degraded when one of those services answers with errors or a service behind one of its features is down.

export const SERVICES = {
  core: { label: 'Core Service', of: (h) => worst(h?.services?.coreService?.status, h?.services?.mongodb?.status) },
  ai: { label: 'AI Service', of: (h) => h?.services?.aiService?.status },
  interview: { label: 'Interview Service', of: (h) => h?.services?.interviewService?.status },
};

// requires: services the module cannot work without; features: [service, the part that stops working].
export const MODULES = [
  { n: 1, name: 'User Management', requires: ['core'] },
  { n: 2, name: 'CV Parsing', requires: ['core', 'ai'] },
  { n: 3, name: 'Profile Builder', requires: ['core'] },
  { n: 4, name: 'CV Generator', requires: ['core'], features: [['ai', 'AI Assist']] },
  { n: 5, name: 'Career Matching', requires: ['core', 'ai'] },
  { n: 6, name: 'Learning Paths', requires: ['core'], features: [['ai', 'new path generation']] },
  { n: 7, name: 'Skill Verification', requires: ['core', 'ai'] },
  { n: 8, name: 'AI Mock Interview', requires: ['core', 'interview'] },
  { n: 9, name: 'Career Readiness', requires: ['core'] },
  { n: 10, name: 'Admin Panel', requires: ['core'] },
];

const RANK = { healthy: 0, degraded: 1 };
const rank = (s) => RANK[s] ?? 2; // unhealthy, unknown or missing → down
function worst(...statuses) {
  return statuses.reduce((w, s) => (rank(s) > rank(w) ? s : w), 'healthy');
}
const state = (service, health) => {
  const r = rank(SERVICES[service].of(health));
  return r === 0 ? 'up' : r === 1 ? 'errors' : 'down';
};
const why = (service, s) => `${SERVICES[service].label} ${s === 'down' ? 'unreachable' : 'responding with errors'}`;

/** [{ n, name, status: 'active' | 'degraded' | 'unavailable' | 'unknown', reason }] */
export const moduleStatuses = (health) => MODULES.map((m) => {
  if (!health) return { n: m.n, name: m.name, status: 'unknown', reason: 'Health check could not be loaded' };
  const down = m.requires.filter((s) => state(s, health) === 'down');
  if (down.length) return { n: m.n, name: m.name, status: 'unavailable', reason: down.map((s) => why(s, 'down')).join('; ') };
  const reasons = [
    ...m.requires.filter((s) => state(s, health) === 'errors').map((s) => why(s, 'errors')),
    ...(m.features || []).filter(([s]) => state(s, health) !== 'up').map(([s, part]) => `${part} unavailable: ${why(s, state(s, health))}`),
  ];
  return reasons.length ? { n: m.n, name: m.name, status: 'degraded', reason: reasons.join('; ') }
    : { n: m.n, name: m.name, status: 'active', reason: 'All services it needs are up' };
});
