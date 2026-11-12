import { useEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "sonner";
import { LocaleProvider } from "./i18n";
import { Footer, Header } from "./components/Layout";
import { HomePage } from "./pages/Home";
import { ToolPage } from "./pages/ToolPage";
import { NotFoundPage } from "./pages/NotFound";

function ScrollManager() {
  const location = useLocation();
  useEffect(() => {
    if (location.hash) {
      const target = document.querySelector(location.hash);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [location.pathname, location.hash, location.search]);
  return null;
}

export function App() {
  return (
    <LocaleProvider>
      <BrowserRouter>
        <ScrollManager />
        <div className="flex min-h-screen flex-col">
          <Header />
          <main className="flex-1">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/tool/:toolId" element={<ToolPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </main>
          <Footer />
        </div>
        <Toaster
          position="bottom-right"
          toastOptions={{
            style: {
              borderRadius: "12px",
              border: "1px solid #e9e4f0",
              boxShadow: "0 18px 40px -24px rgba(20,18,28,.4)",
              fontFamily: "Inter Variable, sans-serif",
            },
          }}
        />
      </BrowserRouter>
    </LocaleProvider>
  );
}
