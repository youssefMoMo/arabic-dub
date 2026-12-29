// UI language support. English is the default; Arabic is available as a secondary language.
(() => {
  'use strict';
  const EN = {
    'دبلجة عربي': 'Arabic Dub',
    'ترجمة ودبلجة الكورسات': 'Course translation & dubbing',
    'جاري تجهيز دبلجة عربي': 'Loading Arabic Dub',
    'التحميل': 'Loading',
    'الترجمة: بنفحص': 'Translation: Checking',
    'الصوت: بنفحص': 'Voice: Checking',
    'التحديثات': 'Updates',
    'حدّث الموديلات والأصوات': 'Refresh models and voices',
    'الإعدادات': 'Settings',
    'الرئيسية': 'Home',
    'شبكة البيت': 'Local network',
    'بنفحص الصفحة…': 'Checking page…',
    'تشغيل الإضافة (Alt+A)': 'Enable extension (Alt+A)',
    'الترجمة المكتوبة': 'Subtitles',
    'الدبلجة الصوتية': 'Voice dubbing',
    'اللهجة': 'Dialect',
    'مصري': 'Egyptian Arabic',
    'فصحى': 'Modern Standard Arabic',
    'المتحدث العربي': 'Arabic voice',
    'تلقائي': 'Automatic',
    'العربية': 'العربية',
    'جهاز أحمد': 'My device',
    '، ويتأكد من توقيع المطوّر، وبعدين يثبته ويعيد تحميل الإضافة. التثبيت محتاج': 'and verifies the developer’s signature before installing it and reloading the extension. Installation requires',
    'يكون مفتوح، ومفيش حاجة بتتثبت من غير ما تضغط.': 'to be running. Nothing is installed until you select the button.',
    '8 جمل في الدفعة، وتجهيز الجزء التالي مبكرًا بعد اكتمال أول 8 دقائق': '8 sentences per batch; the next section is prepared early after the first 8 minutes.',
    '10 جمل في الدفعة، وتجهيز الجزء التالي مبكرًا بعد اكتمال أول 8 دقائق': '10 sentences per batch; the next section is prepared early after the first 8 minutes.',
    '12 جملة في الدفعة، وتجهيز الجزء التالي مبكرًا بعد اكتمال أول 8 دقائق': '12 sentences per batch; the next section is prepared early after the first 8 minutes.',
    'دفعات صغيرة، راحة طويلة بين المهام، تجهيز دقيقة ونص قدّام': 'Small batches, long breaks between tasks, and 90 seconds of look-ahead.',
    'دفعات أصغر، راحة قصيرة بين المهام، تجهيز 4 دقايق قدّام': 'Smaller batches, short breaks between tasks, and 4 minutes of look-ahead.',
    'اختبار سريع قبل الدرس': 'Quick pre-lesson test',
    'اختبر الترجمة': 'Test translation',
    'اختبر الصوت': 'Test voice',
    'شغّل العينة من الأول': 'Replay sample',
    'إيقاف': 'Stop',
    'الإعدادات المتقدمة': 'Advanced settings',
    'الموديلات، الأداء، مستويات الصوت، نطاق التجهيز': 'Models, performance, audio levels, and preparation range',
    'موديل الترجمة المكتوبة': 'Subtitle translation model',
    'موديل ترجمة الدبلجة': 'Dubbing translation model',
    'مستوى الأداء مقابل استهلاك الموارد': 'Performance vs. resource usage',
    'يتحكم في حجم دفعات المعالجة والتجهيز المسبق؛ لا يمثل قياسًا مباشرًا لاستهلاك الجهاز.': 'Controls processing batch size and look-ahead. It is not a direct measurement of device usage.',
    'توفير شديد': 'Ultra power saving',
    'توفير': 'Power saving',
    'متوازن': 'Balanced',
    'أداء مرتفع': 'High performance',
    'أقصى أداء': 'Maximum performance',
    'قياس ذاكرة GPU: غير متاح': 'GPU memory: Unavailable',
    'مستوى صوت الدبلجة العربية': 'Arabic dubbing volume',
    'مستوى الصوت العربي أثناء التشغيل.': 'Arabic audio volume during playback.',
    'مستوى صوت المحاضر أثناء الدبلجة': 'Original speaker volume during dubbing',
    'صوت الفيديو الأصلي بعد خفضه لإفساح المجال للدبلجة.': 'Original video volume after lowering it to make room for dubbing.',
    'أقصى سرعة للصوت العربي': 'Maximum Arabic voice speed',
    'حد أعلى لمواكبة مدة الجملة، وليس سرعة ثابتة لكل الجمل.': 'An upper limit used to fit the sentence duration, not a fixed speed for every sentence.',
    'نطاق تجهيز الدرس': 'Lesson preparation range',
    'تجهيز تدريجي — الجزء التالي بعد 8 دقائق': 'Progressive — prepare the next section after 8 minutes',
    'الكورس بالكامل (على دفعات آمنة)': 'Entire course (in safe batches)',
    'راجع الموديلات واللهجة والصوت ومستوى الأداء، وبعدين أكّد. الترجمة مش هتبدأ قبل التأكيد.': 'Review the models, dialect, audio, and performance level, then confirm. Translation will not start until you confirm.',
    'تم / Confirm — ابدأ': 'Confirm and start',
    'إلغاء': 'Cancel',
    'تقدم ترجمة الكورس': 'Course translation progress',
    'أعد محاولة الجمل الفاشلة': 'Retry failed sentences',
    'بنفحص…': 'Checking…',
    'ابدأ الترجمة': 'Start translation',
    'إيقاف الترجمة': 'Stop translation',
    '🔒 الاتصال بين الأجهزة مشفّر (TLS). استخدم كلمة سر: من غيرها أي جهاز على الشبكة يقدر يدخل، ومفيش تأكد من هوية الهوست. من غير Port Forwarding. لازم كل الأجهزة على نفس إصدار الإضافة.': '🔒 Device-to-device connections are encrypted (TLS). Use a password: without one, any device on the network can join and the host identity cannot be verified. Do not enable port forwarding. All devices must use the same extension version.',
    'بنفحص برنامج الشبكة…': 'Checking the network service…',
    'شارك موديلات وصوت جهازي مع المتصلين': 'Share this device’s models and voice service with connected devices',
    'اسم جهازك': 'Device name',
    'إيه البيانات اللي بتنتقل؟': 'What data is shared?',
    'تعريف الجهاز: اسمه ومعرّف وعنوانه على الشبكة، عشان يظهر في قائمة الأجهزة.': 'Device details: its name, ID, and network address, so it can appear in the device list.',
    'وصف الخدمات: أسماء الموديلات المشتركة وهل الصوت متاح. لو المشاركة مقفولة القائمة بتكون فاضية.': 'Service details: shared model names and voice availability. The list is empty when sharing is disabled.',
    'طلبات المعالجة: لما تستخدم موديل أو صوت من جهاز تاني، بيتبعت له نص الجمل المطلوب ترجمتها أو نطقها (وسياقها)، وبيرجع الناتج.': 'Processing requests: when you use another device’s model or voice, the requested sentences and their context are sent to that device, which returns the result.',
    'إنشاء هوست': 'Create host',
    'يخلي الجهاز ده نقطة الاتصال للأجهزة المسموح لها، ومصدر للموديلات والصوت لو المشاركة مفعّلة.': 'Makes this device the connection point for approved devices and a source of models and voice when sharing is enabled.',
    'حماية بكلمة سر (موصى بها)': 'Password protection (recommended)',
    'كلمة السر (12 حرف على الأقل، والأفضل عبارة من كذا كلمة)': 'Password (at least 12 characters; a multi-word passphrase is best)',
    'أنشئ هوست': 'Create host',
    'حفظ كلمة السر': 'Save password',
    'الانضمام إلى هوست': 'Join a host',
    'تستخدم الخدمات اللي الأجهزة التانية بتشاركها. مش لازم تشارك جهازك عشان تنضم.': 'Use services shared by other devices. You do not need to share your own device to join.',
    'دوّر على الهوست': 'Find hosts',
    'كلمة سر الهوست': 'Host password',
    'دخول': 'Join',
    'مش ظاهر؟ اكتب عنوانه': 'Host not listed? Enter its address',
    'الأجهزة المتصلة': 'Connected devices',
    'الاستخدام': 'Usage',
    'الدبلجة تتعمل على': 'Run dubbing on',
    'تلقائي (جهازي الأول)': 'Automatic (this device first)',
    'موديلات الأجهزة التانية بتظهر في قوائم الموديلات في «الإعدادات المتقدمة» بالرئيسية وجنبها اسم الجهاز.': 'Models from other devices appear in the model lists under Home → Advanced settings, marked with the device name.',
    'خروج': 'Leave',
    'الشغل على شبكة البيت بس. لازم start-lan.bat يكون مفتوح على كل جهاز.': 'Local-network mode only. Keep start-lan.bat running on every participating device.',
    'رجوع': 'Back',
    'صندوق الترجمة': 'Subtitle box',
    'الألوان': 'Colors',
    'البروفايلات': 'Profiles',
    'تحديث الإضافة': 'Extension updates',
    'عن الإضافة والدعم': 'About & support',
    'أهلاً بيك في الدرس': 'Welcome to the lesson',
    'حجم الخط': 'Font size',
    'بيكبر أو يصغر كلام الترجمة فوق الفيديو.': 'Changes the size of subtitles displayed over the video.',
    'غمقان الخلفية': 'Background opacity',
    '0% خلفية شفافة، و100% سوداء تماماً.': '0% is transparent; 100% is fully black.',
    'لون الترجمة': 'Subtitle color',
    'لون الكلام نفسه.': 'The text color.',
    'مكان الترجمة': 'Subtitle position',
    'فوق أو تحت الفيديو.': 'Above or below the video.',
    'تحت': 'Bottom',
    'فوق': 'Top',
    'الإنجليزي مع العربي': 'Show English with Arabic',
    'بيعرض الجملة الأصلية فوق الترجمة.': 'Displays the original sentence above the translation.',
    'إعادة ضبط قسم الترجمة': 'Reset subtitle settings',
    'يشمل نطاق التجهيز الموجود في الإعدادات المتقدمة.': 'Also resets the preparation range in Advanced settings.',
    'صندوق الترجمة الحر': 'Free-position subtitle box',
    'لما يشتغل، تقدر تسحب الترجمة بالماوس لأي مكان في نافذة المتصفح، حتى بره الفيديو. اقفله يرجع مكانه الأصلي.': 'Lets you drag subtitles anywhere in the browser window, even outside the video. Turn it off to restore the default position.',
    'تثبيت الصندوق': 'Lock subtitle box',
    'بيمنع السحب بالغلط، والضغط بيعدي للي تحت الصندوق.': 'Prevents accidental dragging and lets clicks pass through the box.',
    'المكان الأفقي': 'Horizontal position',
    'نسبة من عرض نافذة المتصفح، من الشمال.': 'Percentage of browser-window width, measured from the left.',
    'المكان الرأسي': 'Vertical position',
    'نسبة من ارتفاع نافذة المتصفح، من فوق.': 'Percentage of browser-window height, measured from the top.',
    'عرض الصندوق': 'Box width',
    'نسبة من عرض نافذة المتصفح.': 'Percentage of browser-window width.',
    'استدارة الحواف': 'Corner radius',
    '0 حواف حادة.': '0 means square corners.',
    'إعادة ضبط قسم الصندوق': 'Reset box settings',
    'لون الخلفية': 'Background color',
    'خلفية نافذة الإضافة.': 'Extension window background.',
    'لون البطاقات': 'Card color',
    'المربعات اللي جواها الإعدادات.': 'Background of settings cards.',
    'لون الكتابة': 'Text color',
    'النصوص الأساسية.': 'Primary text.',
    'اللون المميز': 'Accent color',
    'الزراير المهمة والمفاتيح والبارات.': 'Primary buttons, toggles, and progress bars.',
    'نص أساسي': 'Primary text',
    'ونص ثانوي': 'and secondary text',
    'زر أساسي': 'Primary button',
    'عنصر محدد': 'Focused element',
    'التغيير بيظهر فوراً كمعاينة، ومش بيتحفظ غير لما تضغط حفظ وتأكد.': 'Changes appear immediately as a preview and are saved only after you confirm.',
    'Save — حفظ': 'Save',
    'Cancel — إلغاء': 'Cancel',
    'الألوان الأصلية': 'Restore default colors',
    'كل خانة بتحفظ كل إعداداتك وألوانك. مفيش حفظ فوق خانة مليانة غير بزرار «استبدال» وبعد تأكيد. الحد اليومي: 10 تعديلات و3 مرات حذف. بيانات الاتصال البعيد مش بتتحفظ فيها.': 'Each slot saves all settings and colors. A filled slot can only be overwritten with Replace after confirmation. Daily limit: 10 edits and 3 deletions. Remote connection details are not saved.',
    'تحديث إضافة دبلجة عربي': 'Update Arabic Dub',
    'بيشوف لو المطوّر نزّل إصدار جديد. لو فيه، «تنزيل وتثبيت» بيحمّله من المستودع الرسمي': 'Checks whether a new version is available. If one is found, Download & Install retrieves it from the official repository',
    'الإصدار اللي عندك': 'Installed version',
    'فحص تلقائي': 'Automatic checks',
    'مرة كل يوم لما تفتح الإضافة. فحص بس من غير تثبيت، وبيتصل بـ GitHub.': 'Checks GitHub once a day when you open the extension. Checking never installs an update.',
    'اضغط «افحص دلوقتي».': 'Select Check now to look for updates.',
    'افحص دلوقتي': 'Check now',
    'تنزيل وتثبيت': 'Download & install',
    'إضافة مجانية ومفتوحة المصدر لترجمة ودبلجة دروس Udemy وCoursera.': 'A free, open-source extension for translating and dubbing Udemy and Coursera lessons.',
    'ادعمني بتبرع': 'Support the developer',
    'اختار طريقة الدعم المناسبة ليك؛ هتفتح صفحة الدفع الرسمية في تبويب جديد.': 'Choose a support method. The official payment page opens in a new tab.',
    'تبرّع عبر PayPal': 'Donate with PayPal',
    'ادعمني عبر Ko-fi': 'Support on Ko-fi',
    'Confirm — تأكيد': 'Confirm',
    'Cancel — إلغاء': 'Cancel',
    'لدروس Udemy وCoursera': 'For Udemy and Coursera lessons',
    'دبلجة عربي — ترجمة ودبلجة الكورسات': 'Arabic Dub — Course translation & dubbing',
    'فحص تحديثات الإضافة': 'Check for extension updates',
    'الإعدادات': 'Settings',
    'حدّث الموديلات والأصوات': 'Refresh models and voices',
    'عنوان الهوست': 'Host address',
    'حجم الخط': 'Font size',
    'غمقان الخلفية': 'Background opacity',
    'دعم المطوّر': 'Developer support',
    'جاري تجهيز الكورس': 'Preparing course',
    'اكتمل تجهيز الكورس': 'Course preparation complete',
    'الفيديو وCaptions جاهزين': 'Video and captions are ready',
    'تم العثور على الفيديو': 'Video found',
    'لم يتم العثور على فيديو': 'No video found',
    'حدّث صفحة الدرس': 'Refresh the lesson page',
    'الصفحة مدعومة لكن الإضافة لسه مش متصلة بيها.': 'This page is supported, but the extension is not connected yet.',
    'افتح درس فيه فيديو ظاهر.': 'Open a lesson with a visible video.',
    'جاري البحث عن Captions…': 'Looking for captions…',
    'لا توجد Captions إنجليزية صالحة': 'No valid English captions found',
    'تم العثور على الفيديو، لكن ملف الترجمة غير متاح. فعّل CC أو اختار درس تاني.': 'The video was found, but captions are unavailable. Enable CC or choose another lesson.',
    'نسبة التقدم غير متاحة بدقة حاليًا': 'Accurate progress is currently unavailable',
    'نطاق: الفيديو بالكامل': 'Range: entire video',
    'بدأ تجهيز الجزء التالي مبكرًا': 'Started preparing the next section early',
    'الوضع المباشر: الترجمة سطر بسطر من غير نسبة تقدم': 'Live mode: translating line by line without a progress percentage',
    'تحميل Captions...': 'Loading captions…',
    'لا توجد صفحة Udemy أو Coursera مفتوحة': 'No Udemy or Coursera page is open',
    'افتح درسًا لبدء الترجمة. الاختبارات تعمل من غير درس.': 'Open a lesson to start translating. Tests work without a lesson.',
    'فعّل الترجمة المكتوبة أو الدبلجة الصوتية على الأقل': 'Enable subtitles or voice dubbing first',
    'اختار موديل الترجمة المكتوبة أولًا': 'Select a subtitle translation model first',
    'اختار موديل ترجمة الدبلجة أولًا': 'Select a dubbing translation model first',
    'فعّل الإضافة أولًا من زر تشغيل الإضافة': 'Enable the extension first',
    'جاري التأكيد...': 'Confirming…',
    'مفيش تبويب نشط': 'No active tab',
    'افتح فيديو درس على Udemy أو Coursera قبل بدء الترجمة.': 'Open a Udemy or Coursera lesson video before starting translation.',
    'حدّث صفحة الدرس بعد Reload للإضافة ثم جرّب مرة أخرى.': 'Reload the lesson page after reloading the extension, then try again.',
    'تم تأكيد الإعدادات — جاري تجهيز ترجمة الكورس': 'Settings confirmed — preparing course translation',
    'تعذر إرسال أمر الإيقاف إلى صفحة الدرس': 'Could not send the stop command to the lesson page',
    'تم إيقاف الترجمة': 'Translation stopped',
    'راجع مستوى الأداء والموديلات والصوت، ثم اضغط «تم / Confirm»': 'Review performance, models, and audio, then confirm',
    'تعذر طلب إعادة المحاولة من صفحة الفيديو': 'Could not request a retry from the video page',
    'تم طلب إعادة المحاولة': 'Retry requested',
    'خدمة الترجمة غير متصلة. شغّل start-llama.ps1 أو Ollama أو LM Studio وحدّث.': 'Translation service is offline. Start start-llama.ps1, Ollama, or LM Studio, then refresh.',
    'خدمة الصوت غير متصلة. شغّل start.ps1 وحدّث.': 'Voice service is offline. Start start.ps1, then refresh.',
    'الصوت متوقف مؤقتًا بسبب ذاكرة GPU.': 'Voice is temporarily paused because of GPU memory.',
    'الإضافة متوقفة. فعّلها من «تشغيل الإضافة».': 'The extension is disabled. Turn on Enable extension.',
    'فعّل الترجمة المكتوبة أو الدبلجة الصوتية.': 'Enable subtitles or voice dubbing.',
    'جاري الاختبار…': 'Testing…',
    'توجد جملة فاشلة تحتاج إعادة محاولة.': 'A failed sentence needs to be retried.',
    'اكتملت المعالجة.': 'Processing complete.',
    'المعالجة تعمل.': 'Processing is running.',
    'ابدأ في الوضع المباشر': 'Start in live mode',
    'تقدر تبدأ من السطر الظاهر على الفيديو، لكن من غير تقدم دقيق أو تجهيز مسبق.': 'You can start from the line currently shown on the video, but accurate progress and preloading will be unavailable.',
    'جاهز للبدء.': 'Ready to start.',
    'اختار الموديل': 'Select a model',
    'كمّل بالترجمة المكتوبة بس': 'Continue with subtitles only',
    'حصل Out of memory': 'Out of memory',
    'ذاكرة GPU المتاحة أقل من 400MB': 'Available GPU memory is below 400 MB',
    'ذاكرة GPU المتاحة أقل من 800MB': 'Available GPU memory is below 800 MB',
    'ذاكرة GPU المتاحة أقل من 1400MB': 'Available GPU memory is below 1,400 MB',
    'تعذر قياس ذاكرة GPU': 'Could not measure GPU memory',
    'سيرفر الصوت قديم': 'Voice server is outdated',
    'حماية موارد الجهاز': 'Device resource protection',
    'الترجمة: متصلة': 'Translation: Connected',
    'الترجمة: مقطوعة': 'Translation: Disconnected',
    'الصوت: متصل': 'Voice: Connected',
    'الصوت: مقطوع': 'Voice: Disconnected',
    'الإضافة: شغالة': 'Extension: On',
    'الإضافة: متوقفة': 'Extension: Off',
    '· Jais3 مش موجود': '· Jais3 not found',
    '— اختر موديلًا —': '— Select a model —',
    '(غير متاح حاليًا)': '(Currently unavailable)',
    'تلقائي': 'Automatic',
    'ث': 's',
    'انتهت مهلة الاختبار. اتأكد إن الخدمة شغالة وجرّب تاني.': 'The test timed out. Make sure the service is running and try again.',
    'المتصفح منع التشغيل التلقائي. اضغط «شغّل العينة من الأول».': 'Your browser blocked autoplay. Select Replay sample.',
    'بترجم…': 'Translating…',
    'اتلغى الاختبار': 'Test cancelled',
    'الموديل لم يرجع ترجمة صالحة': 'The model did not return a valid translation',
    '— بجهز الصوت…': '— Preparing audio…',
    '❌ فشل توليد الصوت: مفيش صوت في الرد': '❌ Audio generation failed: no audio was returned',
    'المتصفح': 'Browser',
    'حدث خطأ في الخدمة': 'A service error occurred',
    'اتلغت': 'Cancelled',
    'برنامج شبكة البيت مش شغال — شغّل start-lan.bat': 'Local network service is offline — start start-lan.bat',
    'سيرفر الصوت مش شغال — شغّل start.ps1': 'Voice server is offline — start start.ps1',
    'سيرفر Jais3 مش شغال — شغّل start-llama.ps1 واترك نافذته مفتوحة': 'Jais3 server is offline — start start-llama.ps1 and keep its window open',
    'برنامج الموديلات مش شغال — شغّل Ollama أو LM Studio': 'Model service is offline — start Ollama or LM Studio',
    'خطأ': 'Error',
    'ذاكرة GPU مش كفاية للصوت — الدبلجة متوقفة مؤقتًا': 'Not enough GPU memory for voice — dubbing is temporarily paused',
    'ذاكرة GPU مش كفاية — هنكمل بأخف مستوى مؤقتًا': 'Not enough GPU memory — temporarily switching to the lightest performance level',
    'الموديل رجّع النص الأصلي أو بيانات/توقيت بدل صياغة الدبلجة': 'The model returned the original text or timing data instead of a dubbed version',
    'الموديل رجّع النص الأصلي أو بيانات/توقيت بدل الترجمة': 'The model returned the original text or timing data instead of a translation',
    'تعذر ترجمة هذه الجملة': 'Could not translate this sentence',
    'الاتصال بجهاز الشبكة اتقطع أثناء استلام الترجمة': 'The connection to the network computer dropped while receiving the translation',
    'الاتصال ببرنامج الموديل اتقطع أثناء استلام الترجمة': 'The connection to the model program dropped while receiving the translation',
    'إحداثيات صندوق الترجمة غير صالحة': 'Invalid subtitle-box coordinates',
    'رابط ملف Captions غير صالح.': 'Invalid captions file URL.',
    'مصدر ملف Captions غير مسموح. استخدم HTTPS من Udemy أو Coursera فقط.': 'Captions source is not allowed. Use HTTPS from Udemy or Coursera only.',
    'تعذر تحميل ملف Captions من مصدر الكورس.': 'Could not load captions from the course source.',
    'برنامج الشبكة مش شغال. افتح start-lan.bat من مجلد الإضافة وسيبه مفتوح.': 'The network service is offline. Open start-lan.bat from the extension folder and keep it running.',
    '○ الجهاز ده مش بيشارك أي حاجة دلوقتي.': '○ This device is not sharing anything.',
    '● الجهاز ده بيشارك موديلاته وصوته.': '● This device is sharing its models and voice.',
    '○ الجهاز ده لا يشارك موديلاته وصوته.': '○ This device is not sharing its models or voice.',
    '· الهوست محمي بكلمة سر.': '· Host is password-protected.',
    '· الهوست بدون كلمة سر.': '· Host has no password.',
    'لتغيير المشاركة اخرج وادخل تاني.': 'Leave and rejoin to change sharing settings.',
    'هتشارك: اسم الجهاز وأسماء موديلاتك وحالة الصوت، وجهازك هيعالج طلبات المتصلين.': 'You will share your device name, model names, and voice availability. Your device will process requests from connected users.',
    'مش هتشارك موديلاتك أو خدمة الصوت، وتقدر تستخدم خدمات غيرك. بيانات تعريف الجهاز اللازمة للاتصال والظهور في القائمة (الاسم والمعرّف وعنوان الشبكة) بتفضل متاحة.': 'You will not share your models or voice service, but you can use services shared by others. Your device name, ID, and network address remain visible for connection and listing.',
    'كلمة سر الهوست': 'Host password',
    'اقفل الهوست': 'Stop hosting',
    'اخرج من الهوست': 'Leave host',
    'جهازي': 'My device',
    'أنشئ هوست من هنا، أو انضم لهوست على نفس الشبكة.': 'Create a host here, or join one on the same network.',
    'كلمة السر لازم 12 حرف على الأقل (الأفضل عبارة من كذا كلمة).': 'The password must be at least 12 characters (a multi-word passphrase is best).',
    'كلمة السر ضعيفة: 6 حروف مختلفة على الأقل ومش أرقام بس.': 'Weak password: use at least 6 different characters, not numbers only.',
    'الهوست من غير كلمة سر: أي جهاز على نفس الشبكة يقدر يدخل ويستخدم الخدمات المشتركة، ومفيش طريقة للتأكد من هوية الأجهزة. تكمل؟': 'This host has no password. Any device on the same network can join and use shared services, and device identities cannot be verified. Continue?',
    'مفيش هوست ظاهر. اتأكد إنه شغال وعلى نفس الشبكة، أو اكتب عنوانه.': 'No hosts found. Make sure the host is running on the same network, or enter its address.',
    'اكتب العنوان بالشكل 192.168.1.10': 'Enter the address in this format: 192.168.1.10',
    'لون الكتابة على الخلفية': 'Text on background',
    'لون الكتابة على البطاقات': 'Text on cards',
    'لون الكتابة على الأزرار العادية': 'Text on standard buttons',
    'النص الثانوي على الخلفية': 'Secondary text on background',
    'النص الثانوي على البطاقات': 'Secondary text on cards',
    'النص الثانوي على الحقول': 'Secondary text on fields',
    'نص الزر على اللون المميز': 'Button text on accent color',
    'اللون المميز كنص على البطاقات': 'Accent color used as text on cards',
    'إطار التركيز على الخلفية': 'Focus outline on background',
    'شريط التقدم على مساره': 'Progress bar on its track',
    '✗ مش هينفع تتحفظ —': '✗ Cannot save —',
    '✓ معاينة — لسه ما اتحفظتش.': '✓ Preview — not saved yet.',
    'هل أنت متأكد من أنك تريد حفظ هذه الإعدادات؟': 'Are you sure you want to save these settings?',
    '✓ تم الحفظ.': '✓ Saved.',
    '✗ تعذر الحفظ. الألوان ما اتغيرتش.': '✗ Could not save. Colors were not changed.',
    'هترجع ألوان الإضافة الأصلية وتتحفظ بعد التأكيد. متأكد؟': 'Restore the original extension colors and save after confirmation. Continue?',
    '✗ تعذر الحفظ. الألوان المحفوظة زي ما هي.': '✗ Could not save. The saved colors remain unchanged.',
    '✓ رجعت الألوان الأصلية.': '✓ Restored the original colors.',
    'وصلت للحد اليومي للعملية دي. جرّب بكرة.': 'You have reached the daily limit for this action. Try again tomorrow.',
    'وقّف الترجمة الأول وبعدين طبّق البروفايل.': 'Stop translation before applying a profile.',
    'تم.': 'Done.',
    'تعذر الحفظ. حاول تاني.': 'Could not save. Try again.',
    'تطبيق': 'Apply',
    'حفظ الاسم': 'Save name',
    'استبدال': 'Replace',
    'حذف': 'Delete',
    'حفظ هنا': 'Save here',
    'إعدادات الصندوق معطلة: فعّل «صندوق الترجمة الحر» الأول.': 'Box settings are disabled. Enable Free-position subtitle box first.',
    'معطل لأن صندوق الترجمة الحر مفعّل.': 'Disabled because Free-position subtitle box is enabled.',
    'الترجمة': 'Subtitles',
    '✗ تعذر الحفظ في تخزين المتصفح. التغيير ما اتحفظش.': '✗ Could not save to browser storage. Your change was not saved.',
    'اعمل reload للإضافة': 'Reload the extension',
    'بنفحص الخدمات…': 'Checking services…',
    'اختار المتحدث من الإعدادات المتقدمة.': 'Select a speaker in Advanced settings.',
    'المتحدث المختار غير متاح.': 'The selected speaker is unavailable.',
    'المتحدث المختار غير متاح': 'The selected speaker is unavailable',
    'المختار: لسه بنتحقق': 'Selected: checking',
    'فحص التحديثات': 'Check for updates',
    'تحديث جديد': 'Update available',
    'فيه إصدار جديد': 'A new version is available',
    'فيه إصدار': 'Version available',
    'افحص تاني.': 'Check again.',
    'بعد شوية': 'in a little while',
    'بنفحص': 'Checking',
    'المستودع متاح، بس لسه ما اتنشرش إصدار رسمي.': 'The repository is available, but no official release has been published yet.',
    'مستودع التحديثات مش موجود أو مش متاح للعامة، أو عنوانه في الإضافة غلط.': 'The update repository does not exist, is not public, or its URL is incorrect.',
    'بيانات الإصدار على GitHub مش مفهومة (رقم الإصدار ناقص أو غلط).': 'The GitHub release data is invalid (the version number is missing or malformed).',
    'آخر إصدار لسه مسودة أو تجريبي.': 'The latest release is still a draft or prerelease.',
    'الفحص ما اكتملش. اقفل نافذة الإضافة وافتحها تاني.': 'The check did not finish. Close and reopen the extension popup.',
    'بنحمّل التحديث ونتأكد من توقيعه… سيب النافذة مفتوحة.': 'Downloading the update and verifying its signature… Keep this window open.',
    'برنامج التحديث مش شغال. افتح start-lan.bat من فولدر الإضافة وجرّب تاني.': 'The updater is not running. Start start-lan.bat from the extension folder and try again.',
    'برنامج قديم شغال. اقفل start-lan.bat وافتحه تاني.': 'An outdated updater is running. Close start-lan.bat and start it again.',
    'تعذر قراءة تخزين الإضافة. «افحص دلوقتي» لسه شغال.': 'Could not read extension storage. Check now is still available.',
    'مفيش اتصال بالإنترنت.': 'No internet connection.',
    'تعذر الاتصال بـ GitHub. راجع الإنترنت أو DNS أو برامج الحجب وجرّب تاني.': 'Could not connect to GitHub. Check your internet, DNS, or blocking software and try again.',
    'GitHub رفض الطلب (403). ممكن الشبكة أو VPN، جرّب من اتصال تاني.': 'GitHub rejected the request (403). Your network or VPN may be responsible; try another connection.',
    '✓ تم الحفظ، ما عدا نطاق التجهيز لأن الترجمة شغالة.': '✓ Saved, except for the preparation range because translation is running.',
    '✓ تمت إعادة الضبط.': '✓ Settings reset.',
    '✗ تعذر الحفظ.': '✗ Could not save.',
    'تعذر قياس ذاكرة GPU: غير متاح': 'Could not measure GPU memory: unavailable',
    'مفيش رد': 'No response',
    'حدث خطأ غير معروف': 'An unknown error occurred',
    'انتهت مهلة الطلب إلى': 'Request timed out while connecting to',
    'Ollama رافض الإضافة: نفّذ setx OLLAMA_ORIGINS "chrome-extension://*" وأعد تشغيله': 'Ollama is blocking the extension. Run setx OLLAMA_ORIGINS "chrome-extension://*" and restart Ollama.',
    'تعذر تحميل ملف Captions: HTTP': 'Could not load captions: HTTP error',
    'كلمة السر من 12 إلى 64 حرف': 'The password must be 12 to 64 characters.',
    'صاحب الهوست بس يقدر يغير كلمة السر': 'Only the host owner can change the password.',
    'الهوست لازم يكون على نفس شبكة البيت': 'The host must be on the same local network.',
    'منفذ غير صالح': 'Invalid port.',
    'الهوست ده محتاج كلمة سر': 'This host requires a password.',
    'الهوست ده ماقدرش يثبت إنه يعرف كلمة السر. متدخلش عليه': 'This host could not prove it knows the password. Do not join it.',
    'مقدرناش نوصل للهوست بشكل مشفر. اتأكد إن الجهازين على نفس الشبكة وعلى نفس إصدار الإضافة وإن Windows Firewall سامح للبرنامج': 'Could not establish an encrypted connection to the host. Make sure both devices are on the same network, use the same extension version, and are allowed through Windows Firewall.',
    'مفتاح الشبكة اتغير (الهوست اتعمل من جديد أو كلمة السر اتغيرت) — ادخل تاني': 'The network key changed (the host was recreated or its password changed). Join again.',
    'مفيش هوست هنا': 'No host found.',
    'محاولات كتير، استنى دقيقة': 'Too many attempts. Wait one minute.',
    'بيانات جهاز غير صالحة': 'Invalid device information.',
    'كلمة السر غلط': 'Incorrect password.',
    'الهوست مليان': 'The host is full.',
    'الجهاز خرج من الشبكة': 'The device left the network.',
    'غير مسموح': 'Not allowed.',
    'الجهاز ده مش داخل شبكة دلوقتي': 'This device is not currently on the network.',
    'ساعة الجهازين مش مظبوطة. فعّل ضبط الوقت التلقائي في Windows': 'The device clocks are not synchronized. Enable automatic time settings in Windows.',
    'طلب مكرر واترفض': 'Duplicate request rejected.',
    'طلبات كتير، استنى شوية': 'Too many requests. Wait a moment.',
    'حجم الطلب غير مسموح': 'Request size is not allowed.',
    'طلب غير صالح': 'Invalid request.',
    'الموديل ده مش متاح على الجهاز المختار': 'This model is unavailable on the selected device.',
    'الجهاز مشغول بطلبات تانية': 'The device is busy with other requests.',
    'سيرفر الصوت مش شغال على الجهاز المختار': 'The voice server is not running on the selected device.',
    'برنامج الموديل مش شغال على الجهاز المختار': 'The model service is not running on the selected device.',
    'شبكة البيت بس': 'Local network only.',
    'صاحب الجهاز موقف مشاركة موديلاته': 'The device owner has disabled model sharing.',
    'التحديث فشل، وما اتغيرش إصدارك': 'The update failed. Your installed version was not changed.',
    'انت مش داخل شبكة البيت. اختار موديل من جهازك': 'You are not connected to the local network. Select a model from this device.',
    'الجهاز المختار مش متصل دلوقتي': 'The selected device is not connected right now.',
    'مقدرناش نلاقي شبكة بيت متصلة (Wi-Fi أو كابل). اتأكد من الاتصال وجرّب تاني': 'Could not find a connected local network (Wi-Fi or Ethernet). Check your connection and try again.',
    'مش لاقي openssl لعمل شهادة التشفير. ثبّت Git for Windows وشغّل start-lan.bat من جديد': 'Could not find OpenSSL to create the encryption certificate. Install Git for Windows and restart start-lan.bat.',
    'تعذر عمل شهادة التشفير، فشبكة البيت مش هتشتغل من غيرها': 'Could not create the encryption certificate. Local-network mode cannot run without it.',
    'شهادة التشفير تالفة. امسح فولدر ArabicDubLan من LOCALAPPDATA وجرّب تاني': 'The encryption certificate is corrupted. Delete the ArabicDubLan folder from LOCALAPPDATA and try again.',
    'رد غير صالح من الجهاز الآخر': 'Invalid response from the other device.',
    'اقفل أو اخرج من الشبكة الحالية الأول': 'Stop hosting or leave the current network first.',
    'تعذر فتح منافذ الشبكة (8901/8902). اقفل أي نسخة تانية من البرنامج': 'Could not open network ports (8901/8902). Close any other running instance of the app.',
    'شغّل البرنامج من غير Run as administrator.': 'Run the app without choosing Run as administrator.',
    'البرنامج شغال بالفعل (المنفذ 8900 مشغول).': 'The app is already running (port 8900 is busy).',
    'افتح الإضافة > شبكة البيت. سيب النافذة دي مفتوحة.': 'Open the extension → Local network and keep this window open.',
    'تعذر التحميل من GitHub. راجع الإنترنت وجرّب تاني': 'Could not download from GitHub. Check your internet connection and try again.',
    'ملف التحديث أكبر من المسموح': 'The update file is too large.',
    'توقيع التحديث غير صالح': 'The update signature is invalid.',
    'توقيع التحديث غير صالح، ومتثبتش حاجة': 'The update signature is invalid. Nothing was installed.',
    'رقم إصدار غير مفهوم': 'Unrecognized version number.',
    'التحديث فيه ملف غير مسموح: ': 'The update contains a disallowed file: ',
    'ملف التحديث ناقص': 'The update package is incomplete.',
    'تعذر كتابة الملفات ورجوعها. نزّل الإضافة من صفحة الإصدارات: ': 'Could not write or restore files. Download the extension from the releases page: ',
    'تعذر كتابة الملفات، ورجعت النسخة القديمة': 'Could not write the files. The previous version has been restored.',
    'فيه تحديث شغال بالفعل': 'An update is already in progress.',
    'ده فولدر مطوّر (فيه .git). حدّثه بـ git pull': 'This is a developer folder (it contains .git). Update it with git pull.',
    'مفتاح التحقق مش موجود. نزّل الإضافة من صفحة الإصدارات الرسمية': 'The verification key is missing. Download the extension from the official releases page.',
    'رد GitHub مش مفهوم. جرّب كمان شوية': 'GitHub returned an invalid response. Try again later.',
    'الإصدار الأخير مفيهوش حزمة تحديث موقّعة': 'The latest release does not contain a signed update package.',
    'الحزمة دي مش للإضافة دي': 'This package is not for this extension.',
    'مفيش إصدار أحدث من اللي عندك': 'There is no newer version available.',
    'رقم الإصدار على GitHub مش مطابق للحزمة': 'The GitHub release version does not match the package.',
    'خدمة الترجمة غير متصلة. شغّل start-llama.ps1 أو Ollama أو LM Studio وحدّث.': 'Translation service is offline. Start start-llama.ps1, Ollama, or LM Studio, then refresh.',
  };

  const patterns = [
    [/^اختار (.+) من الإعدادات المتقدمة\.$/, (_, what) => `Select ${EN[what] || what} in Advanced settings.`],
    [/^(.+) المحدد غير متاح\. اختار غيره من الإعدادات المتقدمة\.$/, (_, what) => `The selected ${EN[what] || what} is unavailable. Choose another in Advanced settings.`],
    [/^توجد (\d+) جملة فاشلة تحتاج إعادة محاولة\.$/, (_, n) => `${n} failed sentences need to be retried.`],
    [/^فشل (\d+) جملة — لم تُحسب كمكتملة$/, (_, n) => `${n} failed sentences — not counted as complete`],
    [/^✅ (.+) \((.+) · زمن توليد الصوت (.+)\)$/, (_, text, timing, seconds) => `✅ ${text} (${timing} · voice generation time ${seconds})`],
    [/^❌ فشل توليد الصوت: (.+)\n(.+)\n\((.+)\)$/, (_, error, text, timing) => `❌ Audio generation failed: ${error}\n${text}\n(${timing})`],
    [/^قياس ذاكرة GPU: غير متاح — سيرفر الصوت قديم، اقفله وشغّل start\.ps1 من جديد$/, () => 'GPU memory: Unavailable — voice server is outdated. Close it and restart start.ps1.'],
    [/^قياس ذاكرة GPU: غير متاح \(محتاج سيرفر الصوت شغال على CUDA\)$/, () => 'GPU memory: Unavailable (the voice server must be running with CUDA).'],
    [/^(.+?)(?: \(أنت\))?(?: — صاحب الهوست)? · (\d+) موديل · (صوت ✓|من غير صوت)$/, (full, name, count, voice) => `${name}${full.includes('(أنت)') ? ' (you)' : ''}${full.includes('صاحب الهوست') ? ' · Host' : ''} · ${count} models · ${voice === 'صوت ✓' ? 'voice ✓' : 'no voice'}`],
    [/^الهوست «(.+)» شغال (🔒 بكلمة سر|— من غير كلمة سر) · العنوان: (.+)$/, (_, name, lock, address) => `Host “${name}” is running ${lock === '🔒 بكلمة سر' ? '🔒 with a password' : '— without a password'} · Address: ${address}`],
    [/^(.+): ([\d.]+):1 \(المطلوب ([\d.]+):1\)$/, (_, name, ratio, min) => `${EN[name] || name}: ${ratio}:1 (required: ${min}:1)`],
    [/^بروفايل (\d+)$/, (_, n) => `Profile ${n}`],
    [/^خانة (\d+) — فاضية$/, (_, n) => `Slot ${n} — empty`],
    [/^اسم البروفايل (\d+)$/, (_, n) => `Profile name ${n}`],
    [/^فيه إصدار (.+) بس لسه مش جاهز للتثبيت: (.+)$/, (_, version, problem) => `Version ${version} is available but is not ready to install: ${problem}`],
    [/^بعد حوالي (\d+) دقيقة$/, (_, mins) => `in about ${mins} minutes`],
    [/^فيه عطل مؤقت في GitHub \((\d+)\)\. جرّب كمان شوية\.$/, (_, code) => `GitHub is temporarily unavailable (${code}). Try again later.`],
    [/^رد غير متوقع من GitHub \((\d+)\)\.$/, (_, code) => `Unexpected response from GitHub (${code}).`],
    [/^(.+) \(تعذر حفظ النتيجة على الجهاز\.\)$/, (_, message) => `${message} (Could not save the result on this device.)`],
    [/^GitHub اتأخر في الرد\. جرّب تاني\.$/, () => 'GitHub took too long to respond. Try again.'],
    [/^هنفحص تاني تلقائيًا بعدين\.$/, () => 'We will check again automatically later.'],
    [/^المستودع متاح، بس لسه ما اتنشرش إصدار رسمي\.(.*)$/, (_, later) => `The repository is available, but no official release has been published yet.${later ? ' We will check again automatically later.' : ''}`],
    [/^عندك أحدث إصدار \((.+)\)\.$/, (_, version) => `You have the latest version (${version}).`],
    [/^التثبيت اتأخر ومعرفناش نتيجته\. اقفل نافذة الإضافة وافتحها تاني وراجع رقم الإصدار\.$/, () => 'Installation timed out and its result is unknown. Close and reopen the extension, then check the version number.'],
    [/^توجد (\d+) جملة فاشلة تحتاج إعادة محاولة\.$/, (_, n) => `${n} failed sentences need to be retried.`],
    [/^توجد (\d+) جمل فاشلة تحتاج إعادة محاولة\.$/, (_, n) => `${n} failed sentences need to be retried.`],
    [/^كتابة ([\d.]+)% \(([^)]+)\)$/, (_, pct, count) => `Text: ${pct}% (${count})`],
    [/^صوت ([\d.]+)% \(([^)]+)\)$/, (_, pct, count) => `Audio: ${pct}% (${count})`],
    [/^فشل (\d+) جملة — لم تُحسب كمكتملة$/, (_, n) => `${n} failed sentences — not counted as complete`],
    [/^زمن الترجمة (.+)$/, (_, t) => `Translation time: ${t}`],
    [/^كتابة (.+)$/, (_, v) => `Text: ${v}`],
    [/^صوت (.+)$/, (_, v) => `Audio: ${v}`],
    [/^المختار: (.+) — المطبق: لسه بنتحقق$/, (_, chosen) => `Selected: ${EN[chosen] || chosen} — applied: verifying`],
    [/^المختار: (.+) — المطبق: (.+) \((\d+) جمل\)\. تعذر التحقق من الحد الآمن، فالحماية الافتراضية لا تتعدى «(.+)»\.$/, (_, chosen, applied, batch, cap) => `Selected: ${EN[chosen] || chosen} — applied: ${EN[applied] || applied} (${batch} sentences). The safe limit could not be verified, so default protection will not exceed “${EN[cap] || cap}”.`],
    [/^المختار: (.+) — المطبق: (.+) \((\d+) جمل\)(.*)$/, (_, chosen, applied, batch, extra) => `Selected: ${EN[chosen] || chosen} — applied: ${EN[applied] || applied} (${batch} sentences)${extra ? ` ${extra.replace('— السبب:', '— reason:')}` : ''}`],
    [/^تم خفض الأداء إلى «(.+)»: (.+)\.$/, (_, level, reason) => `Performance reduced to “${EN[level] || level}”: ${reason}.`],
    [/^الدبلجة متوقفة بعد OOM: هتتجرب تاني لما الذاكرة تتحسن أو بعد (\d+) دقيقة بالكتير\.$/, (_, mins) => `Dubbing paused after an out-of-memory error. It will retry when memory improves or within ${mins} minutes.`],
    [/^llama\.cpp (متصل|مقطوع) · Ollama (متصل|مقطوع) · LM Studio (متصل|مقطوع) · (\d+) موديل(.*)$/, (_, a, b, c, n, extra) => `llama.cpp ${a === 'متصل' ? 'connected' : 'offline'} · Ollama ${b === 'متصل' ? 'connected' : 'offline'} · LM Studio ${c === 'متصل' ? 'connected' : 'offline'} · ${n} models${extra.replace('· Jais3 مش موجود', '· Jais3 not found')}`],
    [/^الهوست «(.+)» شغال 🔒 بكلمة سر · العنوان: (.+)$/, (_, name, address) => `Host “${name}” is running 🔒 with a password · Address: ${address}`],
    [/^الهوست «(.+)» شغال — من غير كلمة سر · العنوان: (.+)$/, (_, name, address) => `Host “${name}” is running — without a password · Address: ${address}`],
    [/^متصل بالهوست «(.+)»$/, (_, name) => `Connected to host “${name}”`],
    [/^الهوست «(.+)» مش رد دلوقتي، بنحاول تاني…$/, (_, name) => `Host “${name}” is not responding. Retrying…`],
    [/^اكتب كلمة سر «(.+)» واضغط دخول\.$/, (_, name) => `Enter the password for “${name}” and select Join.`],
    [/^(.+) \((أنت)\)(.*)$/, (_, name, _you, rest) => `${name} (you)${rest}`],
    [/^(.+) · (\d+) موديل · (صوت ✓|من غير صوت)$/, (_, name, count, voice) => `${name} · ${count} models · ${voice === 'صوت ✓' ? 'voice ✓' : 'no voice'}`],
    [/^بروفايل (\d+)$/, (_, n) => `Profile ${n}`],
    [/^خانة (\d+) — فاضية$/, (_, n) => `Slot ${n} — empty`],
    [/^اسم البروفايل (\d+)$/, (_, n) => `Profile name ${n}`],
    [/^تطبيق «(.+)»؟ الإعدادات الحالية هتتغير\.$/, (_, name) => `Apply “${name}”? Current settings will change.`],
    [/^حذف «(.+)» نهائياً؟$/, (_, name) => `Permanently delete “${name}”?`],
    [/^استبدال «(.+)» بالإعدادات الحالية؟$/, (_, name) => `Replace “${name}” with the current settings?`],
    [/^إعادة ضبط كل إعدادات «(.+)» للقيم الافتراضية؟$/, (_, name) => `Reset all “${name}” settings to their defaults?`],
    [/^فيه إصدار جديد (.+) \(عندك (.+)\)\.$/, (_, newer, current) => `Version ${newer} is available (installed: ${current}).`],
    [/^فيه إصدار (.+) بس لسه مش جاهز للتثبيت: (.+)$/, (_, version, problem) => `Version ${version} is available but is not ready to install: ${problem}`],
    [/^ملف (.+) ناقص من الإصدار\.$/, (_, name) => `Release file ${name} is missing.`],
    [/^رابط (.+) مش من صفحة الإصدارات الرسمية\.$/, (_, name) => `The ${name} URL is not from the official releases page.`],
    [/^ملف (.+) فاضي أو أكبر من المسموح أو لسه بيترفع\.$/, (_, name) => `The ${name} file is empty, too large, or still uploading.`],
    [/^بعد حوالي (\d+) دقيقة$/, (_, mins) => `in about ${mins} minutes`],
    [/^GitHub وقف الطلبات مؤقتًا من شبكتك \(وصلت للحد\)\. جرّب (.+)\.$/, (_, when) => `GitHub temporarily rate-limited requests from your network. Try again ${when}.`],
    [/^فيه عطل مؤقت في GitHub \((\d+)\)\. جرّب كمان شوية\.$/, (_, code) => `GitHub is temporarily unavailable (${code}). Try again later.`],
    [/^رد غير متوقع من GitHub \((\d+)\)\.$/, (_, code) => `Unexpected response from GitHub (${code}).`],
    [/^آخر فحص ناجح لقى الإصدار (.+)\.$/, (_, version) => `The last successful check found version ${version}.`],
    [/^مقدرناش نتأكد إذا كان فيه إصدار\. (.+)$/, (_, reason) => `Could not verify whether an update is available. ${reason}`],
    [/^اتثبت الإصدار (.+)\. الإضافة هتعيد التحميل… وبعدها اقفل وافتح نوافذ التشغيل\.$/, (_, version) => `Version ${version} installed. The extension will reload… then restart the service windows.`],
    [/^فيه إصدار (.+) بس لسه مش جاهز للتثبيت: (.+)$/, (_, version, problem) => `Version ${version} is available but cannot be installed yet: ${problem}`],
    [/^قياس ذاكرة GPU \(مش قيمة المستوى\): مستخدم (.+) من (.+) GB · فاضي (.+)$/, (_, used, total, free) => `GPU memory (not the performance level): ${used} of ${total} GB used · ${free} free`],
    [/^· PyTorch حاجز ومش مستخدم (.+)$/, (_, size) => `· PyTorch reserved but unused: ${size}`],
  ];

  const textBases = new WeakMap();
  const textRendered = new WeakMap();
  const attrBases = new WeakMap();
  const attrRendered = new WeakMap();
  let language = 'en';
  let applying = false;
  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];
  const normalize = value => String(value ?? '').replace(/\s+/g, ' ').trim();

  function translate(value) {
    const source = String(value ?? '');
    if (language !== 'en') return source;
    const clean = normalize(source);
    if (!clean) return source;
    if (Object.hasOwn(EN, clean)) return EN[clean];
    for (const [pattern, render] of patterns) {
      const match = clean.match(pattern);
      if (match) return render(...match);
    }
    return source;
  }

  function translateTextNode(node) {
    const current = node.nodeValue;
    const rendered = textRendered.get(node);
    const base = rendered !== undefined && current === rendered ? textBases.get(node) : current;
    textBases.set(node, base);
    const next = language === 'en' ? translate(base) : base;
    if (next !== current) {
      textRendered.set(node, next);
      node.nodeValue = next;
    } else textRendered.set(node, current);
  }

  function translateAttribute(el, name) {
    const value = el.getAttribute(name);
    if (value === null) return;
    let bases = attrBases.get(el), rendered = attrRendered.get(el);
    if (!bases) { bases = new Map(); attrBases.set(el, bases); }
    if (!rendered) { rendered = new Map(); attrRendered.set(el, rendered); }
    const previous = rendered.get(name);
    const base = previous !== undefined && value === previous ? bases.get(name) : value;
    bases.set(name, base);
    const next = language === 'en' ? translate(base) : base;
    if (next !== value) el.setAttribute(name, next);
    rendered.set(name, next);
  }

  function walk(root) {
    if (!root) return;
    const visit = node => {
      if (node.nodeType === 3) {
        const parent = node.parentElement;
        if (parent && !parent.closest('script,style,noscript,textarea')) translateTextNode(node);
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
      if (node.nodeType === 1) {
        if (node.matches('script,style,noscript,textarea')) return;
        for (const attr of ATTRS) translateAttribute(node, attr);
      }
      for (const child of node.childNodes) visit(child);
    };
    visit(root);
  }

  function updateControls() {
    const ar = language === 'ar';
    const root = document.documentElement;
    root.lang = ar ? 'ar' : 'en';
    root.dir = ar ? 'rtl' : 'ltr';
    const toggle = document.getElementById('languageToggle');
    if (toggle) {
      toggle.title = ar ? 'التبديل إلى الإنجليزية' : 'Switch to Arabic';
      toggle.setAttribute('aria-label', toggle.title);
    }
    const en = document.getElementById('langEnglish');
    const arabic = document.getElementById('langArabic');
    if (en) en.setAttribute('aria-pressed', String(!ar));
    if (arabic) arabic.setAttribute('aria-pressed', String(ar));
  }

  async function setLanguage(next, persist = true) {
    language = next === 'ar' ? 'ar' : 'en';
    updateControls();
    walk(document.documentElement);
    if (persist && globalThis.chrome?.storage?.local?.set) {
      try { await chrome.storage.local.set({ uiLanguage: language }); }
      catch (error) { console.error('[i18n] Could not save language preference:', error?.message); }
    }
    return language;
  }

  function toggleLanguage() { return setLanguage(language === 'en' ? 'ar' : 'en'); }
  globalThis.ArabicDubI18n = {
    setLanguage, toggleLanguage, getLanguage: () => language,
    t: value => translate(value)
  };

  // Apply English immediately so the first render always uses the primary language.
  updateControls();
  walk(document.documentElement);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') translateTextNode(record.target);
      else {
        for (const node of record.addedNodes) walk(node);
        if (record.type === 'attributes') translateAttribute(record.target, record.attributeName);
      }
    }
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });

  document.getElementById('languageToggle')?.addEventListener('click', () => { void toggleLanguage(); });
  document.getElementById('langEnglish')?.addEventListener('click', () => { void setLanguage('en'); });
  document.getElementById('langArabic')?.addEventListener('click', () => { void setLanguage('ar'); });

  if (globalThis.chrome?.storage?.local?.get) {
    Promise.resolve(chrome.storage.local.get({ uiLanguage: 'en' }))
      .then(saved => setLanguage(saved?.uiLanguage === 'ar' ? 'ar' : 'en', false))
      .catch(error => console.warn('[i18n] Could not load language preference:', error?.message));
  }
  globalThis.chrome?.storage?.onChanged?.addListener?.((changes, area) => {
    if (area === 'local' && changes.uiLanguage?.newValue) {
      void setLanguage(changes.uiLanguage.newValue, false);
    }
  });
})();
