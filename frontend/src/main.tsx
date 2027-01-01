import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './auth/AuthProvider';
import { PageCrash } from './components/PageCrash';
import { SnackbarProvider } from './components/ui';
import { ThemeProvider } from './theme/ThemeProvider';
import './theme/tokens.css';
import './theme/app.css';
import './theme/prism.css';
import './theme/motion.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root fehlt');

// Router mit Datenschnittstelle: nur er kann einen Seitenwechsel anhalten (components/LeaveGuard.tsx)
const router = createBrowserRouter([{ path: '*', element: <AuthProvider><App /></AuthProvider>, errorElement: <PageCrash /> }]);

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <SnackbarProvider>
        <RouterProvider router={router} />
      </SnackbarProvider>
    </ThemeProvider>
  </StrictMode>,
);
