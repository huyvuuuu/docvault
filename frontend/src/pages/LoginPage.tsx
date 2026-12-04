import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiFetch, apiUrl } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { demoToken, demoUser, isDemo } from "../lib/demo";
import Logo from "../components/common/Logo";

function LoginPage() {
  const navigate = useNavigate();
  const { user, completeLogin } = useAuth();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) navigate("/workspace", { replace: true });
  }, [navigate, user]);

  // continueWithGoogle: demo → đăng nhập giả; còn lại chuyển cả trang sang /api/auth/google
  const continueWithGoogle = () => {
    if (isDemo) { void completeLogin(demoToken, demoUser); return; }
    window.location.assign(apiUrl("/api/auth/google"));
  };

  // continueWithEmail: chặn trình duyệt tải lại trang, xoá lỗi cũ
  // POST /api/auth/email/start với JSON { email } (email lấy từ state của ô nhập)
  // Không thành công → ném lỗi với message của server
  // Thành công → sang /verify, mang email theo trong state; lỗi → hiện lên màn hình
  const continueWithEmail = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (isDemo) { void completeLogin(demoToken, demoUser); return; }
    void apiFetch("/api/auth/email/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }).then(async (response) => {
      if (!response.ok) { const body = (await response.json().catch(() => ({}))) as { message?: string }; throw new Error(body.message ?? "Unable to send code."); }
      navigate("/verify", { state: { email } });
    }).catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : "Unable to send code."));
  };

  return (
    <main className="flex min-h-screen flex-col items-center bg-white px-6 pt-18 pb-10 text-gray-900">
      <section className="flex w-full max-w-90 flex-col">
        <Link to="/" aria-label="Stargate home" className="self-center"><Logo size={44} /></Link>

        <h1 className="mt-7 text-center text-[22px] font-bold leading-[1.3] tracking-[-0.01em]">
          <span className="text-gray-900">Không gian làm việc của bạn.</span><br />
          <span className="text-gray-400">Đăng nhập vào tài khoản Stargate của bạn</span>
        </h1>

        {/* Form: bấm nút hoặc Enter → continueWithEmail */}
        {/* Ô nhập hiện state email, gõ phím → setEmail cập nhật state */}
        <form onSubmit={continueWithEmail} className="mt-9 flex flex-col">
          <label htmlFor="login-email" className="text-xs text-gray-600">Email</label>
          <input
            id="login-email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-1.5 h-10 rounded-lg border border-gray-200 px-3 text-[15px] text-gray-900 shadow-[0_1px_2px_rgba(17,24,39,0.04)] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            placeholder="Nhập địa chỉ email của bạn..."
            type="email"
            autoComplete="email"
          />
          <p className="mt-1.5 text-xs leading-normal text-gray-500">Sử dụng email tổ chức để dễ dàng cộng tác với thành viên nhóm</p>
          <button className="mt-5 h-10 rounded-lg bg-blue-600 text-sm font-medium text-white hover:bg-blue-700">Tiếp tục</button>
        </form>
        {error ? <p className="mt-3 text-center text-xs text-red-600">{error}</p> : null}

        <div className="mb-5 mt-6 flex items-center gap-3 text-[13px] text-gray-500">
          <span className="h-px flex-1 bg-gray-200" />hoặc tiếp tục với<span className="h-px flex-1 bg-gray-200" />
        </div>

        <button
          type="button"
          onClick={continueWithGoogle}
          className="flex h-10 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white text-sm font-medium text-gray-900 shadow-[0_1px_2px_rgba(17,24,39,0.04)] hover:bg-gray-50"
        >
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          Tiếp tục với Google
        </button>

        {/* New accounts are made on the first Google sign-in, so "Đăng ký" goes the same way. */}
        <p className="mt-8 text-center text-sm text-gray-600">
          Bạn là người dùng mới? <button type="button" onClick={continueWithGoogle} className="text-gray-600 underline underline-offset-[3px] hover:text-gray-900">Đăng ký</button>
        </p>

        <p className="mt-10 text-center text-xs leading-relaxed text-gray-500">
          Bằng việc tiếp tục, bạn xác nhận rằng bạn hiểu và đồng ý với <a href="#" onClick={(event) => event.preventDefault()} className="underline underline-offset-2">Điều khoản và điều kiện</a> và <a href="#" onClick={(event) => event.preventDefault()} className="underline underline-offset-2">Chính sách quyền riêng tư</a>
        </p>

        <button type="button" className="mt-14 flex items-center gap-1.5 self-center text-[13px] text-gray-600">
          <i className="ti ti-world text-base" /> Ngôn ngữ: Tiếng Việt <i className="ti ti-chevron-down text-xs" />
        </button>
      </section>
    </main>
  );
}

export default LoginPage;
