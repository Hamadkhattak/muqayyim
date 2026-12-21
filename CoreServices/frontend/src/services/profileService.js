import { apiError, apiFetch } from './apiErrors.js';
import { API_BASE_URL as API_BASE } from '../config/api.js';
const token = () => localStorage.getItem("token");

const authHeaders = (json = false) => {
  const h = { Authorization: `Bearer ${token()}` };
  if (json) h["Content-Type"] = "application/json";
  return h;
};

export const getProfile = async () => {
  const res = await apiFetch(`${API_BASE}/api/profile`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("Failed to fetch profile");
  return res.json();
};

export const saveProfile = async (data) => {
  const res = await apiFetch(`${API_BASE}/api/profile/save`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    // 400 VALIDATION_ERROR carries errors[{ field, message }] for the wizard.
    const body = await res.json().catch(() => ({}));
    throw apiError(res, body, "Failed to save profile");
  }
  return res.json();
};

export const fetchGitHub = async (username) => {
  const res = await apiFetch(`${API_BASE}/api/profile/github`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify({ username }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw apiError(res, body, "Failed to fetch GitHub data");
  }
  return res.json();
};

// Merge + deduplicate skills from all sources.
export const extractSkills = async (
  cvSkills = [],
  githubSkills = [],
  manualSkills = [],
) => {
  const res = await apiFetch(`${API_BASE}/api/profile/extract-skills`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify({ cvSkills, githubSkills, manualSkills }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw apiError(res, body, "Failed to extract skills");
  }
  return res.json();
};

// Module 9 "Add to my skills": one skill into skills.manual (only when the user clicks). → { added, skill }
export const addSkill = async (skill) => {
  const res = await apiFetch(`${API_BASE}/api/profile/skills`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify({ skill }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError(res, body, "Could not add the skill");
  return body;
};

export const profileService = {
  addSkill,
  getProfile,
  saveProfile,
  fetchGitHub,
  extractSkills,
};
export default profileService;
