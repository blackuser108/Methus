# Methus

Ứng dụng ôn tập và thi thử của đội GDG 6 KRYPTON. Web Next.js dùng Supabase cho đăng nhập, lớp, đề, bài nộp và tệp. FastAPI trong `ai-service/` có OCR, kiểm chứng SymPy và vấn đáp theo rubric.

## Chạy web

Sao chép `.env.example` thành `.env.local` và điền publishable key của cùng project Supabase. Chạy `npm ci`, `npm run lint` và `npm run dev`, rồi mở <http://localhost:3000>. Bản production dùng `npm run build` và `npm start`.

Routes AI của luồng lớp học dùng `GEMINI_API_KEY` trên máy chủ web. `METHUS_DEMO_AI=true` chỉ dùng để mô phỏng trên môi trường thử.

Hai vai trò mở kíp thi ở `/sv/kip-thi` và `/gv/kip-thi`. Luồng này cần các migration L03 trên đúng project, `SUPABASE_SERVICE_ROLE_KEY` để lưu và chấm, cùng `AI_SERVICE_URL` và `AI_SERVICE_KEY` để gọi FastAPI. Supabase kiểm quyền kíp và lượt thi. Trình duyệt chỉ dùng publishable key. Nếu AI chưa đánh giá được, bài làm được ghi nhận là chưa xác minh để giảng viên xem và chốt điểm.

- [Hướng dẫn chạy FastAPI](ai-service/README.md)
- [Hợp đồng OCR, kiểm chứng và vấn đáp FastAPI](ai-service/CONTRACT.md)
- [Hợp đồng dữ liệu lớp học trên web](doc/OUTPUT_DAU_RA.md)
