import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { BrainCircuit, ChevronRight, LogOut, Shield, Clock } from 'lucide-react';
import { navItems } from './adminNav.js';
import { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, clampWidth, loadWidth, saveWidth, widthForKey } from './sidebarWidth.js';

export default function AdminLayout({ children, title }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const [width, setWidth] = useState(loadWidth);
  const [resizing, setResizing] = useState(false);
  const asideRef = useRef(null);

  // Drag the handle: the new width is the pointer's distance from the sidebar's left edge.
  useEffect(() => {
    if (!resizing) return undefined;
    const move = (e) => {
      const left = asideRef.current?.getBoundingClientRect().left ?? 0;
      setWidth(clampWidth(e.clientX - left));
    };
    const stop = () => setResizing(false);
    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', stop);
    return () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', stop);
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
    };
  }, [resizing]);

  // Remember the width once a drag ends (and after keyboard / double-click changes).
  useEffect(() => {
    if (!resizing) saveWidth(width);
  }, [width, resizing]);

  const onHandleKeyDown = (e) => {
    const next = widthForKey(width, e.key, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    setWidth(next);
  };

  const handleLogout = () => {
    setLoggingOut(true);
    logout();
    navigate('/login', { replace: true });
  };

  const initials = user?.name
    ? user.name.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2)
    : 'AD';

  return (
    <div className="min-h-screen flex bg-slate-100">
      {/* ── Sidebar ────────────────────────────────────────────────────────── */}
      <aside
        ref={asideRef}
        style={{ width }}
        className="relative h-screen sticky top-0 self-start bg-slate-900 flex flex-col flex-shrink-0"
        data-testid="admin-sidebar"
      >
        {/* Logo */}
        <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-800 flex-shrink-0">
          <div className="w-9 h-9 bg-indigo-600 rounded-lg flex items-center justify-center flex-shrink-0">
            <BrainCircuit className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white leading-none">MUQAYYIM</p>
            <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-1">
              <Shield className="w-3 h-3" /> Admin Panel
            </p>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-0.5" data-testid="admin-sidebar-nav">
          {navItems.map(({ label, to, icon: Icon }) => (
              <NavLink
                key={label}
                to={to}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                    isActive
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span className="flex-1 min-w-0 truncate">{label}</span>
                <ChevronRight className="w-3.5 h-3.5 opacity-40" />
              </NavLink>
            )
          )}
        </nav>

        {/* Admin user info + logout */}
        <div className="px-3 pb-4 border-t border-slate-800 pt-3 flex-shrink-0">
          <div className="flex items-center gap-3 px-2 py-2 mb-1">
            <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center flex-shrink-0">
              <span className="text-xs font-bold text-white">{initials}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">{user?.name}</p>
              <p className="text-xs text-slate-500 truncate">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-slate-400 hover:bg-slate-800 hover:text-red-400 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>

        {/* Resize handle: drag, arrow keys (Shift = bigger steps), Home / End; double-click resets */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={SIDEBAR_MIN}
          aria-valuemax={SIDEBAR_MAX}
          aria-valuenow={width}
          tabIndex={0}
          title="Drag to resize · double-click to reset"
          data-testid="sidebar-resize-handle"
          onMouseDown={(e) => { e.preventDefault(); setResizing(true); }}
          onDoubleClick={() => setWidth(SIDEBAR_DEFAULT)}
          onKeyDown={onHandleKeyDown}
          className={`absolute top-0 right-0 h-full w-1.5 translate-x-1/2 cursor-col-resize z-10 transition-colors
            hover:bg-indigo-500/60 focus:outline-none focus-visible:bg-indigo-500 ${resizing ? 'bg-indigo-500' : ''}`}
        />
      </aside>

      {/* ── Main area ─────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top header */}
        <header className="bg-white border-b border-slate-200 px-8 py-4 flex items-center justify-between flex-shrink-0">
          <h1 className="text-lg font-semibold text-slate-800">{title}</h1>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Clock className="w-3.5 h-3.5" />
            {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 p-8 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
