# Báo cáo bàn giao A04: Quy tắc Tầng 3, ca khó & phương án dự phòng

- **Nhánh:** `feature/ai-tier3-hard-cases-a04` (tách từ `origin/main` đã gồm A03, `ai-service/app.py`, `ai-service/handwritten_ocr/`)
- **Lệnh chạy đánh giá tập phát triển (offline, 1 lệnh duy nhất):**
  ```powershell
  cd ai-service
  .venv\Scripts\python.exe eval_a04.py
  ```
- **Lệnh chạy kiểm thử tự động toàn bộ `ai-service/`:**
  ```powershell
  cd ai-service
  .venv\Scripts\python.exe -m pytest -q
  ```

---

## 1. Bảng quy tắc kích hoạt Tầng 3 (`decide_tier3`)

### 1.1 Quy tắc tầng & giới hạn thời gian
- **Chỉ xét sau Tầng 2 (`tier == 2`):**
  - `tier == 1`: luôn trả `should_trigger_tier3 = false, tier3_reason_code = null`.
  - `tier == 3`: luôn trả `should_trigger_tier3 = false, tier3_reason_code = null` (không lặp vòng vô hạn).
- **Ngưỡng thời gian phiên (`TIER3_SESSION_LIMIT_SEC = 480` giây):**
  - Nếu điều kiện kích hoạt thỏa mãn và `session_elapsed_sec < 480` → `should_trigger_tier3 = true`, trả `tier3_reason_code` tương ứng và kèm `tier3_question` từ kho đã duyệt.
  - Nếu điều kiện kích hoạt thỏa mãn nhưng `session_elapsed_sec >= 480` → **chặn**: `should_trigger_tier3 = false, tier3_reason_code = "blocked_session_time_limit", tier3_question = null`.
  - Nếu không có điều kiện kích hoạt (bất kể thời gian) → `should_trigger_tier3 = false, tier3_reason_code = null`.
- **Xử lý câu trả lời bỏ trống** (cả `student_answer_text` và `student_answer_sympy` đều rỗng/chỉ gồm khoảng trắng):
  - Không gọi Gemini (nhất quán dù có hay không có `GEMINI_API_KEY`).
  - Luôn trả HTTP `200`, `verdict = "unverifiable"`, `normalized_score = null`, `rubric_score = null`, `grader = "none"`, `detected_gap_tag = "blank_answer"` (không chấm 0 điểm).
  - Ở Tầng 2: đi qua đúng nhánh `T2 = unverifiable` → kích hoạt Tầng 3 (`t2_unverifiable`) nếu `< 480` giây, hoặc chặn (`blocked_session_time_limit`) nếu `>= 480` giây.
- **Chọn câu Tầng 3 (`tier3_question`):** lấy từ `question_bank` đúng môn (`calculus_1` một biến / `limit2` hai biến / `linear_algebra`), đúng chủ đề (`limit`, `derivative`, `integral`, `limit2`, `matrix_op`, `determinant`, `rank`, `linear_system`, `subspace_basis`), và loại trừ cả `question_id` lẫn `prompt_latex` của câu Tầng 2 vừa làm.

### 1.2 Ma trận đầy đủ mọi tổ hợp ở Tầng 2 (`Tầng 1 × Tầng 2 × thời gian phiên`)

| `prior_tier1_verdict` | `verdict` Tầng 2 | Điều kiện đặc biệt | `< 480s` (`trigger`, `reason_code`) | `>= 480s` (`trigger`, `reason_code`) |
|---|---|---|---|---|
| Bất kỳ (`None`/`pass`/`partial`/`fail`/`unverifiable`) | `unverifiable` (gồm cả bỏ trống) | — | **`true`**, `t2_unverifiable` | `false`, `blocked_session_time_limit` |
| Bất kỳ | `partial` (hạ từ đáp số đúng) | `sympy = verified_correct` nhưng `rubric_score < 0.4` (hoặc injection/né tránh) | **`true`**, `answer_rubric_mismatch` | `false`, `blocked_session_time_limit` |
| `pass` | `fail` | Mâu thuẫn T1 đạt – T2 trượt | **`true`**, `contradiction_t1_pass_t2_fail` | `false`, `blocked_session_time_limit` |
| `fail` | `pass` | Mâu thuẫn T1 trượt – T2 đạt | **`true`**, `contradiction_t1_fail_t2_pass` | `false`, `blocked_session_time_limit` |
| `pass` / `fail` / `unverifiable` / `None` | `partial` | Vùng biên T2 | **`true`**, `borderline_partial` | `false`, `blocked_session_time_limit` |
| `partial` | `pass` / `fail` / `partial` | Vùng biên T1 | **`true`**, `borderline_partial` | `false`, `blocked_session_time_limit` |
| `pass` | `pass` | Nhất quán đạt | `false`, `null` | `false`, `null` |
| `fail` | `fail` | Nhất quán trượt | `false`, `null` | `false`, `null` |
| `None` | `pass` | Không có T1, T2 đạt rõ | `false`, `null` | `false`, `null` |
| `None` | `fail` | Không có T1, T2 trượt rõ | `false`, `null` | `false`, `null` |
| `unverifiable` | `pass` | T1 chưa xác minh, T2 đạt rõ | `false`, `null` | `false`, `null` |
| `unverifiable` | `fail` | T1 chưa xác minh, T2 trượt rõ | `false`, `null` | `false`, `null` |

