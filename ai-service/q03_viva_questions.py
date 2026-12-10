"""Reviewed parallel questions for Q03 topics without a suitable A03 variant."""

QUESTIONS = {
    "domain": (
        (r"Tìm tập xác định của $f(x)=\dfrac{\sqrt{x-1}}{x-3}$. Giải thích từng điều kiện.",
         "Căn thức cần x ≥ 1. Mẫu số cần x ≠ 3. Giao hai điều kiện là [1,3) ∪ (3,+∞)."),
        (r"Tìm tập xác định của $f(x)=\dfrac{\ln(4-x^2)}{x-1}$. Vì sao hai đầu mút bị loại?",
         "Đối số logarit cần 4−x² > 0 nên −2 < x < 2, loại cả hai đầu mút. Mẫu loại x=1. Tập là (−2,1) ∪ (1,2)."),
    ),
    "asymptote": (
        (r"Tìm tiệm cận xiên của $f(x)=\dfrac{x^2+1}{x-1}$ và chứng minh bằng giới hạn.",
         "Chia đa thức được f(x)=x+1+2/(x−1). Hiệu f(x)−(x+1) tiến về 0 ở vô cực, nên y=x+1."),
        (r"Tìm tiệm cận xiên của $f(x)=\dfrac{2x^2-x+3}{x+1}$ và kiểm tra hệ số tự do.",
         "Chia được f(x)=2x−3+6/(x+1). Phần dư tiến về 0 ở vô cực nên y=2x−3."),
    ),
    "curve": (
        (r"Xét $f(x)=x^3-12x$. Tìm các điểm cực trị bằng dấu của đạo hàm.",
         "f′=3(x−2)(x+2), dấu +−+. Cực đại tại x=−2 với f=16, cực tiểu tại x=2 với f=−16."),
        (r"Xét $f(x)=x^4-4x^2$. Phân loại cực trị tại $x=0$ và giải thích.",
         "f′=4x(x²−2) dương ngay bên trái và âm ngay bên phải x=0, nên x=0 là cực đại địa phương với f(0)=0."),
    ),
    "continuity": (
        (r"Đặt $f(x)=x^3\cos(1/x)$ khi $x\ne 0$ và $f(0)=0$. Chứng minh $f$ liên tục tại 0.",
         "Với x khác 0, |f(x)| ≤ |x|³. Nguyên lý kẹp cho giới hạn bằng 0=f(0), nên liên tục."),
        (r"Đặt $f(x)=x\sin(1/x)$ khi $x\ne 0$ và $f(0)=0$. Hàm liên tục và khả vi tại 0 không?",
         "Liên tục vì |f(x)| ≤ |x|. Thương sai phân ở 0 là sin(1/x), không có giới hạn, nên không khả vi."),
    ),
    "improper_integral": (
        (r"Tích phân $\int_1^{+\infty} x^{-4/3}\,dx$ hội tụ không? Nếu có, hãy tính.",
         "Hội tụ, p=4/3>1. Tích phân đến R bằng 3−3/R^(1/3) và có giới hạn 3."),
        (r"Tích phân $\int_0^1 x^{-1}\,dx$ hội tụ không? Viết giới hạn đúng ở cận 0.",
         "Tích phân từ ε đến 1 bằng −ln ε và tiến đến +∞ khi ε xuống 0, nên phân kỳ."),
    ),
    "multivariable": (
        (r"Cho $f(x,y)=\dfrac{xy^2}{x^2+4y^2}$ ngoài gốc và $f(0,0)=0$. Hàm có liên tục tại gốc không?",
         "Có. Trên lân cận thủng, |f| ≤ |x|/4, nên f tiến về 0 bằng nguyên lý kẹp trên mọi đường."),
        (r"Cho $f(x,y)=\dfrac{xy}{x^2+y^2}$ ngoài gốc và $f(0,0)=0$. Có hai đạo hàm riêng tại gốc thì hàm có liên tục không?",
         "Hai đạo hàm riêng tại gốc bằng 0 vì hàm bằng 0 trên hai trục. Trên y=x, f=1/2 ngoài gốc, nên hàm không liên tục."),
    ),
    "logic": (
        (r"Dùng lập luận hoặc bảng chân trị để xác định $((p\Rightarrow q)\land p)\Rightarrow q$ có hằng đúng không.",
         "Có. Nếu tiền đề đúng, p đúng và p⇒q đúng nên q đúng. Nếu tiền đề sai, toàn bộ kéo theo vẫn đúng."),
        (r"Chứng minh hoặc bác bỏ $\neg(p\Rightarrow q)\equiv p\land\neg q$.",
         "Đúng. p⇒q chỉ sai khi p đúng và q sai, chính xác là các giá trị làm p∧¬q đúng."),
    ),
    "complex": (
        (r"Tính môđun và một argument của $z=1-i$. Giải thích cách chọn góc.",
         "Môđun √2. Điểm (1,−1) nằm ở góc phần tư IV, nên có thể lấy argument −π/4 hoặc góc hơn kém bội 2π."),
        (r"Giải phương trình $z^2=2i$ trên tập số phức. Kiểm lại nghiệm bằng phép bình phương.",
         "Hai nghiệm đối nhau z=1+i và z=−1−i. Bình phương cả hai đều bằng 2i. Có thể dùng dạng cực tương đương."),
    ),
    "mapping": (
        (r"Cho $f(x)=x^2+1$ trên $\mathbb R$. Tìm nghịch ảnh của tập $\{2,5\}$.",
         "Giải x²+1=2 hoặc 5, được x=±1 hoặc ±2. Nghịch ảnh là {−2,−1,1,2}."),
        (r"Cho $f(x)=x^2$ trên $\mathbb R$. Tìm ảnh của $[-2,1]$ và nghịch ảnh của $\{-1\}$.",
         "Ảnh là [0,4] vì chứa 0, giá trị lớn nhất ở −2 và hàm liên tục. Nghịch ảnh của {−1} rỗng vì bình phương không âm."),
    ),
}
