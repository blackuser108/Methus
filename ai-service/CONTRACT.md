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