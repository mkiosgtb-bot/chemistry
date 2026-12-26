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

    // 1. الفتح الفوري في الثانية الأولى عند الهدوء، والانتقال لتوزيع الضغط تلقائياً عند الزحام فقط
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

        // محاولة فورية في الثانية الأولى (بمهلة 2.5 ثانية) طالما السيرفر غير مزدحم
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

        // إذا تأخر السيرفر (وجود ضغط حقيقي) -> تفعيل رسالة التجهيز وتوزيع الضغط حتى دقيقتين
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

    // 2. فك تشفير الروابط لحظة التشغيل فقط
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
    // 3. حفظ إجابات الطالب ووقت انتهاء الامتحان الفعلي (endTime)
    function saveLiveExamState(customEndTime = null) {
        if (!activeExam || !currentStudent) return;
        sessionStorage.setItem(EXAM_TAB_SESSION, '1');
        const prev = JSON.parse(localStorage.getItem(EXAM_BACKUP_KEY) || '{}');
        let endTime = customEndTime || prev.endTime || null;

        // تثبيت وقت الانتهاء بالساعة والدقيقة والثانية عند أول دخول للامتحان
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
        const pending = JSON.parse(localStorage.getItem(PENDING_SYNC_KEY) || 'null');
        if (pending && Number(pending.exam_id) === Number(examId)) {
            await sendGradeAndWipeMobile(pending, null);
            alert(`تم رصد درجتك (${pending.score} من ${pending.total}) بنجاح.`);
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

    // 4. تسليم الامتحان بتأخير عشوائي + مسح الدرجة من الموبايل فور الاستلام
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

            // مسح الدرجة نهائياً من الموبايل فور تأكيد الاستلام في السيرفر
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

    // زر الخروج (×) يسلم الامتحان فوراً
    window.confirmExitExam = function () {
        if (document.getElementById('examResultStage').style.display === 'block') {
            closeModal('examTakingModal');
            return;
        }
        if (confirm("تحذير: الخروج من الامتحان يُنهيه فوراً ويُسلّم إجاباتك الحالية! هل تريد الخروج؟")) {
            finalizeExamSubmission();
        }
    };

    // 5. الفحص الفوري المباشر (تمييز Refresh واستكمال العداد التنازلي عن إغلاق التاب)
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
                // حالة Refresh في نفس التاب: استرجاع الامتحان والإجابات والعداد التنازلي من نفس الثانية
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
                // حالة إغلاق التاب أو الخروج: تسليم فوري للدرجة على ما حله ومسحها من الموبايل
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
})();
