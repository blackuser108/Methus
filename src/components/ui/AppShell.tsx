"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  LogOut,
  Settings,
  KeyRound,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { MethusLogo } from "./MethusLogo";
import { UserAvatar } from "./UserAvatar";

export interface ShellNavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
  exact?: boolean;
}

interface AppShellProps {
  roleTitle: string;
  roleSubtitle: string;
  headerSubtitle?: string;
  headerExtra?: React.ReactNode;
  settingsHref: string;
  navItems: ShellNavItem[];
  onRefresh?: () => void;
  isRefreshing?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  roleTitle,
  roleSubtitle,
  headerSubtitle,
  headerExtra,
  settingsHref,
  navItems,
  onRefresh,
  isRefreshing = false,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const { profile, warning, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const isActive = (item: ShellNavItem) => {
    if (item.exact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  return (
    <div className="min-h-screen bg-[#F8F9F4] text-[#161514]">
      <div className="mx-auto flex min-h-screen max-w-[1440px] flex-col lg:flex-row">
        {/* Desktop Sidebar (Figma 50:8 / 50:507 / 51:2969 — 256px white) */}
        <aside className="hidden w-[256px] shrink-0 flex-col border-r border-[#E9EAE5] bg-white px-6 py-7 lg:sticky lg:top-0 lg:flex lg:h-screen">
          <div className="pb-6">
            <MethusLogo href={navItems[0]?.href ?? "/"} subtitle={roleTitle} />
          </div>

          <nav className="flex flex-col gap-2" aria-label="Điều hướng chính">
            {navItems.map((item) => {
              const active = isActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-[44px] items-center gap-3 rounded-[16px] px-4 py-2.5 text-sm font-semibold transition ${
                    active
                      ? "bg-[#CBF71F] font-bold text-[#161514]"
                      : "text-[#55585C] hover:bg-[#F8F9F4] hover:text-[#161514]"
                  }`}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span className="leading-snug">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto border-t border-[#E9EAE5] pt-5 text-xs text-[#55585C]">
            <p className="font-bold text-[#55585C]">Methus Platform</p>
            <p className="mt-1 text-xs leading-relaxed text-[#55585C]">
              {roleSubtitle}
            </p>
            <button
              type="button"
              onClick={() => void signOut()}
              className="mt-3 inline-flex items-center gap-2 rounded-full px-2 py-1.5 text-xs font-bold text-[#55585C] transition hover:bg-[#FEF2F2] hover:text-[#DC2626]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Đăng xuất
            </button>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 border-b border-[#E9EAE5] bg-[#F8F9F4]/90 backdrop-blur-md">
            <div className="flex min-h-[72px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-10">
              <div className="flex min-w-0 items-center gap-3">
                <div className="lg:hidden">
                  <MethusLogo href={navItems[0]?.href ?? "/"} size="sm" />
                </div>
                <span className="hidden truncate text-sm font-medium text-[#55585C] lg:inline">
                  {headerSubtitle ?? roleSubtitle}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                {headerExtra}
                {onRefresh && (
                  <button
                    type="button"
                    onClick={onRefresh}
                    disabled={isRefreshing}
                    title="Làm mới dữ liệu"
                    aria-label="Làm mới dữ liệu"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#E9EAE5] bg-white text-[#161514] transition hover:bg-[#F2FFC4] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
                    />
                  </button>
                )}

                <div className="relative" ref={menuRef}>
                  <button
                    type="button"
                    aria-label="Tài khoản"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen((v) => !v)}
                    className="flex items-center gap-3 rounded-full border border-[#E9EAE5] bg-white py-1.5 pl-4 pr-2 text-right transition hover:border-[#161514]"
                  >
                    <div className="hidden max-w-[160px] sm:block">
                      <p className="truncate text-xs leading-tight text-[#55585C]">
                        {roleTitle}
                      </p>
                      <p className="truncate text-sm font-bold leading-tight text-[#161514]">
                        {profile?.fullName ?? ""}
                      </p>
                    </div>
                    <UserAvatar
                      name={profile?.fullName}
                      avatarUrl={profile?.avatarUrl}
                      size="md"
                    />
                    <ChevronDown className="mr-1 h-4 w-4 text-[#55585C]" />
                  </button>

                  {menuOpen && (
                    <div className="absolute right-0 mt-2 w-60 rounded-[20px] border border-[#E9EAE5] bg-white p-2 shadow-xl">
                      <div className="border-b border-[#E9EAE5] px-3 py-2 sm:hidden">
                        <p className="truncate text-sm font-bold text-[#161514]">
                          {profile?.fullName}
                        </p>
                        <p className="truncate text-xs text-[#55585C]">
                          {profile?.email}
                        </p>
                      </div>
                      <Link
                        href={settingsHref}
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-[#161514] hover:bg-[#F8F9F4]"
                      >
                        <Settings className="h-4 w-4 text-[#161514]" />
                        Cài đặt tài khoản
                      </Link>
                      <Link
                        href="/update-password"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-[#161514] hover:bg-[#F8F9F4]"
                      >
                        <KeyRound className="h-4 w-4 text-[#161514]" />
                        Đổi mật khẩu
                      </Link>
                      <div className="my-1.5 border-t border-[#E9EAE5]" />
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void signOut();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <LogOut className="h-4 w-4" />
                        Đăng xuất
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile Horizontal Pill Nav Bar */}
            <nav
              className="flex gap-2 overflow-x-auto border-t border-[#E9EAE5] bg-white px-4 py-2.5 lg:hidden"
              aria-label="Điều hướng di động"
            >
              {navItems.map((item) => {
                const active = isActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition ${
                      active
                        ? "bg-[#CBF71F] text-[#161514]"
                        : "border border-[#E9EAE5] bg-[#F8F9F4] text-[#55585C]"
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </header>

          {/* Main Content */}
          <main className="flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
            <div className="mx-auto max-w-[1120px]">
              {warning && (
                <div className="mb-5 rounded-[16px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]">
                  {warning}
                </div>
              )}
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
