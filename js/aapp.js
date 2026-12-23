
// ================= 1. إعدادات الاتصال بـ Supabase =================
const SUPABASE_URL = "https://melkmyrdfincdwpgwhqv.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Clmf5lIY81PxPN5iwe78HA_wAcvo0eU";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// المتغيرات العامة
let currentStudent = JSON.parse(localStorage.getItem('amr_student_user')) || null;
let allLessons = [];
let allExams = [];
let platformSettings = {
    vodafone_cash: '01000000000',
    instapay: 'amromar@instapay',
    gemini_api_key: ''
};

// متغيرات الامتحان النشط
let activeExam = null;
let currentQIndex = 0;
let studentAnswers = {};
let examTimer = null;
let draftQuestions = [];

const trackLabels = {
    "1-sec": "الصف الأول الثانوي (عام)",
    "2-gen": "تانية ثانوي (ثانوية عامة)",
    "2-bac": "تانية ثانوي (بكالوريا مصرية)",
    "3-gen": "تالتة ثانوي (ثانوية عامة)",
    "3-bac": "تالتة ثانوي (بكالوريا مصرية)",
    "ALL": "شامل جميع المسارات"
};

// ================= 2. تهيئة الصفحة عند التحميل =================
document.addEventListener('DOMContentLoaded', async () => {
    await loadPlatformSettings();

    if (document.getElementById('lessonsGrid')) {
        await verifyStudentSession();
        await fetchLessonsAndExams();
    }

    if (document.getElementById('adminLoginGate')) {
        checkAdminSession();
    }
});

async function loadPlatformSettings() {
    const { data } = await db.from('platform_settings').select('*').eq('id', 1).single();
    if (data) {
        platformSettings = data;
        const vfEl = document.getElementById('displayVodafone');
        const ipEl = document.getElementById('displayInstapay');
        if (vfEl) vfEl.innerText = data.vodafone_cash;
        if (ipEl) ipEl.innerText = data.instapay;
    }
}

// ================= 3. إدارة حساب الطالب (الجلسة الواحدة النشطة) =================
function toggleMobileMenu(forceState) {
    const nav = document.getElementById('navLinks');
    if (!nav) return;
    if (typeof forceState === 'boolean') {
        nav.classList.toggle('show-mobile', forceState);
    } else {
        nav.classList.toggle('show-mobile');
    }
}

function openAuthModal() {
    if (currentStudent) {
        scrollToSection('studentDashboardBar');
        return;
    }
    document.getElementById('studentAuthModal').style.display = 'flex';
}

function switchAuthMode(mode) {
    document.getElementById('tabLoginBtn').classList.toggle('active', mode === 'login');
    document.getElementById('tabRegisterBtn').classList.toggle('active', mode === 'register');
    document.getElementById('studentLoginForm').style.display = mode === 'login' ? 'block' : 'none';
    document.getElementById('studentRegisterForm').style.display = mode === 'register' ? 'block' : 'none';
}

async function handleStudentRegister(e) {
    e.preventDefault();
    const name = document.getElementById('regName').value.trim();
    const phone = document.getElementById('regPhone').value.trim();
    const password = document.getElementById('regPass').value.trim();
    const track = document.getElementById('regTrack').value;

    const sessionToken = 'SES-' + Date.now() + '-' + Math.random().toString(36).substring(2, 8);

    const { data, error } = await db.from('students').insert([{
        name, phone, password, track, active_session: sessionToken
    }]).select().single();

    if (error) {
        alert("رقم الموبايل مسجل بالفعل! جرب تسجيل الدخول أو استخدم رقماً آخر.");
        return;
    }

    currentStudent = data;
    localStorage.setItem('amr_student_user', JSON.stringify(data));
    closeModal('studentAuthModal');
    updateStudentUI();
    renderLessonsGrid();
    alert(`أهلاً بك يا ${name} في منصة مستر عمرو عمر!`);
}

async function handleStudentLogin(e) {
    e.preventDefault();
    const phone = document.getElementById('loginPhone').value.trim();
    const password = document.getElementById('loginPass').value.trim();

    const { data: user, error } = await db.from('students')
        .select('*').eq('phone', phone).eq('password', password).single();

    if (error || !user) {
        alert("رقم الموبايل أو كلمة المرور غير صحيحة!");
        return;
    }

    if (user.active_session && (!currentStudent || currentStudent.active_session !== user.active_session)) {
        alert("هذا الحساب مفتوح حالياً على جهاز آخر! يرجى تسجيل الخروج من الجهاز الأول أولاً.");
        return;
    }

    const newSession = 'SES-' + Date.now() + '-' + Math.random().toString(36).substring(2, 8);
    await db.from('students').update({ active_session: newSession }).eq('id', user.id);
    user.active_session = newSession;

    currentStudent = user;
    localStorage.setItem('amr_student_user', JSON.stringify(user));
    closeModal('studentAuthModal');
    updateStudentUI();
    renderLessonsGrid();
}

async function verifyStudentSession() {
    if (!currentStudent) return;
    const { data } = await db.from('students').select('*').eq('id', currentStudent.id).single();
    if (!data || data.active_session !== currentStudent.active_session) {
        currentStudent = null;
        localStorage.removeItem('amr_student_user');
    } else {
        currentStudent = data;
        localStorage.setItem('amr_student_user', JSON.stringify(data));
    }
    updateStudentUI();
}

async function logoutStudent() {
    if (currentStudent) {
        await db.from('students').update({ active_session: null }).eq('id', currentStudent.id);
    }
    currentStudent = null;
    localStorage.removeItem('amr_student_user');
    updateStudentUI();
    renderLessonsGrid();
    alert("تم تسجيل الخروج بنجاح.");
}

function updateStudentUI() {
    const bar = document.getElementById('studentDashboardBar');
    const authBtn = document.getElementById('headerAuthBtn');
    if (!bar) return;

    if (!currentStudent) {
        bar.style.display = 'none';
        if (authBtn) authBtn.innerHTML = `<i class="fa-solid fa-user-graduate"></i> تسجيل / دخول الطالب`;
        return;
    }

    bar.style.display = 'flex';
    if (authBtn) authBtn.innerHTML = `<i class="fa-solid fa-user-check"></i> ${currentStudent.name.split(' ')[0]}`;
    document.getElementById('studentWelcomeName').innerText = `أهلاً بك يا ${currentStudent.name}`;
    document.getElementById('studentTrackBadge').innerText = trackLabels[currentStudent.track] || currentStudent.track;

    const subBadge = document.getElementById('studentSubBadge');
    if (hasActiveSubscription()) {
        const daysLeft = Math.ceil((new Date(currentStudent.active_until) - new Date()) / 86400000);
        subBadge.className = 'badge badge-success';
        subBadge.innerText = `اشتراك مفعل (متبقي ${daysLeft} يوم)`;
    } else {
        subBadge.className = 'badge badge-warning';
        subBadge.innerText = 'غير مشترك (تصفح الحصص المجانية أو فعل كود)';
    }
}

