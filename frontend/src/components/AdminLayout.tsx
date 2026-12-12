import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

interface AdminLayoutProps {
  children: ReactNode;
}

function sidebarLinkClass({ isActive }: { isActive: boolean }): string {
  return `flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
    isActive
      ? 'bg-[#E63946] text-white shadow-sm'
      : 'text-white/80 hover:bg-white/10 hover:text-white'
  }`;
}

export function AdminLayout({ children }: AdminLayoutProps) {
  return (
    <div className="flex min-h-[calc(100vh-120px)] flex-col bg-[#F5F7F8] lg:flex-row">
      <aside className="w-full shrink-0 bg-[#142B3B] text-white lg:w-64">
        <div className="border-b border-white/10 px-5 py-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#DDF3EA]">
            Admin Console
          </p>
          <p className="mt-0.5 text-sm font-bold text-white">Eventix Management</p>
        </div>

        <nav aria-label="Admin sidebar navigation" className="flex gap-2 p-3 lg:flex-col">
          <NavLink to="/admin" end className={sidebarLinkClass}>
            <span>Events &amp; Capacity</span>
          </NavLink>
          <NavLink to="/admin/audit" className={sidebarLinkClass}>
            <span>User &amp; Ticket Audit Log</span>
          </NavLink>
          <NavLink to="/" className={sidebarLinkClass}>
            <span>Storefront Home</span>
          </NavLink>
        </nav>
      </aside>

      <div className="min-w-0 flex-1 p-5 sm:p-8">{children}</div>
    </div>
  );
}
