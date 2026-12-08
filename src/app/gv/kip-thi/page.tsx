import { ExamWorkspace } from "@/components/exam/ExamWorkspace";
import { LecturerShell } from "@/components/lecturer/LecturerShell";

export default function ExamPage() {
  return <LecturerShell><ExamWorkspace lecturer /></LecturerShell>;
}
