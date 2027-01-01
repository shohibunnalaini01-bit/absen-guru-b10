const AppLoading = {
    getScreen: function() {
        const screen = document.getElementById('appLoadingScreen');
        if (!screen) throw new Error('Komponen loading screen tidak ditemukan');
        return screen;
    },

    show: function() {
        const screen = this.getScreen();
        screen.classList.remove('is-hidden');
        screen.setAttribute('aria-hidden', 'false');
    },

    hide: function() {
        const screen = this.getScreen();
        screen.classList.add('is-hidden');
        screen.setAttribute('aria-hidden', 'true');
    }
};
