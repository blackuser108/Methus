import type { PoolQuestionCandidate } from "@/lib/learning/comprehensive-builder.mjs";
import { normalizeTopic, type SubjectId } from "@/lib/learning/subjects-catalog.mjs";
import { getServiceClient } from "@/lib/supabase/server";

/**
 * Server-only original diagnostic pool (14 items per subject, 2-3 per canonical topic).
 * Strictly kept on the server (never imported by client components, never returned with answers).
 * Used when the optional `methus_b05_load_question_pool` SQL RPC has not been applied on Supabase yet.
 */
const BUILTIN_SERVER_POOL: Record<SubjectId, PoolQuestionCandidate[]> = {
  calculus_1: [
    // Topic 1: domain
    {
      id: "b05-gt1-domain-1",
      code: "GT1-COMP-01",
      subject: "calculus_1",
      topicId: "domain",
      topicLabel: "Tập xác định & hàm số sơ cấp",
      submissionType: "multiple_choice",
      title: "Tập xác định của hàm logarit",
      problemText: "Tìm tập xác định của hàm số $f(x) = \\ln(4 - x^2)$.",
      problemLatex: "f(x) = \\ln(4 - x^2)",
      options: [
        { label: "A", text: "$(-2, 2)$" },
        { label: "B", text: "$[-2, 2]$" },
        { label: "C", text: "$(-\\infty, -2) \\cup (2, +\\infty)$" },
        { label: "D", text: "$\\mathbb{R} \\setminus \\{-2, 2\\}$" },
      ],
      answer: "A",
    },
    {
      id: "b05-gt1-domain-2",
      code: "GT1-COMP-02",
      subject: "calculus_1",
      topicId: "domain",
      topicLabel: "Tập xác định & hàm số sơ cấp",
      submissionType: "true_false",
      title: "Miền xác định của $\\arcsin$",
      problemText:
        "Tập xác định của hàm số $g(x) = \\arcsin(2x - 1)$ là đoạn $[0, 1]$.",
      problemLatex: "g(x) = \\arcsin(2x - 1)",
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "true",
    },
    // Topic 2: limits_expansion
    {
      id: "b05-gt1-limit-1",
      code: "GT1-COMP-03",
      subject: "calculus_1",
      topicId: "limits_expansion",
      topicLabel: "Giới hạn, liên tục & khai triển",
      submissionType: "multiple_choice",
      title: "Giới hạn dạng $0/0$",
      problemText: "Tính giới hạn $L = \\lim_{x \\to 0} \\frac{\\sin(5x)}{2x}$.",
      problemLatex: "\\lim_{x \\to 0} \\frac{\\sin(5x)}{2x}",
      options: [
        { label: "A", text: "$0$" },
        { label: "B", text: "$\\frac{5}{2}$" },
        { label: "C", text: "$\\frac{2}{5}$" },
        { label: "D", text: "$1$" },
      ],
      answer: "B",
    },
    {
      id: "b05-gt1-limit-2",
      code: "GT1-COMP-04",
      subject: "calculus_1",
      topicId: "limits_expansion",
      topicLabel: "Giới hạn, liên tục & khai triển",
      submissionType: "true_false",
      title: "Vô cùng bé tương đương",
      problemText:
        "Khi $x \\to 0$, $1 - \\cos x$ tương đương với $\\frac{x^2}{2}$.",
      problemLatex: "1 - \\cos x \\sim \\frac{x^2}{2}",
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "true",
    },
    {
      id: "b05-gt1-limit-3",
      code: "GT1-COMP-05",
      subject: "calculus_1",
      topicId: "limits_expansion",
      topicLabel: "Giới hạn, liên tục & khai triển",
      submissionType: "multiple_choice",
      title: "Khai triển Maclaurin của $e^x$",
      problemText:
        "Hệ số của $x^3$ trong khai triển Maclaurin của hàm số $f(x) = e^{2x}$ là:",
      problemLatex: "e^{2x}",
      options: [
        { label: "A", text: "$\\frac{4}{3}$" },
        { label: "B", text: "$\\frac{8}{3}$" },
        { label: "C", text: "$\\frac{1}{6}$" },
        { label: "D", text: "$8$" },
      ],
      answer: "A",
    },
    // Topic 3: derivatives_diff
    {
      id: "b05-gt1-deriv-1",
      code: "GT1-COMP-06",
      subject: "calculus_1",
      topicId: "derivatives_diff",
      topicLabel: "Đạo hàm & vi phân",
      submissionType: "multiple_choice",
      title: "Đạo hàm tích hàm số",
      problemText: "Tính đạo hàm của hàm số $y = e^{2x} \\cos x$ tại $x = 0$.",
      problemLatex: "y = e^{2x} \\cos x",
      options: [
        { label: "A", text: "$0$" },
        { label: "B", text: "$1$" },
        { label: "C", text: "$2$" },
        { label: "D", text: "$-1$" },
      ],
      answer: "C",
    },
    {
      id: "b05-gt1-deriv-2",
      code: "GT1-COMP-07",
      subject: "calculus_1",
      topicId: "derivatives_diff",
      topicLabel: "Đạo hàm & vi phân",
      submissionType: "true_false",
      title: "Liên tục và khả vi",
      problemText:
        "Hàm số $f(x) = |x|$ liên tục tại $x = 0$ nhưng không khả vi tại $x = 0$.",
      problemLatex: "f(x) = |x|",
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "true",
    },
    // Topic 4: curve_study
    {
      id: "b05-gt1-curve-1",
      code: "GT1-COMP-08",
      subject: "calculus_1",
      topicId: "curve_study",
      topicLabel: "Khảo sát hàm số & tiệm cận",
      submissionType: "multiple_choice",
      title: "Tiệm cận xiên của đồ thị",
      problemText:
        "Tìm phương trình tiệm cận xiên của đồ thị hàm số $y = \\frac{2x^2 + 3x + 2}{x + 1}$.",
      problemLatex: "y = \\frac{2x^2 + 3x + 2}{x + 1}",
      options: [
        { label: "A", text: "$y = 2x + 1$" },
        { label: "B", text: "$y = 2x + 3$" },
        { label: "C", text: "$y = 2x - 1$" },
        { label: "D", text: "$y = x + 2$" },
      ],
      answer: "A",
    },
    {
      id: "b05-gt1-curve-2",
      code: "GT1-COMP-09",
      subject: "calculus_1",
      topicId: "curve_study",
      topicLabel: "Khảo sát hàm số & tiệm cận",
      submissionType: "true_false",
      title: "Điều kiện cực trị địa phương",
      problemText:
        "Mọi điểm $x_0$ thỏa mãn $f'(x_0) = 0$ đều là điểm cực trị của hàm khả vi $f(x)$.",
      problemLatex: null,
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "false",
    },
    // Topic 5: improper_integrals
    {
      id: "b05-gt1-int-1",
      code: "GT1-COMP-10",
      subject: "calculus_1",
      topicId: "improper_integrals",
      topicLabel: "Tích phân & tích phân suy rộng",
      submissionType: "multiple_choice",
      title: "Hội tụ của tích phân suy rộng loại 1",
      problemText:
        "Tích phân suy rộng $\\int_1^{+\\infty} \\frac{dx}{x^\\alpha}$ hội tụ khi và chỉ khi:",
      problemLatex: "\\int_1^{+\\infty} \\frac{dx}{x^\\alpha}",
      options: [
        { label: "A", text: "$\\alpha > 0$" },
        { label: "B", text: "$\\alpha \\ge 1$" },
        { label: "C", text: "$\\alpha > 1$" },
        { label: "D", text: "$\\alpha < 1$" },
      ],
      answer: "C",
    },
    {
      id: "b05-gt1-int-2",
      code: "GT1-COMP-11",
      subject: "calculus_1",
      topicId: "improper_integrals",
      topicLabel: "Tích phân & tích phân suy rộng",
      submissionType: "multiple_choice",
      title: "Giá trị tích phân suy rộng",
      problemText: "Tính tích phân suy rộng $I = \\int_0^{+\\infty} e^{-2x}\\,dx$.",
      problemLatex: "\\int_0^{+\\infty} e^{-2x}\\,dx",
      options: [
        { label: "A", text: "$\\frac{1}{2}$" },
        { label: "B", text: "$2$" },
        { label: "C", text: "$1$" },
        { label: "D", text: "Phân kỳ" },
      ],
      answer: "A",
    },
    // Topic 6: multivariable
    {
      id: "b05-gt1-multi-1",
      code: "GT1-COMP-12",
      subject: "calculus_1",
      topicId: "multivariable",
      topicLabel: "Hàm nhiều biến & giới hạn 2 biến",
      submissionType: "true_false",
      title: "Giới hạn theo hai trục tọa độ",
      problemText:
        "Nếu giới hạn của $f(x, y)$ khi $(x, y) \\to (0, 0)$ dọc theo hai trục tọa độ $Ox$ và $Oy$ cùng bằng $0$ thì suy ra $\\lim_{(x,y)\\to(0,0)} f(x, y) = 0$.",
      problemLatex: null,
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "false",
    },
    {
      id: "b05-gt1-multi-2",
      code: "GT1-COMP-13",
      subject: "calculus_1",
      topicId: "multivariable",
      topicLabel: "Hàm nhiều biến & giới hạn 2 biến",
      submissionType: "multiple_choice",
      title: "Giới hạn hai biến bằng nguyên lý kẹp",
      problemText:
        "Tính giới hạn $L = \\lim_{(x,y)\\to(0,0)} \\frac{x^2 y}{x^2 + y^2}$.",
      problemLatex: "\\lim_{(x,y)\\to(0,0)} \\frac{x^2 y}{x^2 + y^2}",
      options: [
        { label: "A", text: "$0$" },
        { label: "B", text: "$1$" },
        { label: "C", text: "$\\frac{1}{2}$" },
        { label: "D", text: "Không tồn tại" },
      ],
      answer: "A",
    },
    {
      id: "b05-gt1-multi-3",
      code: "GT1-COMP-14",
      subject: "calculus_1",
      topicId: "multivariable",
      topicLabel: "Hàm nhiều biến & giới hạn 2 biến",
      submissionType: "multiple_choice",
      title: "Đạo hàm riêng cấp 1",
      problemText:
        "Cho $z(x, y) = x^3 y + 2y^2$. Giá trị đạo hàm riêng $z'_x(1, 2)$ bằng:",
      problemLatex: "z(x, y) = x^3 y + 2y^2",
      options: [
        { label: "A", text: "$3$" },
        { label: "B", text: "$6$" },
        { label: "C", text: "$9$" },
        { label: "D", text: "$10$" },
      ],
      answer: "B",
    },
  ],
  linear_algebra: [
    // Topic 1: logic_sets
    {
      id: "b05-dstt-logic-1",
      code: "DSTT-COMP-01",
      subject: "linear_algebra",
      topicId: "logic_sets",
      topicLabel: "Logic mệnh đề & ánh xạ",
      submissionType: "true_false",
      title: "Phủ định mệnh đề kéo theo",
      problemText:
        "Mệnh đề phủ định của $P \\Rightarrow Q$ tương đương logic với $P \\land \\overline{Q}$.",
      problemLatex: "\\overline{P \\Rightarrow Q} \\equiv P \\land \\overline{Q}",
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "true",
    },
    {
      id: "b05-dstt-logic-2",
      code: "DSTT-COMP-02",
      subject: "linear_algebra",
      topicId: "logic_sets",
      topicLabel: "Logic mệnh đề & ánh xạ",
      submissionType: "multiple_choice",
      title: "Nghịch ảnh của ánh xạ",
      problemText:
        "Cho ánh xạ $f: \\mathbb{R} \\to \\mathbb{R}$ xác định bởi $f(x) = x^2$. Nghịch ảnh $f^{-1}(\\{4\\})$ là:",
      problemLatex: "f(x) = x^2",
      options: [
        { label: "A", text: "$\\{2\\}$" },
        { label: "B", text: "$\\{-2, 2\\}$" },
        { label: "C", text: "$\\{16\\}$" },
        { label: "D", text: "$[-2, 2]$" },
      ],
      answer: "B",
    },
    // Topic 2: complex_numbers
    {
      id: "b05-dstt-complex-1",
      code: "DSTT-COMP-03",
      subject: "linear_algebra",
      topicId: "complex_numbers",
      topicLabel: "Số phức",
      submissionType: "multiple_choice",
      title: "Môđun của số phức",
      problemText: "Tính môđun của số phức $z = 3 - 4i$.",
      problemLatex: "|3 - 4i|",
      options: [
        { label: "A", text: "$1$" },
        { label: "B", text: "$5$" },
        { label: "C", text: "$7$" },
        { label: "D", text: "$25$" },
      ],
      answer: "B",
    },
    {
      id: "b05-dstt-complex-2",
      code: "DSTT-COMP-04",
      subject: "linear_algebra",
      topicId: "complex_numbers",
      topicLabel: "Số phức",
      submissionType: "multiple_choice",
      title: "Lũy thừa đơn vị ảo",
      problemText: "Giá trị của biểu thức $i^{2026}$ (với $i^2 = -1$) bằng:",
      problemLatex: "i^{2026}",
      options: [
        { label: "A", text: "$1$" },
        { label: "B", text: "$-1$" },
        { label: "C", text: "$i$" },
        { label: "D", text: "$-i$" },
      ],
      answer: "B",
    },
    // Topic 3: matrices_det
    {
      id: "b05-dstt-det-1",
      code: "DSTT-COMP-05",
      subject: "linear_algebra",
      topicId: "matrices_det",
      topicLabel: "Ma trận, định thức & khả nghịch",
      submissionType: "multiple_choice",
      title: "Định thức ma trận cấp 2",
      problemText:
        "Tính định thức của ma trận $A = \\begin{pmatrix} 2 & 1 \\\\ 1 & 3 \\end{pmatrix}$.",
      problemLatex: "\\det \\begin{pmatrix} 2 & 1 \\\\ 1 & 3 \\end{pmatrix}",
      options: [
        { label: "A", text: "$5$" },
        { label: "B", text: "$6$" },
        { label: "C", text: "$7$" },
        { label: "D", text: "$-5$" },
      ],
      answer: "A",
    },
    {
      id: "b05-dstt-det-2",
      code: "DSTT-COMP-06",
      subject: "linear_algebra",
      topicId: "matrices_det",
      topicLabel: "Ma trận, định thức & khả nghịch",
      submissionType: "true_false",
      title: "Điều kiện ma trận khả nghịch",
      problemText:
        "Ma trận vuông $A$ cấp $n$ khả nghịch khi và chỉ khi $\\det(A) \\neq 0$.",
      problemLatex: null,
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "true",
    },
    {
      id: "b05-dstt-det-3",
      code: "DSTT-COMP-07",
      subject: "linear_algebra",
      topicId: "matrices_det",
      topicLabel: "Ma trận, định thức & khả nghịch",
      submissionType: "multiple_choice",
      title: "Định thức của $kA$",
      problemText:
        "Cho ma trận vuông $A$ cấp $3$ có $\\det(A) = 2$. Khi đó $\\det(2A)$ bằng:",
      problemLatex: "\\det(2A)",
      options: [
        { label: "A", text: "$4$" },
        { label: "B", text: "$6$" },
        { label: "C", text: "$12$" },
        { label: "D", text: "$16$" },
      ],
      answer: "D",
    },
    // Topic 4: rank_systems
    {
      id: "b05-dstt-rank-1",
      code: "DSTT-COMP-08",
      subject: "linear_algebra",
      topicId: "rank_systems",
      topicLabel: "Hạng ma trận & hệ phương trình",
      submissionType: "multiple_choice",
      title: "Định lý Kronecker–Capelli",
      problemText:
        "Hệ phương trình tuyến tính $AX = B$ (với $n$ ẩn) có nghiệm duy nhất khi và chỉ khi:",
      problemLatex: null,
      options: [
        { label: "A", text: "$\\operatorname{rank}(A) = \\operatorname{rank}(\\overline{A}) < n$" },
        { label: "B", text: "$\\operatorname{rank}(A) = \\operatorname{rank}(\\overline{A}) = n$" },
        { label: "C", text: "$\\operatorname{rank}(A) < \\operatorname{rank}(\\overline{A})$" },
        { label: "D", text: "$\\operatorname{rank}(A) = n$" },
      ],
      answer: "B",
    },
    {
      id: "b05-dstt-rank-2",
      code: "DSTT-COMP-09",
      subject: "linear_algebra",
      topicId: "rank_systems",
      topicLabel: "Hạng ma trận & hệ phương trình",
      submissionType: "multiple_choice",
      title: "Hạng của ma trận bậc thang",
      problemText:
        "Tìm hạng của ma trận $B = \\begin{pmatrix} 1 & 2 & 3 \\\\ 0 & 1 & -1 \\\\ 0 & 0 & 0 \\end{pmatrix}$.",
      problemLatex: null,
      options: [
        { label: "A", text: "$1$" },
        { label: "B", text: "$2$" },
        { label: "C", text: "$3$" },
        { label: "D", text: "$0$" },
      ],
      answer: "B",
    },
    {
      id: "b05-dstt-rank-3",
      code: "DSTT-COMP-10",
      subject: "linear_algebra",
      topicId: "rank_systems",
      topicLabel: "Hạng ma trận & hệ phương trình",
      submissionType: "true_false",
      title: "Hệ thuần nhất luôn có nghiệm",
      problemText:
        "Mọi hệ phương trình tuyến tính thuần nhất $AX = 0$ luôn có ít nhất một nghiệm (nghiệm tầm thường $X = 0$).",
      problemLatex: null,
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "true",
    },
    // Topic 5: vector_spaces
    {
      id: "b05-dstt-vec-1",
      code: "DSTT-COMP-11",
      subject: "linear_algebra",
      topicId: "vector_spaces",
      topicLabel: "Không gian vectơ & ánh xạ tuyến tính",
      submissionType: "multiple_choice",
      title: "Số chiều không gian nghiệm thuần nhất",
      problemText:
        "Cho ma trận $A$ cỡ $3 \\times 5$ có $\\operatorname{rank}(A) = 2$. Số chiều của không gian nghiệm $AX = 0$ là:",
      problemLatex: null,
      options: [
        { label: "A", text: "$1$" },
        { label: "B", text: "$2$" },
        { label: "C", text: "$3$" },
        { label: "D", text: "$5$" },
      ],
      answer: "C",
    },
    {
      id: "b05-dstt-vec-2",
      code: "DSTT-COMP-12",
      subject: "linear_algebra",
      topicId: "vector_spaces",
      topicLabel: "Không gian vectơ & ánh xạ tuyến tính",
      submissionType: "true_false",
      title: "Độc lập tuyến tính trong $\\mathbb{R}^3$",
      problemText:
        "Một hệ gồm 4 vectơ bất kỳ trong không gian $\\mathbb{R}^3$ luôn phụ thuộc tuyến tính.",
      problemLatex: null,
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "true",
    },
    {
      id: "b05-dstt-vec-3",
      code: "DSTT-COMP-13",
      subject: "linear_algebra",
      topicId: "vector_spaces",
      topicLabel: "Không gian vectơ & ánh xạ tuyến tính",
      submissionType: "multiple_choice",
      title: "Định lý số chiều cho ánh xạ tuyến tính",
      problemText:
        "Cho ánh xạ tuyến tính $f: \\mathbb{R}^4 \\to \\mathbb{R}^3$ có $\\dim(\\operatorname{Im} f) = 3$. Khi đó $\\dim(\\operatorname{Ker} f)$ bằng:",
      problemLatex: "\\dim(\\operatorname{Ker} f) + \\dim(\\operatorname{Im} f) = 4",
      options: [
        { label: "A", text: "$0$" },
        { label: "B", text: "$1$" },
        { label: "C", text: "$2$" },
        { label: "D", text: "$3$" },
      ],
      answer: "B",
    },
    {
      id: "b05-dstt-vec-4",
      code: "DSTT-COMP-14",
      subject: "linear_algebra",
      topicId: "vector_spaces",
      topicLabel: "Không gian vectơ & ánh xạ tuyến tính",
      submissionType: "true_false",
      title: "Cơ sở của không gian vectơ",
      problemText:
        "Mọi hệ gồm $n$ vectơ độc lập tuyến tính trong không gian vectơ $n$ chiều đều là một cơ sở của không gian đó.",
      problemLatex: null,
      options: [
        { label: "true", text: "Đúng" },
        { label: "false", text: "Sai" },
      ],
      answer: "true",
    },
  ],
};

