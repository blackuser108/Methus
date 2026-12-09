"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  GraduationCap,
  Presentation,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { profilesService } from "@/lib/services/profiles";
import {
  getRoleLabel,
  isLecturerRole,
  matchesRequestedRole,
} from "@/lib/models/domain";
import { extractErrorMessage } from "@/lib/utils/format";
import { useToast } from "@/components/providers/ToastProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import { MethusLogo } from "@/components/ui/MethusLogo";
import {
  DoodleBolt,
  DoodleSpark,
  DoodleSpring,
  MascotBeanYellow,
  MascotClawBlack,
  MascotBeanBlue,
  MascotDomeLime,
  MascotDropPink,
  PuzzleLockBlue,
  PuzzleLockPink,
  PuzzleMixYellow,
} from "@/components/ui/MethusMascots";

const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function AuthPage() {
  const router = useRouter();
  const toast = useToast();
  const { refreshProfile } = useAuth();

  const [isSigningIn, setIsSigningIn] = useState(true);
  const [selectedRole, setSelectedRole] = useState<"student" | "lecturer">(
    "student"
  );
  const [isRecovering, setIsRecovering] = useState(false);
  const [isEnteringOtp, setIsEnteringOtp] = useState(false);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifyingRole, setIsVerifyingRole] = useState(false);
  const [inlineAlert, setInlineAlert] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "signup") {
      setIsSigningIn(false);
    }
  }, []);

  const headerTitle = isRecovering
    ? "Quên mật khẩu"
    : isSigningIn
      ? "Đăng nhập"
      : "Đăng ký";

  const headerSubtitle = isRecovering
    ? "Nhập email để nhận mã OTP đặt lại mật khẩu mới."
    : isSigningIn
      ? "Chào bạn quay lại, mình học tiếp nhé!"
      : "Thêm một mảnh ghép mới cho lớp học!";

  const selectedRoleLabel =
    selectedRole === "lecturer" ? "Giảng viên" : "Sinh viên";

  const switchTab = (signIn: boolean) => {
    setIsSigningIn(signIn);
    setIsRecovering(false);
    setIsEnteringOtp(false);
    setInlineAlert(null);
  };

  const verifyRoleAndNavigate = async (isSignUp: boolean) => {
    setIsVerifyingRole(true);
    setInlineAlert(null);
    try {
      const supabase = getSupabaseClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        setIsVerifyingRole(false);
        router.replace("/loi-xac-thuc");
        return;
      }

      const result = await profilesService.loadCurrentUserProfile({
        syncRoleIfNew: isSignUp ? selectedRole : null,
        syncFullName:
          isSignUp && fullName.trim().length > 0 ? fullName.trim() : null,
      });

      const profile = result.profile;
      if (!profile) {
        setIsVerifyingRole(false);
        router.replace("/loi-xac-thuc");
        return;
      }

      if (isSignUp && !matchesRequestedRole(profile, selectedRole)) {
        try {
          await supabase.auth.signOut({ scope: "local" });
        } catch {
          // Ignore
        }
        setIsVerifyingRole(false);
        setInlineAlert(
          `Tài khoản "${profile.email}" thuộc vai trò ${getRoleLabel(profile.role)}, không khớp với không gian ${selectedRoleLabel} mà bạn đã chọn.`
        );
        return;
      }

      await refreshProfile();
      router.replace(isLecturerRole(profile.role) ? "/gv" : "/sv");
    } catch (error) {
      setIsVerifyingRole(false);
      toast.showError(extractErrorMessage(error));
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineAlert(null);

    const cleanEmail = email.trim();
    const cleanPassword = password.trim();

    if (!isSigningIn && !fullName.trim()) {
      setInlineAlert("Vui lòng nhập họ và tên.");
      return;
    }
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      setInlineAlert("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    if (cleanPassword.length < 6) {
      setInlineAlert("Mật khẩu phải có ít nhất 6 ký tự.");
      return;
    }
    if (!isSigningIn && password !== confirmPassword) {
      setInlineAlert("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (!isSigningIn && !acceptedTerms) {
      setInlineAlert("Vui lòng đồng ý với Điều khoản sử dụng và Chính sách bảo mật.");
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = getSupabaseClient();
      if (isSigningIn) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPassword,
        });
        if (error) throw error;
        if (data.session) {
          await verifyRoleAndNavigate(false);
        }
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: cleanPassword,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
            data: {
              full_name: fullName.trim(),
              role: selectedRole,
              registered_in_app: true,
            },
          },
        });
        if (error) throw error;

        const identities = data.user?.identities;
        if (identities && identities.length === 0) {
          setInlineAlert(
            "Email này đã được đăng ký trước đó. Vui lòng chuyển sang tab Đăng nhập."
          );
          return;
        }

        if (data.session) {
          await verifyRoleAndNavigate(true);
          return;
        }

        toast.showSuccess(
          `Đăng ký tài khoản ${selectedRoleLabel} thành công! Vui lòng kiểm tra hộp thư Gmail để xác nhận email trước khi đăng nhập.`
        );
        switchTab(true);
      }
    } catch (error) {
      const msg = extractErrorMessage(error);
      setInlineAlert(msg);
      toast.showError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setInlineAlert(null);
    setIsSubmitting(true);
    try {
      const mode = isSigningIn ? "signin" : "signup";
      sessionStorage.setItem(
        "methus_oauth_intent",
        JSON.stringify({
          mode,
          role: selectedRole,
          fullName: !isSigningIn ? fullName.trim() : "",
        })
      );

      const supabase = getSupabaseClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?mode=${mode}&role=${selectedRole}`,
        },
      });
      if (error) throw error;
    } catch (error) {
      setIsSubmitting(false);
      const msg = extractErrorMessage(error);
      setInlineAlert(msg);
      toast.showError(msg);
    }
  };

  const handleSendRecoveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineAlert(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      setInlineAlert("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    setIsSubmitting(true);
    try {
      const supabase = getSupabaseClient();
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${window.location.origin}/update-password`,
      });
      if (error) throw error;
      toast.showSuccess("Đã gửi mã OTP đặt lại mật khẩu tới email của bạn");
      setIsEnteringOtp(true);
    } catch (error) {
      const msg = extractErrorMessage(error);
      setInlineAlert(msg);
      toast.showError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtpAndChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineAlert(null);
    if (!otp.trim()) {
      setInlineAlert("Vui lòng nhập mã OTP.");
      return;
    }
    if (newPassword.trim().length < 6) {
      setInlineAlert("Mật khẩu mới phải có ít nhất 6 ký tự.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setInlineAlert("Mật khẩu xác nhận không khớp.");
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = getSupabaseClient();
      const { error: otpErr } = await supabase.auth.verifyOtp({
        type: "recovery",
        email: email.trim(),
        token: otp.trim(),
      });
      if (otpErr) throw otpErr;

      const { error: updErr } = await supabase.auth.updateUser({
        password: newPassword.trim(),
      });
      if (updErr) throw updErr;

      toast.showSuccess("Cập nhật mật khẩu thành công");
      setIsRecovering(false);
      setIsEnteringOtp(false);
      setIsSigningIn(true);
      setOtp("");
      setNewPassword("");
      setConfirmNewPassword("");
    } catch (error) {
      const msg = extractErrorMessage(error);
      setInlineAlert(msg);
      toast.showError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const canvasBg = isSigningIn || isRecovering ? "bg-[#F2FFC4]" : "bg-[#EEF9FE]";

  return (
    <div className={`min-h-screen text-[#161514] transition-colors duration-300 ${canvasBg}`}>
      {/* Navbar (Figma 51:3310 / 51:3476 — 76px white) */}
      <header className="border-b border-[#E9EAE5] bg-white">
        <div className="mx-auto flex h-[76px] max-w-[1360px] items-center justify-between px-5 sm:px-8">
          <MethusLogo href="/" />
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-bold text-[#55585C] transition hover:bg-[#F8F9F4] hover:text-[#161514]"
          >
            <ArrowLeft className="h-4 w-4" />
            Trang chủ
          </Link>
        </div>
      </header>

      {/* 3-Column Stage matching Figma Login (51:3308) & Sign Up (51:3473) */}
      <main className="mx-auto grid max-w-[1360px] items-center gap-8 px-4 py-8 sm:px-8 lg:min-h-[calc(100vh-76px)] lg:grid-cols-[1fr_480px_1fr] lg:py-12">
        {/* Decor Left */}
        <div
          className="hidden flex-col items-center justify-between gap-14 py-8 select-none lg:flex"
          aria-hidden="true"
        >
          {isSigningIn || isRecovering ? (
            <>
              <div className="self-end pr-8">
                <DoodleBolt size={44} />
              </div>
              <div className="-rotate-12 transition-transform duration-300 hover:rotate-0">
                <PuzzleLockBlue size={150} />
              </div>
              <div className="self-start pl-6 rotate-6">
                <MascotDomeLime size={126} />
              </div>
              <div className="self-center">
                <DoodleSpring size={46} />
              </div>
            </>
          ) : (
            <>
              <div className="self-end pr-6">
                <DoodleSpark size={44} />
              </div>
              <div className="-rotate-6">
                <MascotClawBlack size={146} />
              </div>
              <div className="self-start pl-4 rotate-12">
                <PuzzleMixYellow size={142} />
              </div>
              <div className="self-end pr-10">
                <DoodleSpring size={44} />
              </div>
            </>
          )}
        </div>

        {/* Center Auth Card (480px white rounded-[24px]) */}
        <section className="mx-auto w-full max-w-[480px] rounded-[24px] border border-[#E9EAE5] bg-white p-6 shadow-[0_8px_30px_rgba(22,21,20,0.05)] sm:p-10">
          {/* Card Header */}
          <div className="flex flex-col items-center text-center">
            <span className="inline-grid h-14 w-14 place-items-center rounded-[16px] bg-[#CBF71F] text-2xl font-extrabold leading-none text-[#161514]">
              m
            </span>
            <h1 className="mt-3.5 text-[30px] font-extrabold leading-tight tracking-tight text-[#161514]">
              {headerTitle}
            </h1>
            <p className="mt-1.5 text-sm text-[#55585C]">{headerSubtitle}</p>
          </div>

          {/* Pill Segmented Tabs (Figma 51:3308 / 51:3473) */}
          {!isRecovering && (
            <div className="mt-6 grid grid-cols-2 gap-1 rounded-full bg-[#F8F9F4] p-1">
              <button
                type="button"
                aria-pressed={isSigningIn}
                onClick={() => switchTab(true)}
                className={`h-11 rounded-full text-sm font-bold transition ${
                  isSigningIn
                    ? "bg-[#CBF71F] text-[#161514]"
                    : "text-[#55585C] hover:text-[#161514]"
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                aria-pressed={!isSigningIn}
                onClick={() => switchTab(false)}
                className={`h-11 rounded-full text-sm font-bold transition ${
                  !isSigningIn
                    ? "bg-[#CBF71F] text-[#161514]"
                    : "text-[#55585C] hover:text-[#161514]"
                }`}
              >
                Đăng ký
              </button>
            </div>
          )}

          {/* Inline Error Alert */}
          {inlineAlert && (
            <div className="mt-5 flex items-start gap-2.5 rounded-[16px] border border-[#FCA5A5] bg-[#FEF2F2] p-3.5 text-xs leading-relaxed text-[#991B1B]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
              <span>{inlineAlert}</span>
            </div>
          )}

          {isRecovering ? (
            <form
              onSubmit={(e) =>
                void (isEnteringOtp
                  ? handleVerifyOtpAndChangePassword(e)
                  : handleSendRecoveryOtp(e))
              }
              className="mt-6 space-y-4"
            >
              <div>
                <label className="mb-2 block text-sm font-bold text-[#161514]">
                  Email tài khoản
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isEnteringOtp}
                  placeholder="email@university.edu.vn"
                  required
                  className="h-[52px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm text-[#161514] placeholder:text-[#55585C]/70 outline-none transition focus:border-[#161514] focus:bg-white disabled:opacity-60"
                />
              </div>

              {isEnteringOtp && (
                <>
                  <div>
                    <label className="mb-2 block text-sm font-bold text-[#161514]">
                      Mã OTP từ email
                    </label>
                    <input
                      type="text"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value)}
                      placeholder="Nhập mã OTP 6 chữ số"
                      required
                      className="h-[52px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 font-mono text-sm tracking-widest text-[#161514] outline-none transition focus:border-[#161514] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-bold text-[#161514]">
                      Mật khẩu mới
                    </label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="h-[52px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm text-[#161514] outline-none transition focus:border-[#161514] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-bold text-[#161514]">
                      Xác nhận mật khẩu mới
                    </label>
                    <input
                      type="password"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="h-[52px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm text-[#161514] outline-none transition focus:border-[#161514] focus:bg-white"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#161514] text-base font-bold text-white transition hover:bg-[#3A3834] disabled:bg-[#E9EAE5] disabled:text-[#8A8C86]"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {isEnteringOtp
                  ? "Xác nhận OTP & Đổi mật khẩu"
                  : "Gửi mã OTP đặt lại mật khẩu"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsRecovering(false);
                  setIsEnteringOtp(false);
                  setInlineAlert(null);
                }}
                className="w-full py-2 text-center text-sm font-bold text-[#161514] hover:underline"
              >
                ← Quay lại Đăng nhập
              </button>
            </form>
          ) : (
            <form
              onSubmit={(e) => void handleEmailAuth(e)}
              className="mt-6 space-y-4"
            >
              {/* Role Selector (Sign Up only — Figma 51:3473) */}
              {!isSigningIn && (
                <div>
                  <label className="mb-2 block text-sm font-bold text-[#161514]">
                    Vai trò tài khoản
                  </label>
                  <div className="grid grid-cols-2 gap-2 rounded-[16px] bg-[#F8F9F4] p-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRole("student")}
                      className={`flex h-11 items-center justify-center gap-2 rounded-[12px] text-sm font-bold transition ${
                        selectedRole === "student"
                          ? "bg-[#161514] text-white"
                          : "text-[#55585C] hover:text-[#161514]"
                      }`}
                    >
                      <GraduationCap className="h-4 w-4" />
                      Sinh viên
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRole("lecturer")}
                      className={`flex h-11 items-center justify-center gap-2 rounded-[12px] text-sm font-bold transition ${
                        selectedRole === "lecturer"
                          ? "bg-[#161514] text-white"
                          : "text-[#55585C] hover:text-[#161514]"
                      }`}
                    >
                      <Presentation className="h-4 w-4" />
                      Giảng viên
                    </button>
                  </div>
                </div>
              )}

              {!isSigningIn && (
                <div>
                  <label className="mb-2 block text-sm font-bold text-[#161514]">
                    Họ và tên
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    required
                    className="h-[52px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm text-[#161514] placeholder:text-[#55585C]/70 outline-none transition focus:border-[#161514] focus:bg-white"
                  />
                </div>
              )}

              <div>
                <label className="mb-2 block text-sm font-bold text-[#161514]">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="email@university.edu.vn"
                  autoComplete="email"
                  required
                  className="h-[52px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] px-4 text-sm text-[#161514] placeholder:text-[#55585C]/70 outline-none transition focus:border-[#161514] focus:bg-white"
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-sm font-bold text-[#161514]">
                    Mật khẩu
                  </label>
                  {isSigningIn && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsRecovering(true);
                        setIsEnteringOtp(false);
                        setInlineAlert(null);
                      }}
                      className="text-xs font-bold text-[#161514] hover:underline"
                    >
                      Quên mật khẩu?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete={
                      isSigningIn ? "current-password" : "new-password"
                    }
                    required
                    className="h-[52px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] pl-4 pr-11 text-sm text-[#161514] placeholder:text-[#55585C]/70 outline-none transition focus:border-[#161514] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-2 text-[#55585C] transition hover:text-[#161514]"
                    aria-label="Hiện hoặc ẩn mật khẩu"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {!isSigningIn && (
                <div>
                  <label className="mb-2 block text-sm font-bold text-[#161514]">
                    Xác nhận mật khẩu
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="new-password"
                      required
                      className="h-[52px] w-full rounded-[16px] border border-[#E9EAE5] bg-[#F8F9F4] pl-4 pr-11 text-sm text-[#161514] placeholder:text-[#55585C]/70 outline-none transition focus:border-[#161514] focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-2 text-[#55585C] transition hover:text-[#161514]"
                      aria-label="Hiện hoặc ẩn mật khẩu xác nhận"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Custom Lime Checkbox matching Figma UI Kit */}
              {isSigningIn ? (
                <label className="flex cursor-pointer items-center gap-3 pt-1 text-sm text-[#161514]">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={rememberMe}
                    onClick={() => setRememberMe((v) => !v)}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border transition ${
                      rememberMe
                        ? "border-[#161514] bg-[#CBF71F] text-[#161514]"
                        : "border-[#C9CBC4] bg-white"
                    }`}
                  >
                    {rememberMe && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                  </button>
                  <span>Ghi nhớ đăng nhập</span>
                </label>
              ) : (
                <label className="flex cursor-pointer items-start gap-3 pt-1 text-sm leading-snug text-[#161514]">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={acceptedTerms}
                    onClick={() => setAcceptedTerms((v) => !v)}
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border transition ${
                      acceptedTerms
                        ? "border-[#161514] bg-[#CBF71F] text-[#161514]"
                        : "border-[#C9CBC4] bg-white"
                    }`}
                  >
                    {acceptedTerms && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                  </button>
                  <span>
                    Tôi đồng ý với{" "}
                    <strong className="font-bold">Điều khoản sử dụng</strong> và{" "}
                    <strong className="font-bold">Chính sách bảo mật</strong>
                  </span>
                </label>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#161514] text-base font-bold text-white transition hover:bg-[#3A3834] disabled:bg-[#E9EAE5] disabled:text-[#8A8C86]"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {isSigningIn ? "Đăng nhập" : "Tạo tài khoản"}
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-1 border-t border-[#E9EAE5]" />
                <span className="px-3 text-xs text-[#55585C]">Hoặc</span>
                <div className="flex-1 border-t border-[#E9EAE5]" />
              </div>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleGoogleAuth()}
                className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full border-[1.5px] border-[#E9EAE5] bg-white text-sm font-bold text-[#161514] transition hover:border-[#161514] hover:bg-[#F8F9F4] disabled:opacity-60"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                {isSigningIn ? "Tiếp tục với Google" : "Đăng ký với Google"}
              </button>

              {isSigningIn && (
                <p className="text-center text-xs font-bold text-[#161514]">
                  Lưu ý: Đăng nhập Google chỉ áp dụng cho tài khoản đã đăng ký.
                </p>
              )}

              <div className="flex items-center justify-center gap-2 pt-1 text-sm">
                <span className="text-[#55585C]">
                  {isSigningIn ? "Chưa có tài khoản?" : "Đã có tài khoản?"}
                </span>
                <button
                  type="button"
                  onClick={() => switchTab(!isSigningIn)}
                  className="font-extrabold text-[#161514] hover:underline"
                >
                  {isSigningIn ? "Đăng ký" : "Đăng nhập"}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Decor Right */}
        <div
          className="hidden flex-col items-center justify-between gap-14 py-8 select-none lg:flex"
          aria-hidden="true"
        >
          {isSigningIn || isRecovering ? (
            <>
              <div className="rotate-6">
                <MascotDropPink size={146} />
              </div>
              <div className="self-start pl-8">
                <DoodleSpark size={44} />
              </div>
              <div className="-rotate-6 self-end pr-4">
                <MascotBeanYellow size={136} />
              </div>
              <div className="self-center">
                <DoodleBolt size={42} />
              </div>
            </>
          ) : (
            <>
              <div className="rotate-12">
                <PuzzleLockPink size={144} />
              </div>
              <div className="self-start pl-6">
                <DoodleBolt size={44} />
              </div>
              <div className="-rotate-6 self-end pr-6">
                <MascotBeanBlue size={136} />
              </div>
              <div className="self-start pl-10">
                <DoodleSpark size={40} />
              </div>
            </>
          )}
        </div>
      </main>

      {/* Role Verification Overlay */}
      {isVerifyingRole && (
        <div className="fixed inset-0 z-[180] flex items-center justify-center bg-[#161514]/40 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-3 rounded-[24px] border border-[#E9EAE5] bg-white px-8 py-7 shadow-xl">
            <Loader2 className="h-7 w-7 animate-spin text-[#161514]" />
            <p className="text-sm font-bold text-[#161514]">
              {isSigningIn
                ? "Đang kiểm tra tài khoản..."
                : `Đang kiểm tra tài khoản ${selectedRoleLabel}...`}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
