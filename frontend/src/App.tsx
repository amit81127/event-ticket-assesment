import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { createAppQueryClient } from './api/queryClient';
import { AuthProvider } from './auth/AuthProvider';
import { RequireAuth, RequireRole } from './auth/RouteGuards';
import { Layout } from './components/Layout';
import { LoadingSpinner } from './components/LoadingSpinner';
import { ToastProvider } from './components/Toast';
import { HomePage } from './pages/HomePage';

const EventsPage = lazy(() => import('./pages/EventsPage'));
const PlaceholderPage = lazy(() => import('./pages/PlaceholderPage'));
const EventDetailPage = lazy(() => import('./pages/EventDetailPage'));
const MyBookingsPage = lazy(() => import('./pages/MyBookingsPage'));
const BookingDetailPage = lazy(() => import('./pages/BookingDetailPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const AdminAuditPage = lazy(() => import('./pages/AdminAuditPage'));
const AdminBookingsPage = lazy(() => import('./pages/AdminBookingsPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));

const defaultQueryClient = createAppQueryClient();

export function AppRoutes() {
  return (
    <Suspense fallback={<LoadingSpinner label="Loading page..." />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="events/:id" element={<EventDetailPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />

          <Route element={<RequireAuth />}>
            <Route path="bookings" element={<MyBookingsPage />} />
            <Route path="bookings/:id" element={<BookingDetailPage />} />
          </Route>

          <Route element={<RequireRole allowedRoles={['admin']} />}>
            <Route path="admin" element={<AdminPage />} />
            <Route path="admin/audit" element={<AdminAuditPage />} />
            <Route path="admin/events/:id/bookings" element={<AdminBookingsPage />} />
          </Route>

          <Route
            path="*"
            element={
              <PlaceholderPage
                title="Page Not Found"
                description="The requested page could not be found."
              />
            }
          />
        </Route>
      </Routes>
    </Suspense>
  );
}

export function App({ queryClient = defaultQueryClient }: { queryClient?: QueryClient }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
