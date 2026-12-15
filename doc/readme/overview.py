"""Build the exam flow, survey and financial figures from the published aggregates."""
from html import escape
from pathlib import Path

OUT = Path(__file__).resolve().parent
INK = "#161514"
BG = "#f8f9f4"
MUTED = "#505456"
LIME = "#cbf71f"
PALE = "#f2ffc4"
SKY = "#d8f3fd"
PINK = "#ffd6f5"
PAPER = "#ffffff"
parts = []


def label(x, y, value, size=20, weight=500, color=INK, anchor="start"):
    parts.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" '
                 f'fill="{color}" text-anchor="{anchor}">{escape(str(value))}</text>')


def center(x, y, value, size=20, weight=600, color=INK):
    label(x, y, value, size, weight, color, "middle")


def box(x, y, w, h, fill=PAPER, radius=10):
    parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{radius}" fill="{fill}"/>')


def path(d, head=True):
    marker = ' marker-end="url(#tip)"' if head else ''
    parts.append(f'<path d="{d}" fill="none" stroke="{INK}" stroke-width="2.5"{marker}/>')


def heading(index, title, subtitle):
    parts.clear()
    box(32, 24, 62, 34, INK, 17)
    center(63, 48, index, 18, 700, LIME)
    label(112, 50, title, 29, 700)
    label(34, 91, subtitle, 19, 500, MUTED)


def save(name, height, title, description, width=1100, scale=1):
    family = "Arial, sans-serif" if name == "exam-flow" else "Plus Jakarta Sans, Arial, sans-serif"
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{int(width*scale)}" height="{int(height*scale)}"
 viewBox="0 0 {width} {height}" role="img" aria-labelledby="{name}-title {name}-desc"
 font-family="{family}">
