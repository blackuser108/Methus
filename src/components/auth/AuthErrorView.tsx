"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, LogIn } from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase/client";

interface AuthErrorViewProps {
  title?: string;
  message?: string;
  details?: string;
  signOutBeforeRedirect?: boolean;
}

export function AuthErrorView({
  title = "Lỗi Xác thực / Sai quyền",
  message = "Phiên đăng nhập đã hết hạn hoặc vai trò tài khoản không phù hợp với không gian bạn chọn.",
  details,
  signOutBeforeRedirect = true,
}: AuthErrorViewProps) {
  const router = useRouter();

  const handleReturnToLogin = async () => {
    if (signOutBeforeRedirect) {
      try {
        const supabase = getSupabaseClient();
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        // Ignore
      }
    }
    router.replace("/dang-nhap");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8F9F4] p-6">
      <div className="w-full max-w-[460px] rounded-[24px] border border-[#E9EAE5] bg-white p-8 shadow-sm">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#FFD6F5]">
          <ShieldAlert className="h-8 w-8 text-[#161514]" />
        </div>
        <div className="mt-4 flex justify-center">
          <span className="rounded-full bg-[#FFF04A] px-3.5 py-1 text-[11px] font-bold tracking-wider text-[#161514]">
            LỖI HỆ THỐNG • KIỂM TRA QUYỀN
          </span>
        </div>
        <h1 className="mt-3 text-center text-2xl font-extrabold tracking-tight text-[#161514]">
          {title}
        </h1>
        <p className="mt-2.5 text-center text-sm leading-relaxed text-[#55585C]">
          {message}
        </p>
        {details && (
          <div className="mt-4 rounded-[16px] border border-[#FCD34D] bg-[#FFF6E0] p-3.5 text-xs leading-relaxed text-[#161514]">
            {details}
          </div>
        )}
        <button
          type="button"
          onClick={() => void handleReturnToLogin()}
          className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#161514] font-bold text-white transition hover:bg-[#3A3834]"
        >
          <LogIn className="h-4 w-4" />
          Về Đăng nhập
        </button>
      </div>
    </div>
  );
}
