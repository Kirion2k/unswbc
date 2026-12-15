import React from 'react';
import ReactDOM from 'react-dom/client';
import ClubThemeProvider from './components/ClubThemeProvider';
import './styles/tailwind.css';
import './index.css';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { initTelemetry } from './observability/telemetry';
import 'bootstrap/dist/css/bootstrap.min.css';

initTelemetry();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ClubThemeProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </ClubThemeProvider>
  </React.StrictMode>
);

// Fade out the static loader once React has mounted.
const initialLoader = document.getElementById('initial-loader');
if (initialLoader) {
  const minMsAttr = initialLoader.getAttribute('data-min-ms');
  const minMs = minMsAttr ? Number(minMsAttr) : 0;
  const start = typeof window.__INITIAL_LOADER_START__ === 'number'
    ? window.__INITIAL_LOADER_START__
    : (window.performance && performance.now ? performance.now() : Date.now());
  const now = window.performance && performance.now ? performance.now() : Date.now();
  const elapsed = Math.max(0, now - start);
  const remaining = Math.max(0, minMs - elapsed);

  const reveal = () => {
    initialLoader.classList.add('initial-loader--hide');
    window.setTimeout(() => {
      try {
        initialLoader.remove();
      } catch {
        // no-op
      }
    }, 350);
  };

  window.setTimeout(() => {
    const video = document.querySelector('#home-video-preload, [data-page-hero] video');
    if (!video || video.error || video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      reveal();
      return;
    }

    // Give a slow first frame a brief grace period without trapping visitors on the loader.
    const finish = () => {
      clearTimeout(timeout);
      video.removeEventListener('loadeddata', finish);
      video.removeEventListener('error', finish);
      reveal();
    };
    const timeout = window.setTimeout(finish, 1200);
    video.addEventListener('loadeddata', finish);
    video.addEventListener('error', finish);
  }, remaining);
}

