import {
  LayoutDashboard, Users, Activity, Settings, BookOpen, Briefcase, AlertTriangle, Cpu,
} from 'lucide-react';

// The admin pages, in sidebar order: the ONE list the sidebar (AdminLayout) and the dashboard's Quick Actions both
// read, so they cannot drift apart. Every entry is a real page with a route in App.jsx.
export const navItems = [
  { label: 'Dashboard', to: '/admin/dashboard', icon: LayoutDashboard, description: 'Overview of the platform' },
  { label: 'User Management', to: '/admin/users', icon: Users, description: 'View, edit and control user accounts' },
  { label: 'System Health', to: '/admin/system', icon: Activity, description: 'Service health, response times and resources' },
  { label: 'Error Logs', to: '/admin/logs', icon: AlertTriangle, description: 'Errors and security events from all services' },
  { label: 'Configuration', to: '/admin/config', icon: Settings, description: 'Readiness weights, pass mark, matching and interview settings' },
  { label: 'AI Usage', to: '/admin/ai-usage', icon: Cpu, description: 'Requests per AI key profile and user-quota refusals' },
  { label: 'Professions & Skills', to: '/admin/professions', icon: Briefcase, description: 'Career data and skill taxonomy: import, preview, publish' },
  { label: 'Interviews', to: '/admin/interviews', icon: BookOpen, description: 'Mock interview sessions, stuck interviews and daily limits' },
];

/** Quick Actions on the dashboard: every page except the dashboard itself. */
export const quickActions = () => navItems.filter((item) => item.to !== '/admin/dashboard');
