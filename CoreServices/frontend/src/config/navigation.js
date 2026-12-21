import {
  Activity, BarChart3, Compass, FileText, FileUp, Gauge, GraduationCap, LayoutDashboard, Mic, Network, PenSquare, ScrollText, ShieldCheck,
  User, Users,
} from 'lucide-react';

// The app's navigation, in one place: groups of items { label, path, icon, roles? }. A group or an item with `roles`
// is shown only to those roles. Adding a page to the menu = one line here (no placeholders for pages that do not exist).

export const NAV_GROUPS = [
  {
    id: 'home', label: null,
    items: [{ label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard }],
  },
  {
    id: 'profile', label: 'Profile',
    items: [
      { label: 'Profile Builder', path: '/profile-builder', icon: PenSquare },
      { label: 'CV Parsing', path: '/cv-parsing', icon: FileUp },
      { label: 'CV Generator', path: '/cv-generator', icon: FileText },
      { label: 'Account', path: '/profile', icon: User },
    ],
  },
  {
    id: 'career', label: 'Career',
    items: [
      { label: 'Career Matches', path: '/career-matches', icon: Compass },
      { label: 'Learning Paths', path: '/learning-paths', icon: GraduationCap },
      { label: 'Career Readiness', path: '/career-readiness', icon: Gauge },
    ],
  },
  {
    id: 'assessment', label: 'Assessment',
    items: [
      { label: 'Skill Verification', path: '/skill-verification', icon: ShieldCheck },
      { label: 'Mock Interview', path: '/interview', icon: Mic },
    ],
  },
  {
    id: 'admin', label: 'Admin', roles: ['Admin'],
    items: [
      { label: 'Admin Dashboard', path: '/admin/dashboard', icon: BarChart3 },
      { label: 'User Management', path: '/admin/users', icon: Users },
      { label: 'System Health', path: '/admin/system', icon: Activity },
      { label: 'Error Logs', path: '/admin/logs', icon: ScrollText },
      { label: 'Professions & Skills', path: '/admin/professions', icon: Network },
    ],
  },
];

const allowed = (entry, role) => !entry.roles || entry.roles.includes(role);

/** The groups and items this role may see (empty groups dropped). */
export const navFor = (role) => NAV_GROUPS
  .filter((g) => allowed(g, role))
  .map((g) => ({ ...g, items: g.items.filter((i) => allowed(i, role)) }))
  .filter((g) => g.items.length);

/** An item is active on its own path and below it (/learning-paths/abc → Learning Paths). */
export const isActivePath = (itemPath, pathname) => pathname === itemPath || pathname.startsWith(`${itemPath}/`);
