// ================= 1. إعدادات الاتصال بـ Supabase =================
const SUPABASE_URL = "https://melkmyrdfincdwpgwhqv.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Clmf5lIY81PxPN5iwe78HA_wAcvo0eU";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// المتغيرات العامة
let currentStudent = JSON.parse(localStorage.getItem('amr_student_user')) || null;
let allPackages = [];
let allLessons = [];
let allExams = [];
let selectedTrackFilter = null;
let selectedPackageFilter = null;
let targetPackageForPayment = null;

let platformSettings = {
    vodafone_cash: '01000000000',
    instapay: 'amromar@instapay',
    gemini_api_key: ''
};

// متغيرات الامتحان والأدمن
let activeExam = null;
let currentQIndex = 0;
let studentAnswers = {};
let examTimer = null;
let draftQuestions = [];
let adminStudentsList = [];
let adminGradesList = [];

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
   await loadPlatformSettings(false);


    if (document.getElementById('lessonsGrid')) {
        await verifyStudentSession();
        await fetchPlatformContent();
    }

    if (document.getElementById('adminLoginGate')) {
        checkAdminSession();
    }
});

async function loadPlatformSettings(isAdmin = false) {
    const columns = isAdmin ? '*' : 'id, vodafone_cash, instapay';
    const { data } = await db.from('platform_settings').select(columns).eq('id', 1).single();
    if (data) {
        platformSettings = { ...platformSettings, ...data };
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
    nav.classList.toggle('show-mobile', typeof forceState === 'boolean' ? forceState : undefined);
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
        name, phone, password, track, active_session: sessionToken, unlocked_packages: []
    }]).select().single();

    if (error) {
        alert("رقم الموبايل مسجل بالفعل! جرب تسجيل الدخول أو استخدم رقماً آخر.");
        return;
    }

    currentStudent = data;
    localStorage.setItem('amr_student_user', JSON.stringify(data));
    closeModal('studentAuthModal');
    updateStudentUI();
    selectTrack(track, null);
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
    selectTrack(user.track, null);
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
    renderPackagesAndLessons();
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

    const unlockedCount = (currentStudent.unlocked_packages || []).length;
    const subBadge = document.getElementById('studentSubBadge');
    if (unlockedCount > 0) {
        subBadge.className = 'badge badge-success';
        subBadge.innerText = `مفعل (${unlockedCount} باكدج)`;
    } else {
        subBadge.className = 'badge badge-warning';
        subBadge.innerText = 'اختر باكدج من صفك وفعل الكود';
    }
}

function isPackageUnlocked(pkg) {
    if (!pkg) return true;
    if (Number(pkg.price) === 0) return true;
    if (!currentStudent) return false;
    const unlocked = currentStudent.unlocked_packages || [];
    return unlocked.includes(Number(pkg.id));
}

// ================= 4. تفعيل أكواد الباكدجات =================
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

    const targetPkg = allPackages.find(p => Number(p.id) === Number(codeRecord.package_id));
    if (targetPkg && targetPkg.track !== currentStudent.track) {
        alert(`هذا الكود مخصص لباكدج (${targetPkg.title}) التابع لـ (${trackLabels[targetPkg.track]}) وليس لصفك المسجل!`);
        return false;
    }

    const pkgId = Number(codeRecord.package_id);
    const currentUnlocked = Array.isArray(currentStudent.unlocked_packages) ? [...currentStudent.unlocked_packages] : [];
    if (!currentUnlocked.includes(pkgId)) {
        currentUnlocked.push(pkgId);
    }

    await db.from('access_codes').update({
        is_used: true,
        used_by_phone: currentStudent.phone
    }).eq('id', codeRecord.id);

    await db.from('students').update({ unlocked_packages: currentUnlocked }).eq('id', currentStudent.id);

    currentStudent.unlocked_packages = currentUnlocked;
    localStorage.setItem('amr_student_user', JSON.stringify(currentStudent));
    updateStudentUI();

    if (targetPkg) {
        selectedTrackFilter = targetPkg.track;
        selectedPackageFilter = pkgId;
    }
    renderPackagesAndLessons();
    alert(`تم تفعيل (${targetPkg ? targetPkg.title : 'الباكدج'}) بنجاح! يمكنك الآن مشاهدة جميع فيديوهاته وحل امتحاناته.`);
    return true;
}
// ================= 5. عرض الصفوف والباكدجات والحصص =================
async function fetchPlatformContent() {
    const loader = document.getElementById('lessonsLoader');
    if (loader) loader.style.display = 'block';

    const [pkgRes, lessonsRes, examsRes] = await Promise.all([
        db.from('packages').select('*').order('created_at', { ascending: true }),
        db.from('lessons').select('*').order('created_at', { ascending: true }),
        db.from('exams').select('*').order('created_at', { ascending: true })
    ]);

    allPackages = pkgRes.data || [];
    allLessons = lessonsRes.data || [];
    allExams = examsRes.data || [];

    if (loader) loader.style.display = 'none';

    if (currentStudent && !selectedTrackFilter) {
        selectedTrackFilter = currentStudent.track;
    }
    renderPackagesAndLessons();
}

function selectTrack(trackCode, cardEl) {
    document.querySelectorAll('.track-card').forEach(c => c.classList.remove('selected-track'));
    if (cardEl) cardEl.classList.add('selected-track');

    selectedTrackFilter = trackCode;
    selectedPackageFilter = null;

    const titleEl = document.getElementById('currentTrackTitle');
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-layer-group"></i> باكدجات وحصص ${trackLabels[trackCode]}`;

    renderPackagesAndLessons();
    scrollToSection('lessonsSection');
}

