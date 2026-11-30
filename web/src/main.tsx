import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import "@fontsource-variable/inter"
import "@fontsource-variable/inter-tight"
import "@fontsource-variable/jetbrains-mono"
import "./styles.css"
import { App } from "@/app/app"
import { I18nProvider } from "@/i18n"
import { initializeLocale } from "@/i18n/runtime"
import { authEvents, markSignedOut, SignedOutError } from "@/lib/api"

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (count, error) => count < 1 && !(error instanceof SignedOutError) } },
})

authEvents.addEventListener("signed_out", () => markSignedOut(queryClient))
await initializeLocale()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
)
