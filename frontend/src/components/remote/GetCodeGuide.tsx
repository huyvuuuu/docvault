import { useState } from "react";
import type { ReactNode } from "react";

type System = "windows" | "mac";
type Step = { title: string; text: string; command?: string; link?: { label: string; url: string } };

const nodeUrl = "https://nodejs.org/en/download";

// Các bước cho một máy chưa cài gì, từ cài Node.js đến lúc có mã
// Windows dùng Command Prompt vì PowerShell thường chặn lệnh npm
const guides: Record<System, Step[]> = {
  windows: [
    { title: "Install Node.js", text: "Stargate needs this free program to run. Download the Windows Installer (.msi), open it, and keep clicking Next until it finishes.", link: { label: "Download Node.js", url: nodeUrl } },
    { title: "Open Command Prompt", text: "Press the Windows key, type cmd, then press Enter. A black window opens. If it was already open, close it and open it again." },
    { title: "Install Stargate", text: "Paste this into the black window and press Enter. Wait until it finishes.", command: "npm install -g @huyvuuuu/stargate-cli" },
    { title: "Choose a folder to share", text: "Right-click the folder in File Explorer and choose “Copy as path”. Type stargate -d and a space, paste the path, then press Enter. It should look like this:", command: "stargate -d \"C:\\Users\\Anna\\Documents\"" },
  ],
  mac: [
    { title: "Install Node.js", text: "Stargate needs this free program to run. Download the macOS Installer (.pkg), open it, and keep clicking Continue until it finishes.", link: { label: "Download Node.js", url: nodeUrl } },
    { title: "Open Terminal", text: "Press Command + Space, type Terminal, then press Return. If it was already open, close it and open it again." },
    { title: "Install Stargate", text: "Paste this into Terminal and press Return. It asks for your Mac password; nothing shows while you type it.", command: "sudo npm install -g @huyvuuuu/stargate-cli" },
    { title: "Choose a folder to share", text: "Type stargate -d and a space, drag the folder from Finder into Terminal, then press Return. It should look like this:", command: "stargate -d /Users/anna/Documents" },
  ],
};
const lastStep = "The code is the 10 characters after “Mã máy” (“computer code” in Vietnamese). Send it to the person who wants to open your files.";
const safety = "Others can only view what you shared, for 1 day. Only give the code to people you trust. To add a password, run: stargate passwd. To turn sharing off, run: stargate off.";

// Bản chữ thường để gửi cho người có máy cần mở, vì họ thường không phải người đang xem trang này
const asText = (system: System) => [
  "How to get your Stargate computer code",
  ...[...guides[system], { title: "Get your code", text: `${lastStep} To see it again, run: stargate code` } as Step]
    .map((step, index) => `${index + 1}. ${step.title}\n${[step.text, step.link?.url, step.command].filter(Boolean).join("\n")}`),
  safety,
].join("\n\n");

function StepRow({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-blue-50 text-xs font-semibold text-blue-700">{number}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 className="text-sm font-semibold leading-6 text-gray-950">{title}</h3>
        {children}
      </div>
    </li>
  );
}

const textClass = "text-[13px] leading-5 text-gray-600";
const codeClass = "min-w-0 flex-1 break-all font-mono text-[13px] text-gray-900";

// Hộp hướng dẫn lấy mã máy cho người chưa cài gì
function GetCodeGuide({ onClose }: { onClose: () => void }) {
  const [system, setSystem] = useState<System>("windows");
  // Chữ vừa chép xong, để nút của nó đổi thành Copied; failed là trình duyệt không cho chép
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const steps = guides[system];

  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => { setCopied(text); setFailed(false); }, () => setFailed(true));

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-gray-900/40 p-4" onClick={onClose} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="code-guide-title" onClick={(event) => event.stopPropagation()} className="flex max-h-full w-full max-w-130 flex-col rounded-[18px] bg-white shadow-2xl">
        <header className="flex items-start gap-3 px-6 pt-6">
          <div className="min-w-0 flex-1">
            <h2 id="code-guide-title" className="text-[17px] font-semibold text-gray-950">How to get a computer code</h2>
            <p className="mt-0.5 text-[13px] text-gray-500">Do this on the computer you want to open. It takes a few minutes, only the first time.</p>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-gray-500 hover:bg-gray-100"><i className="ti ti-x text-lg" /></button>
        </header>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 py-5">
          <div role="group" aria-label="Type of computer" className="flex gap-1 self-start rounded-[10px] bg-gray-100 p-1">
            {(["windows", "mac"] as const).map((option) => (
              <button key={option} type="button" aria-pressed={system === option} onClick={() => setSystem(option)} className={`h-8 rounded-lg px-4 text-[13px] font-medium ${system === option ? "bg-white text-gray-950 shadow-sm" : "text-gray-600 hover:text-gray-950"}`}>{option === "windows" ? "Windows" : "Mac"}</button>
            ))}
          </div>

          <ol className="flex flex-col gap-5">
            {steps.map((step, index) => (
              <StepRow key={step.title} number={index + 1} title={step.title}>
                <p className={textClass}>{step.text}</p>
                {step.link ? <a href={step.link.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 self-start text-[13px] font-medium text-blue-600 hover:underline">{step.link.label}<i className="ti ti-external-link" /></a> : null}
                {step.command ? (
                  <div className="flex items-center gap-2 rounded-[10px] border border-gray-200 bg-gray-50 py-1.5 pl-3 pr-1.5">
                    <code className={codeClass}>{step.command}</code>
                    {/* Bước chọn thư mục chỉ là ví dụ nên không cho chép */}
                    {step.command.includes("npm") ? <button type="button" onClick={() => void copy(step.command!)} className="h-7 shrink-0 rounded-lg px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-200">{copied === step.command ? "Copied" : "Copy"}</button> : null}
                  </div>
                ) : null}
              </StepRow>
            ))}
            <StepRow number={steps.length + 1} title="Get your code">
              <p className={textClass}>{lastStep}</p>
              <div className="rounded-[10px] border border-gray-200 bg-gray-50 px-3 py-2"><code className={codeClass}>Mã máy: <strong className="text-blue-700">3C7CCB4985</strong></code></div>
              <p className={textClass}>To see it again later, run <code className="font-mono text-gray-900">stargate code</code></p>
            </StepRow>
          </ol>

          <p className="rounded-[10px] bg-amber-50 px-3.5 py-3 text-[13px] leading-5 text-amber-900">{safety}</p>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-gray-100 px-6 py-4">
          <button type="button" onClick={() => void copy(asText(system))} className="flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-950"><i className="ti ti-copy" />{failed ? "Unable to copy" : copied === asText(system) ? "Copied" : "Copy all steps to send"}</button>
          <button type="button" onClick={onClose} className="h-9 rounded-[10px] bg-gray-900 px-5 text-sm font-medium text-white hover:bg-gray-800">Done</button>
        </footer>
      </section>
    </div>
  );
}

export default GetCodeGuide;