type RpcPoolRow = {
  id: string;
  code: string;
  subject: string;
  topic: string;
  submission_type: string;
  title: string;
  problem_text: string;
  problem_latex: string | null;
  options: PoolQuestionCandidate["options"];
  answer: string | null;
};

/**
 * Load verified subject question pool + private answer keys strictly on the server.
 * Priority:
 *  1) Optional `public.methus_b05_load_question_pool(p_subject)` RPC (33 verified Q03 items/subject)
 *  2) Original server-only multi-topic diagnostic pool (14 items/subject covering all canonical topics)
 */
export async function loadSubjectQuestionPool(
  subject: SubjectId
): Promise<PoolQuestionCandidate[]> {
  const poolById = new Map<string, PoolQuestionCandidate>();
  const service = getServiceClient();

  if (service) {
    try {
      const { data, error } = await service.rpc("methus_b05_load_question_pool", {
        p_subject: subject,
      });
      if (!error && Array.isArray(data)) {
        for (const row of data as RpcPoolRow[]) {
          if (!row?.id || !row.answer) continue;
          const norm = normalizeTopic(subject, row.topic, row.problem_text);
          poolById.set(String(row.id), {
            id: String(row.id),
            code: String(row.code ?? ""),
            subject,
            topicId: norm.topicId,
            topicLabel: norm.topicLabel,
            submissionType:
              row.submission_type === "true_false" ? "true_false" : "multiple_choice",
            title: String(row.title ?? ""),
            problemText: String(row.problem_text ?? ""),
            problemLatex: row.problem_latex ? String(row.problem_latex) : null,
            options: row.options,
            answer: String(row.answer),
            groupAnswers: null,
          });
        }
      }
    } catch {
      // Optional RPC not deployed yet -> fall through cleanly to BUILTIN_SERVER_POOL
    }
  }

  // Ensure every canonical topic has verified items even before SQL migration is run
  if (poolById.size < 10) {
    for (const item of BUILTIN_SERVER_POOL[subject]) {
      if (!poolById.has(item.id)) {
        poolById.set(item.id, item);
      }
    }
  }

  return Array.from(poolById.values());
}
