(function () {
    if (!document.getElementById('lessonsGrid')) return;

    const CACHE_KEY = 'amr_smart_lessons_cache_v3';
    const EXAM_BACKUP_KEY = 'amr_exam_live_backup';
    const EXAM_TAB_SESSION = 'amr_exam_active_tab';
    const PENDING_SYNC_KEY = 'amr_exam_pending_sync';

    const randDelay = (minSec, maxSec) => (Math.floor(Math.random() * (maxSec - minSec + 1)) + minSec) * 1000;

    function encUrl(str) {
        if (!str || str.startsWith('ENC_')) return str || '';
        try { return 'ENC_' + btoa(unescape(encodeURIComponent(str.split('').reverse().join('')))); }
        catch { return str; }
    }

    function decUrl(str) {
        if (!str || !str.startsWith('ENC_')) return str || '';
        try { return decodeURIComponent(escape(atob(str.slice(4)))).split('').reverse().join(''); }
        catch { return str; }
    }

    window.fetchPlatformContent = async function () {
        const loader = document.getElementById('lessonsLoader');
        const cachedRaw = localStorage.getItem(CACHE_KEY);

        if (cachedRaw) {
            try {
                const cached = JSON.parse(cachedRaw);
                allPackages = cached.packages || [];
                allLessons = cached.lessons || [];
                allExams = cached.exams || [];

                if (loader) loader.style.display = 'none';
                if (currentStudent && !selectedTrackFilter) selectedTrackFilter = currentStudent.track;
                renderPackagesAndLessons();

                setTimeout(async () => {
                    try {
                        const [pRes, lRes, eRes] = await Promise.all([
                            db.from('packages').select('id'),
                            db.from('lessons').select('id'),
                            db.from('exams').select('id')
                        ]);
                        if (pRes.error || lRes.error || eRes.error) return;
                        const sig = [
                            (pRes.data || []).map(x => x.id).join(','),
                            (lRes.data || []).map(x => x.id).join(','),
                            (eRes.data || []).map(x => x.id).join(',')
                        ].join('|');

                        if (sig !== cached.sig) {
                            await syncAndEncryptContentToCache();
                        }
                    } catch { }
                }, randDelay(5, 60));
                return;
            } catch {
                localStorage.removeItem(CACHE_KEY);
            }
        }

        if (loader) {
            loader.style.display = 'block';
            loader.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري تحميل الحصص...`;
        }

        let loadedFast = false;
        await Promise.race([
            syncAndEncryptContentToCache().then(() => { loadedFast = true; }).catch(() => {}),
            new Promise(r => setTimeout(r, 2500))
        ]);

        if (loadedFast) {
            if (loader) loader.style.display = 'none';
            return;
        }

        if (loader) {
            loader.style.display = 'block';
            loader.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري تجهيز قاعة المحاضرات... قد يستغرق الأمر من دقيقة إلى دقيقتين بسبب ضغط الدخول`;
        }

        setTimeout(async () => {
            await syncAndEncryptContentToCache();
            if (loader) loader.style.display = 'none';
        }, randDelay(1, 120));
    };

    async function syncAndEncryptContentToCache() {
        try {
            const [pkgRes, lessonsRes, examsRes] = await Promise.all([
                db.from('packages').select('*').order('created_at', { ascending: true }),
                db.from('lessons').select('*').order('created_at', { ascending: true }),
                db.from('exams').select('*').order('created_at', { ascending: true })
            ]);
            if (pkgRes.error || lessonsRes.error || examsRes.error) return;

            allPackages = pkgRes.data || [];
            allLessons = (lessonsRes.data || []).map(l => ({
                ...l,
                video_url: encUrl(l.video_url),
                pdf_url: encUrl(l.pdf_url)
            }));
            allExams = examsRes.data || [];

            const sig = [
                allPackages.map(x => x.id).join(','),
                allLessons.map(x => x.id).join(','),
                allExams.map(x => x.id).join(',')
            ].join('|');

            localStorage.setItem(CACHE_KEY, JSON.stringify({
                packages: allPackages,
                lessons: allLessons,
                exams: allExams,
                sig
            }));

            if (currentStudent && !selectedTrackFilter) selectedTrackFilter = currentStudent.track;
            renderPackagesAndLessons();
        } catch { }
    }

    const origOpenSmartVideo = window.openSmartVideo;
    window.openSmartVideo = function (lessonId, canAccess) {
        const lesson = allLessons.find(l => Number(l.id) === Number(lessonId));
        if (lesson && lesson.video_url && lesson.video_url.startsWith('ENC_')) {
            const idx = allLessons.findIndex(l => Number(l.id) === Number(lessonId));
            allLessons[idx] = { ...lesson, video_url: decUrl(lesson.video_url) };
            origOpenSmartVideo(lessonId, canAccess);
            allLessons[idx] = lesson;
            return;
        }
        origOpenSmartVideo(lessonId, canAccess);
    };

    const origOpenPdfLink = window.openPdfLink;
    window.openPdfLink = function (url, canAccess) {
        origOpenPdfLink(decUrl(url), canAccess);
    };
    function saveLiveExamState(customEndTime = null) {
        if (!activeExam || !currentStudent) return;
        sessionStorage.setItem(EXAM_TAB_SESSION, '1');
        const prev = JSON.parse(localStorage.getItem(EXAM_BACKUP_KEY) || '{}');
        let endTime = customEndTime || prev.endTime || null;

        if (!endTime && Number(activeExam.duration) > 0) {
            endTime = Date.now() + Number(activeExam.duration) * 60 * 1000;
        }

        localStorage.setItem(EXAM_BACKUP_KEY, JSON.stringify({
            exam: activeExam,
            answers: studentAnswers,
            qIndex: currentQIndex,
            student: currentStudent,
            endTime: endTime
        }));
    }

    document.addEventListener('change', (e) => {
        if (e.target && e.target.name === 'activeQOption') {
            setTimeout(() => saveLiveExamState(), 50);
        }
    });

    const origStartExam = window.startExamSession;
    window.startExamSession = async function (examId, canAccess) {
        if (!canAccess) {
            document.getElementById('paymentModal').style.display = 'flex';
            return;
        }
        if (!currentStudent) {
            alert("يرجى تسجيل الدخول بحسابك أولاً ليتم حفظ درجتك وإرسالها للمستر!");
            openAuthModal();
            return;
        }

        const pending = JSON.parse(localStorage.getItem(PENDING_SYNC_KEY) || 'null');
        if (pending && Number(pending.exam_id) === Number(examId)) {
            await sendGradeAndWipeMobile(pending, null);
            showPreviousExamReview(examId, pending.score, pending.total);
            return;
        }

        const { data: prevGrade } = await db.from('grades')
            .select('*')
            .eq('student_id', currentStudent.id)
            .eq('exam_id', examId)
            .maybeSingle();

        if (prevGrade && !prevGrade.allow_retake) {
            showPreviousExamReview(examId, prevGrade.score, prevGrade.total);
            return;
        }

        await origStartExam(examId, canAccess);
        setTimeout(() => {
            if (document.getElementById('examTakingModal').style.display === 'flex' && activeExam) {
                const endTime = Number(activeExam.duration) > 0 ? Date.now() + Number(activeExam.duration) * 60 * 1000 : null;
                saveLiveExamState(endTime);
            }
        }, 150);
    };

    async function showPreviousExamReview(examId, score, total) {
        let examObj = allExams.find(e => Number(e.id) === Number(examId));
        if (!examObj || !Array.isArray(examObj.questions) || examObj.questions.length === 0) {
            const { data } = await db.from('exams').select('*').eq('id', examId).single();
            examObj = data;
        }

        const optLetters = ['أ', 'ب', 'ج', 'د'];
        let reviewHtml = '';

        if (examObj && Array.isArray(examObj.questions)) {
            examObj.questions.forEach((qObj, idx) => {
                const optionsList = qObj.options || ['أ', 'ب', 'ج', 'د'];
                const correctText = optionsList[qObj.correct] !== optLetters[qObj.correct]
                    ? `(${optLetters[qObj.correct]}) ${optionsList[qObj.correct]}`
                    : `(${optLetters[qObj.correct]})`;

                reviewHtml += `
                    <div style="padding: 12px; border-right: 3px solid var(--cyan); background: var(--bg-input); margin-bottom: 10px; border-radius: 8px;">
                        <strong>سؤال ${idx + 1}: ${qObj.q || ''}</strong><br>
                        <span style="color: var(--success); font-size: 0.9rem;">
                            ✓ الإجابة الصحيحة: ${correctText}
                        </span>
                        ${qObj.explanation ? `
                            <p style="color: var(--cyan); font-size: 0.88rem; margin-top: 6px;">
                                <i class="fa-solid fa-robot"></i> <strong>شرح الذكاء الاصطناعي:</strong> ${qObj.explanation}
                            </p>
                        ` : ''}
                    </div>
                `;
            });
        }

        document.getElementById('activeExamTitle').innerText = examObj ? examObj.title : 'مراجعة الامتحان';
        document.getElementById('examTimerBadge').innerText = 'تم تسليم الامتحان مسبقاً';
        document.getElementById('examTimerBadge').style.color = 'var(--success)';
        document.getElementById('singleQuestionStage').style.display = 'none';
        document.getElementById('questionNavBar').style.display = 'none';
        document.querySelector('.exam-footer-controls').style.display = 'none';

        const resStage = document.getElementById('examResultStage');
        resStage.style.display = 'block';
        resStage.innerHTML = `
            <div style="text-align: center; padding: 15px;">
                <h2 style="color: var(--gold);">نتيجتك المسجلة: ${score} من ${total}</h2>
                <p style="color: var(--text-muted); margin-bottom: 15px;">إليك مراجعة الأسئلة والإجابات الصحيحة مع شرح الذكاء الاصطناعي:</p>
            </div>
            ${reviewHtml}
            <button class="btn btn-gold btn-block" style="margin-top: 15px;" onclick="closeModal('examTakingModal')">إغلاق والعودة للمنصة</button>
        `;

        document.getElementById('examTakingModal').style.display = 'flex';
    }

    window.finalizeExamSubmission = async function () {
        if (examTimer) clearInterval(examTimer);
        if (!activeExam || !currentStudent) return;

        let score = 0;
        const optLetters = ['أ', 'ب', 'ج', 'د'];
        let reviewHtml = '';

        activeExam.questions.forEach((qObj, idx) => {
            const userAns = studentAnswers[idx];
            const isRight = userAns !== undefined && Number(userAns) === Number(qObj.correct);
            if (isRight) score++;

            const optionsList = qObj.options || ['أ', 'ب', 'ج', 'د'];
            const correctText = optionsList[qObj.correct] !== optLetters[qObj.correct]
                ? `(${optLetters[qObj.correct]}) ${optionsList[qObj.correct]}`
                : `(${optLetters[qObj.correct]})`;

            reviewHtml += `
                <div style="padding: 12px; border-right: 3px solid ${isRight ? 'var(--success)' : 'var(--danger)'}; background: var(--bg-input); margin-bottom: 10px; border-radius: 8px;">
                    <strong>سؤال ${idx + 1}: ${qObj.q || ''}</strong><br>
                    <span style="color: ${isRight ? 'var(--success)' : 'var(--danger)'}; font-size: 0.9rem;">
                        ${isRight ? '✓ إجابة صحيحة ' + correctText : '✗ إجابتك (' + (userAns !== undefined ? optLetters[userAns] : 'لم تُجب') + ') - الصحيح هو ' + correctText}
                    </span>
                    ${!isRight && qObj.explanation ? `
                        <p style="color: var(--cyan); font-size: 0.88rem; margin-top: 6px;">
                            <i class="fa-solid fa-robot"></i> <strong>شرح الذكاء الاصطناعي:</strong> ${qObj.explanation}
                        </p>
                    ` : ''}
                </div>
            `;
        });

        const payload = {
            student_id: currentStudent.id,
            student_name: currentStudent.name,
            student_phone: currentStudent.phone,
            exam_id: activeExam.id,
            exam_title: activeExam.title,
            score: score,
            total: activeExam.questions.length,
            allow_retake: false
        };

        sessionStorage.removeItem(EXAM_TAB_SESSION);
        localStorage.removeItem(EXAM_BACKUP_KEY);
        localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(payload));

        document.getElementById('singleQuestionStage').style.display = 'none';
        document.getElementById('questionNavBar').style.display = 'none';
        document.querySelector('.exam-footer-controls').style.display = 'none';

        const resStage = document.getElementById('examResultStage');
        resStage.style.display = 'block';
        resStage.innerHTML = `
            <div style="text-align: center; padding: 25px;">
                <i class="fa-solid fa-circle-check" style="font-size: 2.5rem; color: var(--success); margin-bottom: 12px;"></i>
                <h2 style="color: var(--gold);">تم استلام إجاباتك بنجاح وجارٍ رصد الدرجة...</h2>
                <p style="color: var(--text-muted); margin-top: 10px;">
                    يمكنك إغلاق الصفحة الآن بأمان أو البقاء فيها لحين ظهور النتيجة والشرح.
                </p>
            </div>
        `;

        setTimeout(async () => {
            await sendGradeAndWipeMobile(payload, reviewHtml);
        }, randDelay(5, 300));
    };
    async function sendGradeAndWipeMobile(payload, reviewHtml) {
        try {
            const delRes = await db.from('grades').delete().eq('student_id', payload.student_id).eq('exam_id', payload.exam_id);
            if (delRes.error) return false;

            const insRes = await db.from('grades').insert([payload]);
            if (insRes.error) return false;

            localStorage.removeItem(PENDING_SYNC_KEY);
            localStorage.removeItem(EXAM_BACKUP_KEY);

            const resStage = document.getElementById('examResultStage');
            if (resStage && document.getElementById('examTakingModal').style.display === 'flex' && reviewHtml) {
                resStage.innerHTML = `
                    <div style="text-align: center; padding: 15px;">
                        <h2 style="color: var(--gold);">نتيجتك النهائية: ${payload.score} من ${payload.total}</h2>
                        <p style="color: var(--text-muted); margin-bottom: 15px;">تم رصد درجتك وإرسالها بنجاح إلى لوحة تحكم مستر عمرو عمر.</p>
                    </div>
                    ${reviewHtml}
                    <button class="btn btn-gold btn-block" style="margin-top: 15px;" onclick="closeModal('examTakingModal')">إغلاق والعودة للمنصة</button>
                `;
            }
            return true;
        } catch {
            return false;
        }
    }

    window.confirmExitExam = function () {
        if (document.getElementById('examResultStage').style.display === 'block') {
            closeModal('examTakingModal');
            return;
        }
        if (confirm("تحذير: الخروج من الامتحان يُنهيه فوراً ويُسلّم إجاباتك الحالية! هل تريد الخروج؟")) {
            finalizeExamSubmission();
        }
    };

    function runBootAndExitRecovery() {
        const pendingRaw = localStorage.getItem(PENDING_SYNC_KEY);
        if (pendingRaw) {
            try {
                const pending = JSON.parse(pendingRaw);
                setTimeout(() => sendGradeAndWipeMobile(pending, null), randDelay(2, 60));
            } catch {
                localStorage.removeItem(PENDING_SYNC_KEY);
            }
        }

        const backupRaw = localStorage.getItem(EXAM_BACKUP_KEY);
        if (!backupRaw) return;

        try {
            const backup = JSON.parse(backupRaw);
            const isRefresh = sessionStorage.getItem(EXAM_TAB_SESSION) === '1';

            if (isRefresh) {
                setTimeout(() => {
                    activeExam = backup.exam;
                    studentAnswers = backup.answers || {};
                    currentQIndex = backup.qIndex || 0;
                    document.getElementById('activeExamTitle').innerText = activeExam.title;
                    document.getElementById('examResultStage').style.display = 'none';
                    document.getElementById('singleQuestionStage').style.display = 'block';
                    document.getElementById('questionNavBar').style.display = 'flex';
                    document.querySelector('.exam-footer-controls').style.display = 'flex';

                    if (examTimer) clearInterval(examTimer);
                    const timerBadge = document.getElementById('examTimerBadge');
                    if (backup.endTime) {
                        timerBadge.style.color = "var(--danger)";
                        const tick = () => {
                            const rem = Math.floor((backup.endTime - Date.now()) / 1000);
                            if (rem <= 0) {
                                clearInterval(examTimer);
                                finalizeExamSubmission();
                                return;
                            }
                            const m = Math.floor(rem / 60);
                            const s = rem % 60;
                            timerBadge.innerText = `الوقت المتبقي: ${m}:${s < 10 ? '0' + s : s}`;
                        };
                        tick();
                        examTimer = setInterval(tick, 1000);
                    } else {
                        timerBadge.innerText = "الوقت: مفتوح بدون حد زمني";
                        timerBadge.style.color = "var(--success)";
                    }

                    renderQuestionNavigator();
                    renderSingleQuestion();
                    document.getElementById('examTakingModal').style.display = 'flex';
                }, 250);
            } else {
                let score = 0;
                (backup.exam.questions || []).forEach((qObj, idx) => {
                    if (backup.answers && backup.answers[idx] !== undefined && Number(backup.answers[idx]) === Number(qObj.correct)) {
                        score++;
                    }
                });
                const payload = {
                    student_id: backup.student.id,
                    student_name: backup.student.name,
                    student_phone: backup.student.phone,
                    exam_id: backup.exam.id,
                    exam_title: backup.exam.title,
                    score: score,
                    total: backup.exam.questions.length,
                    allow_retake: false
                };
                localStorage.removeItem(EXAM_BACKUP_KEY);
                localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(payload));
                setTimeout(() => sendGradeAndWipeMobile(payload, null), randDelay(2, 60));
            }
        } catch {
            localStorage.removeItem(EXAM_BACKUP_KEY);
        }
    }

    runBootAndExitRecovery();
    window.addEventListener('pageshow', runBootAndExitRecovery);

    // حفظ مراجعة الامتحان مؤقتاً في الموبايل لمنع الضغط على السيرفر عند عودة آلاف الطلاب لمشاهدة الشرح
    const REVIEW_CACHE_KEY = 'amr_exam_reviews_cache';

    function getCachedReview(examId) {
        try {
            const all = JSON.parse(localStorage.getItem(REVIEW_CACHE_KEY) || '{}');
            return all[examId] || null;
        } catch { return null; }
    }

    function setCachedReview(examId, score, total) {
        try {
            const all = JSON.parse(localStorage.getItem(REVIEW_CACHE_KEY) || '{}');
            all[examId] = { score, total, savedAt: Date.now() };
            localStorage.setItem(REVIEW_CACHE_KEY, JSON.stringify(all));
        } catch { }
    }

    function clearCachedReview(examId) {
        try {
            const all = JSON.parse(localStorage.getItem(REVIEW_CACHE_KEY) || '{}');
            delete all[examId];
            localStorage.setItem(REVIEW_CACHE_KEY, JSON.stringify(all));
        } catch { }
    }

    // اعتراض الضغط على أزرار الامتحان في الصفحة بدون إرسال طلب فوري للسيرفر
    document.addEventListener('click', async function (e) {
        const btn = e.target.closest('button');
        if (!btn) return;

        const onclickAttr = btn.getAttribute('onclick') || '';
        const match = onclickAttr.match(/startExamSession\(\s*(\d+)\s*,\s*(true|false)\s*\)/);
        if (!match) return;

        const examId = Number(match[1]);
        const canAccess = match[2] === 'true';
        if (!canAccess || !currentStudent) return;

        e.preventDefault();
        e.stopImmediatePropagation();

        // 1. إذا كانت الدرجة لا تزال في طابور الإرسال -> نعرض الشرح فوراً من الكاش في 0 ثانية
        const pending = JSON.parse(localStorage.getItem(PENDING_SYNC_KEY) || 'null');
        if (pending && Number(pending.exam_id) === examId) {
            showPreviousExamReview(examId, pending.score, pending.total);
            return;
        }

        // 2. إذا كانت مراجعة الامتحان محفوظة في الموبايل -> نعرضها فوراً في 0 ثانية بدون أي طلب للسيرفر!
        const cachedRev = getCachedReview(examId);
        if (cachedRev) {
            showPreviousExamReview(examId, cachedRev.score, cachedRev.total);

            // فحص صامت في الخلفية بتأخير عشوائي (5 إلى 60 ثانية) للتأكد من عدم قيام المستر بعمل "إعادة امتحان"
            setTimeout(async () => {
                try {
                    const { data: srvGrade } = await db.from('grades')
                        .select('id, allow_retake')
                        .eq('student_id', currentStudent.id)
                        .eq('exam_id', examId)
                        .maybeSingle();

                    // إذا مسح المستر الدرجة أو فعّل الإعادة -> نمسح الكاش المحلي فوراً
                    if (!srvGrade || srvGrade.allow_retake) {
                        clearCachedReview(examId);
                    }
                } catch { }
            }, randDelay(5, 60));
            return;
        }

        // 3. إذا لم تكن محفوظة في الموبايل (طالب يفتح من جهاز آخر مثلاً) -> تأخير عشوائي خفيف (1-15 ثانية) لتوزيع الضغط
        btn.disabled = true;
        const oldHtml = btn.innerHTML;
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري التحقق...`;

        await new Promise(r => setTimeout(r, randDelay(1, 15)));

        try {
            const { data: prevGrade } = await db.from('grades')
                .select('*')
                .eq('student_id', currentStudent.id)
                .eq('exam_id', examId)
                .maybeSingle();

            btn.disabled = false;
            btn.innerHTML = oldHtml;

            if (prevGrade && !prevGrade.allow_retake) {
                setCachedReview(examId, prevGrade.score, prevGrade.total);
                showPreviousExamReview(examId, prevGrade.score, prevGrade.total);
            } else {
                origStartExam(examId, canAccess);
                setTimeout(() => {
                    if (document.getElementById('examTakingModal').style.display === 'flex' && activeExam) {
                        const endTime = Number(activeExam.duration) > 0 ? Date.now() + Number(activeExam.duration) * 60 * 1000 : null;
                        saveLiveExamState(endTime);
                    }
                }, 150);
            }
        } catch {
            btn.disabled = false;
            btn.innerHTML = oldHtml;
        }
    }, true);


        // إظهار إشعار خفيف للطالب عند نزول محتوى جديد (حصة أو امتحان شامل)
    function showUpdateToast(msg) {
        const old = document.getElementById('smartUpdateToast');
        if (old) old.remove();

        const toast = document.createElement('div');
        toast.id = 'smartUpdateToast';
        toast.style.cssText = 'position:fixed; bottom:20px; left:20px; background:var(--bg-card); border:1px solid var(--cyan); color:var(--text-main); padding:12px 18px; border-radius:12px; z-index:99999; box-shadow:0 10px 25px rgba(0,0,0,0.6); display:flex; align-items:center; gap:10px; font-size:0.9rem; font-weight:700;';
        toast.innerHTML = `<i class="fa-solid fa-bell" style="color:var(--gold);"></i> <span>${msg}</span>`;
        document.body.appendChild(toast);

        setTimeout(() => {
            if (toast) toast.remove();
        }, 5000);
    }

    // تحديث تلقائي للقائمة المفتوحة وإظهار الإشعار فور وصول الجديد
    const origRenderLessons = window.renderPackagesAndLessons;
    let firstRenderDone = false;
    window.renderPackagesAndLessons = function () {
        origRenderLessons();
        if (typeof renderComprehensiveExams === 'function' && document.getElementById('comprehensiveModal')?.style.display === 'flex') {
            renderComprehensiveExams();
        }
        if (firstRenderDone) {
            showUpdateToast('تم تحديث القائمة وإضافة أحدث الحصص والامتحانات!');
        }
        firstRenderDone = true;
    };

    
})();
