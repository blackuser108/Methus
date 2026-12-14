from pathlib import Path
from html import escape
import json,zipfile,sys
from collections import Counter
from check_a06 import DIGEST
from hashlib import sha256
out=Path(__file__).resolve().parent
z=zipfile.ZipFile(sys.argv[1])
raw=z.read('eval_raw_results.json')
z.close()
if sha256(raw).hexdigest()!=DIGEST: raise SystemExit('Unexpected dataset')
a=json.loads(raw)
v=a['item3_viva_tiers_guardrails_abcd']
ink='#161514';lime='#cbf71f';bg='#f8f9f4';mut='#55585c'
def rect(x,y,w,h,c,r=14):return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{c}"/>'
def txt(x,y,s,sz=19,c=ink,b=500,anchor='start'):return f'<text x="{x}" y="{y}" font-size="{sz}" fill="{c}" font-weight="{b}" text-anchor="{anchor}">{escape(s)}</text>'
def arrow(d):return f'<path d="{d}" fill="none" stroke="{ink}" stroke-width="2.5" marker-end="url(#arr)"/>'
def node(x,y,w,a,b,c,fill='#ffffff'):
 return rect(x,y,w,124,fill)+txt(x+18,y+33,a,22,ink,700)+txt(x+18,y+69,b,17)+txt(x+18,y+95,c,17)
html=''
def save(name,h,title,desc,body,n):
 global html
 svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="{h}" viewBox="0 0 1100 {h}" role="img" aria-labelledby="{name}t {name}d" font-family="Plus Jakarta Sans, Arial, sans-serif"><title id="{name}t">{title}</title><desc id="{name}d">{desc}</desc><defs><marker id="arr" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="{ink}"/></marker></defs>'+rect(0,0,1100,h,bg,20)+rect(32,25,56,31,lime,15)+txt(60,47,n,17,ink,700,'middle')+txt(104,49,title,27,ink,700)+body+'</svg>'
 svg=svg.replace('><','>\n<')
 (out/(name+'.svg')).write_text(svg,encoding='utf8')
 html+=svg.replace('id="arr"',f'id="arr{name}"').replace('url(#arr)',f'url(#arr{name})')
s=rect(28,86,260,340,'#eceee8')+rect(354,86,328,340,'#e9eae5')+rect(746,86,326,340,'#eceee8')
s+=arrow('M272 248 H370')+arrow('M666 225 H712 V184 H762')+arrow('M666 277 H712 V344 H762')
s+=txt(48,119,'TRÌNH DUYỆT',15,mut,700)+txt(374,119,'ĐIỀU PHỐI',15,mut,700)+txt(766,119,'DỊCH VỤ',15,mut,700)
s+=node(44,186,228,'Hai vai trò','SV làm bài và vấn đáp','GV giao đề, duyệt điểm')+node(370,186,296,'Next.js','Kiểm tra quyền, khóa phần','Chọn câu hỏi, cập nhật lịch ôn',lime)
s+=node(762,133,294,'FastAPI','OCR và vấn đáp qua AI','Kiểm tra toán bằng SymPy')+node(762,278,294,'Supabase','Auth · PostgreSQL · Storage','Lớp, đề, bài nộp và ảnh')
s+=txt(48,389,'src/app/sv  ·  src/app/gv',16,mut)+txt(374,389,'src/lib/services  ·  src/app/api',16,mut)
s+=txt(32,466,'Luồng chính của kíp thi. Trình duyệt cũng dùng Supabase cho đăng nhập. Một số API lớp học gọi AI trực tiếp.',17,mut)
save('architecture',492,'Một lượt thi đi qua những thành phần nào?','Next.js gọi FastAPI để xử lý toán và Supabase để lưu trạng thái.',s,'01')
edge=a['item1_sympy_edge_cases']
b=a['item2_variant_templates_and_generate']
def pct(n,total):return f'{100*n/total:.1f}'.replace('.',',')+'%'
def bars(items):
 s=''
 for i,(label,n,total) in enumerate(items):
  y=126+i*66
  s+=txt(34,y+22,label,19,ink,600)+rect(356,y,504,29,'#e2e5da',6)+rect(356,y,504*n/total,29,lime,6)+txt(935,y+22,f'{n}/{total}',19,ink,600,'end')+txt(1064,y+22,pct(n,total),20,ink,700,'end')
 return s
s=txt(34,86,'Tỷ lệ có kết luận đúng trên cùng nhóm đầu vào. Phần xám là các ca chưa xác minh.',19,mut)
items=[]
for category,target,lab in [('wrong_subtle','verified_incorrect','Phát hiện sai'),('equivalent_form','verified_correct','Nhận đúng')]:
 for field,fmt in [('edge_results','LaTeX thô'),('contract_sympy_results','chuẩn hóa')]:
  rows=[r for r in edge[field] if r['category']==category]
  assert all(r['actual_status'] in {target,'unverifiable'} for r in rows)
  items.append((lab+' · '+fmt,sum(r['actual_status']==target for r in rows),len(rows)))
