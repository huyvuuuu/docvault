import { BrowserRouter, Navigate, Route, Routes, useNavigate, useSearchParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "./context/AuthContext";
import { AuthProvider } from "./context/AuthContext";
import LoginPage from "./pages/LoginPage";
import LandingPage from "./pages/LandingPage";
import VerifyPage from "./pages/VerifyPage";
import WorkspacePage from "./pages/WorkspacePage";
import AssistantView from "./pages/workspace/AssistantView";
import FilesView from "./pages/workspace/FilesView";
import InboxView from "./pages/workspace/InboxView";
import RemoteView from "./pages/workspace/RemoteView";
import SearchView from "./pages/workspace/SearchView";
import SentView from "./pages/workspace/SentView";
import PeopleView, { PeopleEmpty } from "./pages/workspace/PeopleView";
import { JoinTeamForm, NewTeamForm, OpenWorkspaceForm } from "./pages/workspace/PeopleForms";
import PersonView from "./pages/workspace/PersonView";
import RequestsView from "./pages/workspace/RequestsView";
import TrashView from "./pages/workspace/TrashView";
import TeamView from "./pages/workspace/TeamView";
import JoinTeamPage from "./pages/JoinTeamPage";
import SharedFilePage from "./pages/SharedFilePage";

// AuthProvider bọc ngoài cùng: trang nào cũng biết ai đang đăng nhập
// BrowserRouter đọc URL, Routes chọn Route khớp
// /, /login, /verify, /auth/callback… mỗi URL một trang
// /workspace và các route con nằm trong ProtectedWorkspace
// URL lạ → chuyển về /workspace hoặc /
function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingRoute />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/auth/callback" element={<GoogleCallback />} />
          <Route path="/join/:token" element={<JoinTeamPage />} />
          <Route path="/s/:token" element={<SharedFilePage />} />
          <Route path="/workspace" element={<ProtectedWorkspace />}>
            <Route index element={<FilesView />} />
            <Route path="search" element={<SearchView />} />
            {/* Người và nhóm: các trang này đều có danh sách bên trái */}
            <Route element={<PeopleView />}>
              <Route path="people" element={<PeopleEmpty />} />
              <Route path="people/requests" element={<RequestsView />} />
              <Route path="people/new-team" element={<NewTeamForm />} />
              <Route path="people/join" element={<JoinTeamForm />} />
              <Route path="people/open" element={<OpenWorkspaceForm />} />
              <Route path="people/:userCode" element={<PersonView />} />
              <Route path="shared/:workspaceId" element={<FilesView shared />} />
              <Route path="teams/:teamId/*" element={<TeamView />} />
            </Route>
            <Route path="shared" element={<Navigate to="/workspace/people" replace />} />
            <Route path="inbox" element={<InboxView />} />
            <Route path="sent" element={<SentView />} />
            <Route path="trash" element={<TrashView />} />
            <Route path="assistant" element={<AssistantView />} />
            <Route path="remote" element={<RemoteView />} />
            <Route path="*" element={<Navigate to="/workspace" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

// ProtectedWorkspace: đang loading → không hiện gì; có user → WorkspacePage; không → /login
// LandingRoute: đã đăng nhập → /workspace; chưa → trang giới thiệu
function ProtectedWorkspace() { const { user, loading } = useAuth(); if (loading) return null; return user ? <WorkspacePage /> : <Navigate to="/login" replace />; }
// Signed-in people skip the landing page.
function LandingRoute() { const { user, loading } = useAuth(); if (loading) return null; return user ? <Navigate to="/workspace" replace /> : <LandingPage />; }
// GoogleCallback: đọc ?token= trên URL
// Không có token → hiện lỗi, 1,2 giây sau về /login
// Có → completeLogin(token) → xong vào /workspace; lỗi → hiện lỗi rồi về /login
function GoogleCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { completeLogin } = useAuth();
  const [error, setError] = useState(() => (params.get("token") ? "" : "Missing Google sign-in token."));

  useEffect(() => {
    const token = params.get("token");
    if (!token) {
      window.setTimeout(() => navigate("/login", { replace: true }), 1200);
      return;
    }

    void completeLogin(token)
      .then(() => navigate("/workspace", { replace: true }))
      .catch(() => {
        setError("Google sign-in failed. Please try again.");
        window.setTimeout(() => navigate("/login", { replace: true }), 1600);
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
