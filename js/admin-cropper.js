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

   

    // ربط خانة نموذج الإجابة السريع فقط دون تغيير الموديل الأصلي أو تعقيد البرومبت
    const origFetch = window.fetch;
    window.fetch = async function (url, options) {
        if (typeof url === 'string' && url.includes('googleapis.com') && options && options.body) {
            try {
                const answerKey = (document.getElementById('aiAnswerKeyInput')?.value || '').trim();
                if (answerKey) {
                    const bodyObj = JSON.parse(options.body);
                    if (bodyObj.contents?.[0]?.parts?.[0]?.text) {
                        bodyObj.contents[0].parts[0].text += `\n\nتنبيه هام جداً: الإجابات الصحيحة للأسئلة بالترتيب من أعلى لأسفل هي: (${answerKey}). التزم بهذه الحروف بالضبط في تحديد رقم الإجابة الصحيحة (correct) واشرح للطالب سبب صحة هذه الإجابة تحديداً.`;
                        options.body = JSON.stringify(bodyObj);
                    }
                }
            } catch { }
        }
        return origFetch.apply(this, arguments);
    };

        // إنشاء خانة "نموذج الإجابة السريع" تلقائياً في صفحة الأدمن وربطها بالذكاء الاصطناعي
    function injectAnswerKeyBox() {
        const fileInput = document.getElementById('examImageInput');
        if (!fileInput || document.getElementById('aiAnswerKeyInput')) return;

        const box = document.createElement('div');
        box.className = 'form-group';
        box.style.marginTop = '10px';
        box.innerHTML = `
            <label style="color: var(--cyan); font-size: 0.85rem; display: block; margin-bottom: 5px;">
                نموذج الإجابة السريع (اختياري - اكتب حروف الإجابات بالترتيب لضمان دقة 100%)
            </label>
            <input type="text" id="aiAnswerKeyInput" placeholder="مثال: أ، ج، ب، د، أ (أو اتركه فارغاً)" 
                   style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg-input); color: var(--text-main);">
        `;
        fileInput.parentNode.insertAdjacentElement('afterend', box);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectAnswerKeyBox);
    } else {
        injectAnswerKeyBox();
    }

    // ربط خانة نموذج الإجابة بطلب الذكاء الاصطناعي
    const origFetch = window.fetch;
    window.fetch = async function (url, options) {
        if (typeof url === 'string' && url.includes('googleapis.com') && options && options.body) {
            try {
                const answerKey = (document.getElementById('aiAnswerKeyInput')?.value || '').trim();
                if (answerKey) {
                    const bodyObj = JSON.parse(options.body);
                    if (bodyObj.contents?.[0]?.parts?.[0]?.text) {
                        bodyObj.contents[0].parts[0].text += `\n\nتنبيه إلزامي: الإجابات الصحيحة للأسئلة بالترتيب من أعلى لأسفل هي: (${answerKey}). التزم بهذه الحروف بالضبط في تحديد رقم الإجابة الصحيحة (correct) واشرح للطالب سبب صحة هذه الإجابة تحديداً.`;
                        options.body = JSON.stringify(bodyObj);
                    }
                }
            } catch { }
        }
        return origFetch.apply(this, arguments);
    };

    
})();
