(function () {
    let cropTargetQIdx = null;
    let loadedImg = null;
    let isDrawing = false;
    let startX = 0, startY = 0, rectW = 0, rectH = 0;

    // 1. دعم اللصق المباشر (Ctrl + V) من أداة القص Windows + Shift + S
    document.addEventListener('paste', function (e) {
        const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
        if (!items) return;

        for (const item of items) {
            if (item.type.indexOf('image') !== -1) {
                const blob = item.getAsFile();
                if (!blob) continue;

                const activeEl = document.activeElement;
                let targetIdx = draftQuestions.length - 1;
                const card = activeEl ? activeEl.closest('[data-q-idx]') : null;
                if (card) targetIdx = Number(card.getAttribute('data-q-idx'));

                if (targetIdx < 0 || !draftQuestions[targetIdx]) {
                    alert("يرجى تحليل صفحة الأسئلة أولاً ثم لصق الرسمة داخل السؤال المطلوب!");
                    return;
                }

                e.preventDefault();
                compressAndAttachImage(blob, targetIdx);
                break;
            }
        }
    });

    // 2. اعتراض رفع الرسمة لفتح أداة القص المدمجة للموبايل والكمبيوتر
    window.attachDiagramToQuestion = function (qIdx, inputEl) {
        const file = inputEl.files && inputEl.files[0];
        if (!file) return;

        cropTargetQIdx = qIdx;
        const reader = new FileReader();
        reader.onload = function (ev) {
            const img = new Image();
            img.onload = function () {
                loadedImg = img;
                openCropCanvas(img);
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
        inputEl.value = '';
    };

    function openCropCanvas(img) {
        const canvas = document.getElementById('cropCanvas');
        const ctx = canvas.getContext('2d');
        const maxW = Math.min(window.innerWidth - 60, 500);
        const scale = img.width > maxW ? maxW / img.width : 1;

        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        rectW = 0;
        rectH = 0;

        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        document.getElementById('imageCropperModal').style.display = 'flex';

        const getPos = (e) => {
            const r = canvas.getBoundingClientRect();
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            return { x: clientX - r.left, y: clientY - r.top };
        };

        const startDrag = (e) => {
            isDrawing = true;
            const pos = getPos(e);
            startX = pos.x;
            startY = pos.y;
        };

        const moveDrag = (e) => {
            if (!isDrawing) return;
            const pos = getPos(e);
            rectW = pos.x - startX;
            rectH = pos.y - startY;

            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            ctx.save();
            ctx.beginPath();
            ctx.rect(startX, startY, rectW, rectH);
            ctx.clip();
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            ctx.restore();

            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 2;
            ctx.strokeRect(startX, startY, rectW, rectH);
        };

        const endDrag = () => { isDrawing = false; };

        canvas.onmousedown = startDrag;
        canvas.onmousemove = moveDrag;
        canvas.onmouseup = endDrag;
        canvas.ontouchstart = startDrag;
        canvas.ontouchmove = moveDrag;
        canvas.ontouchend = endDrag;
    }
    // 3. اعتماد القص وضغط الرسمة بجودة عالية وحجم صغير جداً
    window.confirmImageCrop = function () {
        if (!loadedImg || cropTargetQIdx === null) return;
        const canvas = document.getElementById('cropCanvas');
        const scaleX = loadedImg.width / canvas.width;
        const scaleY = loadedImg.height / canvas.height;

        const sx = Math.abs(rectW) > 10 ? Math.min(startX, startX + rectW) * scaleX : 0;
        const sy = Math.abs(rectH) > 10 ? Math.min(startY, startY + rectH) * scaleY : 0;
        const sw = Math.abs(rectW) > 10 ? Math.abs(rectW) * scaleX : loadedImg.width;
        const sh = Math.abs(rectH) > 10 ? Math.abs(rectH) * scaleY : loadedImg.height;

        const outCanvas = document.createElement('canvas');
        const maxOutW = 700;
        const outScale = sw > maxOutW ? maxOutW / sw : 1;
        outCanvas.width = sw * outScale;
        outCanvas.height = sh * outScale;

        const outCtx = outCanvas.getContext('2d');
        outCtx.fillStyle = '#ffffff';
        outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
        outCtx.drawImage(loadedImg, sx, sy, sw, sh, 0, 0, outCanvas.width, outCanvas.height);

        const compressedDataUrl = outCanvas.toDataURL('image/jpeg', 0.8);
        if (draftQuestions[cropTargetQIdx]) {
            draftQuestions[cropTargetQIdx].image = compressedDataUrl;
            draftQuestions[cropTargetQIdx].manual_diagram = true;
            if (typeof renderAIDraftPreview === 'function') renderAIDraftPreview();
        }
        closeImageCropper();
    };

    window.closeImageCropper = function () {
        document.getElementById('imageCropperModal').style.display = 'none';
        loadedImg = null;
        cropTargetQIdx = null;
    };

    function compressAndAttachImage(blob, qIdx) {
        const reader = new FileReader();
        reader.onload = function (ev) {
            const img = new Image();
            img.onload = function () {
                const canvas = document.createElement('canvas');
                const maxW = 700;
                const scale = img.width > maxW ? maxW / img.width : 1;
                canvas.width = img.width * scale;
                canvas.height = img.height * scale;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

                draftQuestions[qIdx].image = canvas.toDataURL('image/jpeg', 0.8);
                draftQuestions[qIdx].manual_diagram = true;
                if (typeof renderAIDraftPreview === 'function') renderAIDraftPreview();
                alert(`✅ تم لصق وإرفاق الرسمة في السؤال رقم (${qIdx + 1}) بنجاح!`);
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(blob);
    }

    // 4. تنظيف صور الصفحات التلقائية الثقيلة قبل نشر الامتحان مع الإبقاء على الرسومات المقصوصة والملصوقة
    const origPublish = window.publishExamAdmin;
    if (typeof origPublish === 'function') {
        window.publishExamAdmin = async function () {
            if (Array.isArray(draftQuestions)) {
                draftQuestions.forEach(q => {
                    if (q.image && !q.manual_diagram) {
                        q.image = null;
                    }
                });
            }
            await origPublish();
        };
    }

        // إجبار الذكاء الاصطناعي على قراءة السؤال والاختيارات الأربعة بهدوء خطوة بخطوة قبل الإجابة
    const STEP_BY_STEP_PROMPT = `أنت خبير كيمياء للمرحلة الثانوية في مصر. اقرأ الصورة بهدوء واستخرج كل سؤال اختيار من متعدد، والتزم بملء الحقول التالية بالترتيب الصارم لكل سؤال:

أرجع النتيجة بصيغة JSON Array فقط بدون أي نص خارجي أو علامات markdown:
[
  {
    "q": "انسخ رأس السؤال كاملاً بدقة",
    "options": ["نص الاختيار الأول (أ)", "نص الاختيار الثاني (ب)", "نص الاختيار الثالث (ج)", "نص الاختيار الرابع (د)"],
    "step1_read_question": "أعد صياغة المطلوب من السؤال وحدد هل يوجد نفي مثل (ما عدا، غير، ليس) أو شروط تفاعل",
    "step2_check_options": "افحص الاختيارات الأربعة واحداً تلو الآخر بهدوء: (أ) صح أم خطأ ولماذا؟ (ب) صح أم خطأ ولماذا؟ (ج) صح أم خطأ ولماذا؟ (د) صح أم خطأ ولماذا؟",
    "correct": 0,
    "has_diagram": false,
    "explanation": "اكتب هنا الشرح النهائي المبسط للطالب موضحاً سبب الإجابة الصحيحة واستبعاد الباقي"
  }
]
ملاحظة: الحقل correct هو رقم الإجابة الصحيحة (0 للأول، 1 للثاني، 2 للثالث، 3 للرابع) ويجب أن يطابق تماماً النتيجة التي وصلت إليها في step2_check_options.`;

    const origFetch = window.fetch;
    window.fetch = async function (url, options) {
        if (typeof url === 'string' && url.includes('googleapis.com') && options && options.body) {
            try {
                // استخدام نموذج gemini-2.5-flash المتوازن بدون تفكير خارق مع إجبار الخطوات المرتبة
                const balancedUrl = url.replace(/models\/[^:]+:/, 'models/gemini-2.5-flash:');
                const bodyObj = JSON.parse(options.body);
                const answerKey = (document.getElementById('aiAnswerKeyInput')?.value || '').trim();

                let extraRule = '';
                if (answerKey) {
                    extraRule = `\nتنبيه إلزامي: نموذج الإجابة الصحيح بالترتيب هو: (${answerKey}). التزم به 100% واشرح سبب صحته.`;
                }

                if (bodyObj.contents?.[0]?.parts?.[0]?.text) {
                    bodyObj.contents[0].parts[0].text = STEP_BY_STEP_PROMPT + extraRule;
                }

                // إغلاق التفكير العميق الزائد والاعتماد على القراءة المتدرجة الهادئة
                bodyObj.generationConfig = {
                    ...(bodyObj.generationConfig || {}),
                    temperature: 0.1,
                    thinkingConfig: { thinkingBudget: 0 }
                };

                options.body = JSON.stringify(bodyObj);
                return origFetch.call(this, balancedUrl, options);
            } catch { }
        }
        return origFetch.apply(this, arguments);
    };




})();
