import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import {
  LayoutDashboard, Users, GraduationCap, CalendarDays, ClipboardCheck, FileText, BookOpen, Megaphone, NotebookPen,
  Wallet, Briefcase, ShieldCheck, Settings, LogOut, Moon, Sun, KeyRound, Grid2x2, CalendarClock, BarChart3,
} from 'lucide-react';
import { useAuth, useTheme } from '../lib/context.jsx';
import { Avatar, Modal } from './kit.jsx';
import { fmtDay } from '../lib/format.js';

export const NAV = {
  director: [
    { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: LayoutDashboard, tab: true }] },
    { group: 'People', items: [
      { to: '/students', label: 'Students', icon: Users, tab: true },
      { to: '/staff', label: 'Staff', icon: GraduationCap },
    ] },
    { group: 'Academics', items: [
      { to: '/schedule', label: 'Schedule', icon: CalendarDays, tab: true },
      { to: '/attendance', label: 'Attendance', icon: ClipboardCheck },
      { to: '/tests', label: 'Tests & results', icon: FileText },
      { to: '/assignments', label: 'Assignments', icon: BookOpen },
      { to: '/work-logs', label: 'Work done', icon: NotebookPen },
      { to: '/notices', label: 'Notice board', icon: Megaphone },
    ] },
    { group: 'Administration', items: [
      { to: '/fees', label: 'Student fees', short: 'Fees', icon: Wallet, tab: true },
      { to: '/hr', label: 'Staff attendance & pay', icon: Briefcase },
      { to: '/audit', label: 'Audit trail', icon: ShieldCheck },
      { to: '/settings', label: 'Subjects', icon: Settings },
    ] },
  ],
  staff: [
    { group: 'Today', items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, tab: true },
      { to: '/schedule', label: 'My classes', icon: CalendarClock },
      { to: '/attendance', label: 'Attendance', icon: ClipboardCheck, tab: true },
      { to: '/work-logs', label: 'Work done', short: 'Work', icon: NotebookPen, tab: true },
    ] },
    { group: 'Academics', items: [
      { to: '/tests', label: 'Tests & results', icon: FileText },
      { to: '/assignments', label: 'Assignments', icon: BookOpen },
      { to: '/students', label: 'Student reports', icon: BarChart3 },
      { to: '/notices', label: 'Notice board', icon: Megaphone },
    ] },
  ],
  student: [
    { group: 'My learning', items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, tab: true },
      { to: '/attendance', label: 'Attendance', icon: ClipboardCheck, tab: true },
      { to: '/tests', label: 'Test reports', short: 'Tests', icon: FileText, tab: true },
      { to: '/assignments', label: 'Assignments', icon: BookOpen, tab: true },
      { to: '/notices', label: 'Notice board', icon: Megaphone },
    ] },
  ],
};

const ROLE_LABEL = { director: 'Director', staff: 'Teacher', student: 'Student' };

function UserMenu() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const fn = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [open]);
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button type="button" className="btn ghost" style={{ padding: '0 6px', height: 44 }} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label="Account menu">
        <Avatar name={user.name} size="sm" />
        <span className="desktop-only" style={{ textAlign: 'left', lineHeight: 1.15 }}>
          <span className="bold small" style={{ display: 'block' }}>{user.name}</span>
          <span className="xs faint">{ROLE_LABEL[user.role]}</span>
        </span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <div style={{ padding: '8px 10px 10px' }}>
            <div className="bold truncate">{user.name}</div>
            <div className="xs faint truncate">{user.email}</div>
          </div>
          <div className="divider" />
          <Link to="/account" role="menuitem" onClick={() => setOpen(false)}><KeyRound />Account & password</Link>
          <button type="button" role="menuitem" onClick={() => { toggle(); setOpen(false); }}>{theme === 'dark' ? <Sun /> : <Moon />}{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
          <div className="divider" />
          <button type="button" role="menuitem" onClick={logout}><LogOut />Sign out</button>
        </div>
      )}
    </div>
  );
}

function findTitle(groups, pathname) {
  let best = null;
  for (const g of groups) for (const i of g.items) {
    if (i.to === '/' ? pathname === '/' : pathname.startsWith(i.to)) if (!best || i.to.length > best.to.length) best = i;
  }
  return best?.label || (pathname.startsWith('/account') ? 'Account' : '');
}

export default function Layout() {
  const { user, today } = useAuth();
  const { theme, toggle } = useTheme();
  const groups = NAV[user.role];
  const all = groups.flatMap((g) => g.items);
  const tabs = all.filter((i) => i.tab).slice(0, 4);
  const rest = all.filter((i) => !tabs.includes(i));
  const [more, setMore] = useState(false);
  const loc = useLocation();
  useEffect(() => { setMore(false); window.scrollTo(0, 0); }, [loc.pathname]);
  const moreActive = rest.some((i) => (i.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(i.to)));

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Main navigation">
        <div className="brand">
          <div className="brand-mark">RT</div>
          <div><div className="brand-name">Ram Tuition Centre</div><div className="brand-sub">{ROLE_LABEL[user.role]} portal</div></div>
        </div>
        <nav className="nav">
          {groups.map((g) => (
            <div className="nav-group" key={g.group}>
              <div className="nav-label">{g.group}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'}><i.icon aria-hidden />{i.label}</NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button type="button" className="btn ghost block" style={{ justifyContent: 'flex-start' }} onClick={toggle}>
            {theme === 'dark' ? <Sun /> : <Moon />}{theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="brand-mark mobile-only">RT</div>
          <div className="grow truncate">
            <div className="title truncate">{findTitle(groups, loc.pathname)}</div>
          </div>
          {today && <span className="badge desktop-only"><CalendarDays size={13} />{fmtDay(today)}</span>}
          <UserMenu />
        </header>
        <main className="content" id="main">
          <Outlet />
        </main>
      </div>

      <nav className="tabbar" aria-label="Quick navigation">
        {tabs.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'}><i.icon aria-hidden /><span>{i.short || i.label.split(' ')[0]}</span></NavLink>
        ))}
        {rest.length > 0 && (
          <button type="button" onClick={() => setMore(true)} className={moreActive ? 'active' : ''} style={moreActive ? { color: 'var(--brand)' } : undefined}>
            <Grid2x2 aria-hidden /><span>More</span>
          </button>
        )}
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="More">
        <div className="sheet-grid">
          {rest.map((i) => (
            <NavLink key={i.to} to={i.to}><i.icon aria-hidden />{i.label}</NavLink>
          ))}
          <NavLink to="/account"><KeyRound aria-hidden />Account</NavLink>
        </div>
      </Modal>
    </div>
  );
}
