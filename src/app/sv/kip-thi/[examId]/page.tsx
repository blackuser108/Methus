"use client";

import React, { use } from "react";
import { RoleGuard } from "@/components/ui/RoleGuard";
import { ExamWorkspace } from "@/components/exam/ExamWorkspace";

export default function StudentExamSessionPage({
  params,
}: {
  params: Promise<{ examId: string }>;
}) {
  const { examId } = use(params);

  return (
    <RoleGuard requiredRole="student">
      <ExamWorkspace lecturer={false} focusedExamId={examId} />
    </RoleGuard>
  );
}
