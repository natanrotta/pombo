import { Suspense, useEffect, type PropsWithChildren } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { lazyWithRetry } from "@/app/router/lazyWithRetry";
import { schedulePagePreload } from "@/app/router/preloadPages";
import { ProtectedRoute } from "@/app/router/guards/ProtectedRoute";
import { PublicOnlyRoute } from "@/app/router/guards/PublicOnlyRoute";
import { NotFoundPage } from "@/app/router/NotFoundPage";
import { RouteErrorBoundary } from "@/shared/components/ui/RouteErrorBoundary";
import { PageTransition } from "@/shared/components/animations/PageTransition";
import { AppShell } from "@/shared/components/layout/AppShell";
import { LiveEventsProvider } from "@/shared/contexts/LiveEventsProvider";
import { RouteContentSkeleton } from "@/shared/components/skeletons/RouteContentSkeleton";
import {
  useIncomingMessageSound,
  useInboxSummary,
} from "@/modules/conversations";
import { HistorySyncWidget, type Device } from "@/modules/devices";

// Lazy-loaded pages — each becomes a separate chunk
const RegisterPage = lazyWithRetry(() =>
  import("@/modules/auth/presentation/pages/RegisterPage").then((m) => ({
    default: m.RegisterPage,
  })),
);
const SignInPage = lazyWithRetry(() =>
  import("@/modules/auth/presentation/pages/SignInPage").then((m) => ({
    default: m.SignInPage,
  })),
);
const EmailVerificationPage = lazyWithRetry(() =>
  import("@/modules/auth/presentation/pages/EmailVerificationPage").then(
    (m) => ({
      default: m.EmailVerificationPage,
    }),
  ),
);
const ForgotPasswordPage = lazyWithRetry(() =>
  import("@/modules/auth/presentation/pages/ForgotPasswordPage").then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = lazyWithRetry(() =>
  import("@/modules/auth/presentation/pages/ResetPasswordPage").then((m) => ({
    default: m.ResetPasswordPage,
  })),
);
const loadSettingsPage = () =>
  import("@/modules/settings/presentation/pages/SettingsPage");
const SettingsPage = lazyWithRetry(() =>
  loadSettingsPage().then((m) => ({ default: m.SettingsPage })),
);
const loadApiPage = () =>
  import("@/modules/account/presentation/pages/ApiPage");
const ApiPage = lazyWithRetry(() =>
  loadApiPage().then((m) => ({ default: m.ApiPage })),
);
const loadDevicesListPage = () =>
  import("@/modules/devices/presentation/pages/DevicesListPage");
const DevicesListPage = lazyWithRetry(() =>
  loadDevicesListPage().then((m) => ({ default: m.DevicesListPage })),
);
const loadDeviceDetailPage = () =>
  import("@/modules/devices/presentation/pages/DeviceDetailPage");
const DeviceDetailPage = lazyWithRetry(() =>
  loadDeviceDetailPage().then((m) => ({ default: m.DeviceDetailPage })),
);
const InstagramLoginCallbackPage = lazyWithRetry(() =>
  import("@/modules/devices/presentation/pages/InstagramLoginCallbackPage").then(
    (m) => ({ default: m.InstagramLoginCallbackPage }),
  ),
);
// The Sandbox tab of a device is the messaging module's: composed here,
// because `devices` does not read `messaging`.
const loadDeviceSandbox = () =>
  import("@/modules/messaging/presentation/components/DeviceSandbox");
const DeviceSandbox = lazyWithRetry(() =>
  loadDeviceSandbox().then((m) => ({ default: m.DeviceSandbox })),
);
// Keyed by the device: another device starts with a clean form and preview.
const renderDeviceSandbox = (device: Device) => (
  <DeviceSandbox key={device.id} device={device} />
);
const loadInboxPage = () =>
  import("@/modules/conversations/presentation/pages/InboxPage");
const InboxPage = lazyWithRetry(() =>
  loadInboxPage().then((m) => ({ default: m.InboxPage })),
);
const loadTemplatesPage = () =>
  import("@/modules/templates/presentation/pages/TemplatesPage");
const TemplatesPage = lazyWithRetry(() =>
  loadTemplatesPage().then((m) => ({ default: m.TemplatesPage })),
);

// The screens behind the session, loaded once the shell is idle: the first
// switch to each one then waits on no download.
const PROTECTED_PAGES = [
  loadInboxPage,
  loadDevicesListPage,
  loadDeviceDetailPage,
  loadDeviceSandbox,
  loadTemplatesPage,
  loadApiPage,
  loadSettingsPage,
];

// Dev-only styleguide: excluded from production builds, so the chunk never
// ships and the route never mounts outside local development (and e2e, which
// runs against the Vite dev server).
const StyleguidePage = import.meta.env.DEV
  ? lazyWithRetry(() =>
      import("@/modules/development/presentation/pages/StyleguidePage").then(
        (m) => ({
          default: m.StyleguidePage,
        }),
      ),
    )
  : null;

// Layout route for the public (auth) screens. They render outside the shell,
// so without this boundary a render error there would take down the whole app
// through GlobalErrorBoundary.
function PublicLayout() {
  const location = useLocation();
  return (
    <RouteErrorBoundary locationKey={location.key}>
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </RouteErrorBoundary>
  );
}

// The shell shows the dot of the inbox: composed here, because `shared` does
// not read the conversations module. Mounted only with a session, which is
// also when the code of the other screens is worth loading ahead.
function ShellWithInbox({ children }: PropsWithChildren) {
  const { data: hasUnread = false } = useInboxSummary();
  useIncomingMessageSound();
  useEffect(() => schedulePagePreload(PROTECTED_PAGES), []);
  return (
    <AppShell hasUnread={hasUnread}>
      {children}
      {/* The imports of WhatsApp Web history, over every page. */}
      <HistorySyncWidget />
    </AppShell>
  );
}

// Single layout route for all protected pages. AppShell + rail stay mounted
// across navigations — only the content inside PageTransition swaps, with a
// cross-fade (old exits → new enters) via AnimatePresence. The live stream is
// one per session: it opens with the session and closes when it ends.
function ProtectedLayout() {
  const location = useLocation();
  return (
    <ProtectedRoute>
      <LiveEventsProvider>
        <ShellWithInbox>
          <RouteErrorBoundary locationKey={location.key}>
            {/* Only while the lazy chunk downloads: each page owns its loading
              state once it mounts. The skeleton reveals itself after a short
              delay, so fast chunk loads never flash it. */}
            <Suspense fallback={<RouteContentSkeleton />}>
              <PageTransition />
            </Suspense>
          </RouteErrorBoundary>
        </ShellWithInbox>
      </LiveEventsProvider>
    </ProtectedRoute>
  );
}

export function AppRouter() {
  return (
    <Routes>
      {/* Inside Instagram's login window: no layout, no session check. */}
      <Route
        path={ROUTE_PATHS.instagramLoginCallback}
        element={
          <Suspense fallback={null}>
            <InstagramLoginCallbackPage />
          </Suspense>
        }
      />
      <Route element={<PublicLayout />}>
        <Route
          path={ROUTE_PATHS.signIn}
          element={
            <PublicOnlyRoute>
              <SignInPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path={ROUTE_PATHS.register}
          element={
            <PublicOnlyRoute>
              <RegisterPage />
            </PublicOnlyRoute>
          }
        />
        {/* E-mail confirmation step (between sign-up and the app). Standalone:
            the user holds a scoped verify-email token, not a full session, so
            neither PublicOnlyRoute nor ProtectedRoute applies. */}
        <Route
          path={ROUTE_PATHS.verifyEmail}
          element={<EmailVerificationPage />}
        />
        <Route
          path={ROUTE_PATHS.forgotPassword}
          element={
            <PublicOnlyRoute>
              <ForgotPasswordPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path={ROUTE_PATHS.resetPassword}
          element={<ResetPasswordPage />}
        />
      </Route>

      {/* Protected routes share a single AppShell via the layout route below.
          This avoids remounting the shell / sidebar on every navigation. */}
      <Route element={<ProtectedLayout />}>
        <Route
          path="/"
          element={<Navigate to={ROUTE_PATHS.devices} replace />}
        />

        <Route path={ROUTE_PATHS.devices} element={<DevicesListPage />} />
        <Route
          path={ROUTE_PATHS.deviceDetail}
          element={<DeviceDetailPage renderSandbox={renderDeviceSandbox} />}
        />

        <Route path={ROUTE_PATHS.inbox} element={<InboxPage />} />
        <Route path={ROUTE_PATHS.templates} element={<TemplatesPage />} />

        <Route path={ROUTE_PATHS.settings} element={<SettingsPage />} />
        <Route path={ROUTE_PATHS.api} element={<ApiPage />} />

        {StyleguidePage ? (
          <Route path={ROUTE_PATHS.styleguide} element={<StyleguidePage />} />
        ) : null}

        <Route path={ROUTE_PATHS.notFound} element={<NotFoundPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
