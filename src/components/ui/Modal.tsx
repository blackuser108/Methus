"use client";

import React, { useEffect, useId } from "react";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  maxWidthClass?: string;
  dismissible?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = "max-w-lg",
  dismissible = true,
  children,
  footer,
}: ModalProps) {
  const titleId = useId();
  const subtitleId = useId();

  useEffect(() => {
    if (!open || !dismissible || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, dismissible, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-[#161514]/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={subtitle ? subtitleId : undefined}
      onClick={(e) => {
        if (dismissible && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-[24px] border border-[#E9EAE5] bg-white shadow-2xl ${maxWidthClass}`}
      >
        {(title || (dismissible && onClose)) && (
          <div className="flex items-start justify-between gap-3 border-b border-[#E9EAE5] px-6 py-4">
            <div className="min-w-0">
              {title && (
                <h2 id={titleId} className="text-lg font-bold tracking-tight text-[#161514]">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p id={subtitleId} className="mt-0.5 text-xs text-[#55585C]">{subtitle}</p>
              )}
            </div>
            {dismissible && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#55585C] transition hover:bg-[#F8F9F4] hover:text-[#161514]"
                aria-label="Đóng"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2.5 border-t border-[#E9EAE5] bg-[#F8F9F4] px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
