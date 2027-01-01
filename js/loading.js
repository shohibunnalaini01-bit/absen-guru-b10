const AppLoading = {
    getScreen: function() {
        const screen = document.getElementById('appLoadingScreen');
        if (!screen) throw new Error('Komponen loading screen tidak ditemukan');
        const institution = screen.querySelector('.app-loading-institution');
        if (institution) {
            const institutionLines = Array.from(institution.querySelectorAll('span'))
                .map(line => line.textContent.trim())
                .filter(Boolean);
            const institutionName = institutionLines.length
                ? institutionLines.join(' ')
                : institution.textContent.trim().replace(/\s+/g, ' ');
            screen.setAttribute('aria-label', `Memuat aplikasi, ${institutionName}`);
        }
        return screen;
    },

    show: function() {
        const screen = this.getScreen();
        screen.classList.remove('is-hidden');
        screen.setAttribute('aria-hidden', 'false');
        screen.setAttribute('aria-busy', 'true');
    },

    hide: function() {
        const screen = this.getScreen();
        screen.classList.add('is-hidden');
        screen.setAttribute('aria-hidden', 'true');
        screen.setAttribute('aria-busy', 'false');
    }
};
