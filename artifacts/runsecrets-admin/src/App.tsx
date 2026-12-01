import { type ReactNode } from 'react';
import { ErrorBoundary } from '@/components/error-boundary';
import { useLocation, Router as WouterRouter } from 'wouter';
import { AdminConsole } from '@/components/AdminConsole';
import { AuthGate } from '@/components/AuthGate';

function Router() {
  return (
    <RoutedErrorBoundary>
      <AuthGate>{(role) => <AdminConsole role={role} />}</AuthGate>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <Router />
    </WouterRouter>
  );
}

export default App;
