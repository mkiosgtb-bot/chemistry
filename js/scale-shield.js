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
                              }, randDelay(2, 15));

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
        }, randDelay(2, 20));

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


    // ================= لوحة الشرف ونظام النقاط الدائمة (لا تُمسح عند حذف الامتحان) =================
    const LEADERBOARD_CACHE_KEY = 'amr_leaderboard_cache_v1';
    const PT_OFFSET_LB = 1000000;

    function initLeaderboardFeature() {
        const navLinks = document.getElementById('navLinks');
        if (navLinks && !document.getElementById('navLeaderboardBtn')) {
            const compLink = Array.from(navLinks.querySelectorAll('a, button')).find(a => a.textContent.includes('الامتحانات الشاملة'));
            const link = document.createElement('a');
            link.id = 'navLeaderboardBtn';
            link.href = 'javascript:void(0)';
            if (compLink && compLink.className) link.className = compLink.className;
            link.style.cssText = 'display:inline-flex; align-items:center; gap:7px; padding:7px 15px; border-radius:50px; background:linear-gradient(135deg, rgba(234,179,8,0.18), rgba(234,179,8,0.05)); border:1px solid var(--gold); color:var(--gold); font-weight:700; font-size:0.9rem; text-decoration:none; transition:0.25s; box-shadow:0 2px 10px rgba(234,179,8,0.12);';
            link.onmouseover = () => { link.style.background = 'var(--gold)'; link.style.color = '#0f172a'; };
            link.onmouseout = () => { link.style.background = 'linear-gradient(135deg, rgba(234,179,8,0.18), rgba(234,179,8,0.05))'; link.style.color = 'var(--gold)'; };
            link.innerHTML = `<i class="fa-solid fa-trophy"></i> <span>لوحة الشرف</span>`;
            link.onclick = () => {
                if (typeof toggleMobileMenu === 'function') toggleMobileMenu(false);
                openLeaderboardModal();
            };
            if (compLink) compLink.insertAdjacentElement('afterend', link);
            else navLinks.prepend(link);
        }

        if (!document.getElementById('leaderboardModal')) {
            const modalHtml = `
                <div id="leaderboardModal" class="modal-overlay" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,0.8); z-index:99999; align-items:center; justify-content:center; padding:15px;">
                    <div class="modal-box" style="background:var(--bg-card); border:1px solid var(--gold); border-radius:16px; max-width:550px; width:100%; max-height:85vh; overflow-y:auto; padding:20px; position:relative;">
                        <button onclick="closeModal('leaderboardModal')" style="position:absolute; top:15px; left:15px; background:none; border:none; color:var(--text-muted); font-size:1.5rem; cursor:pointer;">&times;</button>
                        <h2 style="color:var(--gold); text-align:center; margin-bottom:6px;"><i class="fa-solid fa-trophy"></i> لوحة الشرف وأوائل المنصة</h2>
                        <p style="color:var(--text-muted); text-align:center; font-size:0.85rem; margin-bottom:15px;">كل إجابة صحيحة في الامتحانات تمنحك نقطتين (2 نقطة) وتظل محفوظة في رصيدك</p>
                        
                        <select id="lbTrackFilter" onchange="renderLeaderboardList()" style="width:100%; padding:10px; border-radius:10px; background:var(--bg-input); color:var(--text-main); border:1px solid var(--border); margin-bottom:15px;">
                            <option value="ALL">جميع الصفوف والمسارات</option>
                            <option value="1-sec">الصف الأول الثانوي (عام)</option>
                            <option value="2-gen">تانية ثانوي - ثانوية عامة</option>
                            <option value="2-bac">تانية ثانوي - بكالوريا مصرية</option>
                            <option value="3-gen">تالتة ثانوي - ثانوية عامة</option>
                            <option value="3-bac">تالتة ثانوي - بكالوريا مصرية</option>
                        </select>

                        <div id="leaderboardListContainer"></div>
                    </div>
                </div>
            `;
            document.body.insertAdjacentHTML('beforeend', modalHtml);
        }
    }

    window.openLeaderboardModal = async function () {
        const modal = document.getElementById('leaderboardModal');
        const container = document.getElementById('leaderboardListContainer');
        if (!modal || !container) return;

        // عرض جميع الصفوف افتراضياً لكي يظهر اسمك فوراً بعد الامتحان
        const sel = document.getElementById('lbTrackFilter');
        if (sel) sel.value = 'ALL';

        modal.style.display = 'flex';
        container.innerHTML = `<p style="text-align:center; color:var(--gold); padding:20px;"><i class="fa-solid fa-spinner fa-spin"></i> جاري تحميل ترتيب الأوائل...</p>`;

        try {
            const cachedRaw = localStorage.getItem(LEADERBOARD_CACHE_KEY);
            if (cachedRaw) {
                const cached = JSON.parse(cachedRaw);
                // لا تستخدم الكاش إلا لو كان فيه بيانات فعلاً (أكبر من 0) ولم يمر عليه 10 دقائق
                if (Date.now() - cached.time < 10 * 60 * 1000 && Array.isArray(cached.data) && cached.data.length > 0) {
                    window._lbRankedData = cached.data;
                    renderLeaderboardList();
                    return;
                }
            }
        } catch { }

        try {
            const [stRes, grRes] = await Promise.all([
                db.from('students').select('id, name, track, unlocked_packages'),
                db.from('grades').select('student_id, student_name, score')
            ]);

            const gradesSum = {};
            const gradeNames = {};
            (grRes.data || []).forEach(g => {
                gradesSum[g.student_id] = (gradesSum[g.student_id] || 0) + (Number(g.score) || 0) * 2;
                if (g.student_name) gradeNames[g.student_id] = g.student_name;
            });

            const ranked = [];
            const seenIds = new Set();

            (stRes.data || []).forEach(s => {
                seenIds.add(s.id);
                const arr = Array.isArray(s.unlocked_packages) ? s.unlocked_packages : [];
                const ptTag = arr.find(v => Number(v) >= PT_OFFSET_LB);
                const savedPts = ptTag ? Number(ptTag) - PT_OFFSET_LB : 0;
                const finalPts = Math.max(savedPts, gradesSum[s.id] || 0);

                if (finalPts > 0) {
                    ranked.push({
                        id: s.id,
                        name: s.name || gradeNames[s.id] || 'طالب',
                        track: s.track || 'ALL',
                        points: finalPts
                    });
                }
            });

            // إضافة أي طالب له درجة في grades حتى لو لم يُجلب من students
            Object.keys(gradesSum).forEach(sid => {
                if (!seenIds.has(Number(sid)) && gradesSum[sid] > 0) {
                    ranked.push({
                        id: Number(sid),
                        name: gradeNames[sid] || 'طالب',
                        track: 'ALL',
                        points: gradesSum[sid]
                    });
                }
            });

            ranked.sort((a, b) => b.points - a.points);
            window._lbRankedData = ranked;

            if (ranked.length > 0) {
                try {
                    localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify({
                        time: Date.now(),
                        data: ranked
                    }));
                } catch { }
            }

            renderLeaderboardList();
        } catch {
            container.innerHTML = `<p style="text-align:center; color:var(--danger); padding:15px;">تعذر تحميل لوحة الشرف حالياً، حاول مرة أخرى.</p>`;
        }
    };


    window.renderLeaderboardList = function () {
        const container = document.getElementById('leaderboardListContainer');
        const filter = document.getElementById('lbTrackFilter')?.value || 'ALL';
        const allData = window._lbRankedData || [];

        const filtered = filter === 'ALL' ? allData : allData.filter(item => item.track === filter);
        const topList = filtered.slice(0, 20);

        if (topList.length === 0) {
            container.innerHTML = `<p style="text-align:center; color:var(--text-muted); padding:20px;">لا توجد نقاط مسجلة في هذا المسار حتى الآن. كن أول المتصدرين!</p>`;
            return;
        }

        const medals = ['🥇', '🥈', '🥉'];
        container.innerHTML = topList.map((st, idx) => {
            const isMe = currentStudent && Number(currentStudent.id) === Number(st.id);
            const rankBadge = idx < 3 ? `<span style="font-size:1.3rem;">${medals[idx]}</span>` : `<strong style="color:var(--cyan); width:26px; display:inline-block; text-align:center;">#${idx + 1}</strong>`;
            return `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 14px; margin-bottom:8px; border-radius:10px; background:${isMe ? 'rgba(234,179,8,0.15)' : 'var(--bg-input)'}; border:1px solid ${isMe ? 'var(--gold)' : 'transparent'};">
                    <div style="display:flex; align-items:center; gap:10px;">
                        ${rankBadge}
                        <div>
                            <strong style="color:var(--text-main); display:block;">${st.name} ${isMe ? '<span class="badge badge-gold" style="font-size:0.7rem;">أنت</span>' : ''}</strong>
                            <span style="font-size:0.75rem; color:var(--text-muted);">${trackLabels[st.track] || ''}</span>
                        </div>
                    </div>
                    <span class="badge badge-success" style="font-size:0.9rem; padding:6px 12px;">${st.points} نقطة</span>
                </div>
            `;
        }).join('');
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initLeaderboardFeature);
    } else {
        initLeaderboardFeature();
    }


    
})();

