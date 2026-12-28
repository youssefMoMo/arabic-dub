# دبلجة عربي | Arabic Dub

إضافة Chrome مجانية ومفتوحة المصدر لترجمة ودبلجة دروس الكورسات على **Udemy** و**Coursera** إلى العربية، باللهجة المصرية أو العربية الفصحى. تعتمد الترجمة والدبلجة على نماذج تعمل محليًا على جهازك، مع إمكانية مشاركة موارد جهازك اختياريًا مع أجهزة أخرى على شبكة المنزل.

**English:** Arabic Dub is an open-source Chrome extension for translating and dubbing Udemy and Coursera lessons into Arabic. The project is primarily documented in Arabic.

## المميزات

- ترجمة نصية عربية ودبلجة صوتية للدروس المدعومة.
- الاختيار بين اللهجة المصرية والعربية الفصحى.
- تشغيل النماذج محليًا على جهازك.
- مشاركة اختيارية للموديلات والصوت عبر شبكة المنزل.
- إعدادات قابلة للتخصيص، بما فيها شكل الترجمة ومستوى الأداء.
- فحص إصدارات جديدة من مستودع GitHub الرسمي، مع التحقق من توقيع حزمة التحديث قبل تثبيتها.

> **ملاحظة:** يجب أن يحتوي الدرس على ترجمة/ Captions باللغة الإنجليزية حتى تتمكن الإضافة من معالجته.

## المتطلبات

- Windows 10 أو Windows 11.
- Google Chrome 116 أو أحدث.
- Python 3.12 وGit.
- Ollama وllama.cpp.
- يفضّل وجود بطاقة رسومية NVIDIA متوافقة لتسريع المعالجة؛ وقد تختلف السرعة حسب الجهاز والنماذج المستخدمة.

## التثبيت للمستخدمين

