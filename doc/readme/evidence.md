# Khảo sát Methus và kịch bản triển khai

[README](../../README.md) · [Google Forms](https://docs.google.com/forms/d/17W_BLOSBO1bpQhvuIxEF607PJzgSqWcUdTvkWe_ZI0o/viewanalytics) · [Số liệu kiểm thử A06](A06.md)

## 60 phản hồi tại ngày 16/12/2026

Các câu 1–11 đều có 60 phản hồi. Câu góp ý tự nguyện có 18. Đây là thống kê tổng hợp tại thời điểm đọc. Biểu mẫu có thể tiếp tục nhận câu trả lời. Không có bảng chéo theo vai trò hay theo từng người trong bộ số liệu này.

| Câu | Nội dung | Số phản hồi |
|---|---|---|
| 1 | Vai trò | 30 sinh viên năm nhất, 20 sinh viên từ năm hai, 10 giảng viên hoặc trợ giảng, 0 khác |
| 2 | Dùng AI hỗ trợ bài tập | 19 thường xuyên, 26 thỉnh thoảng, 15 hiếm khi hoặc không dùng |
| 3 | Từng đạt điểm quá trình tốt nhưng gặp khó khi thi tự luận không có AI | 14 thường xuyên, 26 vài lần, 20 chưa từng |
| 10 | Ý định ôn thi với Methus | 28 chắc chắn có, 20 có thể thử, 12 không có nhu cầu |
| 11 | Gói Pro không giới hạn, 49.000–59.000 đồng/học kỳ | 10 đăng ký ngay, 30 thử miễn phí trước rồi cân nhắc, 20 chỉ dùng miễn phí |

**Câu 4 cho phép chọn nhiều tính năng.** Có 210 lượt chọn, trung bình 3,5 lựa chọn mỗi phản hồi. Tỷ lệ tính trên 60 người trả lời và có thể cộng vượt 100%.

| Tính năng đã trải nghiệm | Lượt chọn | Tỷ lệ |
|---|---:|---:|
| Làm đề theo phần | 48 | 80,0% |
| Vấn đáp AI | 47 | 78,3% |
| Tải bài viết tay, OCR và SymPy | 41 | 68,3% |
| Bản đồ lỗ hổng, sổ câu sai và FSRS | 34 | 56,7% |
| Bài kiểm tra tổng và lịch sử | 31 | 51,7% |
| Phân hệ giảng viên | 9 | 15,0% |

## Phân bố điểm từ 1 đến 5

| Câu | Tiêu chí | 1 | 2 | 3 | 4 | 5 | Trung bình | Tỷ lệ 4–5 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 5 | Đáp ứng nhu cầu | 0 | 0 | 4 | 20 | 36 | 4,53 | 93,3% |
| 6 | Dễ sử dụng | 0 | 0 | 5 | 23 | 32 | 4,45 | 91,7% |
| 7 | OCR và chấm toán | 0 | 1 | 8 | 30 | 21 | 4,18 | 85,0% |
| 8 | Vấn đáp giúp nhận ra lỗi | 0 | 0 | 4 | 24 | 32 | 4,47 | 93,3% |
| 9 | Mức hoàn thiện chung | 0 | 1 | 6 | 28 | 25 | 4,28 | 88,3% |

Điểm trung bình là tổng tích của điểm và số lựa chọn chia cho 60. Ví dụ ở câu 8, (4 × 3 + 24 × 4 + 32 × 5) / 60 ≈ 4,47. Câu này nhận đủ 60 phản hồi trong khi chỉ 47 người đánh dấu đã thử vấn đáp. Tương tự, 41 người đánh dấu đã thử OCR nhưng có 60 lượt chấm. Vì vậy, không dùng các điểm này để ước lượng độ chính xác kỹ thuật hay mức tiến bộ sau ôn.

**Câu 12 có 18 góp ý.** Các đề xuất gồm ghim mệnh đề gốc khi vấn đáp trên điện thoại, chỉ rõ vùng ảnh tương ứng khi sửa công thức, cảnh báo câu trống trước khi khóa và lọc các bài còn bước chưa xác minh cho giảng viên. Đây là đề xuất từ người trả lời, chưa xác nhận đã triển khai.

## Kinh tế · giả định từ báo cáo sản phẩm

Nguồn là Chương 4, Bảng 4–6 của `Anh_Bao_Cao_San_Pham_Hackathon_Methus.docx`. Kịch bản lấy một học kỳ bốn tháng, giá 59.000 đồng, 8% người dùng trả phí, mỗi tài khoản miễn phí dùng 2 phiên và Pro dùng 8 phiên. Khảo sát hỏi một khoảng giá cho gói không giới hạn. Mức sử dụng bình quân và chuyển đổi cần được đo riêng.

![Doanh thu và phần còn lại sau AI và hạ tầng ở ba quy mô](finance.svg)

| Mỗi học kỳ · triệu đồng trừ số người | 3.000 người | 10.000 người | 30.000 người |
|---|---:|---:|---:|
| Tài khoản Pro | 240 | 800 | 2.400 |
| Doanh thu cá nhân | 14,2 | 47,2 | 141,6 |
| Doanh thu cấp phép trường | 0 | 15,0 | 60,0 |
| Chi phí AI | 1,1 | 3,8 | 11,3 |
| Chi phí hạ tầng | 5,5 | 9,2 | 19,5 |
| **Còn lại sau AI và hạ tầng** | **7,6** | **49,2** | **170,8** |

Bảng dùng số làm tròn của báo cáo. Ở mốc đầu, 240 × 59.000 = 14,16 triệu đồng, làm tròn thành 14,2 triệu. Số phiên dự kiến là 2.760 × 2 + 240 × 8 = 7.440. Số dư chưa trừ nhân sự, marketing, phí thanh toán và chi phí triển khai. Khi có hợp đồng trường cần kiểm tra ghế được tài trợ để tránh đếm trùng và tính thêm tải thực tế của nhóm này.

Bảng 4 dự toán **50–83 USD cho một tháng cao điểm** có 3.000 phiên, gồm 35–65 USD hạ tầng và 15–18 USD AI. Cloud Run là một phương án dự toán. Bảng 5 dùng khoảng 2,06 triệu sinh viên làm quy mô toàn thị trường, hơn 1,28 triệu ở hai khối ngành làm phạm vi tham chiếu. Mục tiêu tiếp cận 10.000–30.000 sinh viên trong 12–18 tháng chưa phải số người dùng đang hoạt động.

## Đánh giá tiếp theo

Theo lộ trình trong báo cáo, nhóm dự kiến thử ở 5–10 lớp với 500–800 sinh viên trong quý I/2027. Để đánh giá hiệu quả, cần so bài tương đương trước và sau ôn, đo thời gian giáo viên duyệt kể cả sửa sai, đồng thời thử giá cụ thể với người mua thực. Judge0, tích hợp Moodle/Canvas và vấn đáp giọng nói thuộc lộ trình đề xuất.

Có thể dựng lại ba hình về kíp thi, khảo sát và tài chính bằng `python doc/readme/overview.py` tại thư mục gốc. [Bản HTML mở ngoại tuyến](overview.html) chứa các hình dưới dạng SVG.
