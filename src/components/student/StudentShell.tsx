"use client";

import React from "react";
import {
  LayoutDashboard,
  GraduationCap,
  BookOpenCheck,
  AlertCircle,
  Settings,
  Target,
  ClipboardCheck,
  History,
} from "lucide-react";
import { AppShell, type ShellNavItem } from "@/components/ui/AppShell";

const STUDENT_NAV: ShellNavItem[] = [
  {
    href: "/sv",
    label: "Tổng quan",
    icon: <LayoutDashboard className="h-4 w-4" />,
    exact: true,
  },
  {
    href: "/sv/on-tap",
    label: "Lỗ hổng & Lịch FSRS",
    icon: <Target className="h-4 w-4" />,
  },
  {
    href: "/sv/kiem-tra-tong",
    label: "Bài kiểm tra tổng",
    icon: <ClipboardCheck className="h-4 w-4" />,
  },
  {
    href: "/sv/lich-su",
    label: "Lịch sử đề đã làm",
    icon: <History className="h-4 w-4" />,
  },
  {
    href: "/sv/kip-thi",
    label: "Ngân hàng đề / Chẩn đoán",
    icon: <BookOpenCheck className="h-4 w-4" />,
  },
  {
    href: "/sv/lop",
    label: "Lớp học",
    icon: <GraduationCap className="h-4 w-4" />,
  },
  {
    href: "/sv/cau-sai",
    label: "Câu sai",
    icon: <AlertCircle className="h-4 w-4" />,
  },
  {
    href: "/sv/cai-dat",
    label: "Cài đặt",
    icon: <Settings className="h-4 w-4" />,
  },
];

export function StudentShell({
  onRefresh,
  isRefreshing,
  children,
}: {
  onRefresh?: () => void;
  isRefreshing?: boolean;
  children: React.ReactNode;
}) {
  return (
    <AppShell
      roleTitle="Sinh viên"
      roleSubtitle="Không gian học tập & làm bài thi"
      settingsHref="/sv/cai-dat"
      navItems={STUDENT_NAV}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
    >
      {children}
    </AppShell>
  );
}
