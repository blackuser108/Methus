# Methus · Ôn đúng chỗ hổng

[![MIT License](doc/readme/license-mit.svg)](LICENSE)

**Giải đúng rồi, bạn có giải thích được vì sao?** Methus hỏi lại một bước quan trọng trong bài Giải tích 1 hoặc Đại số tuyến tính. Từ câu trả lời, sinh viên có thể xem lại lỗi và chọn bài ôn tiếp theo. Giảng viên có thể đối chiếu ảnh gốc, từng lượt vấn đáp và điểm đề xuất trước khi chốt bài của lớp.

**GDG 6 KRYPTON · GDG-HUST Internal Hackathon 2026 · Công nghệ giáo dục**

[**Mở Methus**](https://methus-blue.vercel.app) · [Luồng thi](#exam) · [60 phản hồi](#feedback) · [Kiểm thử AI](#a06) · [Kiến trúc](#architecture) · [Chạy cục bộ](#setup)

*Nhấn vào ảnh để xem kích thước gốc hoặc mở sơ đồ ở kích thước đầy đủ.*

![Trang tổng quan tài khoản sinh viên demo với tiến độ hai môn và lịch ôn](doc/readme/student.png)

*Ảnh giao diện trong README lấy từ Chương 3 của báo cáo sản phẩm, dùng tài khoản demo. Con số trên màn hình minh họa lịch sử của một tài khoản.*

> **Thử một tình huống.** Với `f(x) = 7x² + 7x`, sinh viên ghi đạo hàm là `7(2x − 1)`. Một câu hỏi gợi mở là “Đạo hàm của 7x bằng bao nhiêu? Dấu trừ xuất hiện ở bước nào?”. Nếu sinh viên trả lời đúng ngay từ đầu, có thể đổi đề thành `11x² − 11x` để kiểm tra cách xử lý dấu. Đây là ví dụ minh họa cách hỏi, không phải bản ghi của sinh viên.

<a id="exam"></a>

## Từ khi chọn đề đến lần ôn tiếp theo

| Người dùng | Điểm bắt đầu | Kết quả |
|---|---|---|
| Sinh viên tự luyện | [Kho đề chung](https://methus-blue.vercel.app/sv/kip-thi) → chọn môn và kíp đã mở | Hệ thống tính điểm theo thang đề. Mức hiểu qua vấn đáp được ghi riêng. |
| Sinh viên trong lớp | [Lớp của tôi](https://methus-blue.vercel.app/sv/lop) hoặc kíp riêng được cấp quyền | Nộp bài theo phân công và xem kết quả sau khi giảng viên duyệt. |
| Giảng viên | [Quản lý kíp](https://methus-blue.vercel.app/gv/kip-thi) hoặc [quản lý lớp](https://methus-blue.vercel.app/gv/lop) | Chọn phạm vi đề, cấu hình điểm, rà ảnh và câu trả lời, chốt điểm đề riêng. |

**Kho đề theo chuyên đề**

![Chọn đề từ danh sách hai môn](doc/readme/library.png)

**Màn hình làm bài**

![Làm trắc nghiệm với các phần sau đang khóa](doc/readme/exam.png)

### Ba mẫu đề, ba đường đi

| Mẫu trong [bộ đề GDG](supabase/seed-de-gdg-exams.sql) | Trắc nghiệm | Đúng/sai | Tự luận | Thang điểm |
|---|---:|---:|---:|---:|
| Chuyên đề | 5 | 5 | 3 | 13 |
| Giữa kỳ | 10 | 5 | 0 | 30 |
| Cuối kỳ | 0 | 0 | 7 hoặc 9 tùy đề | 10 |

### Luồng thi và vấn đáp từng phần

Đọc từ trên xuống. Nhánh bên phải đưa đề cuối kỳ thẳng đến tự luận. Nhánh bên trái đưa đề giữa kỳ đến bước tổng hợp sau phần đúng/sai. [Xem bản tóm tắt](doc/readme/compact/exam-flow.svg).

<p align="center">
  <a href="doc/readme/exam-flow.svg"><img src="doc/readme/exam-flow.svg" alt="Chuyên đề đi qua P1, P2, P3. Giữa kỳ kết thúc sau P2. Cuối kỳ đi thẳng P3. Đề riêng chờ duyệt, đề chung tự chốt."></a>
</p>

Xem [cấu trúc câu ghép A–E](supabase/migrations/20261213084819_methus_sectioned_exam_schema.sql), [quy tắc khóa phần và chốt điểm](supabase/migrations/20261213085012_methus_sectioned_exam_runtime_rpcs.sql), [chấm tự luận](src/lib/services/exam-assessment.ts) và [lập lịch FSRS](src/app/api/learning/fsrs/route.ts).

### Methus chọn câu nào để hỏi lại?

- **Câu bắt buộc.** Giữ câu sai, bỏ trống, ý đúng/sai bị nhầm và bài tự luận có lỗi toán hoặc thiếu bước. Câu trọng tâm do giảng viên chọn áp dụng cho đề giao và đề lớp. Với câu đúng/sai ghép, sinh viên cần đúng mọi ý để nhận điểm câu đó. Hệ thống lưu các ý sai để hỏi lại.
- **Câu bổ sung.** Chọn tối đa ba câu mỗi phần ngoài nhóm bắt buộc. Chỉ dùng tỷ lệ sai lịch sử khi có ít nhất 10 lượt đủ điều kiện. Xem [quy tắc chọn câu](src/lib/services/viva-selection.mjs) và [xử lý kíp thi](src/app/api/exams/route.ts).
- **Ba tầng vấn đáp.** Tầng 1 hỏi cách làm. Tầng 2 đổi dữ kiện để thử khả năng vận dụng. Tầng 3 làm rõ mâu thuẫn hoặc kết quả chưa đủ căn cứ. [Quy tắc thời gian](ai-service/viva_logic.py) ngừng mở thêm Tầng 3 từ giây 480. Các lượt đã mở vẫn có thể kéo dài hơn.

Với tự luận, sinh viên kiểm tra và sửa công thức sau khi OCR đọc ảnh. Web gọi `/v1/ocr/parse` để đọc và `/v1/essay/grade-sympy` để chấm từng bước. Nếu còn bước chưa xác minh, xem lại ảnh và lời giải trước khi kết luận. Xem [hợp đồng API](ai-service/CONTRACT.md).

### Điểm bài làm, mức hiểu và lịch ôn

| Chỉ số | Cách đọc |
|---|---|
| Điểm bài | Kíp chung tự ghi điểm gốc trong giới hạn thang đề. Kíp riêng chuyển giảng viên xem và chốt. |
| Mức hiểu | Trung bình mức hiểu các phần có kết quả số. Kíp chung hiển thị riêng chỉ số này, không dùng nó để trừ điểm gốc. |
| Thành thạo chuyên đề | Tổng điểm đạt chia tổng điểm tối đa trên bằng chứng đã chấm. Ví dụ 6/10 là 60%, dưới ngưỡng ưu tiên ôn 70%. Chưa có điểm được ghi nhận khác với đạt 0 điểm. |

Sinh viên có thể mở [sổ câu sai](https://methus-blue.vercel.app/sv/cau-sai), dùng [lịch ôn cách quãng FSRS](https://methus-blue.vercel.app/sv/on-tap) và làm [bài kiểm tra tổng](https://methus-blue.vercel.app/sv/kiem-tra-tong). So sánh trước và sau cần ít nhất hai mốc đo khác nhau của cùng môn.

<details>
<summary>Xem sổ câu sai, lịch ôn và màn hình giảng viên</summary>

**Sổ câu sai**

![Câu cần xem lại theo lớp](doc/readme/mistakes.png)

**Lịch ôn**

![Chuyên đề cần ôn và ngày thi](doc/readme/review.png)

Giảng viên quản lý lớp, thêm sinh viên theo mã số, giao bài và chọn câu trọng tâm. Khi chấm, có thể rà lại ảnh gốc và câu trả lời trước khi sửa điểm đề xuất.

![Tổng quan giảng viên demo, các lớp phụ trách và số bài chờ chấm](doc/readme/teacher.png)

</details>

<a id="feedback"></a>

## Khảo sát · 60 phản hồi

Trong [khảo sát Methus](https://docs.google.com/forms/d/17W_BLOSBO1bpQhvuIxEF607PJzgSqWcUdTvkWe_ZI0o/viewanalytics) tính đến 16/12/2026, 50 sinh viên và 10 giảng viên hoặc trợ giảng đã trả lời. **40/60** cho biết từng đạt điểm quá trình tốt sau khi ôn đề mẫu hoặc dùng AI nhưng vẫn gặp khó khi thi tự luận không có AI. Có **45/60** phản hồi cho biết sử dụng AI thường xuyên hoặc thỉnh thoảng. Hai câu hỏi được tổng hợp riêng, chưa biết có bao nhiêu người thuộc cả hai nhóm.

<p align="center">
  <a href="doc/readme/survey.svg"><img src="doc/readme/compact/survey.svg" alt="Năm tiêu chí được chấm từ 4,18 đến 4,53 trên 5. Có 10 người muốn đăng ký ngay, 30 muốn thử trước, 20 chỉ dùng miễn phí."></a>
</p>

**56/60** chấm khả năng giúp nhận ra lỗi qua vấn đáp ở mức 4–5. Chỉ **47/60** đánh dấu đã thử tính năng này. Cả 60 người đều trả lời câu đánh giá, nên chưa thể tính riêng mức hài lòng của nhóm đã dùng. Có 28 người chắc chắn muốn dùng khi ôn thi và 20 người có thể thử.

Xem [phân bố đủ 12 câu, cách tính và 18 góp ý đã tổng hợp](doc/readme/evidence.md). Phần dưới đo kết quả trên ca kiểm thử để người đọc có thể đối chiếu với cảm nhận trong khảo sát.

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

<p align="center">
  <a href="doc/readme/sympy.svg"><img src="doc/readme/compact/sympy.svg" alt="So sánh tỷ lệ xác minh đúng với LaTeX thô và biểu thức chuẩn hóa"></a>
</p>

<p align="center">
  <a href="doc/readme/viva.svg"><img src="doc/readme/compact/viva.svg" alt="Ma trận bốn kịch bản vấn đáp với ba nhãn Hiểu, Chưa chắc và Chưa hiểu cho 48 phiên theo luật và 16 phiên gọi Gemini"></a>
</p>

**Điểm cần cải thiện là nhận diện học thuộc.** Trong 12 phiên học thuộc theo luật, hệ thống xếp 8 phiên “Chưa hiểu”, 2 “Chưa chắc” và 2 “Hiểu”. Nếu gộp hai nhóm cần xem lại cho cả kịch bản B và D, kết quả là 22/24. Riêng nhãn “Chưa hiểu” chiếm 20/24.

Tầng 3 được mở ở 14/48 phiên theo luật (29,2%) và 5/16 phiên gọi Gemini (31,25%). **Nhóm gọi Gemini vượt mục tiêu tối đa 30%.** Trên cùng 16 mã phiên, hai cách cho kết luận cuối giống nhau ở cả 16 phiên. Bản theo luật mở Tầng 3 ở 8 phiên, Gemini ở 5 phiên. Xem [bảng đếm, giới hạn và cách kiểm tra lại số liệu](doc/readme/A06.md).

<details>
<summary>Xem kết quả biến thể theo hai môn và các giới hạn của bộ đo</summary>

<p align="center">
  <a href="doc/readme/subjects.svg"><img src="doc/readme/compact/subjects.svg" alt="Giải tích đạt 21/24 mẫu và 63/72 lượt. Đại số đạt 19/21 mẫu và 49/51 lượt."></a>
</p>

Khi đưa trực tiếp chuỗi LaTeX của 16 đáp án gốc vào bộ xác minh, **11/16** được xác nhận và 5 chưa xác minh. Đây là phép thử khác với sinh câu hỏi Tầng 2 có ngân hàng dự phòng. Bảy ảnh rõ cũng chưa đủ để kết luận độ chính xác trên mọi kiểu chữ viết.

</details>

## Kinh tế và kế hoạch thí điểm

Báo cáo mô phỏng một học kỳ bốn tháng ở giá **59.000 đồng/Pro** và tỷ lệ trả phí **8%**. Với 3.000 người, 240 tài khoản Pro tạo khoảng 14,2 triệu đồng doanh thu. Trừ AI và hạ tầng còn khoảng 7,6 triệu đồng trước lương, marketing và các chi phí khác.

<p align="center">
  <a href="doc/readme/finance.svg"><img src="doc/readme/compact/finance.svg" alt="Ba kịch bản có 3.000, 10.000 và 30.000 người dùng. Phần còn lại sau AI và hạ tầng lần lượt là 7,6, 49,2 và 170,8 triệu đồng."></a>
</p>

Trong khảo sát, **10/60** chọn đăng ký ngay ở khoảng giá 49.000–59.000 đồng. Con số này thể hiện ý định ở một khoảng giá. Chưa có bằng chứng cho tỷ lệ mua thực tế ở riêng mức 59.000 đồng. [Bảng dự toán và phạm vi thí điểm](doc/readme/evidence.md) tách các giả định khỏi kết quả quan sát.

<a id="architecture"></a>

## Kiến trúc và hướng đọc mã

<p align="center">
  <a href="doc/readme/architecture.svg"><img src="doc/readme/compact/architecture.svg" alt="Next.js điều phối kíp thi, gọi FastAPI xử lý toán và Supabase lưu bài, phiên và tệp"></a>
</p>

Muốn lần theo một lượt thi, bắt đầu từ [ExamWorkspace](src/components/exam/ExamWorkspace.tsx), xem [API kíp thi](src/app/api/exams/route.ts), sau đó đối chiếu [các hàm chuyển trạng thái trong PostgreSQL](supabase/migrations/20261213085012_methus_sectioned_exam_runtime_rpcs.sql).

| Cần tìm | Mã nguồn | Trách nhiệm |
|---|---|---|
| Đăng nhập và phân vai | [AuthProvider](src/components/providers/AuthProvider.tsx) · [Supabase](src/lib/supabase/) | Phiên người dùng, hồ sơ và vai trò |
| Kíp và lớp | [Sinh viên](src/app/sv/) · [Giảng viên](src/app/gv/) · [Dịch vụ lớp](src/lib/services/assignments.ts) | Hai luồng dùng chung quy tắc [chọn câu vấn đáp](src/lib/services/viva-selection.mjs) |
| Ảnh và chấm toán | [OCR](src/app/api/ai/ocr/route.ts) · [Chấm bài](src/lib/services/exam-assessment.ts) · [SymPy](ai-service/sympy_verifier.py) | Đọc ảnh, đối chiếu biểu thức và xử lý trường hợp chưa xác minh |
| Vấn đáp | [Kíp thi](src/lib/services/exam-viva.ts) · [Lớp học](src/lib/services/classroom-viva.ts) · [Quy tắc AI](ai-service/viva_logic.py) | Sinh câu, đánh giá câu trả lời và quyết định hỏi tiếp |
| Ôn tập | [Thành thạo](src/lib/learning/mastery-engine.mjs) · [FSRS](src/lib/learning/fsrs-engine.mjs) · [Trước và sau](src/lib/learning/before-after-engine.mjs) | Tổng hợp kết quả, lên lịch ôn và so sánh các lần làm |
| Dữ liệu | [Migration](supabase/migrations/) · [Hợp đồng lớp học](doc/OUTPUT_DAU_RA.md) | Kíp, đăng ký, lượt làm, đáp án riêng và quyền truy cập |

Sơ đồ trên tóm tắt các kết nối chính từ Graphify và đối chiếu mã ở [c14919e](https://github.com/blackuser108/Methus/commit/c14919ebd44567f2e7ff87752969594ec0c6b7b0). Graphify quét 186 tệp mã. Các quan hệ SQL cần đọc cùng migration. Tải bản HTML để mở ngoại tuyến theo nhóm [kiến trúc và A06](doc/readme/methus.html) hoặc [luồng thi, khảo sát và kinh tế](doc/readme/overview.html).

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
- Nếu tạo kíp Q03 từ [dữ liệu nháp](supabase/seed-q03-exam-drafts.sql), cần kíp `GT1-C3-LIM2-EXAM-DEMO` có sinh viên đăng ký và đủ 33 mục nguồn đã xác minh cùng khóa đáp án riêng cho mỗi môn. Chỉ chạy seed GDG khi đã có hai kíp `GT1-Q03-EXAM` và `DSTT-Q03-EXAM`. Script cập nhật kíp hiện có và thay đổi phạm vi chia sẻ.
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

## Giấy phép

Nhóm phát triển cấp phép mã nguồn Methus theo [MIT License](LICENSE). Bạn có thể sử dụng, sửa đổi và phân phối mã nguồn, kể cả trong sản phẩm thương mại. Khi sao chép toàn bộ hoặc một phần đáng kể của phần mềm, hãy giữ thông báo bản quyền và nội dung giấy phép.

Thư viện, phông chữ và tài nguyên của bên thứ ba vẫn tuân theo giấy phép riêng của từng bên.
