# Methus AI Service (FastAPI + Gemini + SymPy)

Dịch vụ AI cho dự án **Methus** (Giải tích 1 và Đại số tuyến tính).

## 1. Chạy local
```powershell
cd ai-service
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env   # điền GEMINI_API_KEY và AI_SERVICE_KEY
uvicorn main:app --reload --port 8080
```

## 2. Chạy kiểm thử tự động
```powershell
cd ai-service
pip install pytest
python -m pytest -q
```
Phiên bản thư viện được khóa trong `requirements.txt`. Không tự nâng `fastapi` hoặc `opentelemetry-api`: cặp 0.165.1 và 1.46.0 làm mọi request lỗi 500.

**Hạn mức Gemini:** gói miễn phí đo ngày 08/12/2026 chỉ cho 20 lượt/ngày mỗi project với `gemini-3.5-flash`. Nhiều key trong cùng project dùng chung hạn mức này. Vì vậy model mặc định là `gemini-3.5-flash-lite`; đổi bằng biến `GEMINI_MODEL`.

## 3. Chạy Docker
```bash
cd ai-service
docker build -t methus-ai .
docker run --rm -p 8080:8080 \
  -e APP_ENV=production \
  -e AI_SERVICE_KEY="your-shared-secret" \
  -e GEMINI_API_KEY="your-gemini-key" \
  methus-ai
```

## 4. Deploy Google Cloud Run
```bash
gcloud run deploy methus-ai \
  --source ./ai-service \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --timeout 60 \
  --set-env-vars "APP_ENV=production,GEMINI_MODEL=gemini-3.5-flash-lite,IMAGE_URL_ALLOWED_HOSTS=*.supabase.co" \
  --set-secrets "AI_SERVICE_KEY=AI_SERVICE_KEY:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest"
```

## 5. Curl mẫu (Next.js Server gọi FastAPI)
```bash
# 1) Health check
curl -s http://localhost:8080/health

# 2) Verify SymPy (Giải tích 1)
curl -s -X POST http://localhost:8080/v1/verify/sympy \
  -H "Content-Type: application/json" \
  -H "X-AI-Service-Key: dev-secret-key" \
  -d '{
    "submission_id": "11111111-1111-4111-8111-111111111111",
    "subject": "calculus_1",
    "verify_type": "limit",
    "problem_spec": {"expr": "(sin(x) - x)/x**3", "variable": "x", "point": "0", "direction": "+-"},
    "expected_answer": "-1/6",
    "student_final_answer": "-0.1666667",
    "confirmed_steps": []
  }'
```
Xem đầy đủ contract tại [CONTRACT.md](CONTRACT.md) và payload mẫu tại [examples/flow_linear_algebra.json](examples/flow_linear_algebra.json), [examples/flow_normal.json](examples/flow_normal.json), [examples/flow_errors_and_unverifiable.json](examples/flow_errors_and_unverifiable.json).
