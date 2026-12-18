/* Cookie consent banner + Consent Mode v2 updates.
   Defaults (denied) are set inline before GTM on every page.
   This is a simple first-party banner, not a Google-certified CMP. */
(function () {
  var KEY = 'cookie-consent';
  var lang = (document.documentElement.lang || 'en').slice(0, 2);
  var TEXT = {
    en: {
      msg: 'We use cookies for analytics and ads only with your consent. You can accept or reject; the tools work either way.',
      accept: 'Accept',
      reject: 'Reject',
      settings: 'Cookie Settings',
      label: 'Cookie consent'
    },
    de: {
      msg: 'Wir verwenden Cookies für Analyse und Werbung nur mit Ihrer Einwilligung. Sie können zustimmen oder ablehnen; die Tools funktionieren in beiden Fällen.',
      accept: 'Akzeptieren',
      reject: 'Ablehnen',
      settings: 'Cookie-Einstellungen',
      label: 'Cookie-Einwilligung'
    },
    id: {
      msg: 'Kami menggunakan cookie untuk analitik dan iklan hanya dengan persetujuan Anda. Anda dapat menerima atau menolak; tool tetap berfungsi dalam kedua pilihan.',
      accept: 'Terima',
      reject: 'Tolak',
      settings: 'Pengaturan Cookie',
      label: 'Persetujuan cookie'
    }
  };
  var t = TEXT[lang] || TEXT.en;

  function stored() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function store(v) {
    try { localStorage.setItem(KEY, v); } catch (e) {}
  }
  function updateConsent(granted) {
    if (typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        ad_storage: granted ? 'granted' : 'denied',
        ad_user_data: granted ? 'granted' : 'denied',
        ad_personalization: granted ? 'granted' : 'denied',
        analytics_storage: granted ? 'granted' : 'denied'
      });
    }
  }

  var banner = null;
  function hideBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }
  function showBanner() {
    hideBanner();
    banner = document.createElement('div');
    banner.className = 'cookie-banner';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', t.label);
    var p = document.createElement('p');
    p.className = 'cookie-banner-text';
    p.textContent = t.msg;
    var actions = document.createElement('div');
    actions.className = 'cookie-banner-actions';
    var acceptBtn = document.createElement('button');
    acceptBtn.type = 'button';
    acceptBtn.className = 'cookie-btn cookie-btn-accept';
    acceptBtn.textContent = t.accept;
    acceptBtn.addEventListener('click', function () {
      store('granted');
      updateConsent(true);
      hideBanner();
    });
    var rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'cookie-btn cookie-btn-reject';
    rejectBtn.textContent = t.reject;
    rejectBtn.addEventListener('click', function () {
      store('denied');
      updateConsent(false);
      hideBanner();
    });
    actions.appendChild(acceptBtn);
    actions.appendChild(rejectBtn);
    banner.appendChild(p);
    banner.appendChild(actions);
    document.body.appendChild(banner);
  }

  function addSettingsLink() {
    var footer = document.querySelector('footer');
    if (!footer || footer.querySelector('.cookie-settings-link')) return;
    var wrap = document.createElement('div');
    wrap.className = 'cookie-settings-wrap';
    var a = document.createElement('a');
    a.href = '#';
    a.className = 'cookie-settings-link';
    a.textContent = t.settings;
    a.addEventListener('click', function (e) {
      e.preventDefault();
      showBanner();
    });
    wrap.appendChild(a);
    footer.appendChild(wrap);
  }

  function init() {
    var choice = stored();
    if (choice === 'granted') {
      updateConsent(true);
    } else if (choice !== 'denied') {
      showBanner();
    }
    addSettingsLink();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
