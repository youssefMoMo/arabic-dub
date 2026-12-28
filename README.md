# دبلجة عربي

إضافة Chrome مجانية ومفتوحة المصدر لترجمة ودبلجة كورسات Udemy وCoursera للعربي (مصري أو فصحى). الترجمة والصوت بيشتغلوا على جهازك أو على أجهزة شبكة البيت.

## المتطلبات

- Windows 10/11 وChrome 116 أو أحدث.
- يفضّل كارت شاشة NVIDIA.
- Python 3.12 وGit وOllama وإصدار حديث من llama.cpp.
- الدرس لازم يكون فيه ترجمة إنجليزية (Captions).

## التجهيز السريع

فك الحزمة، وبعدين دبل كليك على `setup.bat`: بيفحص المتطلبات وكارت الشاشة، ويسأل قبل أي تنزيل، ويشغّل الخدمات ويختبر الترجمة والصوت. بعد كده `run.bat` للتشغيل في الخلفية (`run.bat -Lan` مع شبكة البيت)، و`stop.bat` للإيقاف، و`diagnostics.bat` لتقرير الأعطال.

الخطوات اليدوية لو حبيت:

## التثبيت (PowerShell عادي)

```powershell
winget install -e --id Python.Python.3.12
winget install -e --id Git.Git
winget install -e --id Ollama.Ollama
winget install -e --id ggml.llamacpp
```

نزّل `arabic-dub-update.zip` من [صفحة الإصدارات](https://github.com/youssefMoMo/arabic-dub/releases/latest) وفكّه في `D:\arabic-dub`. بعدها اقفل PowerShell وافتحه من جديد، وبعدين:

```powershell
cd D:\arabic-dub
Get-ChildItem -Recurse | Unblock-File
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu128
.\.venv\Scripts\python.exe -m pip install -r .\voice-server\requirements.txt
.\.venv\Scripts\hf.exe download mohammedaly22/VoiceTut-TTS --revision b36bdf4416864d84f47ca77ce3decf34f6ab16cc
.\.venv\Scripts\hf.exe download IFM/Jais-3-3.7B-GGUF --include "*Q4_K_M*" --local-dir models
$gguf = (Get-ChildItem .\models -Filter *Q4_K_M*.gguf | Select-Object -First 1).FullName
Set-Content Modelfile.jais3 "FROM $gguf",'TEMPLATE {{ .Prompt }}'
ollama create jais3 -f Modelfile.jais3
```

بعدها من `chrome://extensions` فعّل **Developer mode**، واضغط **Load unpacked** واختار الفولدر.

## التشغيل

شغّل `.\start-llama.ps1` في نافذة، و`.\start.ps1` في نافذة تانية، وسيبهم مفتوحين. للمشاركة على شبكة البيت شغّل `start-lan.bat`.

## التحديثات

زر **التحديثات** بيفحص آخر إصدار منشور هنا. التثبيت من داخل الإضافة محتاج `start-lan.bat` مفتوح، ومش بيقبل غير حزمة موقّعة بمفتاح المطوّر. لو نزّلت المشروع بـ `git clone` حدّثه بـ `git pull`.

## الأمان والخصوصية

خدمات الموديلات والصوت بتسمع على `127.0.0.1`. شبكة البيت اختيارية، والاتصال بين الأجهزة **مشفّر بـ TLS**: كل جهاز بيعمل شهادة خاصة بيه (بـ `openssl` اللي مع Git) والأجهزة بتتأكد من بصمتها، وكل طلب موقّع ومايتقبلش مرتين. الأجهزة لازم تكون على نفس الشبكة الفرعية حسب قناع الشبكة الفعلي (كروت VPN والكروت الوهمية مش بتتحسب). ساعة الأجهزة لازم تكون مظبوطة (فرق أقل من 5 دقايق)، وكل الأجهزة لازم تكون 4.8.0 أو أحدث. استخدمها على شبكة بتثق فيها ومن غير Port Forwarding.

- مشاركة موارد جهازك **مقفولة افتراضيًا**. تقدر تنضم لهوست وتستخدم خدماته من غير ما تشارك جهازك؛ بيانات تعريف الجهاز (الاسم والمعرّف وعنوان الشبكة) بتفضل متاحة للاتصال.
- حماية الهوست بكلمة سر هي الافتراضي (12 حرف على الأقل). وكمان بتثبت إن الهوست هو الهوست الحقيقي. تغييرها بيخرّج كل الأجهزة. إنشاء هوست من غيرها محتاج تأكيد، ووقتها التشفير مابيحميش من جهاز منتحل على الشبكة.
- اللي بينتقل: اسم الجهاز ومعرّفه وعنوانه، وأسماء الموديلات المشتركة وحالة الصوت، ونصوص الجمل (وسياقها) لما المعالجة تتوجه لجهاز تاني.

## الموديلات

الأوزان مش جزء من المشروع، وكل موديل ليه ترخيصه على صفحته: [Jais-3](https://huggingface.co/IFM/Jais-3-3.7B-GGUF) و[VoiceTut-TTS](https://huggingface.co/mohammedaly22/VoiceTut-TTS).

## الدعم

[تبرّع عبر PayPal](https://www.paypal.com/paypalme/youssefDesignN). يوجد أيضًا زر Ko-fi في نافذة الإضافة، ويرتبط بصفحة الدعم الرسمية: https://ko-fi.com/supportarabicdub

## الترخيص

[MIT](LICENSE)