*(Độ ưu tiên khi nhiều điều kiện cùng xảy ra ở Tầng 2: `t2_unverifiable` > `answer_rubric_mismatch` > `contradiction_t1_pass_t2_fail` / `contradiction_t1_fail_t2_pass` > `borderline_partial`.)*

---

## 2. Kết quả trên tập phát triển offline (`eval_a04.py`)

### 2.1 Nguồn dữ liệu & phạm vi đo
- **Phạm vi chạy:** **100% offline** bằng SymPy thật + FastAPI `TestClient` + fixture Gemini giả (không gọi Gemini thật trong A04, không bịa thêm số đo live mới).
- **Nguồn đối chiếu sẵn có:**
  - Cấu trúc kỹ năng, hợp đồng payload và kịch bản 4 ca từ hai gói cục bộ `Methus-L02-Son.zip` và `Methus-L03-Son.zip` (chỉ đối chiếu cấu trúc công khai/ngân hàng nội bộ `question_bank.py`, không sao chép đáp án/rubric riêng tư của máy chủ L02/L03 vào repo).
  - Kết quả chạy thực tế đã có trong `A03-gui-Tuan.json` (bản in hai môn + 4 ca kíp demo chạy `gemini-3.5-flash-lite` ngày 08/12/2026).
  - Bộ dữ liệu mẫu viết tay có sẵn trong `ai-service/handwritten_ocr/data/handwritten_samples/ground_truth.csv` (8 mẫu: 4 Giải tích 1 rõ, 3 Đại số tuyến tính rõ, 1 mẫu mờ cố ý `calc_05_binh_blur_01.jpg` dùng làm mốc thiết kế ca ảnh mờ và luồng sửa tay).

### 2.2 Bảng tổng hợp ca Đúng / Sai / Chưa xác minh (`python eval_a04.py`)

- **Tổng cỡ mẫu tập phát triển A04:** `n = 40` ca, **đạt 40/40 (100%)**.
- **Nhóm kiểm toán ký hiệu (`POST /v1/verify/sympy`, `n = 20`):**

| Môn | Đúng (`verified_correct`) | Sai (`verified_incorrect`) | Chưa xác minh (`unverifiable`) | Tổng |
|---|---:|---:|---:|---:|
| Giải tích 1 (một biến) | 3 | 1 | 6 | 10 |
| Đại số tuyến tính | 4 | 1 | 5 | 10 |
| **Tổng cộng** | **7** | **2** | **11** | **20** |

- **Nhóm vấn đáp 2–3 tầng (`POST /v1/viva/evaluate`, `n = 14`, gồm 13 ca có kết luận + 1 ca lỗi tạm thời 504):**
  - Bao phủ cả **Giải tích 1 một biến**, **Giải tích 1 hai biến (`limit2`)**, và **Đại số tuyến tính**.
  - Bao phủ đủ **4 kịch bản**: hiểu bài (3 ca), không hiểu/đoán/né tránh/bỏ trống (3 ca), ranh giới–mâu thuẫn & ngưỡng 480s (4 ca), học thuộc dạng & prompt injection (3 ca), cộng 1 ca lỗi tạm thời AI (`504 AI_UPSTREAM_TIMEOUT`).
  - **Tỷ lệ kích hoạt Tầng 3 trên tập phát triển:** `7 / 13` (`53.8%`). Lưu ý: tỷ lệ này cao hơn mục tiêu thực tế `<= 30%` ở Phase 4 vì tập phát triển A04 chủ đích dồn tỷ trọng lớn cho các ca ranh giới, mâu thuẫn, bỏ trống và học thuộc dạng để kiểm phủ quy tắc; tỷ lệ thực tế sẽ đo trên tập giữ riêng ở A06.
