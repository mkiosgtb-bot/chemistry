    window.resetStudentLeaderboardPoints = async function (studentId) {
        if (!confirm("هل تريد تصفير نقاط هذا الطالب وحذفه من لوحة الشرف؟ (سيظل حسابه واشتراكه مفعلين)")) return;

        await db.from('grades').delete().eq('student_id', studentId);
        const { data: stData } = await db.from('students').select('unlocked_packages').eq('id', studentId).single();
        const cleanArr = (stData?.unlocked_packages || []).filter(v => Number(v) < 1000000);

        const { error } = await db.from('students').update({ unlocked_packages: cleanArr }).eq('id', studentId);
        if (error) {
            alert("حدث خطأ أثناء تصفير النقاط: " + error.message);
            return;
        }

        localStorage.removeItem('amr_leaderboard_cache_v1');
        if (typeof fetchAdminGrades === 'function') await fetchAdminGrades();
        alert("✅ تم تصفير نقاط الطالب وحذفه من لوحة الشرف بنجاح!");
    };
