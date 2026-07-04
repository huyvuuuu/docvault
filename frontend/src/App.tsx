import { BrowserRouter, HashRouter, Navigate, Route, Routes, useNavigate, useSearchParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "./context/AuthContext";
import { AuthProvider } from "./context/AuthContext";
import LoginPage from "./pages/LoginPage";
import VerifyPage from "./pages/VerifyPage";
import WorkspacePage from "./pages/WorkspacePage";

function App() {
  const Router = window.location.protocol === "file:" ? HashRouter : BrowserRouter;
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/auth/callback" element={<GoogleCallback />} />
          <Route path="/workspace" element={<ProtectedWorkspace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}

function ProtectedWorkspace() { const { user, loading } = useAuth(); if (loading) return null; return user ? <WorkspacePage /> : <Navigate to="/" replace />; }
function GoogleCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { completeLogin } = useAuth();
  const [error, setError] = useState("");

  useEffect(() => {
    const token = params.get("token");
    if (!token) {
      setError("Missing Google sign-in token.");
      window.setTimeout(() => navigate("/", { replace: true }), 1200);
      return;
    }

    void completeLogin(token)
      .then(() => navigate("/workspace", { replace: true }))
      .catch(() => {
        setError("Google sign-in failed. Please try again.");
        window.setTimeout(() => navigate("/", { replace: true }), 1600);
      });
  }, [completeLogin, navigate, params]);

  return (
    <main className="grid min-h-screen place-items-center bg-gray-50 p-6">
      <section className="w-full max-w-90 rounded-2xl border border-gray-200 bg-white p-7 text-center shadow-sm">
        <div className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-full bg-gray-900 text-sm font-semibold text-white">G</div>
        <h1 className="text-base font-semibold text-gray-950">{error || "Signing you in..."}</h1>
        <p className="mt-2 text-xs text-gray-500">{error ? "Returning to sign in." : "Please wait a moment."}</p>
      </section>
    </main>
  );
}

export default App;
