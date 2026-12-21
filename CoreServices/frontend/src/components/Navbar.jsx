import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { BrainCircuit, ChevronDown, ChevronsLeft, ChevronsRight, LogOut, Menu, User, X } from 'lucide-react';
import { isActivePath, navFor } from '../config/navigation.js';

// App navigation: a slim top bar (logo, menu button, user menu) and a side navigation built from config/navigation.js.
// The top bar is STICKY and part of the normal layout: it takes its own height (--topbar-height, index.css) at the top
// of the page, so content always starts below it with no padding on the pages. Pages render <Navbar /> first, then
// their <main>; a page-level sticky element uses top: var(--topbar-height). Desktop (md and up): a fixed left sidebar,
// collapsible to icons (with tooltips), the state kept in localStorage; the content (and the top bar with it) is
// shifted by a body class (index.css: body.has-sidebar / body.sidebar-collapsed). Mobile: the menu button opens an
// off-canvas drawer (backdrop; closes on Esc, backdrop click and route change; focus stays inside while open).
// Layers: top bar and sidebar z-40; interview self-view z-[45]; modals / drawer z-50; toasts above (react-hot-toast).

export const COLLAPSE_KEY = 'muqayyim.sidebar.collapsed';

const readCollapsed = () => {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === 'true';
  } catch {
    return false;
  }
};
const writeCollapsed = (value) => {
  try {
    window.localStorage.setItem(COLLAPSE_KEY, String(value));
  } catch { /* storage unavailable (private mode, quota): the state just is not remembered */ }
};

const Logo = ({ compact = false }) => (
  <Link to="/dashboard" className="flex items-center gap-2.5 min-w-0" aria-label="Muqayyim home">
    <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center flex-shrink-0">
      <BrainCircuit className="w-5 h-5 text-white" aria-hidden="true" />
    </div>
    {!compact && (
      <span className="text-lg font-bold text-slate-900 tracking-tight truncate">
        MU<span className="text-indigo-600">QAYYIM</span>
      </span>
    )}
  </Link>
);

