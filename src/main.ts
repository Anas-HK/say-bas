import './styles.css';
import { loadSettings } from './app/settings';
import { Router } from './ui/router';
import { cupsScreen } from './ui/screens/cups';
import { demoScreen } from './ui/screens/demo';
import { homeScreen } from './ui/screens/home';
import { howScreen } from './ui/screens/how';
import { labScreen } from './ui/screens/lab';
import { pourScreen } from './ui/screens/pour';
import { recorderScreen } from './ui/screens/recorder';
import { settingsScreen } from './ui/screens/settings';
import { teachScreen } from './ui/screens/teach';
import { welcomeScreen } from './ui/screens/welcome';

const root = document.getElementById('app') as HTMLElement;

const router = new Router(
  root,
  {
    '/': homeScreen,
    '/welcome': welcomeScreen,
    '/pour': pourScreen,
    '/teach': teachScreen,
    '/cups': cupsScreen,
    '/settings': settingsScreen,
    '/lab': labScreen,
    '/recorder': recorderScreen,
    '/how': howScreen,
    '/demo': demoScreen,
  },
  {
    '/': 'Home',
    '/welcome': 'Welcome',
    '/pour': 'Pour',
    '/teach': 'Teach a cup',
    '/cups': 'Cups',
    '/settings': 'Settings',
    '/lab': 'Test Lab',
    '/recorder': 'Sound recorder',
    '/how': 'How it works',
    '/demo': 'Demo',
  },
  (path) => (path === '/' && !loadSettings().onboarded ? '/welcome' : null),
);

void router.render();

// The skip link must not change the hash: the hash is the route, and "#app" would open Home.
document.getElementById('skip-link')?.addEventListener('click', (e) => {
  e.preventDefault();
  const target = root.querySelector<HTMLElement>('h1') ?? root;
  target.focus();
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
