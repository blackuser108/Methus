# Hợp đồng API: Next.js (Tuấn) ↔ AI Service FastAPI (Sơn) — A01

## 1. Quy tắc gọi chung
- **Hướng gọi:** Chỉ gọi từ Next.js Server (Route Handler / Server Action), KHÔNG gọi từ trình duyệt.
- **Header bắt buộc:** `X-AI-Service-Key: <shared_secret>`
- **Timeout:** Next.js Route Handler cần set `maxDuration = 60`.
- **Bảo mật dữ liệu:** Tuyệt đối KHÔNG gửi họ tên, email, MSSV sang AI Service. Chỉ gửi `submission_id`, `session_id` (UUID).
- **Ảnh đầu vào:** Next.js tạo Signed URL (hạn 10–15 phút) từ Supabase Storage riêng tư rồi gửi vào `image_url`.

## 2. Luồng 4 Endpoint
1. `POST /v1/ocr/parse`: Gửi `image_url` → nhận `steps[]` (LaTeX + `confidence` + `needs_user_check`) để UI hiển thị cho sinh viên xác nhận/sửa.
2. `POST /v1/verify/sympy`: Sau khi sinh viên bấm xác nhận bản gõ, gửi `confirmed_steps[]` → SymPy kiểm chứng đáp số và từng bước.
3. `POST /v1/viva/generate`: Gửi `confirmed_steps[]` + `verify_status` → sinh câu Tầng 1 (hỏi bước giải) và Tầng 2 (biến thể đã tiền kiểm SymPy hoặc lấy từ kho dự phòng).
4. `POST /v1/viva/evaluate`: Gửi câu trả lời của sinh viên ở Tầng 1/2/3 → nhận điểm, trọng số, `verdict`, `feedback_for_student`, và cờ `should_trigger_tier3`.

## 3. Khung JSON trả về thống nhất
Mọi API đều trả về:
```json
{
  "ok": true,
  "data": { "...": "..." },
  "error": null
}
```

## 4. Bổ sung A03: Đại số tuyến tính và giới hạn hai biến
Chỉ thêm, không đổi hoặc xóa trường cũ. Gửi `subject: "linear_algebra"` để dùng phần này.

| `verify_type` | `problem_spec` | Sinh viên nhập |
|---|---|---|
| `matrix_op` | `{"expr":"A**-1*B","matrices":{"A":[[1,2],[3,5]],"B":[[4,-1],[11,-2]]}}` | `[[2,1],[1,-1]]` |
| `determinant` | `{"matrix":[["m",1],[4,"m"]]}` | `m^2-4` |
| `rank` | `{"matrix":[[1,2],[2,4]]}` | `1` |
| `linear_system` | `{"matrix":[[1,2],[2,-1]],"rhs":[5,0],"variables":["x","y"]}` | `x=1, y=2`, `(1,2)`, `x=1-t, y=t`, `vô nghiệm` |
| `subspace_basis` (mới) | `{"kind":"kernel","matrix":[[1,1,0],[0,1,1]]}`; `kind` còn có `image`, hoặc `span` kèm `vectors` | `{(1,-1,1)}` |

- Dữ liệu L03 có `kind` là `matrix_rank` hoặc `linear_system` thì để `verify_type: "other"` vẫn kiểm được.
- Hai cách tham số hóa của cùng tập nghiệm, hoặc hai cơ sở của cùng không gian, đều được tính đúng.
- `unverifiable` (HTTP 200) nghĩa là **chưa xác minh**, không tính là sai: lập luận bằng lời, hệ còn tham số, ma trận lớn hơn 6x6, số phức, chéo hóa, chỉ ghi "vô số nghiệm" mà không nêu tập nghiệm.
- Sinh viên sửa một bước thì cập nhật `latex` và đặt `was_edited_by_user: true`. Riêng ĐSTT, khi đó dịch vụ kiểm theo `latex`, bỏ qua `sympy_candidate` cũ.
- Nếu sinh viên sửa đáp số, gửi bản đã sửa trong `student_final_answer` (nhận cả LaTeX với ĐSTT).
- Câu tầng 2 và tầng 3 về giới hạn hai biến có `sympy_precheck_status: "skipped"`, `expected_answer_sympy: null`, chấm bằng rubric trong dịch vụ. Gửi lại đúng `question_id` và để trống `rubric`.
- `fallback_reason` có thêm `topic_mismatch` và `two_variable_limit_not_sympy_checkable`.

Ca chạy thật: [examples/flow_linear_algebra.json](examples/flow_linear_algebra.json).

## 5. Bổ sung A04: Tầng 3, xử lý ảnh khó, chống kết luận sai và phương án dự phòng
Chỉ bổ sung tương thích ngược, giữ nguyên toàn bộ trường từ A01–A03.

- **`POST /v1/ocr/parse` (`OcrParseData`)** bổ sung 2 cờ boolean tùy chọn (mặc định `false`):
  - `needs_manual_confirm`: `true` khi có ít nhất 1 bước có `needs_user_check: true` hoặc `final_answer_needs_check: true` (ảnh đọc một phần / độ tin cậy thấp / đáp số cuối không phân tích được bằng SymPy). Giao diện bắt buộc cho sinh viên kiểm tra và sửa tay trước khi xác nhận, không tự đoán.
  - `final_answer_needs_check`: `true` khi `final_answer_sympy` không parse được bằng SymPy hoặc có `final_answer_latex` nhưng không rút được `final_answer_sympy`.