function hasActiveSubscription() {
    if (!currentStudent || !currentStudent.active_until) return false;
    return new Date(currentStudent.active_until) > new Date();
}
// ================= 4. تفعيل أكواد الـ 30 يوم =================
async function activateCodeFromBar() {
    const code = document.getElementById('barCodeInput').value.trim();
    if (await processCodeActivation(code)) {
        document.getElementById('barCodeInput').value = '';
    }
}

async function activateCodeFromModal() {
    const code = document.getElementById('modalCodeInput').value.trim();
    if (await processCodeActivation(code)) {
        document.getElementById('modalCodeInput').value = '';
        closeModal('paymentModal');
    }
}

async function processCodeActivation(codeInput) {
    if (!currentStudent) {
        alert("يرجى تسجيل الدخول أو إنشاء حساب طالب أولاً!");
        openAuthModal();
        return false;
    }
    if (!codeInput) {
        alert("يرجى إدخال كود التفعيل!");
        return false;
    }

    const { data: codeRecord, error } = await db.from('access_codes')
        .select('*').eq('code', codeInput).eq('is_used', false).single();

    if (error || !codeRecord) {
        alert("الكود غير صحيح أو تم استخدامه من قبل!");
        return false;
    }

    if (codeRecord.track !== 'ALL' && codeRecord.track !== currentStudent.track) {
        alert(`هذا الكود مخصص لـ (${trackLabels[codeRecord.track]}) وليس لمسارك المسجل!`);
        return false;
    }

    const expiryDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    await db.from('access_codes').update({
        is_used: true,
        used_by_phone: currentStudent.phone,
        expires_at: expiryDate
    }).eq('id', codeRecord.id);

    await db.from('students').update({ active_until: expiryDate }).eq('id', currentStudent.id);

    currentStudent.active_until = expiryDate;
    localStorage.setItem('amr_student_user', JSON.stringify(currentStudent));
    updateStudentUI();
    renderLessonsGrid();
    alert("تم تفعيل اشتراكك بنجاح لمدة 30 يوماً! استمتع بجميع حصص وامتحانات مسارك.");
    return true;
}

// ================= 5. عرض الحصص ومحول روابط الفيديو الذكي =================
async function fetchLessonsAndExams() {
    const loader = document.getElementById('lessonsLoader');
    if (loader) loader.style.display = 'block';

    const [lessonsRes, examsRes] = await Promise.all([
        db.from('lessons').select('*').order('created_at', { ascending: true }),
        db.from('exams').select('*').order('created_at', { ascending: true })
    ]);

    allLessons = lessonsRes.data || [];
    allExams = examsRes.data || [];

    if (loader) loader.style.display = 'none';
    renderLessonsGrid();
}

function selectTrack(trackCode, cardEl) {
    document.querySelectorAll('.track-card').forEach(c => c.classList.remove('selected-track'));
    if (cardEl) cardEl.classList.add('selected-track');
    document.getElementById('currentTrackTitle').innerText = `حصص ${trackLabels[trackCode]}`;
    renderLessonsGrid(trackCode);
    scrollToSection('lessonsSection');
}

function resetHomeFilter() {
    document.querySelectorAll('.track-card').forEach(c => c.classList.remove('selected-track'));
    const titleEl = document.getElementById('currentTrackTitle');
    if (titleEl) titleEl.innerText = 'جميع الحصص المتاحة';
    renderLessonsGrid(null);
}

function renderLessonsGrid(filterTrack = null) {
    const grid = document.getElementById('lessonsGrid');
    if (!grid) return;

    const filtered = filterTrack ? allLessons.filter(l => l.track === filterTrack) : allLessons;
    if (filtered.length === 0) {
        grid.innerHTML = `<p style="color: var(--text-muted); grid-column: 1/-1; text-align: center; padding: 30px;">لا توجد حصص منشورة في هذا المسار حالياً.</p>`;
        return;
    }

    grid.innerHTML = filtered.map(lesson => {
        const isFree = Number(lesson.price) === 0;
        const canAccess = isFree || hasActiveSubscription();
        const linkedExam = allExams.find(e => e.type === 'lesson' && e.lesson_id == lesson.id);

        return `
            <div class="lesson-card">
                <div>
                    <div class="lesson-card-top">
                        <span class="badge badge-cyan">${trackLabels[lesson.track]}</span>
                        <span class="badge ${isFree ? 'badge-success' : 'badge-gold'}">
                            ${isFree ? 'مجانية' : lesson.price + ' جنيه'}
                        </span>
                    </div>
                    <h3>${lesson.title}</h3>
                </div>
                <div class="lesson-actions">
                    <button class="btn btn-gold btn-block" onclick="openSmartVideo(${lesson.id}, ${canAccess})">
                        <i class="fa-solid ${canAccess ? 'fa-play' : 'fa-lock'}"></i> مشاهدة الحصة
                    </button>
                    ${lesson.pdf_url ? `
                        <button class="btn btn-outline btn-block" onclick="openPdfLink('${lesson.pdf_url}', ${canAccess})">
                            <i class="fa-solid fa-file-pdf"></i> مذكرة الحصة (PDF)
                        </button>
                    ` : ''}
                    ${linkedExam ? `
                        <button class="btn btn-cyan btn-block" onclick="startExamSession(${linkedExam.id}, ${canAccess})">
                            <i class="fa-solid fa-pen-to-square"></i> امتحن الحصة
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');
}

function openSmartVideo(lessonId, canAccess) {
    if (!canAccess) {
        document.getElementById('paymentModal').style.display = 'flex';
        return;
    }
    const lesson = allLessons.find(l => l.id === lessonId);
    if (!lesson) return;

    document.getElementById('videoModalTitle').innerText = lesson.title;
    const container = document.getElementById('videoEmbedContainer');
    container.innerHTML = parseVideoUrlToEmbed(lesson.video_url);
    document.getElementById('videoPlayerModal').style.display = 'flex';
}

function parseVideoUrlToEmbed(url) {
    if (!url) return '<p style="color:#fff; padding:20px;">رابط الفيديو غير متاح</p>';

    // 1. روابط يوتيوب بكل أشكالها
    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (ytMatch && ytMatch[1]) {
        return `<iframe src="https://youtube.com{ytMatch[1]}?autoplay=1&rel=0" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    }

    // 2. روابط جوجل درايف
    const driveMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (driveMatch && driveMatch[1]) {
        return `<iframe src="https://google.com{driveMatch[1]}/preview" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    }

    // 3. روابط فيميو (Vimeo)
    const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
    if (vimeoMatch && vimeoMatch[1]) {
        return `<iframe src="https://vimeo.com{vimeoMatch[1]}?autoplay=1" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    }

    // 4. ملفات فيديو مباشرة MP4 أو أي رابط تضمين
    if (url.match(/\.(mp4|webm|ogg)$/i)) {
        return `<video src="${url}" controls autoplay playsinline></video>`;
    }

    return `<iframe src="${url}" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
}

function closeVideoModal() {
    document.getElementById('videoEmbedContainer').innerHTML = '';
    closeModal('videoPlayerModal');
}

function openPdfLink(url, canAccess) {
    if (!canAccess) {
        document.getElementById('paymentModal').style.display = 'flex';
        return;
    }
    window.open(url, '_blank');
}
// ================= 6. الامتحانات الشاملة وامتحان الحصة (سؤال واحد + رسمة + AI) =================
function openComprehensiveModal() {
    renderComprehensiveExams();
    document.getElementById('comprehensiveModal').style.display = 'flex';
}

function renderComprehensiveExams() {
    const filter = document.getElementById('compTrackFilter').value;
    const container = document.getElementById('compExamsContainer');
    const compList = allExams.filter(e => e.type === 'comprehensive' && (filter === 'ALL' || e.track === filter));

    if (compList.length === 0) {
        container.innerHTML = `<p style="color: var(--text-muted); text-align: center; padding: 20px;">لا توجد امتحانات شاملة متاحة لهذا المسار حالياً.</p>`;
        return;
    }

    container.innerHTML = compList.map(ex => `
        <div class="lesson-card" style="margin-bottom: 12px;">
            <div class="lesson-card-top">
                <span class="badge badge-cyan">${trackLabels[ex.track]}</span>
                <span class="badge badge-gold">${Number(ex.duration) === 0 ? 'وقت مفتوح' : ex.duration + ' دقيقة'}</span>
            </div>
            <h3>${ex.title}</h3>
            <button class="btn btn-gold" onclick="closeModal('comprehensiveModal'); startExamSession(${ex.id}, true);">
                <i class="fa-solid fa-play"></i> ابدأ الامتحان الآن
            </button>
        </div>
    `).join('');
}

async function startExamSession(examId, canAccess) {
    if (!canAccess) {
        document.getElementById('paymentModal').style.display = 'flex';
        return;
    }
    if (!currentStudent) {
        alert("يرجى تسجيل الدخول بحسابك أولاً ليتم حفظ درجتك وإرسالها للمستر!");
        openAuthModal();
        return;
    }

    const { data: prevGrade } = await db.from('grades')
        .select('*').eq('student_id', currentStudent.id).eq('exam_id', examId).single();

    if (prevGrade && !prevGrade.allow_retake) {
        alert(`لقد قمت بأداء هذا الامتحان مسبقاً ودرجتك (${prevGrade.score} من ${prevGrade.total}) مسجلة عند المستر. اطلب من المستر تفعيل زرار الإعادة إذا أردت المحاولة مرة أخرى.`);
        return;
    }

    activeExam = allExams.find(e => e.id === examId);
    if (!activeExam || !activeExam.questions || activeExam.questions.length === 0) {
        alert("هذا الامتحان لا يحتوي على أسئلة حالياً.");
        return;
    }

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
                finalizeExamSubmission();
            }
        }, 1000);
    }

    renderQuestionNavigator();
    renderSingleQuestion();
    document.getElementById('examTakingModal').style.display = 'flex';
}
function renderQuestionNavigator() {
    const navBar = document.getElementById('questionNavBar');
    navBar.innerHTML = activeExam.questions.map((_, idx) => {
        const isCurrent = idx === currentQIndex ? 'current-q' : '';
        const isAnswered = studentAnswers[idx] !== undefined ? 'answered-q' : '';
        return `<button class="q-num-btn ${isCurrent} ${isAnswered}" onclick="jumpToQuestion(${idx})">${idx + 1}</button>`;
    }).join('');
    updateSubmitButtonState();
}

