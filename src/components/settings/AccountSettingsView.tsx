"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronRight,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  Save,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  getRoleLabel,
  getStudentCodeText,
  isStudentRole,
} from "@/lib/models/domain";
import { profilesService } from "@/lib/services/profiles";
import { extractErrorMessage } from "@/lib/utils/format";
import { UserAvatar } from "@/components/ui/UserAvatar";
import {
  MascotDomeLime,
  PixelStar,
  PuzzleCream,
} from "@/components/ui/MethusMascots";

export function AccountSettingsView() {
  const { profile, refreshProfile, signOut } = useAuth();
  const toast = useToast();
  const [fullName, setFullName] = useState(profile?.fullName ?? "");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (profile?.fullName && !isSaving) {
      setFullName(profile.fullName);
    }
  }, [profile?.fullName, isSaving]);

  if (!profile) return null;

  const isStudent = isStudentRole(profile.role);

  const handleCopyStudentCode = async () => {
    if (profile.studentCode == null) return;
    try {
      await navigator.clipboard.writeText(String(profile.studentCode));
      toast.showSuccess(`Đã sao chép MSSV: ${profile.studentCode}`);
    } catch {
      toast.showInfo(`MSSV của bạn: ${profile.studentCode}`);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = fullName.trim();
    if (!trimmed) {
      toast.showError("Vui lòng nhập họ và tên");
      return;
    }
    setIsSaving(true);
    try {
      if (trimmed !== profile.fullName) {
        await profilesService.update(profile.id, { fullName: trimmed });
      }
      await refreshProfile();
      toast.showSuccess("Đã cập nhật thông tin tài khoản.");
    } catch (error) {
      toast.showError(extractErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header matching Methus SV/GV pages */}
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[#161514] sm:text-4xl">
          Cài đặt tài khoản
        </h1>
        <p className="mt-2 text-sm text-[#55585C] sm:text-base">
          Quản lý hồ sơ hiển thị, mã định danh và bảo mật tài khoản của bạn.
        </p>
      </div>

      {/* 12-Col Methus Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left 5 Cols: Identity Spotlight Card */}
        <section className="flex flex-col items-center justify-between rounded-[24px] border border-[#E9EAE5] bg-white p-7 text-center lg:col-span-5">
          <div className="flex flex-col items-center">
            <div className="rounded-full p-1 ring-2 ring-[#CBF71F]">
              <UserAvatar
                name={profile.fullName}
                avatarUrl={profile.avatarUrl}
                size="xl"
              />
            </div>
            <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#CBF71F] px-3.5 py-1 text-xs font-extrabold text-[#161514]">
              <UserRound className="h-3.5 w-3.5" />
              {getRoleLabel(profile.role)}
            </span>
            <h2 className="mt-3 text-xl font-extrabold text-[#161514]">
              {profile.fullName}
            </h2>
            <p className="mt-1 break-all text-sm text-[#55585C]">
              {profile.email}
            </p>
            <p className="mt-2 text-xs text-[#8A8C86]">
              Ảnh đại diện được đồng bộ từ tài khoản Google.
            </p>
          </div>

          {isStudent && (
            <div className="mt-6 w-full rounded-[18px] bg-[#F2FFC4] p-4 text-left">
              <p className="text-xs font-semibold text-[#55585C]">
                Mã số sinh viên (MSSV)
              </p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="font-mono text-2xl font-extrabold tracking-wider text-[#161514]">
                  {getStudentCodeText(profile)}
                </span>
                <button
                  type="button"
                  disabled={profile.studentCode == null}
                  onClick={() => void handleCopyStudentCode()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-[#161514] transition hover:bg-[#161514] hover:text-white disabled:opacity-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Sao chép
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right 7 Cols: Editable Form + Security Actions */}
        <div className="space-y-6 lg:col-span-7">
          <form
            onSubmit={(e) => void handleSave(e)}
            className="rounded-[24px] border border-[#E9EAE5] bg-white p-6 sm:p-7"
          >
            <h2 className="text-lg font-extrabold text-[#161514]">
              Thông tin hiển thị
            </h2>
            <p className="mt-1 text-xs text-[#55585C]">
              Tên này sẽ hiển thị trên bảng điểm, lớp học và báo cáo vấn đáp AI.
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="settingsFullName"
                  className="mb-2 block text-sm font-bold text-[#161514]"
                >
                  Họ và tên
                </label>
                <input
                  id="settingsFullName"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nhập họ và tên hiển thị"
                  required
                  className="h-[50px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm font-medium text-[#161514] outline-none transition focus:border-[#161514] focus:bg-white"
                />
              </div>

              <div className="divide-y divide-[#E9EAE5] rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] px-4">
                <InfoRow label="Email đăng nhập" value={profile.email} />
                <InfoRow label="Không gian vai trò" value={getRoleLabel(profile.role)} />
                {isStudent && (
                  <InfoRow label="MSSV" value={getStudentCodeText(profile)} mono />
                )}
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#161514] px-6 text-sm font-bold text-white transition hover:bg-[#3A3834] disabled:opacity-60 sm:w-auto"
                >
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Lưu thay đổi
                </button>
              </div>
            </div>
          </form>

          {/* Security & Sign Out */}
          <section className="overflow-hidden rounded-[24px] border border-[#E9EAE5] bg-white">
            <div className="flex items-center gap-2 border-b border-[#E9EAE5] px-6 py-4">
              <ShieldCheck className="h-4 w-4 text-[#161514]" />
              <h2 className="text-sm font-extrabold text-[#161514]">
                Bảo mật &amp; Phiên đăng nhập
              </h2>
            </div>
            <div className="divide-y divide-[#E9EAE5]">
              <Link
                href="/update-password"
                className="flex items-center justify-between px-6 py-4 transition hover:bg-[#F8F9F4]"
              >
                <span className="flex items-center gap-3">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#F2FFC4] text-[#161514]">
                    <KeyRound className="h-4 w-4" />
                  </span>
                  <span>
                    <span className="block text-sm font-bold text-[#161514]">
                      Đổi mật khẩu
                    </span>
                    <span className="block text-xs text-[#55585C]">
                      Cập nhật mật khẩu mới cho tài khoản của bạn
                    </span>
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#55585C]" />
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex w-full items-center justify-between px-6 py-4 text-left transition hover:bg-[#FEF2F2]"
              >
                <span className="flex items-center gap-3">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEE2E2] text-[#DC2626]">
                    <LogOut className="h-4 w-4" />
                  </span>
                  <span>
                    <span className="block text-sm font-bold text-[#DC2626]">
                      Đăng xuất
                    </span>
                    <span className="block text-xs text-[#55585C]">
                      Kết thúc phiên đăng nhập trên thiết bị này
                    </span>
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#DC2626]" />
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* Bottom Methus Mascot Banner */}
      <section className="flex flex-col items-start justify-between gap-4 rounded-[24px] bg-[#F2FFC4] px-7 py-6 sm:flex-row sm:items-center sm:px-9">
        <div>
          <h3 className="text-lg font-extrabold text-[#161514]">
            Hồ sơ gọn gàng, học tập tập trung!
          </h3>
          <p className="mt-1 text-sm text-[#55585C]">
            Mọi thay đổi về họ tên sẽ tự động đồng bộ trên toàn hệ thống Methus.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2" aria-hidden="true">
          <PixelStar size={20} />
          <MascotDomeLime size={74} />
          <PuzzleCream size={74} />
        </div>
      </section>
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 text-sm">
      <span className="text-[#55585C]">{label}</span>
      <span
        className={`truncate font-bold text-[#161514] ${mono ? "font-mono tracking-wider" : ""}`}
      >
        {value}
      </span>
    </div>
  );
}
