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

     // دالة القص التلقائي للرسمة فقط (كما كانت تعمل معك مع تحسين الدقة والتوقيت)
    function autoCropDiagramOnly(pageDataUrl, box2d) {
        return new Promise((resolve) => {
            if (!Array.isArray(box2d) || box2d.length !== 4) {
                resolve(null);
                return;
            }
            const img = new Image();
            img.onload = function () {
                let [ymin, xmin, ymax, xmax] = box2d.map(Number);
                if (ymax <= 1 && xmax <= 1) {
                    ymin *= 1000; xmin *= 1000; ymax *= 1000; xmax *= 1000;
                }

                const pad = 10;
                const rawX = (xmin / 1000) * img.width;
                const rawY = (ymin / 1000) * img.height;
                const rawW = ((xmax - xmin) / 1000) * img.width;
                const rawH = ((ymax - ymin) / 1000) * img.height;

                const sx = Math.max(0, rawX - pad);
                const sy = Math.max(0, rawY - pad);
                const sw = Math.min(img.width - sx, rawW + pad * 2);
                const sh = Math.min(img.height - sy, rawH + pad * 2);

                if (sw < 20 || sh < 20) {
                    resolve(null);
                    return;
                }

                const outCanvas = document.createElement('canvas');
                                const maxOutW = 420;

                const outScale = sw > maxOutW ? maxOutW / sw : 1;
                outCanvas.width = sw * outScale;
                outCanvas.height = sh * outScale;

                const outCtx = outCanvas.getContext('2d');
                outCtx.fillStyle = '#ffffff';
                outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
                outCtx.drawImage(img, sx, sy, sw, sh, 0, 0, outCanvas.width, outCanvas.height);

                           resolve(outCanvas.toDataURL('image/jpeg', 0.65));

            };
            img.onerror = () => resolve(null);
            img.src = pageDataUrl;
        });
    }

    // ربط خانة نموذج الإجابة والقص التلقائي للرسومات بطلب الذكاء الاصطناعي
    const origFetch = window.fetch;
    window.fetch = async function (url, options) {
        if (typeof url === 'string' && url.includes('googleapis.com') && options && options.body) {
            try {
                const bodyObj = JSON.parse(options.body);
                const part0 = bodyObj.contents?.[0]?.parts?.[0];
                const part1 = bodyObj.contents?.[0]?.parts?.[1];

                if (part0?.text) {
                    part0.text += `\n\nتنبيه حاسم بخصوص الرسومات: أضف حقل "box_2d" لكل سؤال في الـ JSON. إذا كان السؤال يحتوي على رسمة أو شكل بياني أو خلية أو معادلة مرسومة (has_diagram: true)، حدد في "box_2d" إحداثيات [ymin, xmin, ymax, xmax] بأرقام من 0 إلى 1000 للرسمة فقط وبشكل محكم جداً (ممنوع تماماً إدخال نص السؤال أو رقم السؤال أو الاختيارات أ، ب، ج، د داخل الحدود). وإذا لم توجد رسمة اجعل "box_2d": null.`;

                    const answerKey = (document.getElementById('aiAnswerKeyInput')?.value || '').trim();
                    if (answerKey) {
                        part0.text += `\n\nتنبيه إلزامي: الإجابات الصحيحة للأسئلة بالترتيب من أعلى لأسفل هي: (${answerKey}). التزم بهذه الحروف بالضبط في تحديد رقم الإجابة الصحيحة (correct) واشرح للطالب سبب صحة هذه الإجابة تحديداً.`;
                    }
                    options.body = JSON.stringify(bodyObj);
                }

                const response = await origFetch.apply(this, arguments);
                const cloned = response.clone();
                const resJson = await cloned.json();

                if (response.ok && resJson.candidates?.[0]?.content?.parts?.[0]?.text && part1?.inline_data) {
                    const pageDataUrl = `data:${part1.inline_data.mime_type};base64,${part1.inline_data.data}`;
                    let rawText = resJson.candidates[0].content.parts[0].text.replace(/```json|```/g, '').trim();
                    const parsed = JSON.parse(rawText);

                    if (Array.isArray(parsed)) {
                        const croppedList = await Promise.all(
                            parsed.map(item =>
                                (item.has_diagram && Array.isArray(item.box_2d))
                                    ? autoCropDiagramOnly(pageDataUrl, item.box_2d)
                                    : Promise.resolve(null)
                            )
                        );

                        setTimeout(() => {
                            const startIdx = draftQuestions.length - parsed.length;
                            for (let i = 0; i < parsed.length; i++) {
                                const qTarget = draftQuestions[startIdx + i];
                                if (qTarget) {
                                    if (croppedList[i]) {
                                        qTarget.image = croppedList[i];
                                        qTarget.manual_diagram = true;
                                    } else {
                                        qTarget.image = null;
                                    }
                                }
                            }
                            if (typeof renderAIDraftPreview === 'function') {
                                renderAIDraftPreview();
                            }
                        }, 250);
                    }
                }
                return response;
            } catch { }
        }
        return origFetch.apply(this, arguments);
    };


    // ================= زر حذف الطالب من لوحة الشرف (تصفير النقاط) في لوحة التحكم =================
    const origRenderAdminStudents = window.renderAdminStudents;
    if (typeof origRenderAdminStudents === 'function') {
        window.renderAdminStudents = function () {
            origRenderAdminStudents();
            const tbody = document.getElementById('adminStudentsTable');
            if (!tbody) return;

            tbody.querySelectorAll('tr').forEach(row => {
                const delBtn = row.querySelector('button[onclick*="deleteStudentAdmin"]');
                if (!delBtn || row.querySelector('.reset-lb-btn')) return;

                const match = delBtn.getAttribute('onclick').match(/deleteStudentAdmin\((\d+)\)/);
                if (!match) return;
                const studentId = Number(match[1]);

                const resetBtn = document.createElement('button');
                resetBtn.type = 'button';
                resetBtn.className = 'btn btn-outline btn-sm reset-lb-btn';
                resetBtn.style.cssText = 'border-color: var(--gold); color: var(--gold); margin-left: 6px;';
                resetBtn.innerHTML = `<i class="fa-solid fa-trophy"></i> حذف من الشرف`;
                resetBtn.title = 'تصفير نقاط الطالب وحذفه من لوحة الشرف مع بقاء حسابه';
                resetBtn.onclick = () => resetStudentLeaderboardPoints(studentId);

                delBtn.parentNode.style.display = 'flex';
                delBtn.parentNode.style.gap = '6px';
                delBtn.parentNode.style.flexWrap = 'wrap';
                delBtn.insertAdjacentElement('beforebegin', resetBtn);
            });
        };
    }

     window.resetStudentLeaderboardPoints = async function (studentId) {
        if (!confirm("هل تريد تصفير نقاط هذا الطالب وحذفه من لوحة الشرف؟ (سيظل حسابه واشتراكه مفعلين)")) return;

        await db.from('grades').delete().eq('student_id', studentId);
        const { data: stData } = await db.from('students').select('unlocked_packages').eq('id', studentId).single();
        const cleanArr = (stData?.unlocked_packages || []).filter(v => Number(v) < 1000000);

        const { error } = await db.from('students').update({ unlocked_packages: cleanArr }).eq('id', studentId);
        if (error) {
            alert("حدث خطأ أثناء تصفير النقاط: " + error.message);
            return;
        }

        localStorage.removeItem('amr_leaderboard_cache_v1');
        if (typeof fetchAdminGrades === 'function') await fetchAdminGrades();
        alert("✅ تم تصفير نقاط الطالب وحذفه من لوحة الشرف بنجاح!");
    };


        // ================= رسم الأشكال والمعادلات كخطوط SVG خفيفة وواضحة =================
    const origFetchSvg = window.fetch;
    window.fetch = async function (url, options) {
        if (typeof url === 'string' && url.includes('googleapis.com') && options && options.body) {
            try {
                const bodyObj = JSON.parse(options.body);
                const part0 = bodyObj.contents?.[0]?.parts?.[0];
                if (part0?.text) {
                    part0.text += `\n\nتنبيه هام للرسومات والمعادلات: إذا كان السؤال يحتوي على رسمة (خلية جلفانية، منحنى بياني، جهاز تحضير، أو معادلة كيميائية معقدة)، لا تقص صورة؛ بل أرجع في حقل "svg_code" كود SVG نظيف وواضح بخلفية بيضاء وخطوط سوداء وزرقاء واضحة (عرض 320 وارتفاع 200) يوضح الرسمة أو المنحنى بدقة مع كتابة البيانات عليه بوضوح. وإذا لم توجد رسمة اجعل "svg_code": null.`;
                    options.body = JSON.stringify(bodyObj);
                }

                const response = await origFetchSvg.apply(this, arguments);
                const cloned = response.clone();
                const resJson = await cloned.json();

                if (response.ok && resJson.candidates?.[0]?.content?.parts?.[0]?.text) {
                    let rawText = resJson.candidates[0].content.parts[0].text.replace(/```json|```/g, '').trim();
                    const parsed = JSON.parse(rawText);

                    if (Array.isArray(parsed)) {
                        setTimeout(() => {
                            const startIdx = draftQuestions.length - parsed.length;
                            for (let i = 0; i < parsed.length; i++) {
                                const qTarget = draftQuestions[startIdx + i];
                                if (qTarget && parsed[i].svg_code && parsed[i].svg_code.includes('<svg')) {
                                    // تحويل كود الـ SVG إلى صورة خفيفة جداً (أقل من 2 كيلوبايت) لتعمل في نفس مكان الصورة
                                    const svgBlob = new Blob([parsed[i].svg_code], { type: 'image/svg+xml;charset=utf-8' });
                                    const reader = new FileReader();
                                    reader.onload = function (ev) {
                                        qTarget.image = ev.target.result;
                                        qTarget.manual_diagram = true;
                                        if (typeof renderAIDraftPreview === 'function') renderAIDraftPreview();
                                    };
                                    reader.readAsDataURL(svgBlob);
                                }
                            }
                        }, 250);
                    }
                }
                return response;
            } catch { }
        }
        return origFetchSvg.apply(this, arguments);
    };


})();

