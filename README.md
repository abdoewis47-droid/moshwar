# Moshwar Admin Panel (لوحة الإدارة — React + Vite + Tailwind)

مشروع React كامل وجاهز للتشغيل لإدارة منصة **Moshwar** (اعتماد كباتن السيارات، شحن المحافظ، متابعة الرحلات، إعدادات العمولة وحد السالب).

## خطوات التشغيل
```bash
cp .env.example .env
# أضف VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY داخل .env
npm install
npm run dev
```
سيعمل المشروع محلياً على `http://localhost:3001` ومربوطاً بنفس قاعدة البيانات (`../moshwar_supabase_link.sql`) مع تطبيقي الراكب والكابتن.
