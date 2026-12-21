import React, { useEffect, useState } from 'react';
import Badge, { levelVariant } from './Badge.jsx';
import { profileService } from '../services/profileService.js';

// Module 7: verified-skill badges (display only — they never change a match score). Verified skills live on the
// profile (Profile.verifiedSkills: { skill, skillKey, level, score }); they are matched by the same key as the server
// (lower-case, single spaces).

export const skillKeyOf = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Map skillKey → verified entry. */
export const verifiedMap = (list) => new Map((list || []).filter((v) => v?.skillKey || v?.skill)
  .map((v) => [v.skillKey || skillKeyOf(v.skill), v]));

/** The verified entry for any of the given names (e.g. a career requirement and the user's own spelling of it). */
export const verifiedFor = (map, ...names) => {
  for (const name of names) {
    const hit = name && map?.get(skillKeyOf(name));
    if (hit) return hit;
  }
  return null;
};

/** Loads the user's verified skills once (from the profile); an error just means no badges. */
export function useVerifiedSkills() {
  const [map, setMap] = useState(() => new Map());
  useEffect(() => {
    let alive = true;
    profileService.getProfile()
      .then((res) => { if (alive) setMap(verifiedMap(res?.profile?.verifiedSkills)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return map;
}

export default function VerifiedBadge({ verified, className = '' }) {
  if (!verified) return null;
  return (
    <Badge variant={levelVariant(verified.level)} className={className} data-testid="verified-badge"
      title={`Verified by a skill quiz: ${Math.round(verified.score)} %`}>
      Verified · {verified.level}
    </Badge>
  );
}