- **`POST /v1/verify/sympy`**:
  - Khi `expected_answer` mâu thuẫn với kết quả SymPy tính từ `problem_spec`, dịch vụ trả HTTP `200`, `overall_status: "unverifiable"`, `is_final_equivalent: null` kèm cảnh báo trong `reference_note` và `parse_error` để giảng viên rà soát (không chấm sai oan sinh viên).
  - Sinh viên sửa bước Giải tích 1 (`was_edited_by_user: true`) hỗ trợ cả biểu thức LaTeX đơn giản (`-\frac{1}{6}`, `+\infty`, số thập phân dấu phẩy `0,5`) và ghi đè `sympy_candidate` cũ đã lỗi thời.
- **`POST /v1/viva/evaluate`**:
  - **Đáp số Tầng 2/3 khớp SymPy nhưng giải thích theo rubric sai bản chất (`rubric_score < 0.4`):** không kết luận `"pass"` ngay mà hạ xuống `"partial"`, đặt `detected_gap_tag: "correct_answer_wrong_reasoning"` (nếu chưa có tag cụ thể), giữ nguyên trọng số thô trong `evidence_breakdown` (`variant_tier2: 1.5`, `rubric_explanation: 0.3`), và kích hoạt Tầng 3 ở Tầng 2 với `tier3_reason_code: "answer_rubric_mismatch"` (trừ khi `session_elapsed_sec >= 480`).
  - **Câu trả lời bỏ trống** (cả `student_answer_text` và `student_answer_sympy` đều rỗng/khoảng trắng): xử lý nhất quán dù có hay không có Gemini — trả HTTP `200`, `verdict: "unverifiable"`, `normalized_score: null`, `rubric_score: null`, `grader: "none"`, `detected_gap_tag: "blank_answer"` (không tính 0 điểm); ở Tầng 2 kích hoạt Tầng 3 với `t2_unverifiable` nếu `< 480` giây.
  - **Câu trả lời né tránh/sáo rỗng hoặc thao túng chấm điểm (prompt injection):** gắn cờ `detected_gap_tag` (`"evasive_or_hollow_answer"` / `"suspected_prompt_injection"`), giới hạn điểm rubric và không thể đạt `"pass"`.
  - Khi có rubric, điểm dựa trên `awards` theo tiêu chí. Thiếu điểm của một tiêu chí thì tính 0 cho tiêu chí đó.
  - Nếu kho cùng chủ đề không còn câu Tầng 3 khác câu đã làm, trả `should_trigger_tier3: false` và `tier3_reason_code: "no_distinct_question"`.
  - **Bảo mật dữ liệu & log:** tự động ẩn PII (họ tên, email, SĐT, MSSV, CCCD) và tham số truy vấn/token trong URL ảnh (`?token=...`) khỏi phản hồi và log.

Chi tiết bảng quy tắc Tầng 3, kết quả đánh giá offline trên tập phát triển và bảng phương án dự phòng: [A04_REPORT.md](A04_REPORT.md).

## 6. Điều kiện một tham số thực

Gửi `verify_type: "condition"` để đối chiếu tập nghiệm thực bằng SymPy. `problem_spec.variable` là tên tham số (mặc định `m`) và `problem_spec.condition` là điều kiện đối chiếu nếu có. Ví dụ `m^2 - 4 != 0`, `m ≠ -2 và m ≠ 2` và `m ∈ ℝ \ {-2,2}` mô tả cùng một tập. Khi đáp số chuẩn và điều kiện đối chiếu mâu thuẫn, kết quả là `unverifiable`.

Tự động kiểm phương trình và bất đẳng thức đa thức một tham số, tối đa bậc bốn, khoảng thực, tập điểm hữu hạn và phần bù trong tập số thực. Với phân thức theo tham số, nhiều tham số hoặc nội dung không đọc được, dịch vụ trả `unverifiable`. Kho vấn đáp dùng các câu điều kiện đã đối chiếu trước cho Tầng 2–3 của chủ đề này.

## 7. Bổ sung A05: Cô lập tiến trình SymPy và ổn định đầu ra
Chỉ bổ sung tương thích ngược, không đổi hoặc xóa trường cũ.

- **Cô lập quá giờ SymPy (`sympy_runner.py`):** Mọi lời gọi kiểm toán SymPy mặc định chạy trong tiến trình con riêng (`SYMPY_ISOLATION=process`) giao tiếp qua ống dẫn stdio JSON (không cần `/dev/shm`, chạy đồng nhất trên Windows và Vercel Serverless `ai-service/app.py`). Khi gặp biểu thức nặng vượt `SYMPY_TIMEOUT_SEC`, tiến trình con bị ngắt dứt điểm (`kill`) để không làm nghẽn request tiếp theo, API trả HTTP `200`, `ok: true`, `overall_status: "unverifiable"`, `is_final_equivalent: null`, `parse_error: "SymPy timeout"`.
- **`GET /v1/meta`** bổ sung trường tùy chọn `sympy_isolation_mode` (`"process"` hoặc `"thread"`).
- **Nhất quán đầu ra chưa xác minh / dự phòng:**
  - `/v1/verify/sympy`: mọi ca `overall_status: "unverifiable"` đều có `is_final_equivalent: null` và `parse_error` rõ lý do.
  - `/v1/viva/generate`: khi dùng dự phòng luôn ghi `tier1.source: "template_fallback"` / `tier2.source: "verified_bank_fallback"` kèm `fallback_reason` không rỗng.
  - `/v1/viva/evaluate`: ca chưa xác minh luôn trả `verdict: "unverifiable"` và `normalized_score: null`; không quy thành 0 điểm.
- Chi tiết kết quả hồi quy hai môn và hướng dẫn chạy một lệnh: [A05_REPORT.md](A05_REPORT.md).
