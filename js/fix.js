(function () {
    setInterval(function () {
        const examModal = document.getElementById('examTakingModal');
        const waitOverlay = document.getElementById('examStartWaitOverlay');
        // بمجرد ما نافذة الامتحان تفتح، نخفي شاشة التحقق فوراً عشان الامتحان يظهر قدامك
        if (examModal && examModal.style.display === 'flex' && waitOverlay) {
            waitOverlay.style.display = 'none';
        }
    }, 100);

    // ولو طلع أي تنبيه (زي: لقد قمت بأداء هذا الامتحان مسبقاً) نقفل شاشة التحقق فوراً
    const _origAlert = window.alert;
    window.alert = function (msg) {
        const waitOverlay = document.getElementById('examStartWaitOverlay');
        if (waitOverlay) waitOverlay.style.display = 'none';
        return _origAlert.apply(this, arguments);
    };
})();