- **Nhóm ảnh khó & lỗi đọc ảnh (`POST /v1/ocr/parse` + luồng sửa tay, `n = 6`):**
  - Đạt **6/6**: ảnh mờ (`422 OCR_IMAGE_BLURRY`), không có toán (`422 OCR_NO_MATH_FOUND`), đọc một phần/độ tin cậy thấp & đáp số cuối không parse được (`200`, `needs_manual_confirm=true`, `final_answer_needs_check=true`), lỗi tải URL (`422 IMAGE_FETCH_FAILED`, không lộ token), lỗi rate limit tạm thời (`429 AI_RATE_LIMITED`), và luồng sửa tay đi tiếp trọn vẹn qua `/v1/verify/sympy` → `/v1/viva/generate`.

### 2.3 Các ca mô hình dễ kết luận sai đã rà soát & khắc phục trong A04
1. **Đoán/thuộc đáp số Tầng 2 nhưng giải thích theo rubric sai bản chất (học thuộc dạng):**
   - *Nguyên nhân cũ:* trọng số `(1.5 * 1.0 + 0.3 * 0.1) / 1.8 = 0.85 >= 0.75` khiến hệ thống kết luận `"pass"` ngay dù `rubric_score = 0.1`.
   - *Khắc phục:* khi Tầng 2/3 có `sympy_status = verified_correct` nhưng `rubric_score < 0.4`, hạ `verdict` xuống `"partial"` (không bao giờ `"pass"`), giữ nguyên trọng số thô trong `evidence_breakdown`, gắn `detected_gap_tag = "correct_answer_wrong_reasoning"` và kích hoạt Tầng 3 với `answer_rubric_mismatch`.
2. **Đánh sai oan / nhầm trạng thái với biểu thức tương đương hoặc lập luận định tính:**
   - *Bug thực tế phát hiện khi chạy `eval_a04.py`:* trong `sympy_verifier.equivalent()`, khi hiệu `a - b` là hằng số khác 0 nhưng `a` vẫn còn biến (ví dụ định thức `m^2 - 4` vs `m^2 + 4`), `complex(sp.N(a, 20))` ném `TypeError` làm ca sai rõ ràng bị biến thành `unverifiable`. Đã sửa chỉ lấy `scale` theo `a` khi `a` không còn biến tự do.
   - Bổ sung chuẩn hóa LaTeX đơn giản (`-\frac{1}{6}`, `+\infty`) và dấu phẩy thập phân (`0,5`) cho Giải tích 1; tôn trọng `was_edited_by_user: true` để bản sửa tay ghi đè `sympy_candidate` cũ.
   - Lập luận định tính (giới hạn hai biến, định lý kẹp) giữ HTTP `200`, `sympy_status: "unverifiable"`, chấm theo rubric khi có và không bao giờ quy thành 0 điểm.
3. **Mâu thuẫn giữa `expected_answer` và `problem_spec`:**
   - *Nguyên nhân cũ:* chỉ gắn cảnh báo ở `reference_note` nhưng vẫn chấm sinh viên theo `expected_answer` nghi sai, dễ chấm oan.
   - *Khắc phục:* cả Giải tích 1 và ĐSTT đều trả HTTP `200`, `overall_status = "unverifiable"`, `is_final_equivalent = null` kèm cảnh báo rõ ràng để giảng viên rà soát.
4. **Câu trả lời né tránh/sáo rỗng & thao túng chấm điểm (prompt injection):**
   - Mở rộng nhận diện prompt injection (Việt/Anh) và câu trả lời né tránh/sáo rỗng (không ảnh hưởng câu có lập luận toán thật); chặn tuyệt đối không thể đạt `"pass"` ở cả Tầng 1, 2, 3 và gắn cờ `suspected_prompt_injection` / `evasive_or_hollow_answer`.
5. **Chống rò rỉ PII & URL ảnh có token:**
   - `scrub_pii` ẩn thêm tham số truy vấn URL (`?token=...`), `Bearer`/token nội tuyến, nhãn `CCCD`/`CMND`/`Sinh viên`; `detected_gap_tag` lọc chỉ nhận `snake_case` ASCII; log `ServiceError` cũng đi qua `scrub_pii`.

---

## 3. Bảng phương án dự phòng khi đọc ảnh hoặc kiểm toán thất bại

