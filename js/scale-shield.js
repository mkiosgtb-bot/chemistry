    window.openLeaderboardModal = async function () {
        const modal = document.getElementById('leaderboardModal');
        const container = document.getElementById('leaderboardListContainer');
        if (!modal || !container) return;

        // إظهار جميع الصفوف افتراضياً
        const sel = document.getElementById('lbTrackFilter');
        if (sel) sel.value = 'ALL';

        modal.style.display = 'flex';
        container.innerHTML = `<p style="text-align:center; color:var(--gold); padding:20px;"><i class="fa-solid fa-spinner fa-spin"></i> جاري تحميل ترتيب الأوائل...</p>`;

        try {
            const [stRes, grRes] = await Promise.all([
                db.from('students').select('id, name, track, unlocked_packages'),
                db.from('grades').select('student_id, student_name, score')
            ]);

            if (stRes.error) throw stRes.error;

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
                const ptTag = arr.find(v => Number(v) >= PT_OFFSET_LB);
                const savedPts = ptTag ? Number(ptTag) - PT_OFFSET_LB : 0;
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
        } catch (err) {
            container.innerHTML = `<p style="text-align:center; color:var(--danger); padding:15px;">تعذر تحميل لوحة الشرف حالياً، حاول مرة أخرى.</p>`;
        }
    };