1. افتح [صفحة الإصدارات Releases](https://github.com/youssefMoMo/arabic-dub/releases/latest) ونزّل `arabic-dub-update.zip`.
2. فك ضغط الملف في مجلد ثابت، مثل `D:\arabic-dub`.
3. افتح PowerShell ونفّذ أوامر تثبيت الأدوات المطلوبة:

```powershell
winget install -e --id Python.Python.3.12
winget install -e --id Git.Git
winget install -e --id Ollama.Ollama
winget install -e --id ggml.llamacpp
```

4. افتح PowerShell جديدًا داخل مجلد الإضافة، ثم جهّز بيئة Python:

```powershell
cd D:\arabic-dub
Get-ChildItem -Recurse | Unblock-File
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu128
.\.venv\Scripts\python.exe -m pip install -r .\voice-server\requirements.txt
```

5. نزّل موديل الصوت وموديل الترجمة، ثم جهّز موديل Jais داخل Ollama:

```powershell
.\.venv\Scripts\hf.exe download mohammedaly22/VoiceTut-TTS --revision b36bdf4416864d84f47ca77ce3decf34f6ab16cc
.\.venv\Scripts\hf.exe download IFM/Jais-3-3.7B-GGUF --include "*Q4_K_M*" --local-dir models
$gguf = (Get-ChildItem .\models -Filter *Q4_K_M*.gguf | Select-Object -First 1).FullName
Set-Content Modelfile.jais3 "FROM $gguf",'TEMPLATE {{ .Prompt }}'
ollama create jais3 -f Modelfile.jais3
```

6. افتح `chrome://extensions` في Chrome، وفعّل **Developer mode**، ثم اضغط **Load unpacked** واختر مجلد الإضافة الذي يحتوي على `manifest.json`.

7. شغّل خادمي الترجمة والصوت في نافذتي PowerShell منفصلتين، واتركهما مفتوحتين:

```powershell
.\start-llama.ps1
```

```powershell
.\start.ps1
```

للمشاركة الاختيارية على شبكة المنزل شغّل `start-lan.bat` أيضًا. لا تحتاج إلى تشغيل ميزة مشاركة الشبكة إذا كنت تستخدم الإضافة على جهاز واحد فقط.

## تشغيل نسخة المصدر من GitHub

للمطورين أو لمن يريد متابعة تغييرات المصدر مباشرة:

```powershell
git clone https://github.com/youssefMoMo/arabic-dub.git D:\arabic-dub
cd D:\arabic-dub
```

بعد استكمال متطلبات Python والنماذج المذكورة أعلاه، حمّل المجلد نفسه من خلال **Load unpacked** في صفحة `chrome://extensions`.

عند استخدام نسخة مستنسخة تحتوي على مجلد `.git`، حدّث ملفات المصدر باستخدام:

```powershell
git pull
```

ولا تستخدم زر التثبيت التلقائي داخل الإضافة على نسخة المطور؛ أداة التحديث المدمجة مخصصة لحزم الإصدارات الرسمية الموقّعة.

## نشر إصدار جديد (للمطوّر)

يجهّز `tools/make-release.ps1` حزمة التحديث ويوقّعها. المفتاح الخاص محفوظ محليًا في:

```text
%USERPROFILE%\.arabic-dub\update-private.xml
```

**لا ترفع هذا الملف إلى GitHub ولا ترسله لأحد.** احتفظ بنسخة احتياطية آمنة منه؛ فالمفتاح العام الموجود في `lan/update_key.json` هو الذي تستخدمه نسخ الإضافة المثبتة للتحقق من توقيع الإصدارات. فقدان المفتاح الخاص يمنع توقيع تحديثات تقبلها النسخ الحالية. لا تستخدم الخيار `-NewKey` إلا عند التخطيط لتغيير المفتاح وإعادة توزيع الإضافة للمستخدمين الحاليين.

بعد تجهيز الحزمة، ينشئ السكربت داخل `dist` الملفين `arabic-dub-update.zip` و`arabic-dub-update.zip.sig`. انشرهما كمرفقين في GitHub Release، واجعل اسم الوسم مطابقًا لإصدار `manifest.json` مع إضافة `v` في البداية، مثل `v4.7.0`. مجلد `dist` مخصص للملفات المولّدة ولا يُضمّن في مستودع المصدر.

## الدعم

لو المشروع مفيد لك، يمكنك دعم تطويره عبر أي من الرابطين الرسميين:

- [ادعم المشروع عبر Ko-fi](https://ko-fi.com/supportarabicdub)
- [تبرّع عبر PayPal](https://www.paypal.com/paypalme/youssefDesignN)

يوجد الزران أيضًا داخل نافذة الإضافة. يفتح كل رابط صفحة الدفع الرسمية في تبويب جديد.

## الأمان والخصوصية

- خوادم النماذج والصوت المحلية تعمل على `127.0.0.1`.
- مشاركة الشبكة المنزلية اختيارية. نصوص الترجمة المرسلة عبر شبكة المنزل **غير مشفرة**؛ استخدمها فقط على شبكة تثق بها، ولا تفعّل Port Forwarding إلى الإنترنت.
- فحص التحديثات يتصل بـ GitHub. أداة التثبيت تتحقق من توقيع الحزمة باستخدام المفتاح العام الموجود في `lan/update_key.json` قبل تثبيتها.
- `lan/update_key.json` يحتوي على **مفتاح عام** للتحقق من التوقيع، وليس المفتاح الخاص.
- لا يحتوي مستودع المصدر على المفتاح الخاص لتوقيع الإصدارات. يجب أن يظل المفتاح الخاص خارج GitHub وخارج أي ملفات يتم مشاركتها.

## النماذج والتبعيات الخارجية

أوزان النماذج ليست مضمنة في المستودع، ويتم تنزيلها منفصلة. راجع صفحات النماذج وشروط تراخيصها قبل الاستخدام أو إعادة التوزيع:

- [Jais-3 GGUF](https://huggingface.co/IFM/Jais-3-3.7B-GGUF)
- [VoiceTut-TTS](https://huggingface.co/mohammedaly22/VoiceTut-TTS)
- [OmniVoice](https://github.com/k2-fsa/OmniVoice)

ترخيص كود هذا المشروع لا يغيّر تراخيص النماذج أو المكتبات التابعة له.

## المساهمة والإبلاغ عن المشكلات

المساهمات البرمجية وتقارير الأخطاء مرحّب بها. عند فتح Issue أو Pull Request، اذكر إصدار Chrome وإصدار الإضافة وخطوات إعادة المشكلة. لا ترفق كلمات مرور أو مفاتيح أو بيانات شخصية أو محتوى خاص من الدروس والسجلات.

## الترخيص

المشروع مرخّص بموجب [MIT License](LICENSE). راجع تراخيص النماذج والتبعيات الخارجية بشكل منفصل.
