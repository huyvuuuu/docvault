import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch, apiUrl } from "../lib/api";
import { useAuth } from "../context/AuthContext";

function LoginPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) navigate("/workspace", { replace: true });
  }, [navigate, user]);

  const continueWithGoogle = () => {
    const authUrl = apiUrl(`/api/auth/google${window.docvault ? "?client=desktop" : ""}`);
    if (window.docvault) {
      void window.docvault.openExternalAuth(authUrl).then((opened) => {
        if (!opened) window.location.assign(authUrl);
      });
      return;
    }
    window.location.assign(authUrl);
  };

  const continueWithEmail = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    void apiFetch("/api/auth/email/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }).then(async (response) => {
      if (!response.ok) { const body = (await response.json().catch(() => ({}))) as { message?: string }; throw new Error(body.message ?? "Unable to send code."); }
      navigate("/verify", { state: { email } });
    }).catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : "Unable to send code."));
  };

  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-6">
      <section className="w-full max-w-100 rounded-2xl border border-black/5 bg-white p-8 shadow-sm">
        <h1 className="mb-6 text-center font-serif text-2xl text-ink">Sign In</h1>
        <button
          type="button"
          onClick={continueWithGoogle}
          className="btn-pill-light flex h-11 w-full items-center justify-center gap-2 border border-black/10 text-sm font-medium"
        >
          <span className="font-semibold">G</span>
          Continue with Google
        </button>
        <div className="my-5 text-center text-[11px] font-medium text-muted">OR</div>
        <form onSubmit={continueWithEmail} className="space-y-3">
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="h-11 w-full rounded-full border border-black/10 px-4 text-sm outline-none"
            placeholder="Enter your email"
            type="email"
          />
          <button className="btn-pill w-full text-sm">
            Continue with email
          </button>
        </form>
        {error ? <p className="mt-3 text-center text-xs text-red-600">{error}</p> : null}
      </section>
    </main>
  );
}

export default LoginPage;
