"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, LayoutDashboard, XCircle } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { MethusLogo } from "@/components/ui/MethusLogo";
import { isLecturerRole } from "@/lib/models/domain";

const TRIAL_OPTIONS = ["0", "1", "3", "Không tồn tại"];
const TRIAL_CORRECT_INDEX = 2;

const learningSteps = [
  { title: "Tìm phần cần ôn", text: "Làm bài chẩn đoán Giải tích hoặc Đại số tuyến tính để tìm chuyên đề còn yếu." },
  { title: "Giải thích cách làm", text: "Vấn đáp AI hỏi lại bước quan trọng và giúp bạn lần ra chỗ sai trong lập luận." },
  { title: "Nộp và nhận điểm", text: "Xác nhận bản đọc bài tự luận viết tay rồi gửi để giảng viên xem và chốt điểm." },
];

export default function LandingPage() {
  const { session, profile } = useAuth();
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [trialSubmitted, setTrialSubmitted] = useState(false);
  const signedIn = Boolean(session && profile);
  const startHref = session && profile
    ? isLecturerRole(profile.role) ? "/gv" : "/sv"
    : "/dang-nhap";
  const trialCorrect = selectedOption === TRIAL_CORRECT_INDEX;

  return (
    <div className="min-h-dvh">
      <header className="border-b border-[var(--methus-border)] bg-white">
        <div className="mx-auto flex min-h-16 max-w-[1200px] items-center justify-between gap-3 px-4 py-2 sm:px-8">
          <MethusLogo href="/" />
          <nav aria-label="Tài khoản" className="flex items-center gap-2">
            {signedIn ? (
              <Link href={startHref} className="methus-button methus-button-outline">
                <LayoutDashboard size={17} aria-hidden="true" />
                Dashboard
              </Link>
            ) : (
              <>
                <Link href="/dang-nhap" className="methus-button methus-button-outline">Đăng nhập</Link>
                <Link href="/dang-nhap?tab=signup" className="methus-button hidden sm:inline-flex">Đăng ký</Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 pb-12 sm:px-8">
        <section className="grid items-center gap-8 py-10 sm:py-14 lg:grid-cols-[1.18fr_1fr] lg:gap-16 lg:py-20">
          <div>
            <p className="mb-4 text-sm font-semibold text-[var(--methus-olive)]">
              Giải tích · Đại số tuyến tính
            </p>
            <h1 className="max-w-[11ch] text-balance text-5xl font-extrabold leading-[1.06] tracking-[-0.055em] sm:text-6xl lg:text-7xl">
              Ôn đúng <span className="underline decoration-[var(--methus-lime)] decoration-[0.12em] underline-offset-[0.11em]">chỗ hổng.</span>
            </h1>
            <p className="mt-6 max-w-[44ch] text-base leading-relaxed text-[var(--methus-muted)]">
              Tìm phần bạn chưa hiểu, luyện theo chuyên đề và kiểm tra lại cách làm qua vấn đáp AI.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Link href={startHref} className="methus-button methus-button-primary">
                {signedIn ? "Vào Dashboard" : "Bắt đầu học"}
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
              {!signedIn && (
                <Link href="/dang-nhap?tab=signup" className="methus-button sm:hidden">
                  Tạo tài khoản
                </Link>
              )}
            </div>
          </div>

          <form
            className="methus-panel p-5 sm:p-7"
            onSubmit={(event) => {
              event.preventDefault();
              if (selectedOption !== null) setTrialSubmitted(true);
            }}
          >
            <h2 className="text-xl font-bold tracking-tight">Thi thử 1 câu</h2>
            <fieldset className="mt-4 min-w-0" disabled={trialSubmitted}>
              <legend className="text-sm font-semibold">Giới hạn của sin(3x)/x khi x tiến về 0 bằng bao nhiêu?</legend>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {TRIAL_OPTIONS.map((option, index) => {
                  const correct = trialSubmitted && index === TRIAL_CORRECT_INDEX;
                  const wrong = trialSubmitted && index === selectedOption && !correct;
                  return (
                    <label key={option} className="methus-choice flex gap-2" data-result={correct ? "correct" : wrong ? "wrong" : undefined}>
                      <input
                        type="radio"
                        name="trial-answer"
                        className="accent-[var(--methus-olive)]"
                        checked={selectedOption === index}
                        onChange={() => setSelectedOption(index)}
                      />
                      <span>{option}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div aria-live="polite" aria-atomic="true">
              {trialSubmitted && (
                <p className="mt-4 flex items-start gap-2 text-sm" data-tone={trialCorrect ? "success" : "error"}>
                  {trialCorrect ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> : <XCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />}
                  <span><strong>{trialCorrect ? "Chính xác." : "Chưa đúng. Đáp án là 3."}</strong> Viết sin(3x)/x thành 3 × sin(3x)/(3x) rồi áp dụng giới hạn cơ bản.</span>
                </p>
              )}
            </div>
            {trialSubmitted ? (
              <button type="button" className="methus-button methus-button-outline mt-4 w-full" onClick={() => { setSelectedOption(null); setTrialSubmitted(false); }}>
                Làm lại câu thử
              </button>
            ) : (
              <button type="submit" className="methus-button methus-button-outline mt-4 w-full" disabled={selectedOption === null}>
                Kiểm tra đáp án
              </button>
            )}
          </form>
        </section>

        <section aria-labelledby="learning-steps" className="border-t border-[var(--methus-border)] py-8">
          <h2 id="learning-steps" className="text-xl font-bold tracking-tight sm:text-2xl">Một lượt học trên Methus</h2>
          <ol className="mt-5 grid gap-5 md:grid-cols-3">
            {learningSteps.map((step, index) => (
              <li key={step.title} className="border-t border-[var(--methus-border)] pt-4">
                <p className="text-xs font-semibold text-[var(--methus-olive)]">Bước {index + 1}</p>
                <h3 className="mt-2 font-bold">{step.title}</h3>
                <p className="mt-1 max-w-[38ch] text-sm leading-relaxed text-[var(--methus-muted)]">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
        <footer className="border-t border-[var(--methus-border)] pt-5 text-sm text-[var(--methus-muted)]">
          Methus · Toán đại cương
        </footer>
      </main>
    </div>
  );
}
