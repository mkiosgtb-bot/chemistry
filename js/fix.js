(function () {
    let isExamFinished = false;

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

    // إرسال الدرجة فوراً للسيرفر حتى أثناء إغلاق المتصفح (keepalive)
    function sendGradeImmediatelyKeepAlive() {
        if (isExamFinished || !activeExam || !currentStudent) return;
        const payload = [{
            student_id: Number(currentStudent.id),
            student_name: currentStudent.name,
            student_phone: currentStudent.phone,
            exam_id: Number(activeExam.id),
            exam_title: activeExam.title,
            score: calcScoreNow(),
            total: activeExam.questions.length,
            allow_retake: false
        }];

        fetch(`${SUPABASE_URL}/rest/v1/grades`, {
            method: 'POST',
            keepalive: true,
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Prefer': 'return=minimal'
            },
            body: JSON.stringify(payload)
        }).catch(() => {});
    }

    // 1. عند إغلاق التبويب أو الرجوع للخلف: يسجل الدرجة فوراً في قاعدة البيانات
    window.addEventListener('pagehide', sendGradeImmediatelyKeepAlive);
    window.addEventListener('beforeunload', sendGradeImmediatelyKeepAlive);

    // 2. عند الضغط على زرار الخروج (X) في نافذة الامتحان: يسلم الدرجة فوراً ويقفل
    window.confirmExitExam = async function () {
        if (document.getElementById('examResultStage').style.display === 'block') {
            closeModal('examTakingModal');
            return;
        }
        if (confirm("تحذير: الخروج من الامتحان يُنهيه فوراً ويُسلّم إجاباتك الحالية! هل تريد الخروج؟")) {
            if (examTimer) clearInterval(examTimer);
            isExamFinished = true;
            localStorage.removeItem('amr_exam_live_backup');
            sessionStorage.removeItem('amr_exam_active_tab');

            const score = calcScoreNow();
            await db.from('grades').delete().eq('student_id', currentStudent.id).eq('exam_id', activeExam.id);
            await db.from('grades').insert([{
                student_id: Number(currentStudent.id),
                student_name: currentStudent.name,
                student_phone: currentStudent.phone,
                exam_id: Number(activeExam.id),
                exam_title: activeExam.title,
                score: score,
                total: activeExam.questions.length,
                allow_retake: false
            }]);

            closeModal('examTakingModal');
            alert(`تم إنهاء الامتحان وتسليم درجتك (${score} من ${activeExam.questions.length}) بنجاح.`);
        }
    };

    // 3. عند فتح الامتحان أو عمل Refresh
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

        isExamFinished = false;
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
                    isExamFinished = true;
                    if (typeof finalizeExamSubmission === 'function') finalizeExamSubmission();
                }
            }, 1000);
        }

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

    // إذا كان الطالب قد ضغط Refresh (وليس خروجاً نهائياً) نلغي التسجيل المؤقت ليكمل امتحانه
    if (sessionStorage.getItem('amr_exam_active_tab') === '1') {
        const backupRaw = localStorage.getItem('amr_exam_live_backup');
        if (backupRaw) {
            try {
                const b = JSON.parse(backupRaw);
                if (b?.student?.id && b?.exam?.id) {
                    db.from('grades').delete().eq('student_id', b.student.id).eq('exam_id', b.exam.id).then(() => {});
                }
            } catch {}
        }
    }

    // ربط الأزرار مع الانتظار العشوائي (2-15 ثانية)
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
