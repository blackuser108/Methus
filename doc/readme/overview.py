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


def decision(y, value):
    parts.append(f'<path d="M550 {y-54}l138 54 -138 54 -138 -54Z" fill="{LIME}"/>')
    center(550, y+7, value, 20, 700)


def heading(index, title, subtitle):
    parts.clear()
    box(32, 24, 62, 34, INK, 17)
    center(63, 48, index, 18, 700, LIME)
    label(112, 50, title, 29, 700)
    label(34, 91, subtitle, 19, 500, MUTED)


def save(name, height, title, description):
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="{height}"
 viewBox="0 0 1100 {height}" role="img" aria-labelledby="{name}-title {name}-desc"
 font-family="Plus Jakarta Sans, Arial, sans-serif">
<title id="{name}-title">{title}</title>
<desc id="{name}-desc">{description}</desc>
<defs><marker id="tip" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto">
<path d="M0 0L6 3L0 6Z" fill="{INK}"/></marker></defs>
<rect width="1100" height="{height}" rx="20" fill="{BG}"/>
"""
    svg += "\n".join(parts) + "\n</svg>\n"
    (OUT / f"{name}.svg").write_text(svg, encoding="utf8")


def exam():
    heading("01", "Đi từ phần thi đến quyết định chốt điểm",
            "Kíp thi chỉ mở phần có trong đề. Khi nộp một phần, sinh viên không thể sửa lại phần đó.")
    box(358, 119, 384, 52, INK, 26)
    center(550, 153, "Bắt đầu kíp thi", 23, 700, PAPER)
    path("M550 171V196")
    decision(250, "Có P1?")
    path("M550 304V354")
    center(390, 335, "Chuyên đề hoặc giữa kỳ", 18, 700)
    path("M688 250H1012V837H884")
    label(780, 232, "Cuối kỳ · đến P3", 19, 700)
    for y, number, title, detail, prompt, color in [
        (354, "P1", "Trắc nghiệm", "Chấm lựa chọn, ghi nhận câu sai hoặc bỏ trống.",
         "Hỏi bước quyết định hoặc đổi dữ kiện.", PALE),
        (515, "P2", "Đúng / sai", "Câu ghép chỉ có điểm khi đúng toàn bộ các ý.",
         "Hỏi lại ý sai, điều kiện biên hoặc phản ví dụ.", SKY),
        (776, "P3", "Tự luận", "Đọc ảnh → xác nhận công thức → chấm từng bước.",
         "Hỏi về bước nhảy hoặc phép biến đổi sai.", "#fff0c9")]:
        box(216, y, 668, 122, PAPER)
        box(232, y+17, 76, 88, color)
        center(270, y+70, number, 25, 700)
        label(330, y+33, title, 23, 700)
        label(330, y+67, detail, 19)
        label(330, y+97, prompt, 19, 600, "#445900")
    path("M550 476V515")
    path("M550 637V660")
    decision(714, "Có P3?")
    path("M550 768V776")
    label(691, 757, "Chuyên đề", 18, 700)
    path("M412 714H90V933H550", False)
    label(104, 699, "Giữa kỳ · bỏ qua P3", 18, 700)
    path("M550 898V933", False)
    parts.append('<circle cx="550" cy="933" r="5" fill="#161514"/>')
    path("M550 933V962")
    decision(1016, "Đề chung?")
    path("M412 1016H276V1078")
    path("M688 1016H824V1078")
    for x, title, line1, line2, fill in [
        (32, "Đề riêng · Giảng viên duyệt", "Rà lại bài gốc, lượt hỏi và cảnh báo.",
         "Điều chỉnh khi cần rồi chốt điểm.", SKY),
        (580, "Đề chung · Tự chốt", "Giữ điểm gốc trong giới hạn thang đề.",
         "Ghi mức hiểu riêng để theo dõi.", PALE)]:
        box(x, 1078, 488, 130, fill)
        label(x+24, 1117, title, 22, 700)
        label(x+24, 1151, line1, 19)
        label(x+24, 1180, line2, 19)
    box(32, 1233, 1036, 148, INK, 16)
    label(58, 1270, "Vấn đáp sau từng phần", 22, 700, LIME)
    label(58, 1303, "Giữ các câu sai, bỏ trống, thiếu bước và câu giảng viên đánh dấu trong đề giao.", 19, 500, PAPER)
    label(58, 1332, "Chọn thêm tối đa 3 câu mỗi phần. Dùng tỷ lệ sai lịch sử khi đủ 10 lượt hợp lệ.", 19, 500, PAPER)
    label(58, 1361, "Khi đã hỏi xong hoặc không có câu được chọn, hệ thống chuyển tiếp.", 19, 500, PAPER)
    save("exam-flow", 1412, "Luồng thi Methus", "Chuyên đề làm P1, P2 và P3. Giữa kỳ bỏ P3. Cuối kỳ chỉ làm P3. Đề riêng chờ duyệt.")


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
    html += '<style>body{max-width:1100px;background:#161514;margin:2em auto}svg{display:block;width:100%;height:auto;margin:2em auto}</style><main>'
    for name in figures:
        html += (OUT / (name+".svg")).read_text(encoding="utf8").replace('id="tip"',f'id="tip-{name}"').replace('url(#tip)',f'url(#tip-{name})')
    (OUT/"overview.html").write_text(html+"</main></html>\n",encoding="utf8")
