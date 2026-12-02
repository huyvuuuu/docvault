import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch, apiUrl } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import Logo from "../components/common/Logo";

function LoginPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) navigate("/workspace", { replace: true });
  }, [navigate, user]);

  const continueWithGoogle = () => {
    window.location.assign(apiUrl("/api/auth/google"));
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
    <main className="grid min-h-screen place-items-center bg-gray-50 p-6">
      <section className="w-full max-w-100 rounded-2xl border border-gray-200 bg-white p-8">
        <div className="mb-5 flex items-center justify-center gap-3"><Logo size={44} /><span className="text-[28px] font-semibold leading-none tracking-tight text-[#242424]">Stargate</span></div>
        <h1 className="mb-6 text-center font-serif text-2xl text-gray-950">Sign In</h1>
        <button
          type="button"
          onClick={continueWithGoogle}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-gray-200 text-sm font-medium text-gray-800 hover:bg-gray-50"
        >
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          Continue with Google
        </button>
        <div className="my-5 text-center text-[11px] font-medium text-gray-400">OR</div>
        <form onSubmit={continueWithEmail} className="space-y-3">
          <input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="h-11 w-full rounded-full border border-gray-200 px-4 text-sm outline-none focus:border-gray-400"
            placeholder="Enter your email"
            type="email"
          />
          <button className="h-11 w-full rounded-full bg-gray-900 text-sm font-medium text-white hover:bg-gray-800">
            Continue with email
          </button>
        </form>
        {error ? <p className="mt-3 text-center text-xs text-red-600">{error}</p> : null}
      </section>
    </main>
  );
}

export default LoginPage;
