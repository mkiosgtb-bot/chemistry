(function () {
    // تشغيل نظام التحمل العالي في واجهة الطالب فقط (وليس في لوحة التحكم)
    if (!document.getElementById('lessonsGrid')) return;

    const CACHE_KEY = 'amr_smart_lessons_cache_v2';
    const EXAM_BACKUP_KEY = 'amr_exam_live_backup';
    const EXAM_TAB_SESSION = 'amr_exam_active_tab';
    const PENDING_SYNC_KEY = 'amr_exam_pending_sync';

    // دوال مساعدة للتأخير العشوائي والتشفير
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

    // 1. اعتراض دالة جلب المحتوى الأصلية (fetchPlatformContent) لمنع الضغط اللحظي
    window.fetchPlatformContent = async function () {
        const loader = document.getElementById('lessonsLoader');
        const cachedRaw = localStorage.getItem(CACHE_KEY);

        if (cachedRaw) {
            // السيناريو الأول: الكاش موجود -> عرض فوري في 0 ثانية
            try {
                const cached = JSON.parse(cachedRaw);
                allPackages = cached.packages || [];
                allLessons = cached.lessons || [];
                allExams = cached.exams || [];

                if (loader) loader.style.display = 'none';
                if (currentStudent && !selectedTrackFilter) selectedTrackFilter = currentStudent.track;
                renderPackagesAndLessons();

                // فحص خفيف في الخلفية (1 إلى 120 ثانية) لالتقاط أي إضافة أو حذف قام به المستر
                setTimeout(async () => {
                    try {
                        const [pRes, lRes, eRes] = await Promise.all([
                            db.from('packages').select('id'),
                            db.from('lessons').select('id'),
                            db.from('exams').select('id')
                        ]);
                        const pIds = (pRes.data || []).map(x => x.id).join(',');
                        const lIds = (lRes.data || []).map(x => x.id).join(',');
                        const eIds = (eRes.data || []).map(x => x.id).join(',');

                        // إذا زاد العدد أو نقص (المستر أضاف أو مسح فيديو/باكدج/امتحان) نحدث الكاش
                        if (pIds !== cached.pIds || lIds !== cached.lIds || eIds !== cached.eIds) {
                            await syncAndEncryptContentToCache();
                        }
                    } catch (e) { /* تجاهل أخطاء الشبكة الخلفية */ }
                }, randDelay(1, 120));
                return;
            } catch (e) {
                localStorage.removeItem(CACHE_KEY);
            }
        }

        // السيناريو الثاني: طالب جديد بدون كاش -> رسالة مطمئنة + تأخير عشوائي 1 إلى 120 ثانية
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
        const [pkgRes, lessonsRes, examsRes] = await Promise.all([
            db.from('packages').select('*').order('created_at', { ascending: true }),
            db.from('lessons').select('*').order('created_at', { ascending: true }),
            db.from('exams').select('*').order('created_at', { ascending: true })
        ]);

        allPackages = pkgRes.data || [];
        allLessons = (lessonsRes.data || []).map(l => ({
            ...l,
            video_url: encUrl(l.video_url),
            pdf_url: encUrl(l.pdf_url)
        }));
        allExams = examsRes.data || [];

        localStorage.setItem(CACHE_KEY, JSON.stringify({
            packages: allPackages,
            lessons: allLessons,
            exams: allExams,
            pIds: allPackages.map(x => x.id).join(','),
            lIds: allLessons.map(x => x.id).join(','),
            eIds: allExams.map(x => x.id).join(',')
        }));

        if (currentStudent && !selectedTrackFilter) selectedTrackFilter = currentStudent.track;
        renderPackagesAndLessons();
    }

    // 2. فك تشفير الروابط لحظة التشغيل فقط دون تغيير دالة المشغل الأصلية
    const origOpenSmartVideo = window.openSmartVideo;
    window.openSmartVideo = function (lessonId, canAccess) {
        const lesson = allLessons.find(l => Number(l.id) === Number(lessonId));
        if (lesson && lesson.video_url && lesson.video_url.startsWith('ENC_')) {
            const plainUrl = decUrl(lesson.video_url);
            const tempLesson = { ...lesson, video_url: plainUrl };
            const idx = allLessons.findIndex(l => Number(l.id) === Number(lessonId));
            allLessons[idx] = tempLesson;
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

    // 3. حفظ إجابات الامتحان محلياً أثناء الحل
    const origSelectAnswer = window.selectQuestionAnswer;
    window.selectQuestionAnswer = function (optIdx) {
        origSelectAnswer(optIdx);
        saveLiveExamState();
    };

    const origJumpToQ = window.jumpToQuestion;
    window.jumpToQuestion = function (idx) {
        origJumpToQ(idx);
        saveLiveExamState();
    };

    function saveLiveExamState() {
        if (!activeExam || !currentStudent) return;
        sessionStorage.setItem(EXAM_TAB_SESSION, '1');
        localStorage.setItem(EXAM_BACKUP_KEY, JSON.stringify({
            exam: activeExam,
            answers: studentAnswers,
            qIndex: currentQIndex,
            student: currentStudent
        }));
    }
    // تغليف بدء الامتحان لإضافة فحص الدرجات المعلقة وتفعيل المراقبة
    const origStartExam = window.startExamSession;
    window.startExamSession = async function (examId, canAccess) {
        const pending = JSON.parse(localStorage.getItem(PENDING_SYNC_KEY) || 'null');
        if (pending && Number(pending.exam_id) === Number(examId)) {
            alert("جاري إرسال إجاباتك المسجلة وتأكيد الدرجة من السيرفر... انتظر لحظات.");
            await new Promise(r => setTimeout(r, randDelay(1, 60)));
            await sendGradeAndWipeMobile(pending, null);
            alert(`تم رصد درجتك (${pending.score} من ${pending.total}) بنجاح.`);
            return;
        }

        await origStartExam(examId, canAccess);
        if (document.getElementById('examTakingModal').style.display === 'flex') {
            saveLiveExamState();
        }
    };

    // 4. توزيع تسليم الامتحان (5 إلى 300 ثانية) + مسح الدرجة تماماً من الموبايل فور الاستلام
    window.finalizeExamSubmission = async function () {
        if (examTimer) clearInterval(examTimer);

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

        // مسح حالة الامتحان النشط فوراً وحفظها مؤقتاً لحين تأكيد الإرسال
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

        // تأخير عشوائي 5 إلى 300 ثانية (5 دقائق) لإرسال الدرجة ثم مسحها نهائياً من الموبايل
        setTimeout(async () => {
            await sendGradeAndWipeMobile(payload, reviewHtml);
        }, randDelay(5, 300));
    };

    async function sendGradeAndWipeMobile(payload, reviewHtml) {
        await db.from('grades').delete().eq('student_id', payload.student_id).eq('exam_id', payload.exam_id);
        const { error } = await db.from('grades').insert([payload]);

        if (!error) {
            // مسح الدرجة وبيانات الامتحان نهائياً من الموبايل بمجرد استلام السيرفر لها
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

    // 5. فحص عند تحميل الصفحة: التمييز بين Refresh (استكمال) والخروج (تسليم فوري)
    window.addEventListener('DOMContentLoaded', () => {
        const pendingRaw = localStorage.getItem(PENDING_SYNC_KEY);
        if (pendingRaw) {
            const pending = JSON.parse(pendingRaw);
            setTimeout(() => sendGradeAndWipeMobile(pending, null), randDelay(2, 60));
        }

        const backupRaw = localStorage.getItem(EXAM_BACKUP_KEY);
        if (!backupRaw) return;

        const backup = JSON.parse(backupRaw);
        const isRefresh = sessionStorage.getItem(EXAM_TAB_SESSION) === '1';

        if (isRefresh) {
            // حالة Refresh في نفس التاب: استرجاع الامتحان والإجابات تلقائياً بصمت
            setTimeout(() => {
                activeExam = backup.exam;
                studentAnswers = backup.answers || {};
                currentQIndex = backup.qIndex || 0;
                document.getElementById('activeExamTitle').innerText = activeExam.title;
                document.getElementById('examResultStage').style.display = 'none';
                document.getElementById('singleQuestionStage').style.display = 'block';
                document.getElementById('questionNavBar').style.display = 'flex';
                document.querySelector('.exam-footer-controls').style.display = 'flex';
                renderQuestionNavigator();
                renderSingleQuestion();
                document.getElementById('examTakingModal').style.display = 'flex';
            }, 300);
        } else {
            // حالة الخروج وإغلاق التاب: حساب الدرجة على ما حله وتسليمها ومسحها من الموبايل
            let score = 0;
            (backup.exam.questions || []).forEach((qObj, idx) => {
                if (backup.answers[idx] !== undefined && Number(backup.answers[idx]) === Number(qObj.correct)) {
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
    });
})();
