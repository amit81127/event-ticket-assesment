import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { createAppQueryClient } from './api/queryClient';
import { Layout } from './components/Layout';
import { LoadingSpinner } from './components/LoadingSpinner';
import { HomePage } from './pages/HomePage';

const PlaceholderPage = lazy(() => import('./pages/PlaceholderPage'));

const defaultQueryClient = createAppQueryClient();

export function AppRoutes() {
  return (
    <Suspense fallback={<LoadingSpinner label="Loading page..." />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route
            path="events/:id"
            element={
              <PlaceholderPage title="Event Details" description="Event detail view coming soon." />
            }
          />
          <Route
            path="login"
            element={<PlaceholderPage title="Login" description="Sign in view coming soon." />}
          />
          <Route
            path="register"
            element={
              <PlaceholderPage title="Register" description="Registration view coming soon." />
            }
          />
          <Route
            path="bookings"
            element={
              <PlaceholderPage title="My Bookings" description="Bookings view coming soon." />
            }
          />
          <Route
            path="admin"
            element={
              <PlaceholderPage title="Admin Dashboard" description="Admin tools coming soon." />
            }
          />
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
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
