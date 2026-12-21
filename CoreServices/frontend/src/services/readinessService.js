// Career Readiness Dashboard (Module 9) — CoreServices GET /api/readiness via the API Gateway.
// The signed-in user's own data only (the user id comes from the token on the server).
import { apiError, apiFetch } from './apiErrors.js';
import { API_BASE_URL } from '../config/api.js';

const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem('token')}` });

// { roles, closest, selectedRoleId, selected, components, strengths, gaps, recommendations, topMatches,
//   learningPaths, interviews, sections: { matches, interviews } }. roleId: one of the user's selected careers
// (anything else falls back to the closest one on the server).
export const getReadiness = async (roleId) => {
  const query = roleId ? `?roleId=${encodeURIComponent(roleId)}` : '';
  const res = await apiFetch(`${API_BASE_URL}/api/readiness${query}`, { headers: authHeaders() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError(res, body, 'Could not load your career readiness');
  return body.data;
};

export const readinessService = { getReadiness };
export default readinessService;
