import React from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  Clapperboard,
  Film,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Settings,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

const navItems = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/media", label: "Media Library", icon: Film },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function Layout() {
  const { user, logout } = useAuth();

  return (
    <div className="flex h-screen bg-[#fafaf9] text-zinc-900 overflow-hidden">
      <aside className="w-60 shrink-0 bg-white border-r border-stone-200 flex flex-col justify-between">
        <div>
          <div className="h-16 px-5 flex items-center gap-3 border-b border-stone-200">
            <div className="w-8 h-8 rounded-full bg-zinc-900 flex items-center justify-center">
              <Clapperboard className="w-3.5 h-3.5 text-white" />
            </div>
            <div>
              <span className="font-serif-display text-xl leading-none text-zinc-900">
                ClipForge
              </span>
              <span className="block text-[9px] font-mono uppercase tracking-[0.2em] text-amber-700 mt-0.5">
                Editorial Suite
              </span>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm font-medium transition-all ${
                      isActive
                        ? "bg-zinc-900 text-white shadow-sm"
                        : "text-zinc-500 hover:text-zinc-900 hover:bg-stone-100"
                    }`
                  }
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="p-3.5 border-t border-stone-200 space-y-2">
          <div className="px-3.5 py-2.5 rounded-2xl bg-stone-50 border border-stone-200/80">
            <p className="text-xs font-semibold text-zinc-900 truncate">
              {user?.full_name || "Creator"}
            </p>
            <p className="text-[11px] font-mono text-zinc-500 truncate">{user?.email}</p>
          </div>
          <button
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-full text-xs font-medium text-zinc-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto bg-[#fafaf9]">
        <Outlet />
      </main>
    </div>
  );
}