<title id="{name}-title">{title}</title>
<desc id="{name}-desc">{description}</desc>
<defs><marker id="tip" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
<path d="M0 0L6 3L0 6Z" fill="{INK}"/></marker></defs>
<rect width="{width}" height="{height}" rx="20" fill="{BG}"/>
"""
    svg += "\n".join(parts) + "\n</svg>\n"
    (OUT / f"{name}.svg").write_text(svg, encoding="utf8")


def exam():
    """GDG templates. Outer rails bypass sections disabled for final and midterm."""
    parts.clear()

    def gate(y, question):
        parts.append(f'<path d="M220 {y-42}l105 42 -105 42 -105 -42Z" fill="{LIME}"/>')
        center(220, y+6, question, 18, 700)

    def card(y, title, *lines, color=PAPER):
        height = 46 + 24*len(lines)
        box(42, y, 356, height, color, 12)
        label(56, y+27, title, 19, 700)
        for i, line in enumerate(lines):
            label(56, y+53+24*i, line, 18, 400)
        return y+height

    def chain(y, title, *lines, color=PAPER):
        path(f"M220 {y}v24")
        return card(y+26, title, *lines, color=color)

    box(42, 16, 356, 50, INK, 25)
    center(220, 48, "Sinh viên bắt đầu kíp thi", 21, 700, LIME)
    path("M220 66V90")
    gate(134, "Có P1?")
    label(333, 121, "Cuối kỳ", 18, 700)
    label(333, 158, "Bỏ P1, P2", 17, 600)
    path("M220 176V226")
    label(234, 207, "Chuyên đề / giữa kỳ", 17, 700)
    y = card(228, "P1  ·  Trắc nghiệm", "Chỉ mở P1. Nộp xong, khóa đáp án", "và tính điểm theo từng câu.", color=SKY)
    y = chain(y, "Hybrid Orchestrator  ·  Chọn câu P1", "Giữ câu sai, bỏ trống và trọng tâm.", "Thêm tối đa 3 câu đúng khác.")
    y = chain(y, "AI hỏi về cách làm", "Sai → tìm bước bắt đầu sai.", "Đúng → hỏi bước chính hoặc đổi đề.", color=PALE)
    y = chain(y, "P2  ·  Đúng / sai", "Khóa P1 và P3. Với câu ghép A–E,", "phải đúng cả 5 ý mới có điểm.", "Lưu từng ý sai để hỏi lại.", color=SKY)
    y = chain(y, "Hybrid Orchestrator  ·  Chọn câu P2", "Giữ câu sai, bỏ trống và trọng tâm.", "Thêm tối đa 3 câu đúng khác.")
    y = chain(y, "AI hỏi từng ý", "Hỏi lại ý sai hoặc yêu cầu nêu", "phản ví dụ hay điều kiện biên.", color=PALE)
    g = y+68
    path(f"M220 {y}v24")
    gate(g, "Có P3?")
    label(30, g-14, "Giữa kỳ", 18, 700)
    label(31, g+23, "Bỏ P3", 17, 600)
    path(f"M220 {g+42}v50")
    label(233, g+73, "Chuyên đề", 18, 700)
    p3 = g+94
    path(f"M325 134H422V{p3+46}H400")
    y = card(p3, "P3  ·  Tự luận", "Chỉ mở P3. Nhập lời giải hoặc tải ảnh.", "Với ảnh, kiểm tra và sửa kết quả OCR.", color=SKY)
    y = chain(y, "Nộp bài và chấm sơ bộ", "OCR  ·  /v1/ocr/parse", "SymPy  ·  /v1/essay/grade-sympy", "Đề xuất điểm theo tiêu chí chấm.")
    y = chain(y, "Hybrid Orchestrator  ·  Chọn câu P3", "Giữ câu trọng tâm, sai, bỏ trống", "hoặc thiếu bước. Thêm tối đa 3 câu", "ngoài nhóm bắt buộc.")
    y = chain(y, "AI hỏi về phép biến đổi", "Làm rõ bước nhảy, lỗi đọc ảnh hoặc", "kết quả SymPy chưa xác minh.", color=PALE)
    path(f"M115 {g}H18V{y+73}H40")
    y = chain(y, "Tổng hợp kết quả", "Cộng điểm bài làm. Tính riêng mức", "hiểu từ các phần có kết quả số.", color=SKY)
    path(f"M220 {y}v24")
    g = y+68
    gate(g, "Đề chung?")
    path(f"M220 {g+42}v18", head=False)
    for x, side, title, lines, color in [
        (12, 110, "Đề riêng", ["Giao cá nhân / lớp", "Giảng viên rà cờ", "cảnh báo, chỉnh và", "chốt điểm."], SKY),
        (226, 330, "Đề chung", ["Hệ thống tự chốt", "theo thang đề.", "Giữ điểm gốc và", "ghi riêng mức hiểu."], PALE)]:
        path(f"M220 {g+60}H{side}v26")
        box(x, g+88, 202, 152, color, 12)
        label(x+14, g+118, title, 20, 700)
        for i, line in enumerate(lines):
            label(x+14, g+146+i*24, line, 18, 400)
    y = g+258
    box(12, y, 416, 204, INK, 14)
    label(28, y+30, "Quy tắc chọn câu ở cả ba phần", 19, 700, LIME)
    for i, line in enumerate([
        "Chỉ đề riêng giữ mọi câu giảng viên chọn.",
        "Giới hạn 3 chỉ áp dụng cho câu bổ sung.",
        "Chỉ dùng tỷ lệ sai từ SQL khi có ít nhất",
        "10 lượt làm đủ điều kiện trong phần đó.",
        "Nếu không có câu cần hỏi, hệ thống",
        "chuyển tiếp mà không mở vấn đáp."]):
        label(28, y+59+i*25, line, 18, 400, PAPER)
    y += 220
    box(12, y, 416, 112, PAPER, 12)
    label(28, y+30, "Ôn tập sau khi có điểm  ·  B05", 19, 700)
    label(28, y+59, "Mastery tổng hợp mức thành thạo.", 18, 400)
    label(28, y+85, "FSRS dùng mức nhớ để hẹn lần ôn sau.", 18, 400)
    save("exam-flow", y+126, "Luồng thi Methus",
         "Cuối kỳ vào P3. Giữa kỳ dừng sau P2. Chuyên đề làm đủ ba phần. Đề riêng chờ giảng viên chốt.",
         width=440, scale=1.5)


def survey():
    heading("02", "Người tham gia đánh giá Methus ra sao?",
            "Google Forms · 16/12/2026 · 50 sinh viên và 10 giảng viên hoặc trợ giảng")
    box(32, 123, 1036, 416)
    for x, name in [(56,"Tiêu chí"),(398,"Tỷ lệ chấm 4 hoặc 5 trên 5"),(929,"Điểm TB")]:
        label(x, 164, name, 18, 700, MUTED)
    rows = [("Đáp ứng nhu cầu ôn tập", [0,0,4,20,36]),
            ("Dễ sử dụng", [0,0,5,23,32]),
            ("Đọc ảnh và kiểm tra toán", [0,1,8,30,21]),
            ("Vấn đáp giúp nhận ra lỗi", [0,0,4,24,32]),
            ("Mức hoàn thiện chung", [0,1,6,28,25])]
    for i, (name, counts) in enumerate(rows):
        n = sum(counts)
        assert n == 60
        high = sum(counts[-2:])
        avg = sum(j*c for j,c in enumerate(counts,1))/n
        y = 198 + 65*i
        label(56, y+23, name, 20, 600)
        box(398, y, 340, 30, "#e9eae5", 5)
        box(398, y, round(340*high/n), 30, LIME, 5)
        label(762, y+23, f"{high}/60", 20, 700)
        label(940, y+23, f"{avg:.2f}".replace(".",","), 21, 700)
    label(34, 592, "Ý định với gói Pro 49.000–59.000 đồng mỗi học kỳ", 23, 700)
    for x,w,c,num,title in [(34,172,LIME,10,"Đăng ký ngay"),(206,516,SKY,30,"Thử miễn phí rồi cân nhắc"),
                            (722,344,"#e9eae5",20,"Chỉ dùng miễn phí")]:
        box(x, 618, w, 96, c, 0)
        center(x+w/2, 656, f"{num}/60", 24, 700)
        center(x+w/2, 689, title, 18)
    label(34, 759, "Mỗi câu có 60 phản hồi. Đây là đánh giá tự báo cáo và ý định, chưa có giao dịch được xác nhận.", 18, 500, MUTED)
    save("survey", 790, "Trải nghiệm và ý định mua", "56 trên 60 chấm vấn đáp từ 4 điểm. Có 10 phản hồi sẵn sàng đăng ký ngay.")


def finance():
    heading("03", "Một học kỳ bốn tháng theo ba quy mô",
            "Kịch bản của nhóm · 8% dùng Pro với giá 59.000 đồng/kỳ · Đơn vị triệu đồng")
    for x, color, name in [(34,INK,"AI và hạ tầng"),(350,LIME,"Còn lại sau hai khoản này")]:
        box(x,130,20,20,color,4)
        label(x+32,147,name,18,600)
    for i,(size,b2c,b2b,ai,cloud) in enumerate([
        ("3.000",14.2,0,1.1,5.5), ("10.000",47.2,15,3.8,9.2), ("30.000",141.6,60,11.3,19.5)]):
        y=210+97*i
        total=b2c+b2b
        cost=ai+cloud
        scale=560/201.6
        label(34,y+8,size+" SV",21,700)
        box(220,y-21,round(scale*total,2),36,LIME,0)
        box(220,y-21,round(scale*cost,2),36,INK,0)
        label(803,y+5,f"{total-cost:.1f} / {total:.1f}".replace(".",","),22,700)
        label(803,y+31,"Còn lại / doanh thu",16,500,MUTED)
    label(34,500,"Số liệu dự phóng theo Bảng 6. Chưa trừ lương, marketing, phí thanh toán và các chi phí khác.",18,500,MUTED)
    save("finance",532,"Dự phóng theo học kỳ","Phần còn lại sau AI và hạ tầng lần lượt là 7,6, 49,2 và 170,8 triệu đồng.")


if __name__ == "__main__":
    exam()
    survey()
    finance()
    figures = ["exam-flow","survey","finance"]
    html = '<!doctype html><html lang="vi"><meta charset="utf-8"><title>Methus · Sản phẩm và khảo sát</title>'
    html += '<style>body{max-width:1100px;background:#161514;margin:2em auto}svg{display:block;width:100%;max-width:1100px;height:auto;margin:2em auto}svg:first-child{max-width:660px}</style><main>'
    for name in figures:
        html += (OUT / (name+".svg")).read_text(encoding="utf8").replace('id="tip"',f'id="tip-{name}"').replace('url(#tip)',f'url(#tip-{name})')
    (OUT/"overview.html").write_text(html+"</main></html>\n",encoding="utf8")
