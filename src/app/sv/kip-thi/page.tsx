import { ExamWorkspace } from "@/components/exam/ExamWorkspace";
import { StudentShell } from "@/components/student/StudentShell";

export default function ExamPage() {
  return <StudentShell><ExamWorkspace lecturer={false} /></StudentShell>;
}
