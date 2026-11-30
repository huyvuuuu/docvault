import { useRef, useState } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";

function VerifyPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { completeLogin } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const email = typeof location.state === "object" && location.state && "email" in location.state ? String(location.state.email) : "your email";
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);

  const updateDigit = (index: number, event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value.replace(/\D/g, "").slice(-1);
    setDigits((current) => current.map((digit, digitIndex) => (digitIndex === index ? value : digit)));
    if (value && index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
  };

  const verify = () => {
    const code = digits.join(""); if (code.length !== 6) return;
    setError(null);
    void apiFetch("/api/auth/email/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, code }) }).then(async (response) => {
      const body = (await response.json()) as { token?: string; user?: Parameters<typeof completeLogin>[1]; message?: string };
      if (!response.ok || !body.token) throw new Error(body.message ?? "Unable to verify code.");
      return completeLogin(body.token, body.user).then(() => navigate("/workspace"));
    }).catch((verifyError: unknown) => setError(verifyError instanceof Error ? verifyError.message : "Unable to verify code."));
  };

  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-6">
      <section className="w-full max-w-100 rounded-2xl border border-black/5 bg-white p-8 text-center shadow-sm">
        <h1 className="mb-2 font-serif text-2xl text-ink">Enter code</h1>
        <p className="mb-6 text-sm text-muted">We sent a verification code to {email}</p>
        <div className="mb-6 flex justify-center gap-2">
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={(node) => {
                inputsRef.current[index] = node;
              }}
              value={digit}
              onChange={(event) => updateDigit(index, event)}
              onKeyDown={(event) => onKeyDown(index, event)}
              className="h-12 w-11 rounded-xl border border-black/10 text-center text-lg outline-none"
              inputMode="numeric"
            />
          ))}
        </div>
        <button
          type="button"
          onClick={verify}
          className="btn-pill mb-4 w-full text-sm"
        >
          Verify
        </button>
        {error ? <p className="mb-3 text-xs text-red-600">{error}</p> : null}
        <Link to="/" className="text-sm text-muted hover:text-ink">
          ← Back to sign in
        </Link>
      </section>
    </main>
  );
}

export default VerifyPage;
