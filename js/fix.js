(function () {
    // 1. دالة فتح الامتحان مع تفعيل الحماية الكاملة (منع الإعادة + حفظ الجلسة للريفريش والخروج)
    window.forceOpenExamNow = async function (examId) {
        if (!currentStudent) {
            alert("يرجى تسجيل الدخول بحسابك أولاً!");
            if (typeof openAuthModal === 'function') openAuthModal();
            return;
        }

        // الحتة الأولى: التأكد إن الطالب ممتحنش الامتحان ده قبل كده
        const { data: prevGrade } = await db.from('grades')
            .select('*')
            .eq('student_id', currentStudent.id)
            .eq('exam_id', examId)
            .maybeSingle();

        if (prevGrade && !prevGrade.allow_retake) {
            alert(`لقد قمت بأداء هذا الامتحان مسبقاً ودرجتك (${prevGrade.score} من ${prevGrade.total}) مسجلة عند المستر.`);
            return;
        }

        // جلب بيانات الامتحان من قاعدة البيانات
        const { data: examData, error } = await db.from('exams').select('*').eq('id', examId).single();
        if (error || !examData || !Array.isArray(examData.questions) || examData.questions.length === 0) {
            alert("هذا الامتحان لا يحتوي على أسئلة حالياً.");
            return;
        }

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
        let endTime = null;

        if (Number(activeExam.duration) === 0) {
            timerBadge.innerText = "الوقت: مفتوح بدون حد زمني";
            timerBadge.style.color = "var(--success)";
        } else {
            let totalSeconds = Number(activeExam.duration) * 60;
            endTime = Date.now() + totalSeconds * 1000;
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

        // الحتة التانية: حفظ حالة الامتحان في الذاكرة لحمايته من الريفريش والخروج المفاجئ
        sessionStorage.setItem('amr_exam_active_tab', '1');
        localStorage.setItem('amr_exam_live_backup', JSON.stringify({
            exam: activeExam,
            answers: studentAnswers,
            qIndex: currentQIndex,
            student: currentStudent,
            endTime: endTime
        }));

        if (typeof renderQuestionNavigator === 'function') renderQuestionNavigator();
        if (typeof renderSingleQuestion === 'function') renderSingleQuestion();
        document.getElementById('examTakingModal').style.display = 'flex';
    };

    // 2. ربط أزرار الامتحانات مع الحفاظ على الانتظار العشوائي (2-15 ثانية)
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
