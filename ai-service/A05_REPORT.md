# Báo cáo bàn giao A05: Ổn định AI Service, hồi quy hai môn & chọn lọc vấn đáp

- **Nhánh:** `feature/ai-stability-viva-selection-a05` (tách từ `origin/main` đã gồm PR #7–#11)
- **Lệnh chạy bộ hồi quy hai môn của `ai-service/` (1 lệnh duy nhất, offline 100%):**
  ```powershell
  cd ai-service
  .venv\Scripts\python.exe run_regression.py
  ```
- **Lệnh chạy kiểm thử phía web (Next.js) & build:**
  ```powershell
  node --test tests/*.test.mjs
  npm run build
  ```

---

## 1. Tóm tắt các hạng mục hoàn thành trong A05

### 1.1 Chọn lọc câu vấn đáp gọn nhẹ cho CẢ HAI luồng (Kíp thi & Lớp học)
- Module dùng chung [src/lib/services/viva-selection.mjs](../src/lib/services/viva-selection.mjs):
  - **100% câu làm sai hoặc bỏ trống** luôn được chọn hỏi (`wrong_or_blank`).
  - **Câu làm đúng** chỉ chọn một nhóm nhỏ ưu tiên cao nhất (khi đúng 100%: chọn tối đa 3/10 câu để kiểm chứng hiểu bài, không rỗng và không hỏi đủ cả 10/10; khi sai một phần: hỏi hết câu sai + tối đa 1–2 câu đúng ưu tiên), xếp hạng theo đủ **3 tiêu chí**:
    1. **Giảng viên đánh dấu trọng tâm** (`lecturer_focus`, `+100` điểm).
    2. **Tỉ lệ làm sai cao nhất** từ lịch sử các lượt làm trước của cùng kíp/bài tập (`high_error_rate`, tối đa `+40` điểm; nếu chưa có lịch sử thì fallback mượt sang tiêu chí 1 và 3).
    3. **Nhiều kiến thức/kỹ năng áp dụng nhất** (`multi_skill`, dựa trên `skill_ids` ở Kíp thi hoặc `skills`/phân tích chủ đề ở Lớp học).
- **Luồng Kíp thi (`/sv/kip-thi`):**
  - Migration tương thích ngược [supabase/migrations/20261211000000_methus_selective_viva.sql](../supabase/migrations/20261211000000_methus_selective_viva.sql): thêm `focus_item_ids uuid[]` trên `methus_exam_sessions`, cột `selected_items jsonb` trên `methus_private.exam_viva_progress`, RPC `methus_exam_set_focus`, mở rộng `methus_exam_viva_read` và tham số tùy chọn `p_selected_items default null` cho `methus_exam_viva_advance` (giữ nguyên tương thích lời gọi 6 tham số cũ).
  - Fallback an toàn trong [src/app/api/exams/route.ts](../src/app/api/exams/route.ts): nếu production chưa kịp chạy SQL migration mới (`42703`/`PGRST202`), backend tự lùi về luồng cũ không bị lỗi 409/503; ngay khi chạy migration lên Supabase, chế độ chọn lọc và lưu câu trọng tâm hoạt động tự động.
  - Các câu đúng không được chọn hỏi được ghi rõ trong `viva_result` với `{ verdict: "unverified", rubric_score: null, feedback: "Câu làm đúng, không nằm trong nhóm ưu tiên vấn đáp (đã ghi nhận kết quả khách quan).", student_response: "" }` — không tính sai, không kéo `% hiểu bài` về 0%, tương thích hoàn toàn `methus_exam_record_viva` và màn kết quả sinh viên/giảng viên.
- **Luồng Lớp học (`/sv/lop/.../van-dap`):**
  - Áp dụng cùng quy tắc 3 tiêu chí trong [src/lib/services/classroom-viva.ts](../src/lib/services/classroom-viva.ts) và [src/app/api/ai/van_dap_ai/route.ts](../src/app/api/ai/van_dap_ai/route.ts).
  - Bổ sung nút bật/tắt **★ Trọng tâm** cho giảng viên ở trang chi tiết bài tập (`src/app/gv/lop/[classId]/bai-tap/[assignmentId]/page.tsx`) và trường tùy chọn `isFocus?: boolean`, `skills?: string[]` trên `ExamQuestion` (tương thích ngược hoàn toàn với đề cũ).

### 1.2 Ổn định `ai-service/` & Cô lập quá giờ SymPy
- [sympy_runner.py](sympy_runner.py): chuyển thực thi SymPy sang tiến trình con cô lập giao tiếp qua stdio JSON (`SYMPY_ISOLATION=process`, mặc định), không phụ thuộc `/dev/shm`, chạy ổn định trên cả Windows dev và Vercel Serverless (`app.py`).
- Khi gặp biểu thức nặng vượt `SYMPY_TIMEOUT_SEC`, tiến trình con bị ngắt dứt điểm (`proc.kill()`), giải phóng tài nguyên ngay lập tức, trả HTTP `200`, `ok: true`, `overall_status: "unverifiable"`, `is_final_equivalent: null`, `parse_error: "SymPy timeout"` và không làm nghẽn các request tiếp theo.
- `ai-service/requirements.txt` giữ nguyên gọn nhẹ (không thêm phụ thuộc từ `ai-service/handwritten_ocr/requirements.txt`).
- Bổ sung mục 7 tương thích ngược trong [CONTRACT.md](CONTRACT.md) và vượt qua `kiem-a02.py` của Long (8/8 PASS).

### 1.3 Gỡ PII luồng chấm lớp học
- [src/app/api/ai/grade/route.ts](../src/app/api/ai/grade/route.ts): gỡ hoàn toàn `Sinh viên: ${body.studentName}` khỏi prompt gửi Gemini, ẩn PII (email, SĐT, MSSV, CCCD) trước khi gửi AI; [src/components/lecturer/SubmissionGradingWorkspace.tsx](../src/components/lecturer/SubmissionGradingWorkspace.tsx) ngừng truyền `studentName` lên `/api/ai/grade`.

---

## 2. Kết quả bộ kiểm thử hồi quy (A05)
- `cd ai-service && .venv\Scripts\python.exe run_regression.py`:
  - **Pytest hai môn (Giải tích 1 một biến/hai biến, ĐSTT, `condition` 1 tham số thực, Q03, A04 tầng 3/ảnh khó/chống kết luận sai, A05 quá giờ SymPy 5 lần liên tiếp + phục hồi):** **546/546 PASS** (gồm toàn bộ 543 test cũ + 3 test A05 mới).
  - **Đánh giá tập phát triển offline (`eval_a04.py`):** **40/40 PASS**.
  - **Smoke entrypoint Vercel (`app.py`):** **PASS** (`/health` 200, `/v1/meta` trả `sympy_isolation_mode: "process"`, `/v1/verify/sympy` `condition` đúng).
  - **Kiểm hợp đồng `kiem-a02.py` (gói L03):** **8/8 PASS**.
- `node --test tests/*.test.mjs`: **13/13 PASS** (6 test cũ + 7 test mới cho chọn lọc vấn đáp Kíp thi/Lớp học và gỡ PII `/api/ai/grade`).
- `npm run build`: kiểm tra không lỗi TypeScript/ESLint/Next.js build.

---

## 3. Đoạn mô tả Pull Request tiếng Việt (sẵn sàng gửi Long)

```markdown
## Tóm tắt PR (Phase 3 — A05: Ổn định AI, hồi quy hai môn & chọn lọc câu vấn đáp)

### 1. Chọn lọc câu vấn đáp gọn nhẹ cho cả Kíp thi & Lớp học
- **Quy tắc chung cho cả `/sv/kip-thi` và `/sv/lop/.../van-dap`:**
  - **100% câu làm sai hoặc bỏ trống** luôn được hỏi vấn đáp.
  - **Câu làm đúng** chỉ chọn một nhóm nhỏ ưu tiên cao nhất (khi đúng 100% vẫn chọn tối đa 3/10 câu để kiểm chứng hiểu bài; khi sai một phần hỏi hết câu sai + tối đa 1–2 câu đúng ưu tiên) theo đủ **3 tiêu chí**:
    1. Câu giảng viên đánh dấu **Trọng tâm** (đã thêm nút chọn ngay ở màn quản lý Kíp thi và danh sách câu hỏi Lớp học, tương thích ngược hoàn toàn với đề cũ).
    2. Câu có **tỉ lệ làm sai cao nhất** từ các lượt làm trước của cùng kíp/bài tập (nếu chưa có lịch sử thì tự fallback mượt sang tiêu chí 1 và 3).
    3. Câu áp dụng **nhiều kiến thức/kỹ năng nhất**.
  - Các câu đúng không được chọn hỏi được ghi rõ `verdict: "unverified", rubric_score: null` kèm ghi chú rõ ràng, không tính sai, không kéo tụt `% hiểu bài` về 0% và đi thẳng sang Tự luận bình thường.

### 2. Ổn định AI Service & gỡ PII
- **Chống treo SymPy (`ai-service/sympy_runner.py`):** chạy SymPy trong tiến trình con cô lập (stdio JSON, không cần `/dev/shm`, chạy ổn định trên Windows và Vercel Serverless `ai-service/app.py`). Biểu thức nặng quá giờ bị ngắt dứt điểm (`kill`), trả HTTP `200` `unverifiable` (`SymPy timeout`) và không làm nghẽn request sau.
- **Gỡ PII luồng lớp học (`src/app/api/ai/grade/route.ts`):** bỏ gửi tên sinh viên lên Gemini và lọc email/SĐT/MSSV trước khi gọi AI.
- **Bộ hồi quy hai môn 1 lệnh (`ai-service/run_regression.py`):** chạy gộp toàn bộ pytest 2 môn (GT1 1–2 biến, ĐSTT, `condition`, Q03, A04, A05), `eval_a04.py`, smoke `app.py` và `kiem-a02.py`.

### 3. Kết quả kiểm thử
- `cd ai-service && .venv\Scripts\python.exe run_regression.py`: **PASS** (546/546 pytest + 40/40 `eval_a04.py` + `app.py` smoke + 8/8 `kiem-a02.py`).
- `node --test tests/*.test.mjs`: **13/13 PASS** (giữ nguyên toàn bộ test cũ + thêm ca đúng 100% / sai một phần / sai 100% cho cả 2 luồng và kiểm tra PII).
- `npm run build`: build thành công, không lỗi TypeScript/ESLint; `ai-service/requirements.txt` và `ai-service/handwritten_ocr/` giữ nguyên độc lập.

### 4. Lưu ý triển khai (quan trọng cho Supabase production)
- Vercel sẽ tự deploy web (`methus-blue.vercel.app`) và FastAPI (`methus-ai.vercel.app`) khi merge vào `main`, nhưng **không tự chạy SQL migration**.
- Để kích hoạt chế độ **chọn lọc câu vấn đáp có lưu lịch sử từng lượt** và **lưu câu trọng tâm** cho Kíp thi trên production, cần chạy thêm 1 file migration mới trên Supabase:
  `supabase/migrations/20261211000000_methus_selective_viva.sql`
- *(Trước khi chạy SQL này, backend đã có fallback tự động để kíp thi hiện hành vẫn chạy bình thường, không bị lỗi 409/503.)*
```
