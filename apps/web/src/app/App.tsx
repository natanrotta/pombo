import { AppProviders } from "./providers/AppProviders";
import { AppRouter } from "./router/AppRouter";
import { GlobalErrorBoundary } from "@/shared/components/ui/GlobalErrorBoundary";

export function App() {
  return (
    <GlobalErrorBoundary>
      <AppProviders>
        <AppRouter />
      </AppProviders>
    </GlobalErrorBoundary>
  );
}