function renderSingleQuestion() {
    const qObj = activeExam.questions[currentQIndex];
    const stage = document.getElementById('singleQuestionStage');
    const optLetters = ['أ', 'ب', 'ج', 'د'];
    const optionsList = qObj.options || ['أ', 'ب', 'ج', 'د'];

    stage.innerHTML = `
        <h4 style="color: var(--gold-light); margin-bottom: 10px;">السؤال رقم ${currentQIndex + 1} من ${activeExam.questions.length}</h4>
        ${qObj.q ? `<p style="font-size: 1.05rem; font-weight: 700; margin-bottom: 12px;">${qObj.q}</p>` : ''}
        ${qObj.image ? `
            <div class="q-image-wrap" onclick="openImageZoom('${qObj.image}')">
                <img src="${qObj.image}" alt="رسمة السؤال">
                <div class="zoom-badge-hint"><i class="fa-solid fa-magnifying-glass-plus"></i> اضغط على الرسمة لتكبيرها</div>
            </div>
        ` : ''}
        <div class="options-list">
            ${optionsList.map((optText, idx) => `
                <label class="option-label">
                    <input type="radio" name="activeQOption" value="${idx}" ${studentAnswers[currentQIndex] === idx ? 'checked' : ''} onchange="selectQuestionAnswer(${idx})">
                    <span><strong>(${optLetters[idx]})</strong> ${optText !== optLetters[idx] ? optText : ''}</span>
                </label>
            `).join('')}
        </div>
    `;

    document.getElementById('prevQBtn').disabled = currentQIndex === 0;
    document.getElementById('nextQBtn').disabled = currentQIndex === activeExam.questions.length - 1;
}

function selectQuestionAnswer(optIdx) {
    studentAnswers[currentQIndex] = optIdx;
    renderQuestionNavigator();
}

function jumpToQuestion(idx) {
    currentQIndex = idx;
    renderQuestionNavigator();
    renderSingleQuestion();
}

function navigateQuestion(step) {
    const nextIdx = currentQIndex + step;
    if (nextIdx >= 0 && nextIdx < activeExam.questions.length) {
        jumpToQuestion(nextIdx);
    }
}

function updateSubmitButtonState() {
    const btn = document.getElementById('submitExamBtn');
    const allAnswered = activeExam.questions.every((_, idx) => studentAnswers[idx] !== undefined);
    btn.classList.toggle('btn-submit-locked', !allAnswered);
}

function attemptSubmitExam() {
    const firstUnanswered = activeExam.questions.findIndex((_, idx) => studentAnswers[idx] === undefined);
    if (firstUnanswered !== -1) {
        alert(`لسه فاضل أسئلة ماحلتهاش! هنوديك للسؤال رقم (${firstUnanswered + 1}) عشان تكمله.`);
        jumpToQuestion(firstUnanswered);
        return;
    }
    finalizeExamSubmission();
}

