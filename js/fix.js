(function () {
    // 1. مسح كاش الامتحانات القديم فوراً لإجبار المنصة على جلب الأسئلة الجديدة
    localStorage.removeItem('amr_smart_lessons_cache_v3');
    localStorage.removeItem('amr_exam_reviews_cache');

    // 2. دالة مضمونة 100% لفتح نافذة الامتحان مباشرة من قاعدة البيانات
    window.forceOpenExamNow = async function (examId) {
        if (!currentStudent) {
            alert("يرجى تسجيل الدخول بحسابك أولاً!");
            if (typeof openAuthModal === 'function') openAuthModal();
            return;
        }

        const { data: examData, error } = await db.from('exams').select('*').eq('id', examId).single();
        if (error || !examData || !Array.isArray(examData.questions) || examData.questions.length === 0) {
            alert("تنبيه: هذا الامتحان فارغ في قاعدة البيانات! يرجى حذفه من لوحة التحكم وإضافة امتحان جديد به أسئلة.");
            return;
        }

        // تحديث المصفوفة في الذاكرة وفتح الامتحان فوراً
        if (Array.isArray(allExams)) {
            const idx = allExams.findIndex(e => Number(e.id) === Number(examId));
            if (idx !== -1) allExams[idx] = examData;
            else allExams.push(examData);
        }

        activeExam = examData;
        currentQIndex = 0;
        studentAnswers = {};

        document.getElementById('activeExamTitle').innerText = activeExam.title;
        document.getElementById('examResultStage').style.display = 'none';
        document.getElementById('singleQuestionStage').style.display = 'block';
        document.getElementById('questionNavBar').style.display = 'flex';
        document.querySelector('.exam-footer-controls').style.display = 'flex';

        if (examTimer) clearInterval(examTimer);
        const timerBadge = document.getElementById('examTimerBadge');
        if (Number(activeExam.duration) === 0) {
            timerBadge.innerText = "الوقت: مفتوح بدون حد زمني";
            timerBadge.style.color = "var(--success)";
        } else {
            let totalSeconds = Number(activeExam.duration) * 60;
            timerBadge.style.color = "var(--danger)";
            examTimer = setInterval(() => {
                totalSeconds--;
                const mins = Math.floor(totalSeconds / 60);
                const secs = totalSeconds % 60;
                timerBadge.innerText = `الوقت المتبقي: ${mins}:${secs < 10 ? '0' + secs : secs}`;
                if (totalSeconds <= 0) {
                    clearInterval(examTimer);
                    if (typeof finalizeExamSubmission === 'function') finalizeExamSubmission();
                }
            }, 1000);
        }

        if (typeof renderQuestionNavigator === 'function') renderQuestionNavigator();
        if (typeof renderSingleQuestion === 'function') renderSingleQuestion();
        document.getElementById('examTakingModal').style.display = 'flex';
    };

    // 3. ربط كل أزرار الامتحانات بالدالة المضمونة مع الحفاظ على الانتظار العشوائي (2-15 ثانية)
    setInterval(function () {
        document.querySelectorAll('button[onclick*="startExamSession"]').forEach(btn => {
            const attr = btn.getAttribute('onclick') || '';
            const m = attr.match(/startExamSession\(\s*(\d+)\s*,\s*(true|false)\s*\)/);
            if (!m) return;
            const examId = Number(m[1]);
            const canAccess = m[2] === 'true';

            btn.removeAttribute('onclick');
            btn.onclick = async function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (!canAccess) {
                    document.getElementById('paymentModal').style.display = 'flex';
                    return;
                }
                const oldHtml = btn.innerHTML;
                btn.disabled = true;
                btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> جاري التحقق...`;

                const waitMs = (Math.floor(Math.random() * 14) + 2) * 1000;
                await new Promise(r => setTimeout(r, waitMs));

                btn.disabled = false;
                btn.innerHTML = oldHtml;
                await window.forceOpenExamNow(examId);
            };
        });
    }, 300);
})();
