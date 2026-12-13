# حاضر Hader — Firebase edition

## 1) إنشاء مشروع Firebase
1. افتحي [Firebase Console](https://console.firebase.google.com/) وأنشئي مشروعًا.
2. من **Authentication → Sign-in method** فعّلي **Email/Password**.
3. من **Firestore Database** اختاري **Create database** وابدئي في وضع الإنتاج.
4. من **Project settings → Your apps → Web app** أنشئي تطبيق Web وانسخي إعدادات Firebase.
5. الصقي القيم في `index.html` داخل `FIREBASE_CONFIG`.
6. في Firestore Rules الصقي محتوى `firestore.rules` ثم اضغطي Publish.

## 2) الحسابات
الموقع يحوّل رقم الهاتف إلى بريد داخلي بصيغة `رقم@hader.app`، لذلك المستخدم يكتب رقم الهاتف والباسورد فقط داخل الموقع. أول حساب يتم إنشاؤه يصبح صاحبة المنصة، وكل حساب بعده يصبح مدرسًا.

## 3) Cloudflare Pages
ارفعي محتويات هذا المجلد عبر **Direct Upload** إلى Cloudflare Pages. لا يوجد Build command ولا Output directory لأن الموقع Static.

## ملاحظات
- `firebase.js` طبقة توافق تحافظ على وظائف الموقع الحالية أثناء الانتقال من Supabase إلى Firestore.
- لا تضعي أي Service Account key أو مفتاح Admin داخل ملفات الموقع. إعدادات Web Firebase الظاهرة في المتصفح مقصودة، والحماية الفعلية في Firestore Rules.
- البيانات القديمة الموجودة في Supabase لا تنتقل تلقائيًا؛ يلزم تصدير/استيراد منفصل إذا كانت هناك بيانات حقيقية.
