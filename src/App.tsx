import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth } from './firebase';
import { listPublicUnits } from './lib/firestoreRepo';
import type { AuthSession, PublicBarbershopUnit } from './types/hubbarber';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer, type ToastItem, type ToastTone } from './components/ToastContainer';
import { PortalEntryView } from './components/PortalEntryView';
import { ClientPortalView } from './components/ClientPortalView';
import { BarberPanelView } from './components/BarberPanelView';
import { SuperAdminView } from './components/SuperAdminView';
import { SplashScreen } from './components/SplashScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AppBackdrop } from './components/AppBackdrop';

function HubBarberContent() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [units, setUnits] = useState<PublicBarbershopUnit[]>([]);
  const [loadingUnits, setLoadingUnits] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showSplash, setShowSplash] = useState<boolean>(true);

  const handleCloseSplash = useCallback(() => {
    setShowSplash(false);
  }, []);

  const notify = useCallback((tone: ToastTone, message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadUnits = useCallback(async () => {
    setLoadingUnits(true);
    try {
      const list = await listPublicUnits();
      setUnits(list);
    } catch {
      notify('error', 'Não foi possível carregar as barbearias do Firestore.');
    } finally {
      setLoadingUnits(false);
    }
  }, [notify]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setSession(null);
      } else {
        setSession((prev) => (prev && prev.uid === user.uid ? prev : null));
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (authReady) {
      void loadUnits();
    }
  }, [authReady, loadUnits]);

  const handleLogout = useCallback(async () => {
    try {
      await signOut(auth);
    } catch {
      // Ignore signOut failures
    }
    setSession(null);
    await loadUnits();
  }, [loadUnits]);

  const backdropVariant = showSplash
    ? 'splash'
    : !session || !firebaseUser
      ? 'login'
      : 'workspace';

  return (
    <div className="relative min-h-screen text-zinc-100">
      <AppBackdrop variant={backdropVariant} />

      <div className="relative z-10 min-h-screen">
        {!authReady ? (
          <div className="min-h-screen text-zinc-100 flex items-center justify-center p-6">
            <p className="text-sm text-zinc-300">Carregando...</p>
          </div>
        ) : !session || !firebaseUser ? (
          <PortalEntryView
            units={units}
            loadingUnits={loadingUnits}
            onAuthenticated={setSession}
            onUnitsRefresh={loadUnits}
            onNotify={notify}
          />
        ) : session.role === 'client' ? (
          <ClientPortalView session={session} onLogout={handleLogout} onNotify={notify} />
        ) : session.role === 'barber' ? (
          <BarberPanelView session={session} onLogout={handleLogout} onNotify={notify} />
        ) : (
          <SuperAdminView
            session={session}
            onLogout={handleLogout}
            onUnitsChanged={loadUnits}
            onNotify={notify}
          />
        )}
      </div>

      {showSplash && <SplashScreen onFinish={handleCloseSplash} />}
      <OfflineIndicator />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HubBarberContent />
    </ErrorBoundary>
  );
}
