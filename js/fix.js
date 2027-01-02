(function () {
    function calcScoreNow() {
        let s = 0;
        if (!activeExam || !Array.isArray(activeExam.questions)) return 0;
        activeExam.questions.forEach((qObj, idx) => {
            if (studentAnswers[idx] !== undefined && Number(studentAnswers[idx]) === Number(qObj.correct)) {
                s++;
            }
        });
        return s;
    }

    // تحديث الدرجة في قاعدة البيانات فوراً مع كل إجابة
    async function syncGradeLive() {
        if (!activeExam || !currentStudent) return;
        const score = calcScoreNow();
        try {
            await db.from('grades')
                .update({ score: score, total: activeExam.questions.length, allow_retake: false })
                .eq('student_id', currentStudent.id)
                .eq('exam_id', activeExam.id);
        } catch {}
    }

    // مراقبة اختيار أي إجابة لحفظ الدرجة والنسخة الاحتياطية فوراً
    document.addEventListener('change', function (e) {
        if (e.target && e.target.name === 'activeQOption' && activeExam && currentStudent) {
            const prev = JSON.parse(localStorage.getItem('amr_exam_live_backup') || '{}');
            localStorage.setItem('amr_exam_live_backup', JSON.stringify({
                exam: activeExam,
                answers: studentAnswers,
                qIndex: currentQIndex,
                student: currentStudent,
                endTime: prev.endTime || null
            }));
            syncGradeLive();
        }
    });

    // 1. عند الضغط على زرار الخروج (X) في نافذة الامتحان
    window.confirmExitExam = async function () {
        if (document.getElementById('examResultStage').style.display === 'block') {
            closeModal('examTakingModal');
            return;
        }
        if (confirm("تحذير: الخروج من الامتحان يُنهيه فوراً ويُسلّم إجاباتك الحالية! هل تريد الخروج؟")) {
            if (examTimer) clearInterval(examTimer);
            await syncGradeLive();
            const score = calcScoreNow();
            const total = activeExam.questions.length;
            localStorage.removeItem('amr_exam_live_backup');
            activeExam = null;
            closeModal('examTakingModal');
            alert(`تم إنهاء الامتحان وتسليم درجتك (${score} من ${total}) بنجاح.`);
        }
    };

    // 2. فتح الامتحان + تسجيل الجلسة فوراً في قاعدة البيانات لمنع الهروب أو الإعادة
    window.forceOpenExamNow = async function (examId) {
        if (!currentStudent) {
            alert("يرجى تسجيل الدخول بحسابك أولاً!");
            if (typeof openAuthModal === 'function') openAuthModal();
            return;
        }

        const { data: prevGrade } = await db.from('grades')
            .select('*')
            .eq('student_id', currentStudent.id)
            .eq('exam_id', examId)
            .maybeSingle();

        if (prevGrade && !prevGrade.allow_retake) {
            alert(`لقد قمت بأداء هذا الامتحان مسبقاً ودرجتك (${prevGrade.score} من ${prevGrade.total}) مسجلة عند المستر.`);
            return;
        }

        const { data: examData, error } = await db.from('exams').select('*').eq('id', examId).single();
        if (error || !examData || !Array.isArray(examData.questions) || examData.questions.length === 0) {
            alert("هذا الامتحان لا يحتوي على أسئلة حالياً.");
            return;
        }

        // تسجيل دخول الطالب فوراً بدرجة 0 وقفل الإعادة (لو خرج في أي لحظة درجته مسجلة بالفعل)
        await db.from('grades').delete().eq('student_id', currentStudent.id).eq('exam_id', examId);
        await db.from('grades').insert([{
            student_id: Number(currentStudent.id),
            student_name: currentStudent.name,
            student_phone: currentStudent.phone,
            exam_id: Number(examId),
            exam_title: examData.title,
            score: 0,
            total: examData.questions.length,
            allow_retake: false
        }]);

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

    // 3. التفريق الدقيق بين الـ Refresh (يكمل الامتحان) وبين الخروج الفعلي (يُنهي الجلسة)
    const navEntries = performance.getEntriesByType && performance.getEntriesByType('navigation');
    const isActualReload = navEntries && navEntries[0] && navEntries[0].type === 'reload';
    if (!isActualReload) {
        localStorage.removeItem('amr_exam_live_backup');
    }

    // 4. ربط أزرار الامتحانات مع الانتظار العشوائي (2-15 ثانية)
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
