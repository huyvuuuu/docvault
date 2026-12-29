import { useState } from "react";
import GetCodeGuide from "./GetCodeGuide";

type ConnectCardProps = {
  step: "code" | "password";
  code: string;
  password: string;
  error: string | null;
  busy: boolean;
  onCodeChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onSubmitCode: () => void;
  onSubmitPassword: () => void;
  onChangeCode: () => void;
};

const inputClass = "h-12 w-full rounded-xl border border-gray-400 bg-white px-3.5 text-gray-950 outline-none placeholder:text-gray-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-100";
const buttonClass = "h-11.5 rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50";

// Thẻ nhập mã máy, sau đó là mật khẩu nếu máy có đặt
function ConnectCard({ step, code, password, error, busy, onCodeChange, onPasswordChange, onSubmitCode, onSubmitPassword, onChangeCode }: ConnectCardProps) {
  const [guideOpen, setGuideOpen] = useState(false);
  // Dòng chữ dưới ô nhập: có lỗi thì hiện lỗi màu đỏ, không thì hiện gợi ý
  const hint = (text: string) => <p id="remote-hint" role={error ? "alert" : undefined} className={`text-[13px] ${error ? "text-red-700" : "text-gray-500"}`}>{error ?? text}</p>;

  // Bước 1: nhập mã máy
  if (step === "code") {
    return (
      <>
        <form onSubmit={(event) => { event.preventDefault(); onSubmitCode(); }} className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-6">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label htmlFor="remote-code" className="text-sm font-semibold text-gray-950">Computer code</label>
              <button type="button" onClick={() => setGuideOpen(true)} aria-label="How to get a computer code" title="How to get a computer code" className="grid h-8 w-8 place-items-center rounded-full bg-gray-100 text-gray-700 hover:bg-gray-200"><i className="ti ti-info-circle text-lg" /></button>
            </div>
            <input id="remote-code" value={code} onChange={(event) => onCodeChange(event.target.value)} maxLength={10} autoComplete="off" spellCheck={false} aria-describedby="remote-hint" placeholder="Example: 3C7CCB4985" className={`${inputClass} font-mono text-lg`} />
            {hint("The owner runs “stargate code” to see this code.")}
          </div>
          <button type="submit" disabled={busy} className={buttonClass}>Continue</button>
        </form>
        {guideOpen ? <GetCodeGuide onClose={() => setGuideOpen(false)} /> : null}
      </>
    );
  }

  // Bước 2: nhập mật khẩu của máy đó
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSubmitPassword(); }} className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-6">
      <div className="flex items-center justify-between gap-3 rounded-xl bg-[#f6f5f2] px-3.5 py-2.5 text-[13px] text-gray-500">
        <span>Computer code <span className="ml-1 font-mono font-semibold text-gray-950">{code}</span></span>
        <button type="button" onClick={onChangeCode} className="rounded-lg px-2 py-1 font-semibold text-blue-600 hover:bg-gray-200/60">Change</button>
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="remote-password" className="text-sm font-semibold text-gray-950">This computer has a password</label>
        <input id="remote-password" type="password" value={password} onChange={(event) => onPasswordChange(event.target.value)} autoFocus autoComplete="off" aria-describedby="remote-hint" placeholder="Access password" className={inputClass} />
        {hint("The owner set this password in Stargate. It is not their computer sign-in password.")}
      </div>
      <button type="submit" disabled={busy} className={buttonClass}>Open</button>
    </form>
  );
}

export default ConnectCard;
