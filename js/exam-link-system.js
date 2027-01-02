(function () {
    // ================= 1. تحويل لوحة التحكم (Admin) لنظام الروابط =================
    function initAdminLinkExams() {
        const aiBox = document.querySelector('.ai-scanner-box');
        if (!aiBox || document.getElementById('adminExamUrlInput')) return;

        aiBox.style.display = 'none';
        const manualBox = document.getElementById('manualQuestionCreatorBox');
        if (manualBox) manualBox.style.display = 'none';

        const linkBox = document.createElement('div');
        linkBox.style.cssText = 'background: var(--bg-input); border: 1px solid var(--cyan); border-radius: 12px; padding: 18px; margin-top: 12px;';
        linkBox.innerHTML = `
            <h4 style="color: var(--cyan); margin-bottom: 8px;">
                <i class="fa-solid fa-link"></i> رابط الامتحان (من الأداة الخارجية)
            </h4>
            <p style="color: var(--text-muted); font-size: 0.85rem; margin-bottom: 10px;">
                ضع هنا رابط الامتحان الذي قمت بتجهيزه في الأداة الخارجية:
            </p>
            <input type="url" id="adminExamUrlInput" placeholder="https://..." style="direction: ltr;">
        `;
        aiBox.insertAdjacentElement('beforebegin', linkBox);

        window.publishExamAdmin = async function () {
            const examUrl = (document.getElementById('adminExamUrlInput')?.value || '').trim();
            if (!examUrl) return alert("يرجى لصق رابط الامتحان أولاً!");

            const type = document.getElementById('adminExamType').value;
            const duration = Number(document.getElementById('adminExamDuration').value) || 0;

            let payload = {
                type: type,
                duration: duration,
                questions: [{ external_url: examUrl }]
            };

            if (type === 'lesson') {
                const lessonId = Number(document.getElementById('adminExamLessonSelect').value);
                const lesson = allLessons.find(l => Number(l.id) === lessonId);
                if (!lesson) return alert("اختر حصة صحيحة أولاً!");
                payload.lesson_id = lessonId;
                payload.track = lesson.track;
                payload.title = `امتحان: ${lesson.title}`;
            } else {
                const track = document.getElementById('adminExamCompTrack').value;
                const title = document.getElementById('adminExamCompTitle').value.trim();
                if (!title) return alert("اكتب عنوان الامتحان الشامل!");
                payload.lesson_id = null;
                payload.track = track;
                payload.title = title;
            }

            const { error } = await db.from('exams').insert([payload]);
            if (error) return alert("خطأ أثناء حفظ الامتحان: " + error.message);

            document.getElementById('adminExamUrlInput').value = '';
            document.getElementById('adminExamCompTitle').value = '';
            await fetchAdminExams();
            alert("✅ تم نشر رابط الامتحان بنجاح!");
        };

        window.fetchAdminExams = async function () {
            const { data } = await db.from('exams').select('*').order('created_at', { ascending: false });
            allExams = data || [];
            const tbody = document.getElementById('adminExamsTable');
            if (!tbody) return;

            tbody.innerHTML = allExams.map(ex => {
                const hasLink = Array.isArray(ex.questions) && ex.questions[0]?.external_url;
                return `
                    <tr>
                        <td><strong>${ex.title}</strong></td>
                        <td>${ex.type === 'comprehensive' ? 'شامل' : 'حصة'} - ${trackLabels[ex.track] || ''}</td>
                        <td>${Number(ex.duration) === 0 ? 'مفتوح' : ex.duration + ' د'}</td>
                        <td>${hasLink ? '<span class="badge badge-cyan">رابط خارجي</span>' : (ex.questions ? ex.questions.length + ' سؤال' : '0')}</td>
                        <td><button class="btn btn-danger-outline btn-sm" onclick="deleteExamAdmin(${ex.id})"><i class="fa-solid fa-trash"></i></button></td>
                    </tr>
                `;
            }).join('');
        };
    }

    // ================= 2. فحص الدرجة + قفل الامتحان فور الدخول + الانتظار العشوائي =================
    function bindAllExamButtons() {
        document.querySelectorAll('button[onclick*="startExamSession"]').forEach(btn => {
            const onclickAttr = btn.getAttribute('onclick') || '';
            const match = onclickAttr.match(/startExamSession\(\s*(\d+)\s*,\s*(true|false)\s*\)/);
            if (!match) return;

            const examId = Number(match[1]);
            const canAccess = match[2] === 'true';

            btn.removeAttribute('onclick');
            btn.onclick = async function (e) {
                e.preventDefault();
                e.stopPropagation();

                if (!canAccess) {
                    document.getElementById('paymentModal').style.display = 'flex';
                    return;
                }
                if (typeof currentStudent === 'undefined' || !currentStudent) {
                    alert("يرجى تسجيل الدخول بحسابك أولاً!");
                    if (typeof openAuthModal === 'function') openAuthModal();
                    return;
                }

                let waitOverlay = document.getElementById('examStartWaitOverlay');
                if (!waitOverlay) {
                    waitOverlay = document.createElement('div');
                    waitOverlay.id = 'examStartWaitOverlay';
                    waitOverlay.style.cssText = 'position:fixed; inset:0; background:rgba(6,9,19,0.92); backdrop-filter:blur(6px); z-index:999999; display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--gold); text-align:center; padding:20px;';
                    waitOverlay.innerHTML = `
                        <i class="fa-solid fa-spinner fa-spin" style="font-size:2.8rem; margin-bottom:15px; color:var(--cyan);"></i>
                        <h3 style="margin-bottom:8px;">جاري التحقق وتجهيز ورقة الامتحان...</h3>
                        <p style="color:var(--text-muted); font-size:0.9rem;">يرجى الانتظار لحظات، لا تغلق الصفحة</p>
                    `;
                    document.body.appendChild(waitOverlay);
                }
                waitOverlay.style.display = 'flex';

                const delayMs = (Math.floor(Math.random() * 14) + 2) * 1000;

                const [gradeRes, examRes] = await Promise.all([
                    db.from('grades').select('*').eq('student_id', currentStudent.id).eq('exam_id', examId).maybeSingle(),
                    db.from('exams').select('*').eq('id', examId).single(),
                    new Promise(resolve => setTimeout(resolve, delayMs))
                ]);

                const prevGrade = gradeRes?.data;
                if (prevGrade && !prevGrade.allow_retake) {
                    waitOverlay.style.display = 'none';
                    alert(`لقد قمت بأداء هذا الامتحان مسبقاً ودرجتك (${prevGrade.score} من ${prevGrade.total}) مسجلة عند المستر.`);
                    return;
                }

                const examData = examRes?.data;
                const extUrl = Array.isArray(examData?.questions) ? examData.questions[0]?.external_url : null;

                if (!extUrl) {
                    waitOverlay.style.display = 'none';
                    alert("عذراً، لم يتم العثور على رابط صالح لهذا الامتحان!");
                    return;
                }

                // قفل الامتحان وتسجيل بدء الجلسة فوراً في قاعدة البيانات قبل فتح الرابط
                // (حتى إذا خرج الطالب أو أغلق المتصفح لا يمكنه الدخول مرة أخرى)
                await db.from('grades').delete().eq('student_id', currentStudent.id).eq('exam_id', examId);
                await db.from('grades').insert([{
                    student_id: Number(currentStudent.id),
                    student_name: currentStudent.name,
                    student_phone: currentStudent.phone,
                    exam_id: Number(examId),
                    exam_title: examData.title,
                    score: 0,
                    total: 0,
                    allow_retake: false
                }]);

                waitOverlay.style.display = 'none';
                if (typeof closeModal === 'function') closeModal('comprehensiveModal');

                const [basePart, hashPart] = extUrl.split('#');
                const sep = basePart.includes('?') ? '&' : '?';
                const studentQuery = `sid=${currentStudent.id}&sname=${encodeURIComponent(currentStudent.name)}&sphone=${encodeURIComponent(currentStudent.phone)}&eid=${examId}&etitle=${encodeURIComponent(examData.title)}&ret=${encodeURIComponent(window.location.href.split('#')[0])}`;
                window.location.href = `${basePart}${sep}${studentQuery}${hashPart ? '#' + hashPart : ''}`;
            };
        });
    }

    setInterval(bindAllExamButtons, 300);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            initAdminLinkExams();
            bindAllExamButtons();
        });
    } else {
        initAdminLinkExams();
        bindAllExamButtons();
    }
})();
