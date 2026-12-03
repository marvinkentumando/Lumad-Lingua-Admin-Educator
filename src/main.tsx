import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary
    title="Lumad Lingua Admin encountered an error"
    description="The console could not complete rendering this screen. Reload the page to restore your session."
    actionLabel="Reload Console"
  >
    <App />
  </ErrorBoundary>
);
