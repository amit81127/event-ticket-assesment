import { Link, NavLink, Outlet } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/', label: 'Events', end: true },
  { to: '/bookings', label: 'My Bookings', end: false },
  { to: '/admin', label: 'Admin', end: false },
  { to: '/login', label: 'Login', end: false },
  { to: '/register', label: 'Register', end: false },
] as const;

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            to="/"
            className="text-lg font-bold tracking-tight text-slate-900 hover:text-indigo-600"
          >
            Event Ticket Booking
          </Link>

          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-2 sm:gap-4">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 text-xs text-slate-500 sm:px-6">
          <span>Event Ticket Booking System</span>
          <span>All event times displayed in your local timezone</span>
        </div>
      </footer>
    </div>
  );
}
