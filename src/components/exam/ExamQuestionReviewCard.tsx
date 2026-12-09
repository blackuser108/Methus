"use client";

import React from "react";
import {
  type ExamQuestion,
  getCorrectLabel,
  isTrueFalseQuestion,
} from "@/lib/models/exam";
import { LatexText } from "@/components/ui/LatexText";

interface ExamQuestionReviewCardProps {
  question: ExamQuestion;
  displayNumber?: number;
  selectedLabel?: string | null;
  trueFalseSelections?: Record<string, boolean> | null;
  viewerRole?: "student" | "lecturer";
}

export function ExamQuestionReviewCard({
  question,
  displayNumber,
  selectedLabel,
  trueFalseSelections,
  viewerRole = "student",
}: ExamQuestionReviewCardProps) {
  const shownNumber = displayNumber ?? question.number;
  const actorLabel = viewerRole === "lecturer" ? "Sinh viên chọn" : "Bạn chọn";

  if (isTrueFalseQuestion(question)) {
    const total = question.options.length;
    let matchedCount = 0;
    let answeredCount = 0;
    for (const opt of question.options) {
      const pick = trueFalseSelections?.[opt.label.toUpperCase()];
      if (typeof pick === "boolean") {
        answeredCount++;
        if (pick === opt.isCorrect) matchedCount++;
      }
    }
    const allRight = total > 0 && matchedCount === total;

    return (
      <div className="rounded-[20px] border border-[#E9EAE5] bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 text-[14.5px] leading-relaxed text-[#161514]">
            <LatexText
              text={question.question}
              prefix={
                <span className="font-extrabold text-[#161514]">
                  Câu {shownNumber}.{" "}
                </span>
              }
            />
          </div>
          <span
            className={`shrink-0 rounded-full px-3 py-1 text-[11.5px] font-bold ${
              answeredCount === 0
                ? "bg-[#F8F9F4] text-[#55585C]"
                : allRight
                  ? "bg-[#CBF71F] text-[#161514]"
                  : "bg-[#FFD6F5] text-[#9D174D]"
            }`}
          >
            {answeredCount === 0
              ? "Chưa chọn"
              : `Đúng ${matchedCount}/${total} ý`}
          </span>
        </div>

        <div className="mt-3 space-y-2">
          {question.options.map((opt) => {
            const pick = trueFalseSelections?.[opt.label.toUpperCase()];
            const hasPick = typeof pick === "boolean";
            const isMatched = hasPick && pick === opt.isCorrect;

            const boxStyle = !hasPick
              ? "border-[#E9EAE5] bg-[#F8F9F4]"
              : isMatched
                ? "border-[#BCE39D] bg-[#EEFBE8]"
                : "border-[#F9A8D4] bg-[#FFF1FA]";

            return (
              <div
                key={opt.label}
                className={`rounded-[16px] border px-3.5 py-2.5 ${boxStyle}`}
              >
                <div className="text-[13.5px] text-[#161514]">
                  <LatexText
                    text={opt.text}
                    prefix={
                      <span className="font-bold">{opt.label}. </span>
                    }
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs font-bold">
                  <span className="text-[#2F6A19]">
                    Đáp án: {opt.isCorrect ? "Đúng" : "Sai"}
                  </span>
                  <span
                    className={
                      !hasPick
                        ? "text-[#55585C]"
                        : isMatched
                          ? "text-[#2F6A19]"
                          : "text-[#B91C1C]"
                    }
                  >
                    •{" "}
                    {hasPick
                      ? `${actorLabel}: ${pick ? "Đúng" : "Sai"}`
                      : "Chưa chọn"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const picked = selectedLabel?.trim().toUpperCase() || null;
  const right = getCorrectLabel(question)?.trim().toUpperCase() || null;
  const isCorrect = Boolean(picked && right && picked === right);

  return (
    <div className="rounded-[20px] border border-[#E9EAE5] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 text-[14.5px] leading-relaxed text-[#161514]">
          <LatexText
            text={question.question}
            prefix={
              <span className="font-extrabold text-[#161514]">
                Câu {shownNumber}.{" "}
              </span>
            }
          />
        </div>
        <span
          className={`shrink-0 rounded-full px-3 py-1 text-[11.5px] font-bold ${
            !picked
              ? "bg-[#F8F9F4] text-[#55585C]"
              : isCorrect
                ? "bg-[#CBF71F] text-[#161514]"
                : "bg-[#FFD6F5] text-[#9D174D]"
          }`}
        >
          {!picked ? "Chưa chọn" : isCorrect ? "Đúng" : "Sai"}
        </span>
      </div>

      <div className="mt-3 space-y-2">
        {question.options.map((opt) => {
          const isPicked = picked === opt.label.trim().toUpperCase();
          const isRight = opt.isCorrect;

          let containerCls = "border-[#E9EAE5] bg-[#F8F9F4]";
          if (isRight) {
            containerCls = "border-[#BCE39D] bg-[#EEFBE8]";
          } else if (isPicked && !isRight) {
            containerCls = "border-[#F9A8D4] bg-[#FFF1FA]";
          }

          const circleCls = isRight
            ? "border-[#161514] bg-[#CBF71F] text-[#161514]"
            : isPicked
              ? "border-[#BE185D] bg-[#FF6BDD] text-[#161514]"
              : "border-[#E9EAE5] bg-white text-[#161514]";

          return (
            <div
              key={opt.label}
              className={`flex items-center gap-2.5 rounded-[16px] border px-3.5 py-2.5 ${containerCls}`}
            >
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold ${circleCls}`}
              >
                {opt.label}
              </span>
              <div
                className={`min-w-0 flex-1 text-[13.5px] text-[#161514] ${
                  isRight || isPicked ? "font-bold" : ""
                }`}
              >
                <LatexText text={opt.text} />
              </div>
              {isPicked && (
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    isRight
                      ? "bg-[#CBF71F] text-[#161514]"
                      : "bg-[#FFD6F5] text-[#9D174D]"
                  }`}
                >
                  {actorLabel}
                </span>
              )}
              {isRight && !isPicked && (
                <span className="shrink-0 rounded-full bg-[#EEFBE8] px-2.5 py-0.5 text-[11px] font-bold text-[#2F6A19]">
                  Đáp án đúng
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
