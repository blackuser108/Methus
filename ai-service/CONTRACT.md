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
