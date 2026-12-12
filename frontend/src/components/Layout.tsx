import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/authContext';

function pillNavClass(isActive: boolean): string {
  return `rounded-full px-4 py-1.5 text-sm font-medium transition-all ${
    isActive
      ? 'bg-white text-[#E63946] shadow-sm'
      : 'text-white/90 hover:bg-white/15 hover:text-white'
  }`;
}

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isHome = location.pathname === '/';
  const isAdminRoute = location.pathname.startsWith('/admin');

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await logout();
    void navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#FFFFFF] text-[#17212B]">
      <header
        className={
          isHome
            ? 'absolute inset-x-0 top-0 z-30 bg-transparent'
            : 'sticky top-0 z-30 border-b border-white/10 bg-[#142B3B] shadow-sm'
        }
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            to="/"
            aria-label="Event Ticket Booking"
            className="flex items-center gap-2.5 text-white"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#258F91] text-lg font-extrabold text-white shadow-md">
              e
            </span>
            <span className="hidden text-base font-bold tracking-tight sm:inline">Eventix</span>
          </Link>

          <nav
            aria-label="Main navigation"
            className="hidden items-center gap-1 rounded-full border border-white/20 bg-white/15 px-2 py-1 backdrop-blur-md lg:flex"
          >
            <NavLink to="/" end className={({ isActive }) => pillNavClass(isActive)}>
              Home
            </NavLink>
            <NavLink to="/events" className={({ isActive }) => pillNavClass(isActive)}>
              Events
            </NavLink>

            {user ? (
              <NavLink to="/bookings" className={({ isActive }) => pillNavClass(isActive)}>
                My Bookings
              </NavLink>
            ) : null}

            {user?.role === 'admin' ? (
              <NavLink to="/admin" className={({ isActive }) => pillNavClass(isActive)}>
                Admin
              </NavLink>
            ) : null}
          </nav>

          <div className="hidden items-center gap-2.5 lg:flex">
            {user ? (
              <>
                <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-sm">
                  {user.email}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void handleLogout();
                  }}
                  className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-[#142B3B] shadow-sm transition-colors hover:bg-[#F5F7F8]"
                >
                  Logout
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-full border border-white/30 bg-white/10 px-4 py-1.5 text-sm font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-[#E63946] shadow-sm transition-colors hover:bg-[#F5F7F8]"
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            onClick={() => {
              setMobileMenuOpen((prev) => !prev);
            }}
            className="inline-flex items-center justify-center rounded-full border border-white/25 bg-white/15 px-3 py-1.5 text-sm font-semibold text-white backdrop-blur-md lg:hidden"
          >
            {mobileMenuOpen ? '✕' : '☰'}
          </button>
        </div>

        {mobileMenuOpen ? (
          <div className="border-t border-white/15 bg-[#142B3B]/95 px-4 py-4 backdrop-blur-md lg:hidden">
            <div className="flex flex-col gap-2">
              <Link
                to="/"
                onClick={() => {
                  setMobileMenuOpen(false);
                }}
                className="rounded-lg px-3 py-2 text-sm font-medium text-white hover:bg-white/10"
              >
                Home
              </Link>
              <Link
                to="/events"
                onClick={() => {
                  setMobileMenuOpen(false);
                }}
                className="rounded-lg px-3 py-2 text-sm font-medium text-white hover:bg-white/10"
              >
                Events
              </Link>

              {user ? (
                <Link
                  to="/bookings"
                  onClick={() => {
                    setMobileMenuOpen(false);
                  }}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-white hover:bg-white/10"
                >
                  My Bookings
                </Link>
              ) : null}

              {user?.role === 'admin' ? (
                <Link
                  to="/admin"
                  onClick={() => {
                    setMobileMenuOpen(false);
                  }}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-white hover:bg-white/10"
                >
                  Admin
                </Link>
              ) : null}

              <div className="mt-2 flex flex-wrap gap-2 border-t border-white/15 pt-3">
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      void handleLogout();
                    }}
                    className="w-full rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#142B3B]"
                  >
                    Logout ({user.email})
                  </button>
                ) : (
                  <>
                    <Link
                      to="/login"
                      onClick={() => {
                        setMobileMenuOpen(false);
                      }}
                      className="flex-1 rounded-full border border-white/30 px-4 py-2 text-center text-sm font-semibold text-white"
                    >
                      Login
                    </Link>
                    <Link
                      to="/register"
                      onClick={() => {
                        setMobileMenuOpen(false);
                      }}
                      className="flex-1 rounded-full bg-[#E63946] px-4 py-2 text-center text-sm font-semibold text-white"
                    >
                      Sign Up
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </header>

      <main
        className={
          isHome || isAdminRoute
            ? 'w-full flex-1'
            : 'mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6'
        }
      >
        <Outlet />
      </main>

      <footer className="bg-[#142B3B] text-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-3 sm:col-span-2">
              <Link to="/" className="flex items-center gap-2.5 text-white">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#258F91] text-base font-extrabold text-white">
                  e
                </span>
                <span className="text-lg font-bold tracking-tight">Eventix</span>
              </Link>
              <p className="max-w-md text-sm text-white/75">
                Your gateway to live concerts, festivals, conferences, sports, and theatre with
                instant seat reservation.
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#DDF3EA]">
                Explore
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-white/80">
                <li>
                  <Link to="/" className="transition-colors hover:text-white">
                    Home
                  </Link>
                </li>
                <li>
                  <Link to="/events" className="transition-colors hover:text-white">
                    All Events
                  </Link>
                </li>
                {user ? (
                  <li>
                    <Link to="/bookings" className="transition-colors hover:text-white">
                      My Bookings
                    </Link>
                  </li>
                ) : null}
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#DDF3EA]">
                Account
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-white/80">
                {user ? (
                  <>
                    <li>
                      <span className="text-xs text-white/65">Signed in as {user.email}</span>
                    </li>
                    <li>
                      <Link to="/bookings" className="transition-colors hover:text-white">
                        Manage Bookings
                      </Link>
                    </li>
                  </>
                ) : (
                  <>
                    <li>
                      <Link to="/login" className="transition-colors hover:text-white">
                        Login
                      </Link>
                    </li>
                    <li>
                      <Link to="/register" className="transition-colors hover:text-white">
                        Sign Up
                      </Link>
                    </li>
                  </>
                )}
              </ul>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-2 border-t border-white/10 pt-6 text-xs text-white/65 sm:flex-row sm:items-center sm:justify-between">
            <span>Event Ticket Booking System</span>
            <span>All event times displayed in your local timezone</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