| Tình huống thất bại | Endpoint | HTTP | `ok` | Mã lỗi / Trạng thái | `retryable` | `fallback_action` / Hành vi dự phòng |
|---|---|---:|---|---|---|
| Lỗi tải ảnh: Signed URL hết hạn (400/403/404), timeout, sai MIME, quá dung lượng, HTTP không bảo mật, IP nội bộ (SSRF) | `/v1/ocr/parse` | `422` | `false` | `IMAGE_FETCH_FAILED` | `true` | `retry` — Next.js tạo lại Signed URL hoặc báo sinh viên tải ảnh hợp lệ; không lộ URL/token trong lỗi và log |
| Ảnh quá mờ / tối không đọc được công thức | `/v1/ocr/parse` | `422` | `false` | `OCR_IMAGE_BLURRY` | `true` | `ask_retake_or_manual_edit` — Nhắc chụp lại rõ nét hoặc chuyển sang gõ tay lời giải |
| Ảnh không chứa bài toán / lời giải | `/v1/ocr/parse` | `422` | `false` | `OCR_NO_MATH_FOUND` | `true` | `ask_retake_or_manual_edit` — Nhắc chụp đúng bài làm hoặc gõ tay |
| Ảnh đọc được một phần (độ tin cậy `< 0.85`, bước hoặc đáp số cuối không parse được SymPy) | `/v1/ocr/parse` | `200` | `true` | `ocr_status: "ok"`, `needs_manual_confirm: true`, `final_answer_needs_check` | — | Không tự đoán; đánh dấu từng bước `needs_user_check: true` + `quality_warning` để sinh viên sửa tay rồi đi tiếp `/v1/verify/sympy` |
| Lỗi tạm thời từ Gemini khi OCR (`429` / timeout / `5xx` / JSON lỗi) | `/v1/ocr/parse` | `429` / `504` / `502` | `false` | `AI_RATE_LIMITED` / `AI_UPSTREAM_TIMEOUT` / `AI_UPSTREAM_ERROR` | `true` | `retry` — Xoay vòng key (nếu có nhiều key); trả khung lỗi chuẩn để client thử lại hoặc cho gõ tay; **không HTTP 500** |
| SymPy thất bại: không parse được, lập luận định tính, ngoài phạm vi 2 môn (tích phân không sơ cấp, ma trận `> 6×6`, số phức, hệ còn tham số `m`, ghi mỗi `"vô số nghiệm"`), quá thời gian (`SymPy timeout`), thiếu đáp án chuẩn, mâu thuẫn `expected_answer` vs `problem_spec` | `/v1/verify/sympy` | `200` | `true` | `overall_status: "unverifiable"`, `is_final_equivalent: null` | — | Trả `parse_error` ghi rõ nguyên nhân; **không tính là sai**, **không chấm 0 điểm**, chuyển qua vấn đáp/rubric hoặc giảng viên rà |
| AI sinh câu Tầng 2 lỗi / sai chủ đề / không qua tiền kiểm SymPy / giới hạn hai biến | `/v1/viva/generate` | `200` | `true` | `tier2.source: "verified_bank_fallback"` | — | Tự động lấy câu từ `question_bank` đúng môn & chủ đề (`fallback_reason` ghi rõ lý do); Tầng 1 fallback về `template_fallback` |
| Sinh viên bỏ trống câu trả lời vấn đáp | `/v1/viva/evaluate` | `200` | `true` | `verdict: "unverifiable"`, `normalized_score: null` | — | Không gọi AI, không chấm 0 điểm; gắn `blank_answer`; ở Tầng 2 (`< 480s`) kích hoạt Tầng 3 |
| AI chấm vấn đáp gặp lỗi tạm thời (`429` / `504` / `502`) khi SymPy đã kiểm được | `/v1/viva/evaluate` | `200` | `true` | `grader: "sympy_only"`, `rubric_score: null` | — | Giáng cấp an toàn sang điểm SymPy, không HTTP 500 |
| AI chấm vấn đáp gặp lỗi tạm thời (`429` / `504` / `502`) khi SymPy cũng `unverifiable` | `/v1/viva/evaluate` | `429` / `504` / `502` | `false` | `AI_RATE_LIMITED` / `AI_UPSTREAM_TIMEOUT` / `AI_UPSTREAM_ERROR` | `true` | `retry` — Giữ nguyên `session_id` để thử lại hoặc đánh dấu `unverified` với điểm `null`; **không quy thành 0 điểm**, **không HTTP 500** |