function resetHomeFilter() {
    document.querySelectorAll('.track-card').forEach(c => c.classList.remove('selected-track'));
    selectedTrackFilter = null;
    selectedPackageFilter = null;
    const titleEl = document.getElementById('currentTrackTitle');
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-layer-group"></i> جميع الباكدجات والحصص المتاحة`;
    renderPackagesAndLessons();
}

function openPackageContent(pkgId) {
    const pkg = allPackages.find(p => Number(p.id) === Number(pkgId));
    if (!pkg) return;

    if (!isPackageUnlocked(pkg)) {
        targetPackageForPayment = pkg;
        const label = document.getElementById('payModalPackageName');
        if (label) label.innerText = `الباكدج المطلوب: ${pkg.title} (${pkg.price} جنيه)`;
        document.getElementById('paymentModal').style.display = 'flex';
        return;
    }

    selectedPackageFilter = Number(pkgId);
    renderPackagesAndLessons();
}

function renderPackagesAndLessons() {
    const pkgGrid = document.getElementById('packagesGrid');
    const lessonsGrid = document.getElementById('lessonsGrid');
    if (!pkgGrid || !lessonsGrid) return;

    const filteredPackages = selectedTrackFilter
        ? allPackages.filter(p => p.track === selectedTrackFilter)
        : allPackages;

    if (filteredPackages.length === 0) {
        pkgGrid.innerHTML = '';
    } else {
        pkgGrid.innerHTML = filteredPackages.map(pkg => {
            const unlocked = isPackageUnlocked(pkg);
            const isSelected = Number(selectedPackageFilter) === Number(pkg.id);
            const count = allLessons.filter(l => Number(l.package_id) === Number(pkg.id)).length;

            return `
                <div class="track-card ${isSelected ? 'selected-track' : ''}" onclick="openPackageContent(${pkg.id})">
                    <div class="track-icon ${unlocked ? 'icon-cyan' : ''}">
                        <i class="fa-solid ${unlocked ? 'fa-box-open' : 'fa-lock'}"></i>
                    </div>
                    <h3>${pkg.title}</h3>
                    <p style="color: var(--text-muted); font-size: 0.85rem; margin: 6px 0;">
                        ${trackLabels[pkg.track]} • ${count} حصص
                    </p>
                    <span class="badge ${unlocked ? 'badge-success' : 'badge-gold'}">
                        ${Number(pkg.price) === 0 ? 'باكدج مجاني' : (unlocked ? 'مُفعل ومفتوح ✓' : pkg.price + ' جنيه - اضغط للتفعيل')}
                    </span>
                </div>
            `;
        }).join('');
    }

    let filteredLessons = [];
    if (selectedPackageFilter) {
        filteredLessons = allLessons.filter(l => Number(l.package_id) === Number(selectedPackageFilter));
    } else if (selectedTrackFilter) {
        filteredLessons = allLessons.filter(l => l.track === selectedTrackFilter && !l.package_id);
    } else {
        filteredLessons = allLessons.filter(l => !l.package_id);
    }

    if (filteredLessons.length === 0) {
        lessonsGrid.innerHTML = filteredPackages.length > 0
            ? `<p style="color: var(--cyan); grid-column: 1/-1; text-align: center; padding: 15px;">اضغط على أي باكدج بالأعلى لعرض فيديوهاته وامتحاناته.</p>`
            : `<p style="color: var(--text-muted); grid-column: 1/-1; text-align: center; padding: 30px;">لا توجد حصص منشورة في هذا المسار حالياً.</p>`;
        return;
    }

    lessonsGrid.innerHTML = filteredLessons.map(lesson => {
        const parentPkg = allPackages.find(p => Number(p.id) === Number(lesson.package_id));
        const isFree = Number(lesson.price) === 0 && (!parentPkg || Number(parentPkg.price) === 0);
        const canAccess = isFree || (parentPkg && isPackageUnlocked(parentPkg));
        const linkedExam = allExams.find(e => e.type === 'lesson' && Number(e.lesson_id) === Number(lesson.id));

        return `
            <div class="lesson-card">
                <div>
                    <div class="lesson-card-top">
                        <span class="badge badge-cyan">${parentPkg ? parentPkg.title : trackLabels[lesson.track]}</span>
                        <span class="badge ${canAccess ? 'badge-success' : 'badge-gold'}">
                            ${canAccess ? 'متاح للمشاهدة' : 'مغلق'}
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
    const lesson = allLessons.find(l => Number(l.id) === Number(lessonId));
    if (!lesson) return;

    if (!canAccess) {
        const pkg = allPackages.find(p => Number(p.id) === Number(lesson.package_id));
        const label = document.getElementById('payModalPackageName');
        if (label) label.innerText = pkg ? `الباكدج المطلوب: ${pkg.title} (${pkg.price} جنيه)` : '';
        document.getElementById('paymentModal').style.display = 'flex';
        return;
    }

    document.getElementById('videoModalTitle').innerText = lesson.title;
    const container = document.getElementById('videoEmbedContainer');
    container.style.position = 'relative';

    // دروع الحماية (أعلى يمين ويسار + أسفل يمين ويسار بلون أحمر خفيف للتجربة)
       // دروع الحماية الشفافة (تغطي الأعلى بالكامل + الأسفل بالكامل ما عدا أزرار التشغيل والتكبير وشريط التقديم)
       // دروع الحماية الشفافة (ممتدة بالكامل من اليمين للشمال)
    const shields = `
        <div oncontextmenu="return false;" style="position:absolute; top:0; left:0; width:100%; height:65px; z-index:9999; background:transparent;"></div>
        <div oncontextmenu="return false;" style="position:absolute; bottom:0; left:46px; width:calc(100% - 92px); height:40px; z-index:9999; background:transparent;"></div>
    `;


    container.innerHTML = shields + parseVideoUrlToEmbed(lesson.video_url);
    document.getElementById('videoPlayerModal').style.display = 'flex';
}


function parseVideoUrlToEmbed(url) {
    if (!url) return '<p style="color:#fff; padding:20px; text-align:center;">رابط الفيديو غير متاح</p>';
    const cleanUrl = url.trim();

    // دروع الحماية مدمجة مباشرة (أعلى يمين ويسار + أسفل يمين ويسار)
    const directShields = `
        <div oncontextmenu="return false;" style="position:absolute; top:0; right:0; width:150px; height:62px; z-index:999; background:transparent;"></div>
        <div oncontextmenu="return false;" style="position:absolute; top:0; left:0; right:150px; height:62px; z-index:999; background:transparent;"></div>

    `;

    // 1. روابط يوتيوب بكل أشكالها
    const ytMatch = cleanUrl.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (ytMatch && ytMatch[1]) {
        const ytEmbed = ["https://www.", "youtube-nocookie", ".com/embed/", ytMatch[1], "?autoplay=1&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1"].join("");
        return `
            ${directShields}
            <iframe src="${ytEmbed}" title="مشغل الحصة" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
        `;
    }

    // 2. روابط جوجل درايف
    const driveMatch = cleanUrl.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([a-zA-Z0-9_-]+)/);
    if (driveMatch && driveMatch[1]) {
        const driveEmbed = ["https://drive.", "google", ".com/file/d/", driveMatch[1], "/preview"].join("");
        return `
            <div oncontextmenu="return false;" style="position:absolute; top:0; right:0; width:80px; height:62px; z-index:999; background:transparent;"></div>
            <iframe src="${driveEmbed}" frameborder="0" allow="autoplay; fullscreen" allowfullscreen></iframe>
        `;
    }

    // 3. روابط فيميو (Vimeo)
    const vimeoMatch = cleanUrl.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vimeoMatch && vimeoMatch[1]) {
        const vimeoEmbed = ["https://player.", "vimeo", ".com/video/", vimeoMatch[1], "?autoplay=1&title=0&byline=0&portrait=0"].join("");
        return `<iframe src="${vimeoEmbed}" frameborder="0" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
    }

    // 4. ملفات فيديو مباشرة MP4
    if (cleanUrl.match(/\.(mp4|webm|ogg)(\?.*)?$/i)) {
        return `<video src="${cleanUrl}" controls controlsList="nodownload" oncontextmenu="return false;" autoplay playsinline style="width:100%; height:100%;"></video>`;
    }

    return `<iframe src="${cleanUrl}" frameborder="0" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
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
    const finalPdfUrl = formatGoogleDrivePdfUrl(url);
    if (!finalPdfUrl) {
        alert("رابط المذكرة غير متاح حالياً.");
        return;
    }
    window.open(finalPdfUrl, '_blank', 'noopener,noreferrer');
}


// ================= 6. الامتحانات الشاملة وامتحان الحصة =================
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
        .select('*').eq('student_id', currentStudent.id).eq('exam_id', examId).maybeSingle();

    if (prevGrade && !prevGrade.allow_retake) {
        alert(`لقد قمت بأداء هذا الامتحان مسبقاً ودرجتك (${prevGrade.score} من ${prevGrade.total}) مسجلة عند المستر.`);
        return;
    }

    activeExam = allExams.find(e => Number(e.id) === Number(examId));
    if (!activeExam || !Array.isArray(activeExam.questions) || activeExam.questions.length === 0) {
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
        const isRight = Number(userAns) === Number(qObj.correct);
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
// ================= 7. لوحة التحكم (Admin) =================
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

    const { data, error } = await db.rpc('verify_admin_login', { u_input: u, p_input: p });

    if (error || !data || data.length === 0) {
        alert("اسم المستخدم أو كلمة المرور غير صحيحة!");
        return;
    }

    platformSettings = { ...platformSettings, ...data[0] };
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
    await loadPlatformSettings(true);
    const vfIn = document.getElementById('setVodafoneInput');

    const ipIn = document.getElementById('setInstapayInput');
    const usIn = document.getElementById('setAdminUserInput');
    const gmIn = document.getElementById('setGeminiKeyInput');
    if (vfIn) vfIn.value = platformSettings.vodafone_cash || '';
    if (ipIn) ipIn.value = platformSettings.instapay || '';
    if (usIn) usIn.value = platformSettings.admin_user || '';
    if (gmIn) gmIn.value = platformSettings.gemini_api_key || '';

    await Promise.all([
        fetchAdminPackages(),
        fetchAdminLessons(),
        fetchAdminExams(),
        fetchAdminCodes(),
        fetchAdminStudents(),
        fetchAdminGrades()
    ]);
}

// --- إدارة الباكدجات ---
async function savePackageAdmin() {
    const title = document.getElementById('pkgTitleInput').value.trim();
    const track = document.getElementById('pkgTrackInput').value;
    const price = Number(document.getElementById('pkgPriceInput').value) || 0;

    if (!title) return alert("اكتب اسم الباكدج أولاً (مثلاً: باكدج الشهر الأول)!");

    const { error } = await db.from('packages').insert([{ title, track, price }]);
    if (error) return alert("خطأ أثناء إنشاء الباكدج: " + error.message);

    document.getElementById('pkgTitleInput').value = '';
    document.getElementById('pkgPriceInput').value = '0';
    await fetchAdminPackages();
    alert("تم إنشاء الباكدج بنجاح! يمكنك الآن إضافة الحصص بداخله وتوليد أكواد له.");
}

async function fetchAdminPackages() {
    const { data } = await db.from('packages').select('*').order('created_at', { ascending: false });
    allPackages = data || [];

    const lessonPkgSel = document.getElementById('lessonPackageInput');
    if (lessonPkgSel) {
        lessonPkgSel.innerHTML = `<option value="">-- بدون باكدج (حصة مستقلة) --</option>` +
            allPackages.map(p => `<option value="${p.id}">${p.title} (${trackLabels[p.track]})</option>`).join('');
    }

    const codePkgSel = document.getElementById('adminCodePackageSelect');
    if (codePkgSel) {
        codePkgSel.innerHTML = allPackages.map(p =>
            `<option value="${p.id}">${p.title} - ${trackLabels[p.track]}</option>`
        ).join('');
    }

    const tbody = document.getElementById('adminPackagesTable');
    if (!tbody) return;
    tbody.innerHTML = allPackages.map(p => `
        <tr>
            <td><strong>${p.title}</strong></td>
            <td>${trackLabels[p.track]}</td>
            <td>${Number(p.price) === 0 ? '<span class="badge badge-success">مجاني</span>' : p.price + ' ج'}</td>
            <td><button class="btn btn-danger-outline btn-sm" onclick="deletePackageAdmin(${p.id})"><i class="fa-solid fa-trash"></i></button></td>
        </tr>
    `).join('');
}

async function deletePackageAdmin(id) {
    if (confirm("تحذير: حذف الباكدج سيحذف جميع الحصص والأكواد المرتبطة به! هل أنت متأكد؟")) {
        await db.from('packages').delete().eq('id', id);
        await Promise.all([fetchAdminPackages(), fetchAdminLessons(), fetchAdminCodes()]);
    }
}
// --- إدارة الحصص ---
async function fetchAdminLessons() {
    const { data } = await db.from('lessons').select('*').order('created_at', { ascending: false });
    allLessons = data || [];

    const sel = document.getElementById('adminExamLessonSelect');
    if (sel) {
        sel.innerHTML = allLessons.map(l =>
            `<option value="${l.id}">${l.title} (${trackLabels[l.track]})</option>`
        ).join('');
    }

    const tbody = document.getElementById('adminLessonsTable');
    if (!tbody) return;
    tbody.innerHTML = allLessons.map(l => {
        const pkg = allPackages.find(p => Number(p.id) === Number(l.package_id));
        const pkgLabel = pkg ? pkg.title : 'حصة مستقلة';
        return `
            <tr>
                <td><strong>${l.title}</strong></td>
                <td>${trackLabels[l.track]} (${pkgLabel})</td>
                <td>${Number(l.price) === 0 ? '<span class="badge badge-success">مجانية</span>' : l.price + ' ج'}</td>
                <td style="display:flex; gap:6px;">
                    <button class="btn btn-cyan btn-sm" onclick="startEditLesson(${l.id})"><i class="fa-solid fa-pen"></i> تعديل</button>
                    <button class="btn btn-danger-outline btn-sm" onclick="deleteLessonAdmin(${l.id})"><i class="fa-solid fa-trash"></i> حذف</button>
                </td>
            </tr>
        `;
    }).join('');
}

async function saveLessonAdmin() {

    const editId = document.getElementById('editLessonId').value;
    const title = document.getElementById('lessonTitleInput').value.trim();
    const track = document.getElementById('lessonTrackInput').value;
    const pkgVal = document.getElementById('lessonPackageInput')?.value;
    const package_id = pkgVal ? Number(pkgVal) : null;
    const price = Number(document.getElementById('lessonPriceInput').value) || 0;
    const video_url = document.getElementById('lessonVideoInput').value.trim();
    const pdf_url = document.getElementById('lessonPdfInput').value.trim();

    if (!title || !video_url) return alert("يرجى إدخال عنوان الحصة ورابط الفيديو!");

    const payload = { title, track, package_id, price, video_url, pdf_url };
    if (editId) {
        await db.from('lessons').update(payload).eq('id', editId);
        cancelEditLesson();
    } else {
        await db.from('lessons').insert([payload]);
    }

    document.getElementById('lessonTitleInput').value = '';
    document.getElementById('lessonVideoInput').value = '';
    document.getElementById('lessonPdfInput').value = '';
    document.getElementById('lessonPriceInput').value = '0';
    await fetchAdminLessons();
    alert("تم حفظ الحصة بنجاح!");
}

function startEditLesson(id) {
    const l = allLessons.find(item => Number(item.id) === Number(id));
    if (!l) return;
    document.getElementById('editLessonId').value = l.id;
    document.getElementById('lessonTitleInput').value = l.title;
    document.getElementById('lessonTrackInput').value = l.track;
    if (document.getElementById('lessonPackageInput')) {
        document.getElementById('lessonPackageInput').value = l.package_id || '';
    }
    document.getElementById('lessonPriceInput').value = l.price;
    document.getElementById('lessonVideoInput').value = l.video_url;
    document.getElementById('lessonPdfInput').value = l.pdf_url || '';
    document.getElementById('lessonFormTitle').innerHTML = `<i class="fa-solid fa-pen"></i> تعديل الحصة: ${l.title}`;
    document.getElementById('saveLessonBtn').innerHTML = `<i class="fa-solid fa-check"></i> حفظ التعديلات`;
    document.getElementById('cancelEditLessonBtn').style.display = 'inline-flex';
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelEditLesson() {
    document.getElementById('editLessonId').value = '';
    document.getElementById('lessonTitleInput').value = '';
    document.getElementById('lessonVideoInput').value = '';
    document.getElementById('lessonPdfInput').value = '';
    document.getElementById('lessonPriceInput').value = '0';
    document.getElementById('lessonFormTitle').innerHTML = `<i class="fa-solid fa-plus-circle"></i> إضافة حصة جديدة`;
    document.getElementById('saveLessonBtn').innerHTML = `<i class="fa-solid fa-check"></i> نشر الحصة الآن`;
    document.getElementById('cancelEditLessonBtn').style.display = 'none';
}

async function deleteLessonAdmin(id) {
    if (confirm("هل أنت متأكد من حذف هذه الحصة نهائياً؟")) {
        await db.from('lessons').delete().eq('id', id);
        await fetchAdminLessons();
    }
}
// --- إدارة الامتحانات والـ AI ---
function toggleAdminExamFields() {
    const type = document.getElementById('adminExamType').value;
    document.getElementById('adminExamLessonWrap').style.display = type === 'lesson' ? 'block' : 'none';
    document.getElementById('adminExamTrackWrap').style.display = type === 'comprehensive' ? 'block' : 'none';
    document.getElementById('adminExamTitleWrap').style.display = type === 'comprehensive' ? 'block' : 'none';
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
        const mimeType = file.type || 'image/jpeg';

        const promptText = `أنت خبير كيمياء للمرحلة الثانوية في مصر. استخرج جميع أسئلة الاختيار من متعدد الموجودة في هذه الصورة بدقة.
أرجع النتيجة بصيغة JSON Array فقط بدون أي نص إضافي أو علامات markdown، بحيث يحتوي كل عنصر على:
{"q": "نص السؤال كاملاً", "options": ["الاختيار الأول", "الاختيار الثاني", "الاختيار الثالث", "الاختيار الرابع"], "correct": 0, "has_diagram": false, "explanation": "شرح علمي مبسط لسبب صحة هذه الإجابة في الكيمياء"}
حيث correct هو رقم الإجابة الصحيحة (0 للأول، 1 للثاني، 2 للثالث، 3 للرابع)، و has_diagram يكون true فقط إذا كان السؤال يعتمد على رسمة أو شكل بياني في الصورة.`;

                     try {
            const p1 = "https://";
            const p2 = "generativelanguage";
            const p3 = ".googleapis.com";
            const p4 = "/v1beta/models/gemini-3.5-flash-lite:generateContent";
            const fullUrl = p1 + p2 + p3 + p4;

            const response = await fetch(fullUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify({
                    contents: [{
                        parts: [
                            { text: promptText },
                            { inline_data: { mime_type: mimeType, data: base64Data } }
                        ]
                    }]
                })
            });



            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.error?.message || "خطأ في الاتصال بخادم Gemini");
            }

            let rawText = result.candidates[0].content.parts[0].text;
            rawText = rawText.replace(/```json|```/g, '').trim();
            const extracted = JSON.parse(rawText);

            extracted.forEach(item => {
                item.image = item.has_diagram ? e.target.result : null;
                draftQuestions.push(item);
            });

            renderAIDraftPreview();
        } catch (err) {
            console.error(err);
            preview.innerHTML = `<p style="color:var(--danger);">خطأ: ${err.message}. تأكد من صحة مفتاح API ووضوح الصورة.</p>`;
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
        <p style="color:var(--success); font-weight:700; margin-bottom:10px;">✓ تم تجهيز ${draftQuestions.length} سؤال:</p>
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
    if (draftQuestions.length === 0) return alert("استخرج الأسئلة بالصورة أولاً قبل نشر الامتحان!");

    const type = document.getElementById('adminExamType').value;
    const duration = Number(document.getElementById('adminExamDuration').value) || 0;
    let payload = { type, duration, questions: draftQuestions };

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
// --- توليد الأكواد الخاصة بكل باكدج ---
async function generateNewCodeAdmin() {
    const package_id = Number(document.getElementById('adminCodePackageSelect')?.value);
    if (!package_id) return alert("أنشئ باكدج أولاً ثم اختره لتوليد كود له!");

    const pkg = allPackages.find(p => Number(p.id) === package_id);
    const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
    const code = `AMR-${rand}`;

    await db.from('access_codes').insert([{
        code,
        track: pkg ? pkg.track : 'ALL',
        package_id
    }]);
    await fetchAdminCodes();
}

async function fetchAdminCodes() {
    const { data } = await db.from('access_codes').select('*').order('created_at', { ascending: false });
    const tbody = document.getElementById('adminCodesTable');
    if (!tbody) return;

    tbody.innerHTML = (data || []).map(c => {
        const pkg = allPackages.find(p => Number(p.id) === Number(c.package_id));
        const pkgName = pkg ? `${pkg.title} (${trackLabels[pkg.track]})` : (trackLabels[c.track] || 'عام');

        return `
            <tr>
                <td><strong style="color:var(--gold); letter-spacing:1px;">${c.code}</strong></td>
                <td>${pkgName}</td>
                <td>${c.is_used ? `<span class="badge badge-warning">مُستخدم (${c.used_by_phone || ''})</span>` : '<span class="badge badge-success">متاح</span>'}</td>
                <td>صالح لمرة واحدة</td>
                <td style="display:flex; gap:6px;">
                    <button class="btn btn-outline btn-sm" onclick="copyText('${c.code}')"><i class="fa-solid fa-copy"></i> نسخ</button>
                    <button class="btn btn-danger-outline btn-sm" onclick="deleteCodeAdmin(${c.id})"><i class="fa-solid fa-trash"></i></button>
                </td>
            </tr>
        `;
    }).join('');
}

async function deleteCodeAdmin(id) {
    if (confirm("هل تريد حذف هذا الكود من القائمة؟")) {
        await db.from('access_codes').delete().eq('id', id);
        await fetchAdminCodes();
    }
}

// --- الطلاب والدرجات والإعدادات ---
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
        const pkgCount = (s.unlocked_packages || []).length;
        return `
            <tr>
                <td><strong>${s.name}</strong></td>
                <td>${s.phone}</td>
                <td>${trackLabels[s.track] || s.track}</td>
                <td>${pkgCount > 0 ? `<span class="badge badge-success">مفعل (${pkgCount} باكدج)</span>` : '<span class="badge badge-warning">غير مشترك</span>'}</td>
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
    if (confirm("هل أنت متأكد من حذف هذا الطالب نهائياً؟")) {
        await db.from('grades').delete().eq('student_id', id);
        const { error } = await db.from('students').delete().eq('id', id);
        if (error) {
            alert("لم يتم الحذف: " + error.message);
            return;
        }
        await fetchAdminStudents();
        if (typeof fetchAdminGrades === 'function') await fetchAdminGrades();
        alert("تم حذف الطالب بنجاح.");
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

async function saveAdminSettings() {
    const vodafone_cash = document.getElementById('setVodafoneInput').value.trim();
    const instapay = document.getElementById('setInstapayInput').value.trim();
    const gemini_api_key = document.getElementById('setGeminiKeyInput').value.trim();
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
    alert("تم حفظ كافة الإعدادات بنجاح!");
}

// ================= 8. أدوات مساعدة عامة =================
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

 function formatGoogleDrivePdfUrl(rawUrl) {
    const url = (rawUrl || '').trim();
    if (!url) return '';

    const driveMatch = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([a-zA-Z0-9_-]+)/);
    if (driveMatch && driveMatch[1]) {
        return ["https://drive.", "google", ".com/file/d/", driveMatch[1], "/view?usp=sharing"].join("");
    }
    return url;
}

// إزالة أي لون أحمر من دروع الفيديو تلقائياً مع إبقاء الحماية شغالة
setInterval(() => {
    const modal = document.getElementById('videoPlayerModal');
    if (modal && modal.style.display === 'flex') {
        modal.querySelectorAll('div').forEach(div => {
            if (div.style.background && div.style.background.includes('239')) {
                div.style.background = 'transparent';
            }
        });
    }
}, 200);


// ================= الجزء 1: حفظ النقاط الدائمة وتسريع الدرجات (20 ثانية) =================
const PT_OFFSET = 1000000;
const LB_CACHE = 'amr_leaderboard_cache_v1';

const origUpdateUI = window.updateStudentUI;
if (typeof origUpdateUI === 'function') {
    window.updateStudentUI = function () {
        origUpdateUI();
        if (!currentStudent) return;
        const realPkgs = (currentStudent.unlocked_packages || []).filter(id => Number(id) < PT_OFFSET).length;
        const subBadge = document.getElementById('studentSubBadge');
        if (subBadge) {
            if (realPkgs > 0) {
                subBadge.className = 'badge badge-success';
                subBadge.innerText = `مفعل (${realPkgs} باكدج)`;
            } else {
                subBadge.className = 'badge badge-warning';
                subBadge.innerText = 'اختر باكدج من صفك وفعل الكود';
            }
        }
    };
}

if (document.getElementById('lessonsGrid')) {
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

        sessionStorage.removeItem('amr_exam_active_tab');
        localStorage.removeItem('amr_exam_live_backup');
        localStorage.setItem('amr_exam_pending_sync', JSON.stringify(payload));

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
                    ستظهر نتيجتك والشرح خلال لحظات...
                </p>
            </div>
        `;

        const delayMs = (Math.floor(Math.random() * 19) + 2) * 1000;
        setTimeout(async () => {
            try {
                const { data: oldGrade } = await db.from('grades')
                    .select('score')
                    .eq('student_id', payload.student_id)
                    .eq('exam_id', payload.exam_id)
                    .maybeSingle();

                await db.from('grades').delete().eq('student_id', payload.student_id).eq('exam_id', payload.exam_id);
                const insRes = await db.from('grades').insert([payload]);
                if (insRes.error) return;

                const oldPts = oldGrade ? (Number(oldGrade.score) || 0) * 2 : 0;
                const newPts = (Number(payload.score) || 0) * 2;
                const diffPts = newPts - oldPts;

                if (diffPts !== 0) {
                    const { data: stData } = await db.from('students')
                        .select('unlocked_packages')
                        .eq('id', payload.student_id)
                        .single();

                    const arr = Array.isArray(stData?.unlocked_packages) ? [...stData.unlocked_packages] : [];
                    const ptIdx = arr.findIndex(v => Number(v) >= PT_OFFSET);
                    const currentSavedPts = ptIdx !== -1 ? Number(arr[ptIdx]) - PT_OFFSET : 0;
                    const updatedTag = PT_OFFSET + Math.max(0, currentSavedPts + diffPts);

                    if (ptIdx !== -1) arr[ptIdx] = updatedTag;
                    else arr.push(updatedTag);

                    await db.from('students').update({ unlocked_packages: arr }).eq('id', payload.student_id);
                    if (currentStudent) {
                        currentStudent.unlocked_packages = arr;
                        localStorage.setItem('amr_student_user', JSON.stringify(currentStudent));
                    }
                }

                localStorage.removeItem('amr_exam_pending_sync');
                localStorage.removeItem(LB_CACHE);

                if (resStage && document.getElementById('examTakingModal').style.display === 'flex') {
                    resStage.innerHTML = `
                        <div style="text-align: center; padding: 15px;">
                            <h2 style="color: var(--gold);">نتيجتك النهائية: ${payload.score} من ${payload.total}</h2>
                            <p style="color: var(--text-muted); margin-bottom: 15px;">تم رصد درجتك وإضافة نقاطك الدائمة إلى لوحة الشرف بنجاح.</p>
                        </div>
                        ${reviewHtml}
                        <button class="btn btn-gold btn-block" style="margin-top: 15px;" onclick="closeModal('examTakingModal')">إغلاق والعودة للمنصة</button>
                    `;
                }
            } catch { }
        }, delayMs);
    };
}


// ================= إضافة الأسئلة يدوياً بجانب الذكاء الاصطناعي =================
(function () {
    function injectManualQuestionBox() {
        const aiBox = document.querySelector('.ai-scanner-box');
        if (!aiBox || document.getElementById('manualQuestionCreatorBox')) return;

        const manualBox = document.createElement('div');
        manualBox.id = 'manualQuestionCreatorBox';
        manualBox.style.cssText = 'background: var(--bg-input); border: 1px solid var(--gold); border-radius: 12px; padding: 18px; margin-top: 15px;';
        manualBox.innerHTML = `
            <h4 style="color: var(--gold-light); margin-bottom: 12px;">
                <i class="fa-solid fa-pen-to-square"></i> أو أضف سؤالاً يدوياً (سؤال + اختيارات + الإجابة الصح)
            </h4>
            <div class="form-group">
                <label>نص السؤال</label>
                <textarea id="manQText" rows="2" placeholder="اكتب نص السؤال هنا..."></textarea>
            </div>
            <div class="form-grid" style="margin-bottom: 10px;">
                <div class="form-group" style="margin-bottom:0;">
                    <label>الاختيار (أ)</label>
                    <input type="text" id="manOpt0" placeholder="الاختيار الأول">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                    <label>الاختيار (ب)</label>
                    <input type="text" id="manOpt1" placeholder="الاختيار الثاني">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                    <label>الاختيار (ج)</label>
                    <input type="text" id="manOpt2" placeholder="الاختيار الثالث">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                    <label>الاختيار (د)</label>
                    <input type="text" id="manOpt3" placeholder="الاختيار الرابع">
                </div>
            </div>
            <div class="form-grid">
                <div class="form-group">
                    <label style="color: var(--success);">الإجابة الصحيحة</label>
                    <select id="manCorrectIdx">
                        <option value="0">الاختيار (أ)</option>
                        <option value="1">الاختيار (ب)</option>
                        <option value="2">الاختيار (ج)</option>
                        <option value="3">الاختيار (د)</option>
                    </select>
                </div>
                <div class="form-group">
                    <label>شرح الإجابة للطالب (اختياري)</label>
                    <input type="text" id="manExplanation" placeholder="سبب صحة الإجابة (يظهر للطالب لو أخطأ)">
                </div>
            </div>
            <button type="button" class="btn btn-cyan btn-block" onclick="addManualQuestionToDraft()">
                <i class="fa-solid fa-plus"></i> إضافة السؤال لقائمة الامتحان
            </button>
        `;

        aiBox.insertAdjacentElement('afterend', manualBox);
    }

    window.addManualQuestionToDraft = function () {
        const q = document.getElementById('manQText').value.trim();
        const opt0 = document.getElementById('manOpt0').value.trim();
        const opt1 = document.getElementById('manOpt1').value.trim();
        const opt2 = document.getElementById('manOpt2').value.trim();
        const opt3 = document.getElementById('manOpt3').value.trim();
        const correct = Number(document.getElementById('manCorrectIdx').value);
        const explanation = document.getElementById('manExplanation').value.trim();

        if (!q) return alert("يرجى كتابة نص السؤال أولاً!");
        if (!opt0 || !opt1 || !opt2 || !opt3) return alert("يرجى كتابة الاختيارات الأربعة كاملة (أ، ب، ج، د)!");

        draftQuestions.push({
            q: q,
            options: [opt0, opt1, opt2, opt3],
            correct: correct,
            explanation: explanation,
            image: null,
            manual_diagram: true
        });

        // تفريغ الخانات لإضافة السؤال التالي بسهولة
        document.getElementById('manQText').value = '';
        document.getElementById('manOpt0').value = '';
        document.getElementById('manOpt1').value = '';
        document.getElementById('manOpt2').value = '';
        document.getElementById('manOpt3').value = '';
        document.getElementById('manExplanation').value = '';
        document.getElementById('manCorrectIdx').value = '0';

        if (typeof renderAIDraftPreview === 'function') {
            renderAIDraftPreview();
        }
        alert(`✅ تم إضافة السؤال رقم (${draftQuestions.length}) بنجاح! يمكنك إضافة سؤال آخر أو الضغط على (حفظ ونشر الامتحان).`);
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectManualQuestionBox);
    } else {
        injectManualQuestionBox();
    }
})();

// ================= إظهار زر ونافذة لوحة الشرف بشكل مضمون 100% =================
(function () {
    const PT_OFFSET = 1000000;

    function buildLeaderboardSystem() {
        // 1. رسم الزر في شريط التنقل
        const navLinks = document.getElementById('navLinks');
        if (navLinks && !document.getElementById('navLeaderboardBtn')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'navLeaderboardBtn';
            btn.className = 'nav-btn btn-auth-nav';
            btn.innerHTML = `<i class="fa-solid fa-trophy"></i> لوحة الشرف`;
            btn.onclick = function () {
                if (typeof toggleMobileMenu === 'function') toggleMobileMenu(false);
                openLeaderboardModal();
            };
            navLinks.prepend(btn);
        }

        // 2. رسم نافذة لوحة الشرف إذا لم تكن موجودة
        if (!document.getElementById('leaderboardModal')) {
            const html = `
                <div id="leaderboardModal" class="modal" style="display:none; z-index:99999;">
                    <div class="modal-content" style="max-width:550px;">
                        <button class="close-modal" onclick="closeModal('leaderboardModal')">&times;</button>
                        <h2 style="color:var(--gold); text-align:center; margin-bottom:6px;">
                            <i class="fa-solid fa-trophy"></i> لوحة الشرف وأوائل المنصة
                        </h2>
                        <p style="color:var(--text-muted); text-align:center; font-size:0.85rem; margin-bottom:15px;">
                            كل إجابة صحيحة تمنحك نقطتين (2 نقطة) وتظل محفوظة في رصيدك للأبد
                        </p>
                        <select id="lbTrackFilter" onchange="renderLeaderboardList()" style="margin-bottom:15px;">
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
            document.body.insertAdjacentHTML('beforeend', html);
        }
    }

    window.openLeaderboardModal = async function () {
        buildLeaderboardSystem();
        const modal = document.getElementById('leaderboardModal');
        const container = document.getElementById('leaderboardListContainer');
        if (!modal || !container) return;

        const sel = document.getElementById('lbTrackFilter');
        if (sel) sel.value = 'ALL';

        modal.style.display = 'flex';
        container.innerHTML = `<p style="text-align:center; color:var(--gold); padding:20px;"><i class="fa-solid fa-spinner fa-spin"></i> جاري تحميل ترتيب الأوائل...</p>`;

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
                const ptTag = arr.find(v => Number(v) >= PT_OFFSET);
                const savedPts = ptTag ? Number(ptTag) - PT_OFFSET : 0;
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
            renderLeaderboardList();
        } catch {
            container.innerHTML = `<p style="text-align:center; color:var(--danger); padding:15px;">تعذر تحميل لوحة الشرف حالياً.</p>`;
        }
    };

    window.renderLeaderboardList = function () {
        const container = document.getElementById('leaderboardListContainer');
        if (!container) return;
        const filter = document.getElementById('lbTrackFilter')?.value || 'ALL';
        const allData = window._lbRankedData || [];

        const filtered = filter === 'ALL' ? allData : allData.filter(item => item.track === filter);
        const topList = filtered.slice(0, 20);

        if (topList.length === 0) {
            container.innerHTML = `<p style="text-align:center; color:var(--text-muted); padding:20px;">لا توجد نقاط مسجلة في هذا المسار حتى الآن.</p>`;
            return;
        }

        const medals = ['🥇', '🥈', '🥉'];
        container.innerHTML = topList.map((st, idx) => {
            const isMe = currentStudent && Number(currentStudent.id) === Number(st.id);
            const rankBadge = idx < 3 ? `<span style="font-size:1.3rem;">${medals[idx]}</span>` : `<strong style="color:var(--cyan); width:26px; display:inline-block; text-align:center;">#${idx + 1}</strong>`;
            return `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 14px; margin-bottom:8px; border-radius:10px; background:${isMe ? 'rgba(245,158,11,0.15)' : 'var(--bg-input)'}; border:1px solid ${isMe ? 'var(--gold)' : 'transparent'};">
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
        document.addEventListener('DOMContentLoaded', buildLeaderboardSystem);
    } else {
        buildLeaderboardSystem();
    }
    setTimeout(buildLeaderboardSystem, 600);
})();

// ================= توزيع الضغط العشوائي عند الضغط على "ابدأ الامتحان" (حصة أو شامل) =================
(function () {
    const _baseStartExam = window.startExamSession;
    if (typeof _baseStartExam !== 'function') return;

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

        // إظهار شاشة "جاري التحقق..." وتوزيع دخول الطلاب عشوائياً من 2 إلى 15 ثانية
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

        const delayMs = (Math.floor(Math.random() * 14) + 2) * 1000; // من 2 إلى 15 ثانية
        await new Promise(resolve => setTimeout(resolve, delayMs));

        waitOverlay.style.display = 'none';
        return _baseStartExam(examId, canAccess);
    };
})();

// ================= توزيع الطلاب عند فتح الفيديو الجديد لأول مرة فقط، والقديم يفتح فوراً =================
(function () {
    const _origOpenSmartVideo = window.openSmartVideo;
    if (typeof _origOpenSmartVideo !== 'function') return;

    const WATCHED_CACHE_KEY = 'amr_watched_lessons_v1';

    window.openSmartVideo = async function (lessonId, canAccess) {
        if (!canAccess) {
            return _origOpenSmartVideo(lessonId, canAccess);
        }

        // فحص هل الطالب فتح هذا الفيديو من قبل أم لا
        let watchedList = [];
        try {
            watchedList = JSON.parse(localStorage.getItem(WATCHED_CACHE_KEY) || '[]');
        } catch { watchedList = []; }

        // لو فتحه قبل كده (فيديو قديم) -> يفتح على طول بدون انتظار
        if (watchedList.includes(Number(lessonId))) {
            return _origOpenSmartVideo(lessonId, canAccess);
        }

        // لو أول مرة يفتحه (فيديو لسه نازل) -> يوزع دخول الطلاب عشوائياً
        let waitBox = document.getElementById('videoQueueWaitOverlay');
        if (!waitBox) {
            waitBox = document.createElement('div');
            waitBox.id = 'videoQueueWaitOverlay';
            waitBox.style.cssText = 'position:fixed; inset:0; background:rgba(6,9,19,0.94); backdrop-filter:blur(8px); z-index:999999; display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--gold); text-align:center; padding:20px;';
            waitBox.innerHTML = `
                <i class="fa-solid fa-spinner fa-spin" style="font-size:3rem; margin-bottom:15px; color:var(--cyan);"></i>
                <h3 style="margin-bottom:8px;">جاري تجهيز قاعة المحاضرات وتأمين الفيديو...</h3>
                <p style="color:var(--text-muted); font-size:0.95rem;">يتم تنظيم دخول الطلاب لتشغيل المحاضرة بأعلى جودة، يرجى الانتظار...</p>
            `;
            document.body.appendChild(waitBox);
        }
        waitBox.style.display = 'flex';

        const delayMs = (Math.floor(Math.random() * 14) + 2) * 1000; // من 2 إلى 15 ثانية
        await new Promise(resolve => setTimeout(resolve, delayMs));

        waitBox.style.display = 'none';

        // تسجيل الفيديو في ذاكرة الطالب عشان يفتح معاه على طول في المرات الجاية
        watchedList.push(Number(lessonId));
        try {
            localStorage.setItem(WATCHED_CACHE_KEY, JSON.stringify(watchedList));
        } catch { }

        return _origOpenSmartVideo(lessonId, canAccess);
    };
})();