s+=bars(items)+txt(34,407,'Đầu vào chuẩn hóa giúp xác minh thêm 3 đáp án sai và 5 đáp án đúng dạng tương đương.',19,ink,600)
save('sympy',447,'SymPy xử lý hai cách viết đáp án','Hai nhóm gồm 18 đáp án sai tinh vi và 9 dạng tương đương. So sánh LaTeX thô với dữ liệu chuẩn hóa.',s,'02')
s=txt(34,86,'Mỗi mẫu có thể tạo nhiều bộ tham số. Hai hàng cuối tính theo từng lần thay tham số.',19,mut)
items=[]
for field,valid,lab in [('template_results','template_sympy_valid','Mẫu'),('instance_results','sympy_valid','Lần thử')]:
 for subj,name in [('calculus_1','Giải tích 1'),('linear_algebra','Đại số tuyến tính')]:
  rows=[r for r in b[field] if r['subject']==subj]
  items.append((lab+' · '+name,sum(r[valid] for r in rows),len(rows)))
s+=bars(items)+txt(34,407,'Cả hai môn có 40/45 mẫu hợp lệ. Trong 123 lần thay tham số, 112 lần vượt kiểm tra.',19,ink,600)
save('subjects',447,'Biến thể hợp lệ theo môn học','So sánh tỷ lệ mẫu và từng lần thay tham số vượt kiểm tra SymPy.',s,'03')
s=txt(34,86,'Mỗi hàng có 12 phiên theo luật và 4 phiên gọi Gemini. Các ô ghi số phiên theo kết luận cuối.',19,mut)
labs=['Hiểu','Chưa chắc','Chưa hiểu']
for j,(key,title) in enumerate([('sessions_48_deterministic_rows','Theo luật · 48 phiên'),('sessions_16_live_gemini_rows','Gọi Gemini · 16 phiên')]):
 x=302+390*j
 s+=txt(x+185,135,title,21,ink,700,'middle')
 for l,lab in enumerate(labs):s+=txt(x+60+124*l,173,lab,17,mut,600,'middle')
 for i,(k,label) in enumerate([('A_TuLam','A   Tự làm'),('B_ChepAI','B   Chép lời giải AI'),('C_DungAICoHieu','C   Dùng AI và hiểu bài'),('D_HocThuoc','D   Học thuộc dạng')]):
  y=188+60*i
  if not j:s+=txt(34,y+34,label,19,ink,600)
  counts=Counter(r['session_verdict'] for r in v[key] if r['scenario']==k)
  for l,m in enumerate(['Hieu','ChuaChac','ChuaHieu']):
   u=counts[m];bx=x+124*l
   s+=rect(bx,y,118,54,('#e9eae5' if not u else ('#ffd6f5' if (i==3 and l==0) else ('#f2ffc4' if u<(4 if j else 12) else lime))),8)+txt(bx+59,y+35,str(u),23,ink,700,'middle')
s+=txt(34,469,'Ô hồng đánh dấu hai phiên học thuộc được xếp “Hiểu”. “Chưa chắc” được giữ thành nhãn riêng.',18,mut)
for j,key in enumerate(['sessions_48_deterministic_rows','sessions_16_live_gemini_rows']):
 rows=v[key]
 count=sum(r['tier3_triggered'] for r in rows)
 x=34+525*j
 s+=rect(x,500,505,74,'#ffffff')+txt(x+18,544,('Theo luật' if not j else 'Gemini')+' · mở Tầng 3',18,ink,600)
 s+=txt(x+480,545,f'{count}/{len(rows)}   '+(f'{100*count/len(rows):.2f}%').replace('.',','),22,'#4d6300' if count/len(rows)<=.3 else '#a02c56',700,'end')
s+=txt(34,611,'Mục tiêu tối đa 30% mỗi nhóm. Tập Gemini gồm 16 kịch bản được chọn từ 48 phiên theo luật.',18,mut)
save('viva',646,'Vấn đáp A06/Q06 theo từng kịch bản','Hai nhóm phiên dùng cùng bốn kịch bản. Dữ liệu do Sơn bàn giao ngày 14/12/2026.',s,'04')
(out/'methus.html').write_text('<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Methus · Kiến trúc và đánh giá</title><style>body{background:#161514;margin:3vw auto;max-width:1100px}svg{display:block;width:100%;height:auto;margin-bottom:24px}</style><main>'+html+'</main></html>',encoding='utf8')
