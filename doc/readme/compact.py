"""Compact figures for GitHub. Keep the full diagrams linked for detail."""
from pathlib import Path
from html import escape

out = Path(__file__).parent / 'compact'
out.mkdir(exist_ok=True)
ink, lime, sky, cream = '#181917', '#cbf71f', '#d8f3fd', '#f7f8f2'
items = []


def rect(x, y, w, h, fill, r=6):
    items.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"/>')


def text(x, y, s, bold=False, end=False, size=16):
    anchor = 'end' if end else 'start'
    items.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="{size}" font-weight="{700 if bold else 400}">{escape(str(s))}</text>')


def start(title, note):
    items.clear()
    rect(16, 15, 7, 23, lime, 3)
    text(32, 33, title, True, size=20)
    text(16, 61, note)


def save(name, h):
    header = f'<svg xmlns="http://www.w3.org/2000/svg" width="560" height="{round(h*1.4)}" viewBox="0 0 400 {h}" font-family="Arial,sans-serif" fill="{ink}">'
    bg = f'<rect width="400" height="{h}" fill="{cream}" rx="12"/>'
    (out / (name+'.svg')).write_text('\n'.join([header,bg,*items,'</svg>','']), encoding='utf8')


def card(y, title, note, color='white'):
    rect(14,y,372,62,color)
    text(26,y+24,title,True)
    text(26,y+48,note)


start('Ba đường đi trong một kíp thi','Sau mỗi phần, hệ thống chọn câu để hỏi lại.')
for i,(name,route) in enumerate([('Chuyên đề','P1 → P2 → P3'),('Giữa kỳ','P1 → P2'),('Cuối kỳ','P3')]):
    y=77+36*i
    rect(14,y,372,32,lime if not i else sky)
    text(26,y+22,name,True)
    text(202,y+22,route,True)
for i,(title,note) in enumerate([
    ('P1   Trắc nghiệm','Giải thích bước chính hoặc sửa lỗi sai.'),
    ('P2   Đúng / sai','Đúng mọi ý mới được điểm của câu.'),
    ('P3   Tự luận','Xác nhận ảnh → kiểm tra từng bước.'),
    ('Đề chung · Hệ thống chốt','Giữ điểm gốc, ghi riêng mức hiểu.'),
    ('Đề riêng · Giảng viên chốt','Rà bài, xem vấn đáp và điều chỉnh điểm.')]):
    card(196+70*i+(34 if i>=3 else 0),title,note,['white','white','white',lime,sky][i])
text(16,425,'Sau phần cuối của từng mẫu đề',True)
save('exam-flow',586)

start('Đánh giá của 60 người trả lời','Thanh xanh biểu thị số lượt chấm 4 hoặc 5.')
for i,(label,n,avg) in enumerate([
    ('Đáp ứng nhu cầu ôn tập',56,'4,53'),('Dễ sử dụng',55,'4,45'),
    ('Đọc ảnh và kiểm tra toán',51,'4,18'),('Vấn đáp giúp nhận ra lỗi',56,'4,47'),
    ('Mức hoàn thiện chung',53,'4,28')]):
    y=98+i*58
    text(16,y,label,True)
    text(384,y,avg+' / 5',True,True)
    rect(16,y+11,300,12,'#dfe2d8')
    rect(16,y+11,n*5,12,lime)
    text(384,y+23,f'{n}/60',end=True)
text(16,391,'Gói Pro · 49.000–59.000 đ/học kỳ',True)
for i,(n,label) in enumerate([(10,'Đăng ký ngay'),(30,'Thử trước'),(20,'Chỉ dùng miễn phí')]):
    rect(16,405+i*34,46,30,[lime,sky,'#e2e5da'][i])
    text(29,426+i*34,n,True)
    text(74,426+i*34,label)
save('survey',519)

for name,title,note,rows in [
    ('sympy','SymPy · Kết luận đúng','Phần xám là các ca chưa xác minh.',[
        ('Phát hiện sai · LaTeX thô',15,18),('Phát hiện sai · chuẩn hóa',18,18),
        ('Nhận đúng · LaTeX thô',4,9),('Nhận đúng · chuẩn hóa',9,9)]),
    ('subjects','Biến thể hợp lệ theo môn','Một mẫu có thể tạo nhiều lượt thử.',[
        ('Mẫu · Giải tích 1',21,24),('Mẫu · Đại số tuyến tính',19,21),
        ('Lượt · Giải tích 1',63,72),('Lượt · Đại số tuyến tính',49,51)])]:
    start(title,note)
    for i,(label,n,total) in enumerate(rows):
        y=98+i*58
        text(16,y,label,True)
        text(384,y,f'{n}/{total}',True,True)
        rect(16,y+11,294,12,'#dfe2d8')
        rect(16,y+11,294*n/total,12,lime)
        text(384,y+23,f'{n/total:.1%}'.replace('.',','),end=True)
    save(name,314)

start('Vấn đáp theo bốn kịch bản','Mỗi ô đếm số phiên theo kết luận cuối.')
for j,(title,rows) in enumerate([
    ('Theo luật · 48 phiên',[(12,0,0),(0,0,12),(10,2,0),(2,2,8)]),
    ('Gemini · 16 phiên',[(4,0,0),(0,0,4),(4,0,0),(0,2,2)])]):
    y=98+j*224
    text(16,y,title,True)
    for x,h in zip([211,310,387],['Hiểu','Chưa chắc','Chưa hiểu']):
        text(x,y+28,h,end=True,size=15)
    for i,(label,row) in enumerate(zip(['Tự làm','Chép lời giải AI','Dùng AI và hiểu','Học thuộc dạng'],rows)):
        line=y+58+36*i
        text(16,line,label)
        for k,n in enumerate(row):
            x=162+77*k
            rect(x,line-21,68,30,'#ffd6f5' if i==3 and not k and n else lime if n else '#e7e9e0')
            text(x+43,line,n,True,True)
save('viva',512)

start('Dự toán một học kỳ · 4 tháng','Đơn vị triệu đồng. Giả định 8% mua Pro.')
rect(16,82,15,15,ink,2)
text(39,95,'AI và hạ tầng')
rect(178,82,15,15,lime,2)
text(201,95,'Còn lại sau hai khoản')
for i,(label,total,left) in enumerate([('3.000',14.2,7.6),('10.000',62.2,49.2),('30.000',201.6,170.8)]):
    y=136+82*i
    text(16,y,label+' người',True)
    text(384,y,f'Doanh thu {total:.1f}'.replace('.',','),end=True)
    rect(16,y+11,total*368/201.6,16,lime,0)
    rect(16,y+11,(total-left)*368/201.6,16,ink,0)
    text(16,y+49,f'Còn lại {left:.1f}'.replace('.',','),True)
save('finance',370)

start('Kiến trúc Methus','Trình duyệt gửi yêu cầu đến máy chủ web.')
card(82,'Trình duyệt · Sinh viên và giảng viên','Làm bài, vấn đáp và duyệt điểm.')
text(30,167,'↓   Gửi yêu cầu',True)
card(180,'Next.js · Điều phối kíp thi','Kiểm tra quyền và chuyển phần thi.',lime)
text(30,267,'↓   Gọi dịch vụ theo tác vụ',True)
card(280,'FastAPI · Xử lý toán','Đọc ảnh, kiểm tra biểu thức và vấn đáp.',sky)
card(352,'Supabase · Xác thực và lưu trữ','Lưu bài làm, tệp và từng lượt trả lời.',sky)
save('architecture',430)
