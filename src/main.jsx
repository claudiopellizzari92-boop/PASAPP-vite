import React from 'react';
import ReactDOM from 'react-dom/client';
import App, { AuthProvider } from './App.jsx';

ReactDOM.createRoot(document.getElementById('root')).render(
  <AuthProvider>
    <App />
  </AuthProvider>
);

// Register Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .catch(err => console.log('SW registration failed:', err));
    // 2026-12-01: precargar todas las pantallas para que abran aunque no haya señal
    setTimeout(() => {
      ['Dashboard','Tasks','Units','Records','Reservations','Invoices','Findings','Users'].forEach(n => {
        import(`./pantallas/${n}Screen.jsx`).catch(() => {});
      });
    }, 4000);
  });
}
