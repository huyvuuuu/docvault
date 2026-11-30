import { BrowserRouter, HashRouter, Navigate, Route, Routes, useNavigate, useSearchParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "./context/AuthContext";
import { AuthProvider } from "./context/AuthContext";
import VerifyPage from "./pages/VerifyPage";
import WorkspacePage from "./pages/WorkspacePage";

function App() {
  const Router = window.location.protocol === "file:" ? HashRouter : BrowserRouter;
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/" element={<WorkspacePage />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/auth/callback" element={<GoogleCallback />} />
          <Route path="/workspace" element={<WorkspacePage />} />
          <Route path="*" element={<Navigate to="/workspace" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}

function GoogleCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { completeLogin } = useAuth();
  const [error, setError] = useState("");
  const token = params.get("token") ?? new URLSearchParams(window.location.hash.slice(1)).get("token");

  useEffect(() => {
    if (!token) {
      window.setTimeout(() => navigate("/", { replace: true }), 1200);
      return;
    }

    void completeLogin(token)
      .then(() => navigate("/workspace", { replace: true }))
      .catch(() => {
        setError("Google sign-in failed. Please try again.");
        window.setTimeout(() => navigate("/", { replace: true }), 1600);
      });
  }, [completeLogin, navigate, token]);

  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-6">
      <section className="w-full max-w-90 rounded-2xl border border-black/5 bg-white p-7 text-center shadow-sm">
        <div className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-full bg-ink text-sm font-semibold text-white">G</div>
        <h1 className="text-base font-semibold text-ink">{error || (token ? "Signing you in..." : "Missing Google sign-in token.")}</h1>
        <p className="mt-2 text-xs text-muted">{error || !token ? "Returning to sign in." : "Please wait a moment."}</p>
      </section>
    </main>
  );
}

export default App;