/** The groups and items (shared by the sidebar and the drawer). */
function NavList({ groups, pathname, collapsed = false, onNavigate }) {
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.id} role="group" aria-label={group.label || 'Main'} data-testid={`nav-group-${group.id}`}>
          {group.label && !collapsed && (
            <p className="px-3 mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{group.label}</p>
          )}
          {group.label && collapsed && <div className="mx-3 mb-1 border-t border-slate-100" aria-hidden="true" />}
          <ul className="space-y-0.5">
            {group.items.map(({ label, path, icon: Icon }) => {
              const active = isActivePath(path, pathname);
              return (
                <li key={path} className="relative group">
                  <Link to={path} onClick={onNavigate} aria-current={active ? 'page' : undefined}
                    aria-label={collapsed ? label : undefined}
                    className={`flex items-center gap-3 rounded-lg text-sm font-medium transition-colors ${collapsed
                      ? 'justify-center px-0 py-2.5' : 'px-3 py-2'} ${active
                      ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
                    <Icon className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </Link>
                  {collapsed && (
                    <span role="tooltip" className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-2 z-50
                      whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity
                      group-hover:opacity-100 group-focus-within:opacity-100">
                      {label}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export default function Navbar() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const drawerRef = useRef(null);
  const menuButtonRef = useRef(null);
  const groups = navFor(user?.role);

  const initials = user?.name
    ? user.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()
    : '?';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const toggleCollapsed = () => setCollapsed((c) => {
    writeCollapsed(!c);
    return !c;
  });

  // The page content shifts with the sidebar (md and up).
  useEffect(() => {
    document.body.classList.add('has-sidebar');
    return () => document.body.classList.remove('has-sidebar', 'sidebar-collapsed');
  }, []);
  useEffect(() => {
    document.body.classList.toggle('sidebar-collapsed', collapsed);
  }, [collapsed]);

  // The drawer closes on a route change.
  useEffect(() => {
    setMobileOpen(false);
    setDropdownOpen(false);
  }, [location.pathname]);

  // While the drawer is open: Esc closes it, Tab stays inside, focus starts inside and returns to the menu button.
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const drawer = drawerRef.current;
    const focusables = () => [...drawer.querySelectorAll('a[href], button:not([disabled])')];
    focusables()[0]?.focus();
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const button = menuButtonRef.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      button?.focus();
    };
  }, [mobileOpen]);

  return (
    <>
      {/* Slim top bar */}
      <header className="sticky top-0 z-40 h-[var(--topbar-height)] bg-white border-b border-slate-100 shadow-sm"
        data-testid="top-bar">
        <div className="h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button ref={menuButtonRef} type="button" className="md:hidden p-2 rounded-lg hover:bg-slate-100"
              onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-expanded={mobileOpen}
              aria-controls="mobile-nav" data-testid="menu-button">
              <Menu className="w-5 h-5 text-slate-600" aria-hidden="true" />
            </button>
            <div className="md:hidden"><Logo /></div>
          </div>

          {/* User menu */}
          <div className="relative">
            <button type="button" onClick={() => setDropdownOpen(!dropdownOpen)} aria-haspopup="menu" aria-expanded={dropdownOpen}
              className="flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-slate-100 transition-all duration-150 focus:outline-none">
              <div className="w-8 h-8 bg-gradient-to-br from-indigo-500 to-violet-600 rounded-lg flex items-center justify-center text-white text-xs font-bold shadow-sm">
                {initials}
              </div>
              <div className="hidden sm:block text-left min-w-0">
                <p className="text-sm font-semibold text-slate-800 leading-none truncate max-w-[8rem]" title={user?.name}>{user?.name}</p>
                <p className="text-xs text-slate-400 leading-none mt-0.5">{user?.role}</p>
              </div>
              <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${dropdownOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {dropdownOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setDropdownOpen(false)} />
                <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg border border-slate-100 z-20 animate-fade-in overflow-hidden" role="menu">
                  <div className="px-4 py-3 border-b border-slate-100">
                    <p className="text-xs text-slate-400 truncate">{user?.email}</p>
                  </div>
                  <Link to="/profile" role="menuitem" onClick={() => setDropdownOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors">
                    <User className="w-4 h-4 text-slate-400" aria-hidden="true" /> Your Profile
                  </Link>
                  <button type="button" role="menuitem" onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors">
                    <LogOut className="w-4 h-4" aria-hidden="true" /> Sign Out
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Desktop sidebar */}
      <aside className={`hidden md:flex fixed inset-y-0 left-0 z-40 flex-col bg-white border-r border-slate-100
        transition-[width] duration-200 ${collapsed ? 'w-16' : 'w-64'}`} data-testid="sidebar"
        data-collapsed={collapsed ? 'true' : 'false'}>
        <div className={`h-[var(--topbar-height)] flex items-center border-b border-slate-100 ${collapsed ? 'justify-center px-2' : 'px-4'}`}>
          <Logo compact={collapsed} />
        </div>
        <nav aria-label="Main navigation" className={`flex-1 py-4 ${collapsed ? 'px-2 overflow-visible' : 'px-3 overflow-y-auto'}`}>
          <NavList groups={groups} pathname={location.pathname} collapsed={collapsed} />
        </nav>
        <div className={`border-t border-slate-100 p-2 ${collapsed ? 'flex justify-center' : ''}`}>
          <button type="button" onClick={toggleCollapsed} aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} data-testid="collapse-button"
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-700">
            {collapsed ? <ChevronsRight className="w-4 h-4" aria-hidden="true" />
              : <><ChevronsLeft className="w-4 h-4" aria-hidden="true" /> Collapse</>}
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50" data-testid="mobile-drawer-layer">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} data-testid="drawer-backdrop"
            aria-hidden="true" />
          <div ref={drawerRef} id="mobile-nav" role="dialog" aria-modal="true" aria-label="Main navigation"
            className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl flex flex-col animate-slide-up"
            data-testid="mobile-drawer">
            <div className="h-[var(--topbar-height)] flex items-center justify-between px-4 border-b border-slate-100">
              <Logo />
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu"
                className="p-2 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5 text-slate-600" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Main navigation (menu)" className="flex-1 overflow-y-auto px-3 py-4">
              <NavList groups={groups} pathname={location.pathname} onNavigate={() => setMobileOpen(false)} />
            </nav>
            <div className="border-t border-slate-100 p-3">
              <button type="button" onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-600 hover:bg-red-50">
                <LogOut className="w-4 h-4" aria-hidden="true" /> Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
