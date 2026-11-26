import { createApp } from 'vue';
import App from './App.vue';
import router from './router.js';
import { loadSite } from './site.js';
import './styles.css';

loadSite();
createApp(App).use(router).mount('#app');

// Visit beacon (services/siteStats.js): one per browser session, public pages only.
// Runs only in real browsers, so link scanners / bots are not counted as visits.
try {
  if (!location.pathname.startsWith('/admin') && !sessionStorage.getItem('visit_sent')) {
    sessionStorage.setItem('visit_sent', '1');
    let ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch { ref = ''; }
    fetch('/api/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: location.pathname, ref }), keepalive: true }).catch(() => {});
  }
} catch { /* storage blocked — skip counting */ }