async function finalizeExamSubmission() {
    if (examTimer) clearInterval(examTimer);
    let score = 0;
    const optLetters = ['أ', 'ب', 'ج', 'د'];
    let reviewHtml = '';

    activeExam.questions.forEach((qObj, idx) => {
        const userAns = studentAnswers[idx];
        const isRight = userAns === Number(qObj.correct);
        if (isRight) score++;

        const optionsList = qObj.options || ['أ', 'ب', 'ج', 'د'];
        const correctText = optionsList[qObj.correct] !== optLetters[qObj.correct] ? `(${optLetters[qObj.correct]}) ${optionsList[qObj.correct]}` : `(${optLetters[qObj.correct]})`;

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

    await db.from('grades').delete().eq('student_id', currentStudent.id).eq('exam_id', activeExam.id);
    await db.from('grades').insert([{
        student_id: currentStudent.id,
        student_name: currentStudent.name,
        student_phone: currentStudent.phone,
        exam_id: activeExam.id,
        exam_title: activeExam.title,
        score: score,
        total: activeExam.questions.length,
        allow_retake: false
    }]);

    document.getElementById('singleQuestionStage').style.display = 'none';
    document.getElementById('questionNavBar').style.display = 'none';
    document.querySelector('.exam-footer-controls').style.display = 'none';

    const resStage = document.getElementById('examResultStage');
    resStage.style.display = 'block';
    resStage.innerHTML = `
        <div style="text-align: center; padding: 15px;">
            <h2 style="color: var(--gold);">نتيجتك النهائية: ${score} من ${activeExam.questions.length}</h2>
            <p style="color: var(--text-muted); margin-bottom: 15px;">تم إرسال درجتك بنجاح إلى لوحة تحكم مستر عمرو عمر.</p>
        </div>
        ${reviewHtml}
        <button class="btn btn-gold btn-block" style="margin-top: 15px;" onclick="closeModal('examTakingModal')">إغلاق والعودة للمنصة</button>
    `;
}

function confirmExitExam() {
    if (document.getElementById('examResultStage').style.display === 'block') {
        closeModal('examTakingModal');
        return;
    }
    if (confirm("هل أنت متأكد من الخروج من الامتحان؟ لن يتم حفظ إجاباتك!")) {
        if (examTimer) clearInterval(examTimer);
        closeModal('examTakingModal');
    }
}

function openImageZoom(src) {
    const img = document.getElementById('zoomedImgTarget');
    img.src = src;
    img.classList.remove('zoomed-in');
    document.getElementById('imageZoomModal').style.display = 'flex';
}

function toggleZoomScale(img) {
    img.classList.toggle('zoomed-in');
}

function closeImageZoom() {
    document.getElementById('imageZoomModal').style.display = 'none';
}
function renderAIDraftPreview() {
    const preview = document.getElementById('aiPreviewContainer');
    const optLetters = ['أ', 'ب', 'ج', 'د'];
    preview.innerHTML = `
        <p style="color:var(--success); font-weight:700; margin-bottom:10px;">✓ تم استخراج ${draftQuestions.length} سؤال بنجاح (يمكنك إرفاق أو تغيير رسمة أي سؤال):</p>
        ${draftQuestions.map((q, idx) => `
            <div style="background:var(--bg-input); padding:12px; border-radius:10px; margin-bottom:10px; border:1px solid #1e293b;">
                <div style="display:flex; justify-content:space-between; gap:10px;">
                    <strong>${idx + 1}. ${q.q}</strong>
                    <button class="btn btn-danger-outline btn-sm" onclick="draftQuestions.splice(${idx}, 1); renderAIDraftPreview();">حذف</button>
                </div>
                <p style="font-size:0.85rem; color:var(--cyan); margin:5px 0;">الإجابة الصح: (${optLetters[q.correct]}) ${q.options[q.correct]}</p>
                <p style="font-size:0.8rem; color:var(--text-muted);">الشرح: ${q.explanation}</p>
                <div style="margin-top:8px; display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                    <label style="font-size:0.8rem; color:var(--gold); cursor:pointer;">
                        <i class="fa-solid fa-image"></i> ${q.image ? 'تغيير صورة الرسمة المرفقة' : 'إرفاق صورة رسمة لهذا السؤال'}
                        <input type="file" accept="image/*" style="display:none;" onchange="attachDiagramToQuestion(${idx}, this)">
                    </label>
                    ${q.image ? `<span class="badge badge-success">مرفق رسمة توضيحية</span>` : ''}
                </div>
            </div>
        `).join('')}
    `;
}

function attachDiagramToQuestion(qIdx, inputEl) {
    const file = inputEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        draftQuestions[qIdx].image = e.target.result;
        renderAIDraftPreview();
    };
    reader.readAsDataURL(file);
}

async function publishExamAdmin() {
    if (draftQuestions.length === 0) return alert("استخرج الأسئلة بالصورة أولاً قبل نشر الامتحان!");

    const type = document.getElementById('adminExamType').value;
    const duration = Number(document.getElementById('adminExamDuration').value) || 0;
    let payload = { type, duration, questions: draftQuestions };

    if (type === 'lesson') {
        const lessonId = Number(document.getElementById('adminExamLessonSelect').value);
        const lesson = allLessons.find(l => l.id === lessonId);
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

    await db.from('exams').insert([payload]);
    draftQuestions = [];
    document.getElementById('aiPreviewContainer').innerHTML = '';
    document.getElementById('adminExamCompTitle').value = '';
    await fetchAdminExams();
    alert("تم نشر الامتحان بنجاح!");
}

async function fetchAdminExams() {
    const { data } = await db.from('exams').select('*').order('created_at', { ascending: false });
    allExams = data || [];
    const tbody = document.getElementById('adminExamsTable');
    if (!tbody) return;
    tbody.innerHTML = allExams.map(ex => `
        <tr>
            <td><strong>${ex.title}</strong></td>
            <td>${ex.type === 'comprehensive' ? 'شامل' : 'حصة'} - ${trackLabels[ex.track]}</td>
            <td>${Number(ex.duration) === 0 ? 'مفتوح' : ex.duration + ' د'}</td>
            <td>${ex.questions ? ex.questions.length : 0} سؤال</td>
            <td><button class="btn btn-danger-outline btn-sm" onclick="deleteExamAdmin(${ex.id})"><i class="fa-solid fa-trash"></i></button></td>
        </tr>
    `).join('');
}

async function deleteExamAdmin(id) {
    if (confirm("هل أنت متأكد من حذف هذا الامتحان؟")) {
        await db.from('exams').delete().eq('id', id);
        await fetchAdminExams();
    }
}
// --- توليد وحذف الأكواد (30 يوم) ---
async function generateNewCodeAdmin() {
    const track = document.getElementById('adminCodeTrack').value;
    const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
    const code = `AMR-${rand}-30D`;

    await db.from('access_codes').insert([{ code, track }]);
    await fetchAdminCodes();
}

async function fetchAdminCodes() {
    const { data } = await db.from('access_codes').select('*').order('created_at', { ascending: false });
    const tbody = document.getElementById('adminCodesTable');
    if (!tbody) return;

    tbody.innerHTML = (data || []).map(c => `
        <tr>
            <td><strong style="color:var(--gold); letter-spacing:1px;">${c.code}</strong></td>
            <td>${trackLabels[c.track]}</td>
            <td>${c.is_used ? `<span class="badge badge-warning">مُستخدم (${c.used_by_phone || ''})</span>` : '<span class="badge badge-success">متاح</span>'}</td>
            <td>${c.expires_at ? new Date(c.expires_at).toLocaleDateString('ar-EG') : 'يبدأ عند التفعيل'}</td>
            <td style="display:flex; gap:6px;">
                <button class="btn btn-outline btn-sm" onclick="copyText('${c.code}')"><i class="fa-solid fa-copy"></i> نسخ</button>
                <button class="btn btn-danger-outline btn-sm" onclick="deleteCodeAdmin(${c.id})"><i class="fa-solid fa-trash"></i></button>
            </td>
        </tr>
    `).join('');
}

async function deleteCodeAdmin(id) {
    if (confirm("هل تريد حذف هذا الكود من القائمة؟")) {
        await db.from('access_codes').delete().eq('id', id);
        await fetchAdminCodes();
    }
}

// --- الطلاب المسجلين (بحث + حذف فقط بدون واتساب) ---
async function fetchAdminStudents() {
    const { data } = await db.from('students').select('*').order('created_at', { ascending: false });
    adminStudentsList = data || [];
    renderAdminStudents();
}

function renderAdminStudents() {
    const q = (document.getElementById('searchStudentInput')?.value || '').trim().toLowerCase();
    const filtered = adminStudentsList.filter(s => s.name.toLowerCase().includes(q) || s.phone.includes(q));
    const tbody = document.getElementById('adminStudentsTable');
    if (!tbody) return;

    tbody.innerHTML = filtered.map(s => {
        const active = s.active_until && new Date(s.active_until) > new Date();
        return `
            <tr>
                <td><strong>${s.name}</strong></td>
                <td>${s.phone}</td>
                <td>${trackLabels[s.track] || s.track}</td>
                <td>${active ? '<span class="badge badge-success">مشترك</span>' : '<span class="badge badge-warning">غير مشترك</span>'}</td>
                <td>
                    <button class="btn btn-danger-outline btn-sm" onclick="deleteStudentAdmin(${s.id})">
                        <i class="fa-solid fa-trash"></i> حذف
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

async function deleteStudentAdmin(id) {
    if (confirm("هل أنت متأكد من حذف هذا الطالب ورقمه نهائياً من المنصة؟")) {
        await db.from('students').delete().eq('id', id);
        await fetchAdminStudents();
    }
}

// --- سجل الدرجات (بحث + زر إعادة + زر حذف) ---
async function fetchAdminGrades() {
    const { data } = await db.from('grades').select('*').order('created_at', { ascending: false });
    adminGradesList = data || [];
    renderAdminGrades();
}

function renderAdminGrades() {
    const q = (document.getElementById('searchGradeInput')?.value || '').trim().toLowerCase();
    const filtered = adminGradesList.filter(g =>
        g.student_name.toLowerCase().includes(q) ||
        g.student_phone.includes(q) ||
        g.exam_title.toLowerCase().includes(q)
    );
    const tbody = document.getElementById('adminGradesTable');
    if (!tbody) return;

    tbody.innerHTML = filtered.map(g => `
        <tr>
            <td><strong>${g.student_name}</strong></td>
            <td>${g.student_phone}</td>
            <td>${g.exam_title}</td>
            <td><strong style="color:var(--gold);">${g.score} / ${g.total}</strong></td>
            <td>${g.allow_retake ? '<span class="badge badge-success">متاح الإعادة</span>' : '<span class="badge badge-cyan">مُسلّم</span>'}</td>
            <td style="display:flex; gap:6px;">
                <button class="btn btn-cyan btn-sm" onclick="allowRetakeAdmin(${g.id})"><i class="fa-solid fa-rotate-right"></i> إعادة</button>
                <button class="btn btn-danger-outline btn-sm" onclick="deleteGradeAdmin(${g.id})"><i class="fa-solid fa-trash"></i> حذف</button>
            </td>
        </tr>
    `).join('');
}

async function allowRetakeAdmin(id) {
    await db.from('grades').update({ allow_retake: true }).eq('id', id);
    await fetchAdminGrades();
    alert("تم السماح للطالب بإعادة الامتحان مرة أخرى.");
}

async function deleteGradeAdmin(id) {
    if (confirm("هل أنت متأكد من حذف هذه الدرجة نهائياً؟")) {
        await db.from('grades').delete().eq('id', id);
        await fetchAdminGrades();
    }
}

// --- حفظ إعدادات الدفع والأدمن والـ AI ---
async function saveAdminSettings() {
    const vodafone_cash = document.getElementById('setVodafoneInput').value.trim();
    const instapay = document.getElementById('setInstapayInput').value.trim();
    const gemini_api_key = document.getElementById('setGeminiKeyInput').value.trim();
    const admin_user = document.getElementById('setAdminUserInput').value.trim();
    const newPass = document.getElementById('setAdminPassInput').value.trim();

    let updateObj = { vodafone_cash, instapay, gemini_api_key, admin_user };
    if (newPass) updateObj.admin_pass = newPass;

    await db.from('platform_settings').update(updateObj).eq('id', 1);
    await loadPlatformSettings();
    alert("تم حفظ كافة الإعدادات بنجاح!");
}

// ================= 9. أدوات مساعدة عامة =================
function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
}

function scrollToSection(id) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
}

function copyText(txt) {
    navigator.clipboard.writeText(txt);
    alert(`تم النسخ: ${txt}`);
}
async function extractQuestionsWithAI() {
    const fileInput = document.getElementById('examImageInput');
    const file = fileInput.files[0];
    if (!file) return alert("يرجى اختيار صورة صفحة الأسئلة أولاً!");

       const apiKey = (document.getElementById('setGeminiKeyInput')?.value || platformSettings.gemini_api_key || '').trim();
    if (!apiKey) return alert("يرجى إضافة مفتاح Gemini API أولاً في تبويب (الدفع والإعدادات)!");



    const btn = document.getElementById('extractAiBtn');
    const preview = document.getElementById('aiPreviewContainer');
    btn.disabled = true;
    preview.innerHTML = `<p style="color:var(--gold);"><i class="fa-solid fa-spinner fa-spin"></i> جاري قراءة الصورة وتفنيط أسئلة الكيمياء بالذكاء الاصطناعي...</p>`;

    const reader = new FileReader();
    reader.onload = async function(e) {
        const base64Data = e.target.result.split(',')[1];
        const mimeType = file.type;

        const promptText = `أنت خبير كيمياء للمرحلة الثانوية في مصر. استخرج جميع أسئلة الاختيار من متعدد الموجودة في هذه الصورة بدقة. 
        أرجع النتيجة بصيغة JSON Array فقط بدون أي نص إضافي أو علامات markdown، بحيث يحتوي كل عنصر على:
        {"q": "نص السؤال كاملاً", "options": ["الاختيار الأول", "الاختيار الثاني", "الاختيار الثالث", "الاختيار الرابع"], "correct": 0, "has_diagram": true, "explanation": "شرح علمي مبسط لسبب صحة هذه الإجابة في الكيمياء"}
        حيث correct هو رقم الإجابة الصحيحة (0 للأول، 1 للثاني، 2 للثالث، 3 للرابع)، و has_diagram يكون true إذا كان السؤال يعتمد على رسمة أو شكل بياني في الصورة.`;

        try {
                      const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify({
                    model: "gemini-2.5-flash",
                    input: [
                        {
                            role: "user",
                            content: [
                                { type: "text", text: promptText },
                                { type: "image", source: { type: "base64", media_type: mimeType, data: base64Data } }
                            ]
                        }
                    ]
                })
            });

            const result = await response.json();
            if (!response.ok) {
                console.error("Google Error Details:", result);
                alert("رسالة جوجل: " + (result.error?.message || JSON.stringify(result)));
                throw new Error("Bad Request");
            }

            let rawText = "";
            if (result.outputs && result.outputs.length > 0) {
                const lastOut = result.outputs[result.outputs.length - 1];
                rawText = lastOut.text || (lastOut.content && lastOut.content[0]?.text) || "";
            }

            rawText = rawText.replace(/```json|```/g, '').trim();
            const extracted = JSON.parse(rawText);


            extracted.forEach(item => {
                item.image = item.has_diagram ? e.target.result : null;
                draftQuestions.push(item);
            });

            renderAIDraftPreview();
        } catch (err) {
            console.error(err);
            preview.innerHTML = `<p style="color:var(--danger);">حدث خطأ أثناء تحليل الصورة. تأكد من صحة مفتاح API ووضوح الصورة.</p>`;
        } finally {
            btn.disabled = false;
        }
    };
    reader.readAsDataURL(file);
}

function renderAIDraftPreview() {
    const preview = document.getElementById('aiPreviewContainer');
    const optLetters = ['أ', 'ب', 'ج', 'د'];
    preview.innerHTML = `
        <p style="color:var(--success); font-weight:700; margin-bottom:10px;">✓ تم استخراج ${draftQuestions.length} سؤال بنجاح:</p>
        ${draftQuestions.map((q, idx) => `
            <div style="background:var(--bg-input); padding:12px; border-radius:10px; margin-bottom:10px; border:1px solid #1e293b;">
                <div style="display:flex; justify-content:space-between; gap:10px;">
                    <strong>${idx + 1}. ${q.q}</strong>
                    <button class="btn btn-danger-outline btn-sm" onclick="draftQuestions.splice(${idx}, 1); renderAIDraftPreview();">حذف</button>
                </div>
                <p style="font-size:0.85rem; color:var(--cyan); margin:5px 0;">الإجابة الصح: (${optLetters[q.correct]}) ${q.options[q.correct]}</p>
                <p style="font-size:0.8rem; color:var(--text-muted);">الشرح: ${q.explanation}</p>
                <div style="margin-top:8px; display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                    <label style="font-size:0.8rem; color:var(--gold); cursor:pointer;">
                        <i class="fa-solid fa-image"></i> ${q.image ? 'تغيير صورة الرسمة' : 'إرفاق صورة رسمة'}
                        <input type="file" accept="image/*" style="display:none;" onchange="attachDiagramToQuestion(${idx}, this)">
                    </label>
                    ${q.image ? `<span class="badge badge-success">مرفق رسمة</span>` : ''}
                </div>
            </div>
        `).join('')}
    `;
}

function attachDiagramToQuestion(qIdx, inputEl) {
    const file = inputEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        draftQuestions[qIdx].image = e.target.result;
        renderAIDraftPreview();
    };
    reader.readAsDataURL(file);
}

async function publishExamAdmin() {
    if (draftQuestions.length === 0) return alert("استخرج الأسئلة بالصورة أولاً!");
    const type = document.getElementById('adminExamType').value;
    const duration = Number(document.getElementById('adminExamDuration').value) || 0;
    let payload = { type, duration, questions: draftQuestions };

    if (type === 'lesson') {
        const lessonId = Number(document.getElementById('adminExamLessonSelect').value);
        const lesson = allLessons.find(l => l.id === lessonId);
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

    await db.from('exams').insert([payload]);
    draftQuestions = [];
    document.getElementById('aiPreviewContainer').innerHTML = '';
    document.getElementById('adminExamCompTitle').value = '';
    await fetchAdminExams();
    alert("تم نشر الامتحان بنجاح!");
}
async function fetchAdminStudents() {
    const { data } = await db.from('students').select('*').order('created_at', { ascending: false });
    adminStudentsList = data || [];
    renderAdminStudents();
}

function renderAdminStudents() {
    const q = (document.getElementById('searchStudentInput')?.value || '').trim().toLowerCase();
    const filtered = adminStudentsList.filter(s => s.name.toLowerCase().includes(q) || s.phone.includes(q));
    const tbody = document.getElementById('adminStudentsTable');
    if (!tbody) return;

    tbody.innerHTML = filtered.map(s => {
        const active = s.active_until && new Date(s.active_until) > new Date();
        const badgeHtml = active
            ? '<span class="badge badge-success">مشترك</span>'
            : '<span class="badge badge-warning">غير مشترك</span>';

        return '<tr>' +
            '<td><strong>' + s.name + '</strong></td>' +
            '<td>' + s.phone + '</td>' +
            '<td>' + (trackLabels[s.track] || s.track) + '</td>' +
            '<td>' + badgeHtml + '</td>' +
            '<td><button class="btn btn-danger-outline btn-sm" onclick="deleteStudentAdmin(' + s.id + ')"><i class="fa-solid fa-trash"></i> حذف</button></td>' +
            '</tr>';
    }).join('');
}

async function deleteStudentAdmin(id) {
    if (confirm("هل أنت متأكد من حذف هذا الطالب ورقمه نهائياً من المنصة؟")) {
        await db.from('students').delete().eq('id', id);
        await fetchAdminStudents();
    }
}

async function fetchAdminGrades() {
    const { data } = await db.from('grades').select('*').order('created_at', { ascending: false });
    adminGradesList = data || [];
    renderAdminGrades();
}

function renderAdminGrades() {
    const q = (document.getElementById('searchGradeInput')?.value || '').trim().toLowerCase();
    const filtered = adminGradesList.filter(g =>
        g.student_name.toLowerCase().includes(q) ||
        g.student_phone.includes(q) ||
        g.exam_title.toLowerCase().includes(q)
    );
    const tbody = document.getElementById('adminGradesTable');
    if (!tbody) return;

    tbody.innerHTML = filtered.map(g => {
        const statusHtml = g.allow_retake
            ? '<span class="badge badge-success">متاح الإعادة</span>'
            : '<span class="badge badge-cyan">مُسلّم</span>';

        return '<tr>' +
            '<td><strong>' + g.student_name + '</strong></td>' +
            '<td>' + g.student_phone + '</td>' +
            '<td>' + g.exam_title + '</td>' +
            '<td><strong style="color:var(--gold);">' + g.score + ' / ' + g.total + '</strong></td>' +
            '<td>' + statusHtml + '</td>' +
            '<td style="display:flex; gap:6px;">' +
                '<button class="btn btn-cyan btn-sm" onclick="allowRetakeAdmin(' + g.id + ')"><i class="fa-solid fa-rotate-right"></i> إعادة</button>' +
                '<button class="btn btn-danger-outline btn-sm" onclick="deleteGradeAdmin(' + g.id + ')"><i class="fa-solid fa-trash"></i> حذف</button>' +
            '</td>' +
            '</tr>';
    }).join('');
}
async function allowRetakeAdmin(id) {
    await db.from('grades').update({ allow_retake: true }).eq('id', id);
    await fetchAdminGrades();
    alert("تم السماح للطالب بإعادة الامتحان مرة أخرى.");
}

async function deleteGradeAdmin(id) {
    if (confirm("هل أنت متأكد من حذف هذه الدرجة نهائياً؟")) {
        await db.from('grades').delete().eq('id', id);
        await fetchAdminGrades();
    }
}

// --- حفظ إعدادات الدفع والأدمن والـ AI ---
async function saveAdminSettings() {
    const vodafone_cash = document.getElementById('setVodafoneInput').value.trim();
    const instapay = document.getElementById('setInstapayInput').value.trim();
    const gemini_api_key = document.getElementById('setGeminiKeyInput').value.trim();
    const admin_user = document.getElementById('setAdminUserInput').value.trim();
    const newPass = document.getElementById('setAdminPassInput').value.trim();

    let updateObj = { vodafone_cash, instapay, gemini_api_key, admin_user };
    if (newPass) updateObj.admin_pass = newPass;

    await db.from('platform_settings').update(updateObj).eq('id', 1);
    await loadPlatformSettings();
    alert("تم حفظ كافة الإعدادات بنجاح!");
}

// ================= 9. أدوات مساعدة عامة =================
function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
}

function scrollToSection(id) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
}

function copyText(txt) {
    navigator.clipboard.writeText(txt);
    alert("تم النسخ: " + txt);
}
// ================= تفعيل دخول لوحة التحكم =================
let adminStudentsList = [];
let adminGradesList = [];

function checkAdminSession() {
    if (sessionStorage.getItem('amr_admin_logged') === 'true') {
        document.getElementById('adminLoginGate').style.display = 'none';
        document.getElementById('adminDashboardWrapper').style.display = 'block';
        loadAllAdminData();
    }
}

async function handleAdminLogin(e) {
    e.preventDefault();
    const u = document.getElementById('adminUserInput').value.trim();
    const p = document.getElementById('adminPassInput').value.trim();

    const { data, error } = await db.from('platform_settings')
        .select('*').eq('id', 1).eq('admin_user', u).eq('admin_pass', p).single();

    if (error || !data) {
        alert("اسم المستخدم أو كلمة المرور غير صحيحة!");
        return;
    }

    sessionStorage.setItem('amr_admin_logged', 'true');
    checkAdminSession();
}

function logoutAdmin() {
    sessionStorage.removeItem('amr_admin_logged');
    location.reload();
}

function switchAdminTab(secId, btn) {
    document.querySelectorAll('.admin-section').forEach(s => s.style.display = 'none');
    document.getElementById(secId).style.display = 'block';
    document.querySelectorAll('.admin-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
}

async function loadAllAdminData() {
    await loadPlatformSettings();
    const vfIn = document.getElementById('setVodafoneInput');
    const ipIn = document.getElementById('setInstapayInput');
    const usIn = document.getElementById('setAdminUserInput');
    const gmIn = document.getElementById('setGeminiKeyInput');
    if (vfIn) vfIn.value = platformSettings.vodafone_cash || '';
    if (ipIn) ipIn.value = platformSettings.instapay || '';
    if (usIn) usIn.value = platformSettings.admin_user || '';
    if (gmIn) gmIn.value = platformSettings.gemini_api_key || '';

    await Promise.all([
        fetchAdminLessons(),
        fetchAdminExams(),
        fetchAdminCodes(),
        fetchAdminStudents(),
        fetchAdminGrades()
    ]);
}

async function fetchAdminLessons() {
    const { data } = await db.from('lessons').select('*').order('created_at', { ascending: false });
    allLessons = data || [];
    const sel = document.getElementById('adminExamLessonSelect');
    if (sel) sel.innerHTML = allLessons.map(l => '<option value="' + l.id + '">' + l.title + ' (' + trackLabels[l.track] + ')</option>').join('');

    const tbody = document.getElementById('adminLessonsTable');
    if (!tbody) return;
    tbody.innerHTML = allLessons.map(l => {
        const priceHtml = Number(l.price) === 0 ? '<span class="badge badge-success">مجانية</span>' : l.price + ' ج';
        return '<tr>' +
            '<td><strong>' + l.title + '</strong></td>' +
            '<td>' + trackLabels[l.track] + '</td>' +
            '<td>' + priceHtml + '</td>' +
            '<td style="display:flex; gap:6px;">' +
                '<button class="btn btn-cyan btn-sm" onclick="startEditLesson(' + l.id + ')"><i class="fa-solid fa-pen"></i> تعديل</button>' +
                '<button class="btn btn-danger-outline btn-sm" onclick="deleteLessonAdmin(' + l.id + ')"><i class="fa-solid fa-trash"></i> حذف</button>' +
            '</td>' +
            '</tr>';
    }).join('');
}

async function saveLessonAdmin() {
    const editId = document.getElementById('editLessonId').value;
    const title = document.getElementById('lessonTitleInput').value.trim();
    const track = document.getElementById('lessonTrackInput').value;
    const price = Number(document.getElementById('lessonPriceInput').value) || 0;
    const video_url = document.getElementById('lessonVideoInput').value.trim();
    const pdf_url = document.getElementById('lessonPdfInput').value.trim();

    if (!title || !video_url) return alert("يرجى إدخال عنوان الحصة ورابط الفيديو!");

    if (editId) {
        await db.from('lessons').update({ title, track, price, video_url, pdf_url }).eq('id', editId);
        cancelEditLesson();
    } else {
        await db.from('lessons').insert([{ title, track, price, video_url, pdf_url }]);
    }

    document.getElementById('lessonTitleInput').value = '';
    document.getElementById('lessonVideoInput').value = '';
    document.getElementById('lessonPdfInput').value = '';
    document.getElementById('lessonPriceInput').value = '0';
    await fetchAdminLessons();
    alert("تم حفظ الحصة بنجاح!");
}

function startEditLesson(id) {
    const l = allLessons.find(item => item.id === id);
    if (!l) return;
    document.getElementById('editLessonId').value = l.id;
    document.getElementById('lessonTitleInput').value = l.title;
    document.getElementById('lessonTrackInput').value = l.track;
    document.getElementById('lessonPriceInput').value = l.price;
    document.getElementById('lessonVideoInput').value = l.video_url;
    document.getElementById('lessonPdfInput').value = l.pdf_url || '';
    document.getElementById('lessonFormTitle').innerHTML = '<i class="fa-solid fa-pen"></i> تعديل الحصة: ' + l.title;
    document.getElementById('saveLessonBtn').innerHTML = '<i class="fa-solid fa-check"></i> حفظ التعديلات';
    document.getElementById('cancelEditLessonBtn').style.display = 'inline-flex';
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelEditLesson() {
    document.getElementById('editLessonId').value = '';
    document.getElementById('lessonTitleInput').value = '';
    document.getElementById('lessonVideoInput').value = '';
    document.getElementById('lessonPdfInput').value = '';
    document.getElementById('lessonPriceInput').value = '0';
    document.getElementById('lessonFormTitle').innerHTML = '<i class="fa-solid fa-plus-circle"></i> إضافة حصة جديدة';
    document.getElementById('saveLessonBtn').innerHTML = '<i class="fa-solid fa-check"></i> نشر الحصة الآن';
    document.getElementById('cancelEditLessonBtn').style.display = 'none';
}

async function deleteLessonAdmin(id) {
    if (confirm("هل أنت متأكد من حذف هذه الحصة نهائياً؟")) {
        await db.from('lessons').delete().eq('id', id);
        await fetchAdminLessons();
    }
}

function toggleAdminExamFields() {
    const type = document.getElementById('adminExamType').value;
    document.getElementById('adminExamLessonWrap').style.display = type === 'lesson' ? 'block' : 'none';
    document.getElementById('adminExamTrackWrap').style.display = type === 'comprehensive' ? 'block' : 'none';
    document.getElementById('adminExamTitleWrap').style.display = type === 'comprehensive' ? 'block' : 'none';
}

async function fetchAdminExams() {
    const { data } = await db.from('exams').select('*').order('created_at', { ascending: false });
    allExams = data || [];
    const tbody = document.getElementById('adminExamsTable');
    if (!tbody) return;
    tbody.innerHTML = allExams.map(ex => {
        const typeTxt = (ex.type === 'comprehensive' ? 'شامل' : 'حصة') + ' - ' + trackLabels[ex.track];
        const durTxt = Number(ex.duration) === 0 ? 'مفتوح' : ex.duration + ' د';
        const qCount = (ex.questions ? ex.questions.length : 0) + ' سؤال';
        return '<tr>' +
            '<td><strong>' + ex.title + '</strong></td>' +
            '<td>' + typeTxt + '</td>' +
            '<td>' + durTxt + '</td>' +
            '<td>' + qCount + '</td>' +
            '<td><button class="btn btn-danger-outline btn-sm" onclick="deleteExamAdmin(' + ex.id + ')"><i class="fa-solid fa-trash"></i></button></td>' +
            '</tr>';
    }).join('');
}

async function deleteExamAdmin(id) {
    if (confirm("هل أنت متأكد من حذف هذا الامتحان؟")) {
        await db.from('exams').delete().eq('id', id);
        await fetchAdminExams();
    }
}

async function generateNewCodeAdmin() {
    const track = document.getElementById('adminCodeTrack').value;
    const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
    const code = 'AMR-' + rand + '-30D';
    await db.from('access_codes').insert([{ code, track }]);
    await fetchAdminCodes();
}

async function fetchAdminCodes() {
    const { data } = await db.from('access_codes').select('*').order('created_at', { ascending: false });
    const tbody = document.getElementById('adminCodesTable');
    if (!tbody) return;
    tbody.innerHTML = (data || []).map(c => {
        const statusHtml = c.is_used
            ? '<span class="badge badge-warning">مُستخدم (' + (c.used_by_phone || '') + ')</span>'
            : '<span class="badge badge-success">متاح</span>';
        const expTxt = c.expires_at ? new Date(c.expires_at).toLocaleDateString('ar-EG') : 'يبدأ عند التفعيل';
        return '<tr>' +
            '<td><strong style="color:var(--gold); letter-spacing:1px;">' + c.code + '</strong></td>' +
            '<td>' + trackLabels[c.track] + '</td>' +
            '<td>' + statusHtml + '</td>' +
            '<td>' + expTxt + '</td>' +
            '<td style="display:flex; gap:6px;">' +
                '<button class="btn btn-outline btn-sm" onclick="copyText(\'' + c.code + '\')"><i class="fa-solid fa-copy"></i> نسخ</button>' +
                '<button class="btn btn-danger-outline btn-sm" onclick="deleteCodeAdmin(' + c.id + ')"><i class="fa-solid fa-trash"></i></button>' +
            '</td>' +
            '</tr>';
    }).join('');
}

async function deleteCodeAdmin(id) {
    if (confirm("هل تريد حذف هذا الكود من القائمة؟")) {
        await db.from('access_codes').delete().eq('id', id);
        await fetchAdminCodes();
    }
}

// ================= حفظ الإعدادات + تشغيل الـ AI =================
async function saveAdminSettings() {
    const vodafone_cash = document.getElementById('setVodafoneInput').value.trim();
    const instapay = document.getElementById('setInstapayInput').value.trim();
    const geminiInputEl = document.getElementById('setGeminiKeyInput');
    const gemini_api_key = geminiInputEl ? geminiInputEl.value.trim() : '';
    const admin_user = document.getElementById('setAdminUserInput').value.trim();
    const newPass = document.getElementById('setAdminPassInput').value.trim();

    let updateObj = { vodafone_cash, instapay, gemini_api_key, admin_user };
    if (newPass) updateObj.admin_pass = newPass;

    const { error } = await db.from('platform_settings').update(updateObj).eq('id', 1);
    if (error) {
        alert("خطأ في الحفظ: " + error.message);
        return;
    }

    platformSettings.gemini_api_key = gemini_api_key;
    alert("تم حفظ المفتاح والإعدادات بنجاح!");
}

async function extractQuestionsWithAI() {
    const fileInput = document.getElementById('examImageInput');
    const file = fileInput.files[0];
    if (!file) return alert("يرجى اختيار صورة صفحة الأسئلة أولاً!");

    const apiKey = (document.getElementById('setGeminiKeyInput')?.value || platformSettings.gemini_api_key || '').trim();
    if (!apiKey) return alert("يرجى إضافة مفتاح Gemini API أولاً في تبويب (الدفع والإعدادات)!");

    const btn = document.getElementById('extractAiBtn');
    const preview = document.getElementById('aiPreviewContainer');
    btn.disabled = true;
    preview.innerHTML = '<p style="color:var(--gold);"><i class="fa-solid fa-spinner fa-spin"></i> جاري قراءة الصورة وتفنيط أسئلة الكيمياء بالذكاء الاصطناعي...</p>';

    const reader = new FileReader();
    reader.onload = async function(e) {
        const base64Data = e.target.result.split(',')[1];
        const mimeType = file.type;

        const promptText = 'أنت خبير كيمياء للمرحلة الثانوية في مصر. استخرج جميع أسئلة الاختيار من متعدد الموجودة في هذه الصورة بدقة. أرجع النتيجة بصيغة JSON Array فقط بدون أي نص إضافي، بحيث يحتوي كل عنصر على: {"q": "نص السؤال", "options": ["الاختيار 1", "الاختيار 2", "الاختيار 3", "الاختيار 4"], "correct": 0, "has_diagram": true, "explanation": "شرح علمي مبسط لسبب صحة الإجابة"}';

        try {
      const url ="https://generativelanguage.googleapis.com/v1beta/interactions";
const response = await fetch(url, {

                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify({
                    model: "gemini-4-hydrogen",
                    input: [
                        { text: promptText },
                        { inline_data: { mime_type: mimeType, data: base64Data } }
                    ]
                })
            });

            const result = await response.json();
            let rawText = "";
            if (result.outputs && result.outputs.length > 0) {
                rawText = result.outputs[result.outputs.length - 1].text || JSON.stringify(result.outputs);
            } else if (result.candidates) {
                rawText = result.candidates[0].content.parts[0].text;
            }

            rawText = rawText.replace(/```json|```/g, '').trim();
            const extracted = JSON.parse(rawText);

            extracted.forEach(item => {
                item.image = item.has_diagram ? e.target.result : null;
                draftQuestions.push(item);
            });

            renderAIDraftPreview();
        } catch (err) {
            console.error(err);
            preview.innerHTML = '<p style="color:var(--danger);">حدث خطأ أثناء تحليل الصورة. تأكد من صحة مفتاح API ووضوح الصورة.</p>';
        } finally {
            btn.disabled = false;
        }
    };
    reader.readAsDataURL(file);
}
