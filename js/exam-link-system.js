(function () {
    // ================= 1. تحويل لوحة التحكم (Admin) لنظام الروابط =================
    function initAdminLinkExams() {
        const aiBox = document.querySelector('.ai-scanner-box');
        if (!aiBox || document.getElementById('adminExamUrlInput')) return;

        // إخفاء أدوات الذكاء الاصطناعي والإضافة اليدوية من لوحة التحكم
        aiBox.style.display = 'none';
        const manualBox = document.getElementById('manualQuestionCreatorBox');
        if (manualBox) manualBox.style.display = 'none';

        // إضافة خانة لصق رابط الامتحان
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

        // تعديل دالة نشر الامتحان لتحفظ الرابط في قاعدة البيانات بدون أسئلة ثقيلة
        window.publishExamAdmin = async function () {
            const examUrl = (document.getElementById('adminExamUrlInput')?.value || '').trim();
            if (!examUrl) {
                return alert("يرجى لصق رابط الامتحان أولاً!");
            }

            const type = document.getElementById('adminExamType').value;
            const duration = Number(document.getElementById('adminExamDuration').value) || 0;

            // نحفظ الرابط داخل حقل questions بصيغة خفيفة لتجنب أي تعديل في جدول قاعدة البيانات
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

        // تحديث جدول الامتحانات المنشورة في لوحة التحكم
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

    // ================= 2. فتح رابط الامتحان للطلاب =================
    function initStudentLinkExams() {
        const prevStartExam = window.startExamSession;

        window.startExamSession = async function (examId, canAccess) {
            if (!canAccess) {
                document.getElementById('paymentModal').style.display = 'flex';
                return;
            }
            if (!currentStudent) {
                alert("يرجى تسجيل الدخول بحسابك أولاً!");
                openAuthModal();
                return;
            }

            const targetExam = allExams.find(e => Number(e.id) === Number(examId));
            const extUrl = Array.isArray(targetExam?.questions) ? targetExam.questions[0]?.external_url : null;

            // إذا كان الامتحان بنظام الرابط الخارجي -> يفتحه مباشرة للطالب
            if (extUrl) {
                window.open(extUrl, '_blank', 'noopener,noreferrer');
                return;
            }

            // إذا كان امتحان قديم بالنظام السابق -> يشتغل بالطريقة القديمة عادي
            if (typeof prevStartExam === 'function') {
                return prevStartExam(examId, canAccess);
            }
        };
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            initAdminLinkExams();
            initStudentLinkExams();
        });
    } else {
        initAdminLinkExams();
        initStudentLinkExams();
    }
    setTimeout(initAdminLinkExams, 500);
})();
