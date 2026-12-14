# Methus · Ôn đúng chỗ hổng

**Nền tảng luyện thi Giải tích 1 và Đại số tuyến tính của GDG 6 KRYPTON.** Methus kết hợp bài làm, vấn đáp AI và lịch ôn để người học biết mình cần giải thích lại bước nào. Giảng viên có thể xem bài gốc, từng lượt trả lời và điểm đề xuất trước khi chốt điểm cho lớp.

[**Mở Methus**](https://methus-blue.vercel.app) · [Kết quả A06/Q06](#a06) · [Chạy cục bộ](#setup) · [Tài liệu API](ai-service/CONTRACT.md)

> **Thử một tình huống.** Với `f(x) = 7x² + 7x`, sinh viên ghi đạo hàm là `7(2x − 1)`. Một câu hỏi gợi mở là “Đạo hàm của 7x bằng bao nhiêu? Dấu trừ xuất hiện ở bước nào?”. Nếu sinh viên trả lời đúng ngay từ đầu, có thể đổi đề thành `11x² − 11x` để kiểm tra cách xử lý dấu. Đây là ví dụ minh họa cách hỏi, không phải bản ghi của sinh viên.

## Từ khi chọn đề đến lần ôn tiếp theo

| Người dùng | Điểm bắt đầu | Kết quả |
|---|---|---|
| Sinh viên tự luyện | [Kho đề chung](https://methus-blue.vercel.app/sv/kip-thi) → chọn môn và kíp đã mở | Hệ thống tính điểm theo thang đề. Mức hiểu qua vấn đáp được ghi riêng. |
| Sinh viên trong lớp | [Lớp của tôi](https://methus-blue.vercel.app/sv/lop) hoặc kíp riêng được cấp quyền | Nộp bài theo phân công và xem kết quả sau khi giảng viên duyệt. |
| Giảng viên | [Quản lý kíp](https://methus-blue.vercel.app/gv/kip-thi) hoặc [quản lý lớp](https://methus-blue.vercel.app/gv/lop) | Chọn phạm vi đề, cấu hình điểm, rà ảnh và câu trả lời, chốt điểm đề riêng. |

1. **Làm bài theo phần.** Khi nộp, phần đó được khóa. Mẫu đề quyết định phần nào xuất hiện.
2. **Kiểm tra bản đọc ảnh.** Với bài viết tay, sinh viên xem và sửa công thức OCR trước khi gửi chấm. SymPy kiểm tra tính tương đương của biểu thức trong phạm vi hỗ trợ.
3. **Giải thích cách làm.** Hệ thống ưu tiên câu sai, câu bỏ trống và bước giải còn thiếu. Mỗi phần chọn thêm tối đa ba câu đúng. Tầng 1 hỏi cách làm, Tầng 2 thay đổi dữ kiện, Tầng 3 làm rõ bằng chứng mâu thuẫn. Khi phiên đạt 480 giây, hệ thống ngừng mở thêm Tầng 3.
4. **Ôn lại.** Sinh viên xem [sổ câu sai](https://methus-blue.vercel.app/sv/cau-sai), [lịch ôn](https://methus-blue.vercel.app/sv/on-tap) và [bài kiểm tra tổng](https://methus-blue.vercel.app/sv/kiem-tra-tong). Kết quả lần sau giúp theo dõi thay đổi theo chuyên đề.

| Mẫu trong [bộ đề GDG](supabase/seed-de-gdg-exams.sql) | Trắc nghiệm | Đúng/sai | Tự luận | Thang điểm |
|---|---:|---:|---:|---:|
| Chuyên đề | 5 | 5 | 3 | 13 |
| Giữa kỳ | 10 | 5 | 0 | 30 |
| Cuối kỳ | 0 | 0 | 7 hoặc 9 tùy đề | 10 |

## Kiến trúc và hướng đọc mã

![Next.js điều phối kíp thi, gọi FastAPI xử lý toán và Supabase lưu bài, phiên và tệp](doc/readme/architecture.svg)

Muốn lần theo một lượt thi, bắt đầu từ [ExamWorkspace](src/components/exam/ExamWorkspace.tsx), xem [API kíp thi](src/app/api/exams/route.ts), sau đó đối chiếu [các hàm chuyển trạng thái trong PostgreSQL](supabase/migrations/20261213085012_methus_sectioned_exam_runtime_rpcs.sql).

| Cần tìm | Mã nguồn | Trách nhiệm |
|---|---|---|
| Đăng nhập và phân vai | [AuthProvider](src/components/providers/AuthProvider.tsx) · [Supabase](src/lib/supabase/) | Phiên người dùng, hồ sơ và vai trò |
| Kíp và lớp | [Sinh viên](src/app/sv/) · [Giảng viên](src/app/gv/) · [Dịch vụ lớp](src/lib/services/assignments.ts) | Hai luồng dùng chung quy tắc [chọn câu vấn đáp](src/lib/services/viva-selection.mjs) |
| Ảnh và chấm toán | [OCR](src/app/api/ai/ocr/route.ts) · [Chấm bài](src/lib/services/exam-assessment.ts) · [SymPy](ai-service/sympy_verifier.py) | Đọc ảnh, đối chiếu biểu thức và xử lý trường hợp chưa xác minh |
| Vấn đáp | [Kíp thi](src/lib/services/exam-viva.ts) · [Lớp học](src/lib/services/classroom-viva.ts) · [Quy tắc AI](ai-service/viva_logic.py) | Sinh câu, đánh giá câu trả lời và quyết định hỏi tiếp |
| Ôn tập | [Thành thạo](src/lib/learning/mastery-engine.mjs) · [FSRS](src/lib/learning/fsrs-engine.mjs) · [Trước và sau](src/lib/learning/before-after-engine.mjs) | Tổng hợp kết quả, lên lịch ôn và so sánh các lần làm |
| Dữ liệu | [Migration](supabase/migrations/) · [Hợp đồng lớp học](doc/OUTPUT_DAU_RA.md) | Kíp, đăng ký, lượt làm, đáp án riêng và quyền truy cập |

Sơ đồ trên tóm tắt các kết nối chính từ Graphify và đối chiếu mã ở [c14919e](https://github.com/blackuser108/Methus/commit/c14919ebd44567f2e7ff87752969594ec0c6b7b0). Graphify quét 186 tệp mã. Các quan hệ SQL cần đọc cùng migration. Có thể tải [bộ sơ đồ và biểu đồ HTML](doc/readme/methus.html) và mở ngoại tuyến.

<a id="a06"></a>

## A06/Q06 · Methus kiểm tra được gì?

Ngày 14/12/2026, Đào Trọng Sơn bàn giao kết quả đánh giá AI Service 0.5.0 tại `c14919e`. Nhóm đối chiếu lại từng bản ghi trong `eval_raw_results.json`. Các kết quả dưới đây thuộc bộ kiểm thử hai môn, chưa đo mức tiến bộ của sinh viên sau khi ôn.

| Phép thử | Kết quả | Cách đọc |
|---|---:|---|
| Phát hiện đáp án sai tinh vi | **18/18** | Đầu vào đã chuẩn hóa. Với LaTeX thô, phát hiện 15/18 và 3 trường hợp chưa xác minh. |
| Nhận dạng đáp án tương đương | **9/9** | Với LaTeX thô, nhận đúng 4/9 và còn 5 trường hợp chưa xác minh. |
| Biến thể Tầng 2–3 | **40/45** mẫu | 112/123 lần thay tham số hợp lệ. Một mẫu có thể sinh nhiều trường hợp. |
| Sinh câu hỏi trên 16 đề gốc | **16/16** đầu ra hợp lệ | 12 câu do AI sinh, 2 câu thay thế sau tiền kiểm và 2 câu dùng ngân hàng theo thiết kế. |
| Đọc bài viết tay | **7/7** ảnh rõ có đáp số đúng | 3/20 bước cần người dùng kiểm tra. Một ảnh mờ riêng bị từ chối và yêu cầu chụp lại hoặc nhập tay. |

![So sánh tỷ lệ xác minh đúng với LaTeX thô và biểu thức chuẩn hóa](doc/readme/sympy.svg)

![Ma trận bốn kịch bản vấn đáp với ba nhãn Hiểu, Chưa chắc và Chưa hiểu cho 48 phiên theo luật và 16 phiên gọi Gemini](doc/readme/viva.svg)

**Điểm cần cải thiện là nhận diện học thuộc.** Trong 12 phiên học thuộc theo luật, hệ thống xếp 8 phiên “Chưa hiểu”, 2 “Chưa chắc” và 2 “Hiểu”. Nếu gộp hai nhóm cần xem lại cho cả kịch bản B và D, kết quả là 22/24. Riêng nhãn “Chưa hiểu” chiếm 20/24.

Tầng 3 được mở ở 14/48 phiên theo luật (29,2%) và 5/16 phiên gọi Gemini (31,25%). **Nhóm gọi Gemini vượt mục tiêu tối đa 30%.** Trên cùng 16 mã phiên, hai cách cho kết luận cuối giống nhau ở cả 16 phiên. Bản theo luật mở Tầng 3 ở 8 phiên, Gemini ở 5 phiên. Xem [bảng đếm, giới hạn và cách kiểm tra lại số liệu](doc/readme/A06.md).

<a id="setup"></a>

## Chạy cục bộ

Chuẩn bị Node.js 22 hoặc 24, npm, Python 3.11 và một dự án Supabase thử nghiệm. Các lệnh dưới đây dùng PowerShell tại thư mục gốc repo. Nếu chỉ cần chạy kiểm thử ngoại tuyến, xem [phần kiểm thử](#tests).

### 1. Cài đặt và tạo tệp cấu hình

```powershell
npm ci
python -m venv ai-service/.venv
./ai-service/.venv/Scripts/python.exe -m pip install -r ai-service/requirements.txt pytest
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
if (!(Test-Path ai-service/.env)) { Copy-Item ai-service/.env.example ai-service/.env }
```

| Tệp | Biến | Cấu hình |
|---|---|---|
| [Web](.env.example) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_ESSAY_STORAGE_BUCKET` | URL, khóa công khai và tên kho ảnh của cùng dự án |
| Web | `SUPABASE_SERVICE_ROLE_KEY`, `AI_SERVICE_URL` | Khóa máy chủ cho kíp và địa chỉ `http://127.0.0.1:8080` |
| [FastAPI](ai-service/.env.example) | `IMAGE_URL_ALLOWED_HOSTS` | Cho phép tên máy chủ lưu ảnh dùng trong môi trường thử |
| Cả hai máy chủ | `AI_SERVICE_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL` | Dùng cùng khóa nội bộ cho web và FastAPI. Cấu hình Gemini ở cả hai nơi nếu thử cả hai luồng. |
| Tùy chọn | `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_VISION_MODEL` | Dịch vụ dự phòng cho văn bản và ảnh. Xác minh model được cấp trên tài khoản trước khi dùng. |

Không đưa khóa máy chủ vào biến `NEXT_PUBLIC_*` hoặc commit tệp môi trường. Chỉ dùng `METHUS_DEMO_AI=true` khi cần mô phỏng các API web có hỗ trợ. Đặt lại `false` khi đo AI thật.

### 2. Chuẩn bị Supabase

- Dùng dự án thử đã có Auth, Storage và schema lớp học gồm `profiles`, `courses`, `classes`, `class_students`, `assignments`, `submissions`, `essay_submissions`, `interview_answers`. Các migration trong repo mở rộng schema này. Một dự án trắng cần bổ sung phần nền trước.
- Đối chiếu lịch sử migration rồi áp dụng những tệp còn thiếu theo thứ tự thời gian trên bản thử. Tạo tài khoản có hồ sơ cho từng vai trò. Kiểm tra thành viên lớp và trạng thái phát hành nếu danh sách đề trống.
- Chỉ chạy seed GDG khi đã có hai kíp `GT1-Q03-EXAM` và `DSTT-Q03-EXAM`. Script cập nhật kíp hiện có và thay đổi phạm vi chia sẻ.
- **Dùng ảnh mẫu khi thử.** [Luồng lưu ảnh lớp](src/lib/services/essay-storage.ts) còn dùng URL công khai. Trước khi nhận bài thật, kiểm tra quyền kho ảnh, chuyển sang liên kết có hạn và thử quyền đọc của người ngoài lớp.

### 3. Mở hai terminal

**Terminal 1 · FastAPI**

```powershell
Set-Location ai-service
./.venv/Scripts/python.exe -m uvicorn main:app --reload --port 8080
```

**Terminal 2 · Next.js**

```powershell
Invoke-RestMethod http://127.0.0.1:8080/health
npm run dev
```

Mở [trang đăng nhập cục bộ](http://localhost:3000/dang-nhap). Kiểm tra một kíp chung và một kíp riêng bằng hai vai trò. Với kíp riêng, đối chiếu bài sinh viên đã nộp với bài giảng viên thấy, chốt điểm rồi đọc lại kết quả ở phía sinh viên. Phản hồi `/health` chỉ cho biết trạng thái dịch vụ và cấu hình.

<a id="tests"></a>

## Kiểm thử

Sau khi cài phụ thuộc ở bước 1, có thể chạy kiểm thử Node và AI ngoại tuyến. Lint và build dùng để kiểm tra thêm trước khi triển khai web đã cấu hình.

```powershell
node --test tests/*.test.mjs
Push-Location ai-service
try { ./.venv/Scripts/python.exe run_regression.py } finally { Pop-Location }
npm run lint
npm run build
```

Tại `c14919e`, bộ web đạt **47/47**, bộ pytest **572/572** và bộ A04 ngoại tuyến **40/40**. [Trình chạy hồi quy](ai-service/run_regression.py) kiểm tra thêm điểm vào Vercel cục bộ. Ca hợp đồng L03 tùy chọn sẽ bỏ qua nếu thiếu ZIP. Các bộ này có mục tiêu khác nhau, không cộng vào số mẫu A06.

[Hướng dẫn FastAPI](ai-service/README.md) · [Hợp đồng API](ai-service/CONTRACT.md) · [Các ca kiểm thử web và SQL](tests/)
