import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import Logo from "../components/common/Logo";
import FileTypeIcon from "../components/common/FileTypeIcon";
import type { FileType } from "../types/file";
import "./landing.css";

// The public front page. Everything here is a picture of the app; every link and button leads to sign-in.
const signIn = "/login";

function Go({ className, children, label }: { className?: string; children: ReactNode; label?: string }) {
  return <Link to={signIn} className={className} aria-label={label}>{children}</Link>;
}
const Ti = ({ name, className = "" }: { name: string; className?: string }) => <i className={`ti ti-${name} ${className}`} aria-hidden="true" />;

function LandingPage() {
  return (
    <div className="lp-root h-screen overflow-y-auto bg-[#f7f6f3] text-gray-900">
      <TopBar />
      <Hero />
      <Features />
      <Teams />
      <ShareAndAssistant />
      <FinalCall />
      <Footer />
    </div>
  );
}

type Menu = { columns: { title: string; links: string[]; big?: boolean }[]; news: [string, string]; cta: [string, string] };
const menus: Record<"product" | "resources", Menu> = {
  product: {
    columns: [
      { title: "Stargate cho", big: true, links: ["Cá nhân", "Nhóm học tập", "Doanh nghiệp nhỏ", "Startup"] },
      { title: "Tính năng", links: ["Tệp & thư mục", "Xem trước tài liệu", "Tìm trong nội dung", "Đồng bộ máy tính", "Link chia sẻ", "Trợ lý AI"] },
      { title: "Làm việc nhóm", links: ["Lịch chung", "Kho lưu trữ chung", "Mời bằng link", "Gửi tệp cho nhau"] },
    ],
    news: ["Mới: lịch nhóm và kho lưu trữ chung.", "Xem có gì mới"],
    cta: ["Bắt đầu với", "Stargate miễn phí"],
  },
  resources: {
    columns: [
      { title: "Học cách dùng", big: true, links: ["Bắt đầu nhanh", "Hướng dẫn chi tiết", "Câu hỏi thường gặp"] },
      { title: "Khám phá", links: ["Có gì mới", "Câu chuyện người dùng", "Mẫu thư mục", "Blog"] },
      { title: "Hỗ trợ", links: ["Trung tâm trợ giúp", "Trạng thái hệ thống", "Liên hệ"] },
    ],
    news: ["Mới: chia sẻ cả thư mục bằng một link.", "Xem có gì mới"],
    cta: ["Cần giúp đỡ?", "Ghé trung tâm trợ giúp"],
  },
};

// A wide, text-only panel under the top bar, opened by hovering its label.
function MegaMenu({ label, menu }: { label: string; menu: Menu }) {
  return (
    <div className="lp-dd">
      <Go className="lp-nav-item lp-dd-trigger">{label} <Ti name="chevron-down" className="lp-chevron text-sm" /></Go>
      <div className="lp-dd-menu">
        <div className="rounded-2xl border border-[#e5e3dd] bg-white px-6 pt-6 shadow-[0_16px_40px_rgba(17,24,39,0.12)]">
          <div className="grid grid-cols-3 gap-8 pb-7">
            {menu.columns.map((column) => (
              <div key={column.title} className="flex flex-col gap-2">
                <span className="mb-1.5 text-[13px] text-gray-500">{column.title}</span>
                {column.links.map((link) => (
                  <Go key={link} className={`w-fit hover:text-gray-600 ${column.big ? "text-[22px] font-semibold leading-snug tracking-[-0.01em]" : "text-[15px] text-gray-900"}`}>{link}</Go>
                ))}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-[#ebe9e3] py-4 text-[15px] text-gray-700">
            <Go className="hover:text-gray-950">{menu.news[0]} <b className="font-semibold text-gray-950">{menu.news[1]} →</b></Go>
            <Go className="hover:text-gray-950">{menu.cta[0]} <b className="font-semibold text-gray-950">{menu.cta[1]} →</b></Go>
          </div>
        </div>
      </div>
    </div>
  );
}

function TopBar() {
  return (
    <header className="sticky top-0 z-30 grid h-18 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center bg-[#f7f6f3]/90 px-5 backdrop-blur md:px-10">
      <nav className="hidden gap-0.5 lg:flex" aria-label="Landing">
        <MegaMenu label="Sản phẩm" menu={menus.product} />
        <Go className="lp-nav-item">Dành cho nhóm</Go>
        <Go className="lp-nav-item">Bảo mật</Go>
        <MegaMenu label="Tài nguyên" menu={menus.resources} />
      </nav>
      <span className="lg:hidden" />
      <Go label="Stargate"><Logo size={36} bg="#F7F6F3" /></Go>
      <div className="flex items-center justify-end gap-1">
        <Go className="lp-nav-item hidden lg:flex">Bảng giá</Go>
        <Go className="lp-nav-item">Đăng nhập</Go>
        <Go className="hidden h-9 w-9 place-items-center rounded-full text-2xl text-gray-900 hover:bg-[#ebe9e3] sm:grid" label="Tài khoản"><Ti name="user-circle" /></Go>
        <Go className="ml-1 hidden h-10 items-center whitespace-nowrap rounded-full bg-gray-900 px-4.5 text-[15px] font-semibold text-white hover:bg-black sm:flex">Dùng miễn phí</Go>
      </div>
    </header>
  );
}

const heroWords = ["lưu trữ.", "đồng bộ.", "chia sẻ.", "lên lịch.", "tìm thấy.", "lưu trữ."];

function Hero() {
  // The changing word's box takes the width of the word showing, so the second line stays centred under the first.
  const rotRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = rotRef.current;
    if (!box) return;
    const measure = () => box.querySelectorAll<HTMLElement>(".lp-rot-words > span").forEach((word, index) => box.style.setProperty(`--w${index}`, `${word.getBoundingClientRect().width}px`));
    measure();
    void document.fonts.ready.then(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(box.parentElement ?? box);
    return () => observer.disconnect();
  }, []);

  return (
    <section className="flex flex-col items-center px-5 pt-6.5 text-center">
      <h1 className="lp-up lp-hero-h cursor-default text-[44px] font-extrabold leading-[1.08] tracking-[-0.045em] md:text-[56px] lg:text-[72px]">
        Nơi tài liệu của nhóm<br />
        luôn cùng được <span ref={rotRef} className="lp-rot"><span className="lp-rot-words">
          {heroWords.map((word, index) => <span key={index} className="w-max">{word}</span>)}
        </span></span>
      </h1>
      <p className="lp-up mt-3.5 max-w-5xl text-lg text-gray-700 [animation-delay:.15s] md:text-xl">Lưu, xem trước, đồng bộ và chia sẻ mọi tệp ở một nơi, cùng trợ lý AI đọc hiểu tài liệu của bạn.</p>
      <div className="lp-up mt-5.5 flex flex-wrap justify-center gap-3 [animation-delay:.3s]">
        <Go className="flex h-11.5 items-center rounded-full bg-gray-900 px-5.5 text-base font-semibold text-white hover:bg-black">Dùng Stargate miễn phí</Go>
        <Go className="flex h-11.5 items-center rounded-full bg-[#ebe9e3] px-5.5 text-base font-semibold hover:bg-[#e2dfd8]">Xem cách hoạt động</Go>
      </div>
      <HeroDemo />
    </section>
  );
}

// The demo is drawn at 1200×640 and scaled down to fit narrower screens, so the cursor still lands on the right things.
function HeroDemo() {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / 1200)));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={boxRef} className="lp-up mt-9 w-full max-w-300 [animation-delay:.45s]" style={{ height: 640 * scale }}>
      <Go label="Mở Stargate" className="block">
        <div className="relative h-160 w-300 origin-top-left overflow-hidden rounded-2xl border border-[#e5e3dd] bg-white text-left shadow-[0_30px_80px_rgba(60,50,30,0.12)]" style={{ transform: `scale(${scale})` }}>
          <DemoSidebar />
          <DemoFiles />
          <DemoCalendar />
          <DemoArchive />
          <div className="lp-cursor">
            <span className="lp-clk" />
            <svg width="22" height="22" viewBox="0 0 24 24" className="block drop-shadow-[0_2px_3px_rgba(0,0,0,0.25)]"><path d="M4 2.5 L4 19 L8.6 14.8 L11.6 21.5 L14.4 20.3 L11.5 13.8 L17.8 13.8 Z" fill="#111827" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          </div>
        </div>
      </Go>
    </div>
  );
}

const sideItem = "flex h-9 items-center gap-2.5 rounded-[10px] px-3 text-gray-600 [&>i]:text-[17px]";

function DemoSidebar() {
  const items: [string, string][] = [["search", "Search"], ["users", "Shared with me"], ["inbox", "Inbox"], ["send", "Sent"], ["trash", "Trash"], ["sparkles", "AI Assistant"]];
  return (
    <aside className="absolute inset-y-0 left-0 flex w-59 flex-col gap-0.5 border-r border-gray-200 bg-[#f6f5f2] px-3 py-3.5 text-sm">
      <div className="flex h-7 items-center gap-2.5 px-1.5 pb-3 box-content"><Logo size={28} bg="#F6F5F2" /><span className="text-[19px] font-semibold tracking-tight text-[#242424]">Stargate</span><Ti name="layout-sidebar-left-collapse" className="ml-auto text-[17px] text-gray-500" /></div>
      <div className={`${sideItem} lp-act-files`}><Ti name="folder" />My files</div>
      {items.map(([icon, label]) => (
        <div key={label} className={sideItem}><Ti name={icon} />{label}{label === "Inbox" ? <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-blue-600 text-[11px] font-semibold text-white">3</span> : null}</div>
      ))}
      <p className="mx-3 mb-1.5 mt-4 text-[11px] font-semibold uppercase leading-[13px] tracking-[0.06em] text-gray-500">Teams</p>
      <div className={`${sideItem} lp-act-team`}><span className="grid h-5.5 w-5.5 place-items-center rounded-md bg-blue-600 text-[11px] font-bold text-white">C</span>Capstone Team</div>
      <div className={sideItem}><span className="grid h-5.5 w-5.5 place-items-center rounded-md bg-amber-500 text-[11px] font-bold text-gray-900">M</span>Marketing</div>
      <div className="flex h-9 items-center rounded-[10px] px-3 text-blue-600">+ New team</div>
    </aside>
  );
}

function TreeFile({ type, name, indent, selected, linkOn }: { type: FileType; name: string; indent: number; selected?: boolean; linkOn?: boolean }) {
  return (
    <div className={`flex h-8.5 items-center gap-2 rounded-lg pr-2 text-[13.5px] ${selected ? "bg-blue-50" : ""}`} style={{ paddingLeft: indent }}>
      <FileTypeIcon type={type} size={18} /><span className="flex-1 truncate">{name}</span>{linkOn ? <LinkOn /> : null}
    </div>
  );
}
const LinkOn = () => <span className="flex items-center gap-0.5 rounded-full bg-green-50 px-1.5 py-0.5 text-[10px] font-medium text-green-700"><Ti name="link" className="text-[11px]" />Link on</span>;
function TreeFolder({ name, open, synced, linkOn, busy }: { name: string; open?: boolean; synced?: boolean; linkOn?: boolean; busy?: boolean }) {
  return (
    <div className="flex h-8.5 items-center gap-2 px-2 text-[13.5px]">
      <Ti name={open ? "chevron-down" : "chevron-right"} className="text-[13px] text-gray-400" />
      <Ti name={synced ? "folder-symlink" : "folder"} className={`text-base ${synced ? "text-blue-500" : "text-amber-500"}`} />
      <span className="flex-1">{name}</span>
      {linkOn ? <LinkOn /> : null}
      {busy ? <Ti name="loader-2" className="lp-spin text-sm text-blue-500" /> : null}
    </div>
  );
}
const toolButton = "flex h-8.5 items-center gap-1.5 rounded-lg border border-gray-200 px-3 text-[13px]";

function DemoFiles() {
  return (
    <div className="lp-view lp-v1">
      <div className="flex h-15 shrink-0 items-center gap-2 border-b border-[#f1f0ec] px-5.5">
        <b className="flex-1 text-xl">My files</b>
        <span className={toolButton}><Ti name="upload" />Upload</span>
        <span className={toolButton}><Ti name="folder-plus" />New folder</span>
        <span className="flex h-8.5 items-center gap-1.5 rounded-lg bg-[#eef4ff] px-3 text-[13px] text-blue-600"><Ti name="folder-symlink" />Sync folder</span>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="w-92.5 shrink-0 border-r border-[#f1f0ec] p-2.5">
          <TreeFolder name="Hợp đồng 2026" open synced busy />
          <TreeFile type="pdf" name="Hop-dong-ACME.pdf" indent={40} selected linkOn />
          <TreeFile type="docx" name="Dieu-khoan-thanh-toan.docx" indent={40} />
          <TreeFile type="xlsx" name="Bang-gia-Q4.xlsx" indent={40} />
          <TreeFolder name="Báo cáo tuần" linkOn />
          <TreeFolder name="Thiết kế" />
          <TreeFile type="pptx" name="Pitch-deck-v3.pptx" indent={29} />
          <TreeFile type="png" name="whiteboard.png" indent={29} />
          <TreeFile type="md" name="ghi-chu-hop.md" indent={29} />
          <TreeFile type="zip" name="tai-lieu-cu.zip" indent={29} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-11 items-center gap-1 border-b border-[#f1f0ec] px-4 text-[13px]">
            <span className="rounded-lg bg-gray-100 px-2.5 py-1.5 font-semibold">Preview</span><span className="px-2.5 py-1.5 text-gray-500">Metadata</span><span className="px-2.5 py-1.5 text-gray-500">Notes</span>
            <span className="ml-auto flex gap-3 text-base text-gray-500"><Ti name="zoom-out" /><Ti name="zoom-in" /><Ti name="download" /></span>
          </div>
          <div className="grid flex-1 place-items-center bg-gray-100"><PaperPage /></div>
        </div>
      </div>
      <div className="absolute bottom-4.5 right-4.5 w-80 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
        <div className="flex items-start gap-3 px-3 py-2.5">
          <span className="grid h-7 w-7 place-items-center text-blue-600"><Ti name="loader-2" className="lp-spin text-lg" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5"><Ti name="upload" className="text-xs text-gray-400" /><b className="text-xs">Uploading Bao-cao-Q4.pdf</b></div>
            <span className="text-[11px] text-gray-500">3.1 MB of 4.2 MB</span>
          </div>
          <span className="text-xs font-semibold text-blue-600">74%</span>
        </div>
        <div className="h-1 bg-gray-100"><div className="lp-fill h-full bg-blue-500" /></div>
      </div>
    </div>
  );
}

function PaperPage() {
  const bar = (width: string, tone = "bg-[#eef0f3]", extra = "") => <span className={`block h-1.75 rounded ${tone} ${extra}`} style={{ width }} />;
  return (
    <div className="flex h-110 w-90 flex-col gap-2.5 border border-gray-200 bg-white p-8.5 shadow-sm">
      <b className="text-[17px]">HỢP ĐỒNG DỊCH VỤ</b>
      <span className="text-[11px] text-gray-500">Số 12/2026/HĐ-ACME</span>
      {bar("100%", undefined, "mt-2.5")}{bar("92%")}{bar("96%")}{bar("70%")}
      {bar("100%", "bg-amber-100", "mt-3.5")}{bar("88%", "bg-amber-100")}
      {bar("94%", undefined, "mt-3.5")}{bar("80%")}{bar("97%")}{bar("60%")}
    </div>
  );
}

const members: [string, string][] = [["H", "bg-gray-900 text-white"], ["L", "bg-pink-100 text-pink-800"], ["M", "bg-indigo-100 text-indigo-800"], ["A", "bg-green-100 text-green-800"]];

function TeamHead({ tab }: { tab: "calendar" | "archive" }) {
  const tabClass = (active: boolean) => `flex h-8 items-end border-b-2 pb-2.5 ${active ? "border-gray-900 font-semibold text-gray-900" : "border-transparent text-gray-600"}`;
  return (
    <div className="shrink-0 border-b border-gray-200 px-6 pt-4.5">
      <div className="flex h-10 items-center gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-blue-600 text-base font-bold text-white">C</span>
        <div className="flex-1"><b className="block text-[19px] leading-tight">Capstone Team</b><span className="text-xs text-gray-600">4 members · plan the work together, keep the files forever</span></div>
        <span className="flex">{members.map(([letter, tone], index) => <span key={letter} className={`grid h-7 w-7 place-items-center rounded-full border-2 border-white text-[11px] font-semibold ${tone} ${index ? "-ml-2" : ""}`}>{letter}</span>)}</span>
        <span className="flex h-8.5 items-center gap-1.5 rounded-[10px] border border-gray-300 px-3 text-[13px]"><Ti name="link" />Invite link</span>
      </div>
      <div className="mt-3.5 flex gap-5.5 text-[13px]"><span className={tabClass(tab === "calendar")}>Calendar</span><span className={tabClass(tab === "archive")}>Shared archive</span><span className={tabClass(false)}>Members</span></div>
    </div>
  );
}

type Chip = [string, "doc" | "note" | "task"];
const days: { day: string; muted?: boolean; today?: boolean; chips?: Chip[]; select?: string }[] = [
  { day: "30", muted: true }, { day: "1" }, { day: "2" },
  { day: "3", today: true, select: "lp-sel3", chips: [["Ghi chú họp", "note"], ["Agenda.docx", "doc"]] },
  { day: "4" }, { day: "5", chips: [["Gửi khảo sát", "task"]] }, { day: "6" },
  { day: "7" }, { day: "8", chips: [["Outline.docx", "doc"]] }, { day: "9" },
  { day: "10", select: "lp-sel10", chips: [["Nộp chương 2", "task"], ["Chapter-2.docx", "doc"]] },
  { day: "11", chips: [["Góp ý của thầy", "note"]] }, { day: "12" }, { day: "13" },
  { day: "14" }, { day: "15", chips: [["Họp review", "task"]] }, { day: "16" }, { day: "17", chips: [["Survey.xlsx", "doc"]] },
  { day: "18", chips: [["Slides.pptx", "doc"], ["Tập dượt", "note"]] }, { day: "19" }, { day: "20" },
];
const kindIcon = { doc: "file-text", note: "notes", task: "checkbox" };

function DayItem({ kind, title, meta, link }: { kind: Chip[1]; title: string; meta: string; link?: string }) {
  return (
    <div className="flex gap-2.5 rounded-xl border border-gray-200 bg-white p-3">
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[17px] lp-c-${kind}`}><Ti name={kindIcon[kind]} /></span>
      <div className="text-xs text-gray-600"><b className="text-[13.5px] text-gray-900">{title}</b>{link ? <span className="block text-blue-700"><Ti name="paperclip" /> {link}</span> : null}<span className="block">{meta}</span></div>
    </div>
  );
}
const dashed = "grid h-9 place-items-center rounded-[10px] border-[1.5px] border-dashed border-gray-300 text-xs text-gray-600";

function DemoCalendar() {
  return (
    <div className="lp-view lp-v2">
      <TeamHead tab="calendar" />
      <div className="flex min-h-0 flex-1">
        <div className="flex-1 p-4">
          <div className="mb-2.5 flex h-7 items-center"><b className="text-base">December 2026</b><span className="ml-auto flex gap-3.5 text-base text-gray-500"><Ti name="chevron-left" /><Ti name="chevron-right" /></span></div>
          <div className="grid grid-cols-7 border-l border-t border-gray-200">
            {days.map((cell) => (
              <span key={cell.day} className={`lp-cell ${cell.select ?? ""} ${cell.muted ? "text-gray-400" : ""}`}>
                {cell.today ? <span className="inline-grid h-5 w-5 place-items-center rounded-full bg-gray-900 text-white">{cell.day}</span> : cell.day}
                {cell.chips?.map(([text, kind]) => <span key={text} className={`lp-chip lp-c-${kind}`}>{text}</span>)}
              </span>
            ))}
          </div>
          <div className="mt-3 flex gap-4 text-[11px] text-gray-600">
            {([["doc", "Document", "border-teal-900"], ["note", "Note", "border-amber-900"], ["task", "Task / deadline", "border-violet-900"]] as const).map(([kind, label, border]) => (
              <span key={kind} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-[3px] border lp-c-${kind} ${border}`} />{label}</span>
            ))}
          </div>
        </div>
        <div className="relative w-75 shrink-0 border-l border-gray-200 bg-[#fbfaf8] p-4.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-gray-600">Selected day</span>
          <div className="lp-pane3 absolute inset-x-4.5 top-10 flex flex-col gap-2.5">
            <b className="text-lg">Thursday, 3 December</b>
            <DayItem kind="note" title="Ghi chú họp" meta="Note by Huy" />
            <DayItem kind="doc" title="Agenda.docx" meta="Added by An · from the archive" />
          </div>
          <div className="lp-pane10 absolute inset-x-4.5 top-10 flex flex-col gap-2.5">
            <b className="text-lg">Thursday, 10 December</b>
            <DayItem kind="task" title="Nộp chương 2" meta="Assigned to Minh · due 17:00" />
            <DayItem kind="doc" title="Chapter-2.docx" link="Chapter-2.docx" meta="Added by Lan · from the archive" />
            <span className={dashed}>+ Attach a document</span>
            <span className={dashed}>+ Write a note</span>
            <span className={dashed}>+ Add a task for someone</span>
          </div>
        </div>
      </div>
    </div>
  );
}

const archiveRows: { type: FileType; name: string; collection: string; who: number; when: string; hover?: boolean }[] = [
  { type: "pdf", name: "Proposal-final.pdf", collection: "Báo cáo", who: 0, when: "Today" },
  { type: "docx", name: "Chapter-2.docx", collection: "Luận văn", who: 1, when: "Today", hover: true },
  { type: "xlsx", name: "Survey-data.xlsx", collection: "Báo cáo", who: 2, when: "Yesterday" },
  { type: "pptx", name: "Slides-v2.pptx", collection: "Thiết kế", who: 3, when: "8 Dec 2026" },
  { type: "png", name: "poster.png", collection: "Thiết kế", who: 1, when: "5 Dec 2026" },
  { type: "zip", name: "source-code.zip", collection: "Luận văn", who: 0, when: "1 Dec 2026" },
];
const names = ["Huy", "Lan", "Minh", "An"];
const archiveGrid = "grid h-10 grid-cols-[2.3fr_1.1fr_1.2fr_1fr] items-center [&>span]:flex [&>span]:items-center [&>span]:gap-2 [&>span]:overflow-hidden [&>span]:whitespace-nowrap [&>span]:px-3";

function DemoArchive() {
  return (
    <div className="lp-view lp-v3">
      <TeamHead tab="archive" />
      <div className="flex min-h-0 flex-1">
        <div className="flex w-50 shrink-0 flex-col gap-0.5 border-r border-gray-200 bg-[#fbfaf8] px-3 py-4 text-[13px]">
          <span className="mx-2 mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-600">Collections</span>
          <span className="flex h-8 items-center justify-between rounded-lg bg-[#e9e7e2] px-2.5 font-semibold">All files<span className="text-[11px] text-gray-600">6</span></span>
          {["Báo cáo", "Luận văn", "Thiết kế"].map((name) => <span key={name} className="flex h-8 items-center px-2.5">{name}</span>)}
          <span className="flex h-8 items-center px-2.5 text-blue-600">+ New collection</span>
          <span className="mx-2 mb-1.5 mt-3.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-gray-600">Added by</span>
          {names.map((name) => <span key={name} className="flex h-7.5 items-center gap-2 px-2.5"><span className="grid h-3.75 w-3.75 place-items-center rounded bg-gray-900 text-[11px] text-white"><Ti name="check" /></span>{name}</span>)}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 px-6 py-4.5">
          <div className="flex gap-2.5">
            <span className="flex h-9.5 flex-1 items-center rounded-[10px] border border-gray-300 px-3 text-[13px] text-gray-400">Search names and text inside files…</span>
            <span className="flex h-9.5 items-center gap-1.5 rounded-[10px] bg-gray-900 px-3.5 text-[13px] font-semibold text-white"><Ti name="arrow-up" />Add to archive</span>
          </div>
          <div className="overflow-hidden rounded-xl border border-gray-200 text-[13px]">
            <div className={`${archiveGrid} h-8.5 bg-gray-50 text-xs font-semibold text-gray-600`}><span>Name</span><span>Collection</span><span>Added by</span><span>Added</span></div>
            {archiveRows.map((row) => (
              <div key={row.name} className={`${archiveGrid} border-t border-[#f1f0ec] ${row.hover ? "lp-hov" : ""}`}>
                <span className="text-gray-900"><FileTypeIcon type={row.type} size={20} />{row.name}</span>
                <span>{row.collection}</span>
                <span><span className={`grid h-5.5 w-5.5 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${members[row.who][1]}`}>{members[row.who][0]}</span>{names[row.who]}</span>
                <span>{row.when}{row.hover ? <Ti name="download" className="ml-auto text-gray-500" /> : null}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function CardHead({ kicker, title }: { kicker: string; title: string }) {
  return (
    <>
      <span className="text-base text-gray-600">{kicker}</span>
      <div className="mt-2.5 flex items-center gap-5"><b className="flex-1 text-[28px] leading-tight tracking-[-0.02em]">{title}</b><Arrow /></div>
    </>
  );
}
const Arrow = () => <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gray-900 text-lg text-white"><Ti name="arrow-right" /></span>;
const card = "relative flex flex-col overflow-hidden rounded-3xl bg-[#efede8] p-8.5 transition-colors hover:bg-[#ebe8e2]";
const sectionTitle = "text-[40px] font-extrabold leading-[1.08] tracking-[-0.04em] md:text-[64px]";

function Features() {
  const formats: [FileType, string][] = [["pdf", "PDF"], ["docx", "Word"], ["pptx", "PowerPoint"], ["png", "Hình ảnh"], ["md", "Markdown"]];
  const sheet = [["Sản phẩm", "Q3", "Q4", "Tăng"], ["Gói Pro", "1.240", "1.585", "+28%"], ["Gói Nhóm", "310", "402", "+30%"], ["Doanh nghiệp", "42", "57", "+36%"], ["Miễn phí", "9.800", "11.020", "+12%"]];
  const hits: [FileType, string, string, string][] = [
    ["pdf", "Hop-dong-ACME.pdf", "…Điều 9. ", " vi phạm: bên B chịu 8% giá trị…"],
    ["docx", "Dieu-khoan-thanh-toan.docx", "…áp dụng ", " khi chậm thanh toán…"],
    ["md", "ghi-chu-hop.md", "…cần rà lại ", " trước thứ Sáu…"],
  ];
  return (
    <section className="mx-auto max-w-[1440px] px-5 pt-35 md:px-30">
      <h2 className={sectionTitle}>Mọi tài liệu, ngay tại<br />nơi bạn làm việc.</h2>
      <div className="mt-12 grid gap-6 lg:grid-cols-2">
        <Go className={`${card} h-140`}>
          <CardHead kicker="Lưu trữ & xem trước" title="Mở PDF, Word, Excel ngay trong trình duyệt." />
          <div className="mt-7 flex flex-1 flex-col gap-2 rounded-t-2xl border border-b-0 border-[#e5e3dd] bg-white p-5">
            <div className="mb-1.5 flex items-center gap-2"><FileTypeIcon type="xlsx" size={22} /><b className="text-sm">Bang-gia-Q4.xlsx</b><span className="ml-auto text-xs text-gray-500">48 KB</span></div>
            <div className="grid grid-cols-4 border border-gray-200 text-xs">
              {sheet.map((row, rowIndex) => row.map((value, columnIndex) => (
                <span key={`${rowIndex}-${columnIndex}`} className={`p-2 ${rowIndex ? "border-t border-[#f1f0ec]" : "bg-gray-50 font-semibold"} ${rowIndex === 3 ? "bg-yellow-100" : ""} ${rowIndex && columnIndex === 3 ? "text-green-600" : ""}`}>{value}</span>
              )))}
            </div>
            <div className="mt-3.5 flex gap-2.5">
              {formats.map(([type, label]) => <span key={label} className="flex flex-1 flex-col items-center gap-1.5 rounded-xl bg-gray-50 py-3 text-[11px] text-gray-500"><FileTypeIcon type={type} size={30} />{label}</span>)}
            </div>
          </div>
        </Go>
        <Go className={`${card} h-140`}>
          <CardHead kicker="Tìm kiếm" title="Tìm cả chữ nằm bên trong tài liệu." />
          <div className="mt-7 flex flex-1 flex-col gap-2.5 rounded-t-2xl border border-b-0 border-[#e5e3dd] bg-white p-5">
            <div className="flex h-11 items-center gap-2.5 rounded-[10px] border border-gray-400 px-3.5 text-[15px]"><Ti name="search" className="text-gray-500" /><span className="lp-type">điều khoản phạt</span></div>
            <span className="mt-1 text-xs text-gray-500">3 kết quả trong nội dung</span>
            {hits.map(([type, name, before, after], index) => (
              <div key={name} className={`flex gap-3 rounded-xl p-3 ${index ? "" : "bg-gray-50"}`}>
                <FileTypeIcon type={type} size={26} />
                <span className="text-[13px]"><b>{name}</b><br /><span className="text-gray-600">{before}<mark className="bg-yellow-200">điều khoản phạt</mark>{after}</span></span>
              </div>
            ))}
          </div>
        </Go>
      </div>
      <SyncCard />
    </section>
  );
}

function SyncCard() {
  const local: [FileType, string, boolean][] = [["docx", "Bien-ban.docx", true], ["xlsx", "Ngan-sach.xlsx", false], ["pdf", "Ke-hoach.pdf", false], ["png", "so-do.png", false]];
  const flying: [FileType, string, number, number][] = [["docx", "lp-fly-r", 0, 17], ["xlsx", "lp-fly-r", 1.5, 17], ["png", "lp-fly-r", 3, 17], ["pdf", "lp-fly-l", 0.8, 39], ["md", "lp-fly-l", 2.6, 39]];
  const panel = "w-72.5 shrink-0 rounded-2xl border border-[#e5e3dd] bg-white p-4 shadow-[0_10px_30px_rgba(60,50,30,0.08)]";
  return (
    <Go className={`${card} mt-6 gap-6 lg:h-117.5 lg:flex-row`}>
      <div className="lg:w-77.5 lg:shrink-0">
        <span className="text-base text-gray-600">Đồng bộ thư mục</span>
        <b className="mt-2.5 block text-[28px] leading-tight tracking-[-0.02em]">Thư mục trên máy tính và trên Stargate luôn khớp nhau.</b>
        <p className="mb-5.5 mt-3.5 text-[15px] leading-relaxed text-gray-600">Chọn một thư mục trên máy, sửa ở đâu cũng được, mọi máy đều thấy bản mới nhất.</p>
        <Arrow />
      </div>
      <div className="flex flex-1 items-center justify-center overflow-hidden">
        <div className={panel}>
          <span className="flex items-center gap-1.5 text-xs text-gray-500"><Ti name="device-laptop" className="text-[15px]" />Laptop · D:\Hồ sơ</span>
          <div className="mt-3 flex flex-col gap-2.25 text-[13px]">
            {local.map(([type, name, busy]) => (
              <span key={name} className="flex items-center gap-2"><FileTypeIcon type={type} size={18} />{name}{busy ? <Ti name="loader-2" className="lp-spin ml-auto text-blue-500" /> : <Ti name="check" className="ml-auto text-green-600" />}</span>
            ))}
          </div>
        </div>
        <div className="relative h-20 w-42.5 shrink-0">
          <svg width="170" height="80" viewBox="0 0 170 80" aria-hidden="true">
            <path className="lp-flow" d="M5 30 H165" stroke="#3b82f6" strokeWidth="2.5" fill="none" />
            <path className="lp-flow" d="M165 52 H5" stroke="#16a34a" strokeWidth="2.5" fill="none" style={{ animationDirection: "reverse" }} />
          </svg>
          {flying.map(([type, className, delay, top]) => (
            <span key={type} className={`${className} absolute left-0 grid h-6.5 w-6.5 place-items-center rounded-lg border border-gray-200 bg-white shadow-[0_4px_10px_rgba(60,50,30,0.12)]`} style={{ top, animationDelay: `${delay}s` }}><FileTypeIcon type={type} size={16} /></span>
          ))}
        </div>
        <div className={panel}>
          <span className="flex items-center gap-1.5 text-xs text-gray-500"><Logo size={16} />Stargate · My files</span>
          <div className="mt-3 flex flex-col gap-2.25 text-[13px]">
            <span className="flex items-center gap-2"><Ti name="folder-symlink" className="text-[17px] text-blue-500" /><b className="font-semibold">Hồ sơ</b><span className="lp-blink ml-auto text-[11px] text-blue-600">Đang đồng bộ</span></span>
            {local.slice(0, 3).map(([type, name]) => <span key={name} className="flex items-center gap-2 pl-3.5"><FileTypeIcon type={type} size={18} />{name}</span>)}
          </div>
        </div>
      </div>
    </Go>
  );
}

function Teams() {
  const points = [
    ["Lịch chung", "Ngày nào có tài liệu gì, ghi chú gì, việc của ai – cả nhóm cùng nhìn một lịch."],
    ["Kho lưu trữ lâu dài", "Tệp của mọi người nằm một chỗ, phân theo bộ sưu tập, không mất khi ai đó rời nhóm."],
    ["Vào nhóm bằng một link", "Gửi link mời, người nhận chỉ cần nhập tên. Tắt link khi đã đủ người."],
  ];
  return (
    <section className="mx-auto max-w-[1440px] px-5 pt-35 md:px-30">
      <h2 className={sectionTitle}>Làm việc cùng nhóm,<br />không cần mật khẩu.</h2>
      <div className="mt-9 grid gap-10 md:grid-cols-3">
        {points.map(([title, text]) => <div key={title}><b className="text-lg">{title}</b><p className="mt-2.5 text-base leading-relaxed text-gray-500">{text}</p></div>)}
      </div>
      <Go className="mt-10 flex flex-col gap-6 rounded-3xl bg-[#efede8] p-6.5 lg:flex-row">
        <div className="flex-1 overflow-hidden rounded-[14px] border border-[#e5e3dd] bg-white p-4.5">
          <div className="flex items-center"><b className="text-base">December 2026</b><span className="ml-auto flex gap-3.5 text-gray-500"><Ti name="chevron-left" /><Ti name="chevron-right" /></span></div>
          <div className="mt-3 grid grid-cols-7 border-l border-t border-gray-200">
            {days.map((cell) => (
              <span key={cell.day} className={`lp-cell ${cell.day === "10" ? "bg-blue-50! shadow-[inset_0_0_0_2px_#2563eb]" : ""} ${cell.muted ? "text-gray-400" : ""}`}>
                {cell.today ? <span className="inline-grid h-5 w-5 place-items-center rounded-full bg-gray-900 text-white">{cell.day}</span> : cell.day}
                {cell.chips?.map(([text, kind]) => <span key={text} className={`lp-chip lp-c-${kind}`}>{text}</span>)}
              </span>
            ))}
          </div>
        </div>
        <div className="grid place-items-center lg:w-95">
          <div className="lp-float flex w-75 flex-col items-center gap-2.5 rounded-[20px] border border-[#e5e3dd] bg-white p-6.5 text-center shadow-[0_12px_40px_rgba(60,50,30,0.1)]">
            <span className="grid h-13 w-13 place-items-center rounded-[14px] bg-blue-600 text-[22px] font-bold text-white">C</span>
            <span className="text-xs text-gray-600">Bạn được mời vào</span>
            <b className="text-xl">Capstone Team</b>
            <span className="flex h-10 w-full items-center rounded-[10px] border border-gray-300 px-3 text-[13px]">Minh Anh<span className="lp-blink ml-px h-4 w-[1.5px] bg-gray-900" /></span>
            <span className="grid h-10.5 w-full place-items-center rounded-[10px] bg-gray-900 text-sm font-semibold text-white">Vào nhóm</span>
            <span className="text-[11px] text-gray-500">Không cần mật khẩu</span>
          </div>
        </div>
      </Go>
    </section>
  );
}

function ShareAndAssistant() {
  return (
    <section className="mx-auto grid max-w-[1440px] gap-6 px-5 pt-35 md:px-30 lg:grid-cols-2">
      <Go className={`${card} h-132.5`}>
        <CardHead kicker="Link chia sẻ" title="Một link cho mỗi tệp và thư mục. Bạn quyết định ai được mở." />
        <div className="relative mt-7 flex flex-col gap-3.5 rounded-2xl border border-[#e5e3dd] bg-white p-5">
          <div className="flex items-center gap-2.5"><FileTypeIcon type="pdf" size={32} /><div className="text-xs text-gray-500"><b className="text-sm text-gray-900">Share “Hop-dong-ACME.pdf”</b><br />Một link cố định cho tệp này</div></div>
          <div className="flex gap-2"><span className="flex h-9.5 flex-1 items-center rounded-[10px] border border-gray-200 bg-gray-50 px-3 text-[13px] text-gray-600">stargate.app/s/k7Qm2xT9</span><span className="flex h-9.5 items-center gap-1.5 rounded-[10px] bg-gray-900 px-3.5 text-[13px] font-semibold text-white"><Ti name="copy" />Copy link</span></div>
          <div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-full bg-green-100 text-lg text-green-700"><Ti name="world" /></span><span className="flex-1 text-[13px]"><b>Anyone with the link</b><br /><span className="text-gray-500">Không cần đăng nhập</span></span><span className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs">View &amp; download</span></div>
          <span className="text-xs text-gray-500"><Ti name="eye" /> Opened 12 times · last 2 hours ago</span>
          <span className="lp-toast absolute -bottom-4.5 left-[36%] whitespace-nowrap rounded-[10px] bg-gray-900 px-3.5 py-2 text-xs text-white"><Ti name="check" /> Link copied</span>
        </div>
      </Go>
      <Go className={`${card} h-132.5`}>
        <CardHead kicker="Trợ lý AI" title="Hỏi bằng lời thường, nhận câu trả lời kèm tài liệu gốc." />
        <div className="mt-7 flex flex-1 flex-col gap-3 rounded-t-2xl border border-b-0 border-[#e5e3dd] bg-white p-5">
          <span className="lp-chat1 max-w-[80%] self-end rounded-[14px] bg-gray-100 px-3.5 py-2.5 text-[13.5px]">Hợp đồng ACME phạt bao nhiêu nếu giao trễ?</span>
          <div className="lp-chat2 flex max-w-[92%] gap-2.5 text-[13.5px] leading-relaxed">
            <span className="grid h-6.5 w-6.5 shrink-0 place-items-center rounded-lg bg-gray-100"><Ti name="sparkles" /></span>
            <span>Theo <b>Điều 9</b>, bên B chịu phạt <b>8% giá trị</b> phần giao trễ, tối đa 30 ngày.<br />
              <span className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs"><FileTypeIcon type="pdf" size={16} />Hop-dong-ACME.pdf · trang 4</span></span>
          </div>
          <div className="mt-auto flex h-11.5 items-center rounded-[14px] border border-gray-200 pl-3.5 pr-2 text-[13px] text-gray-400">Hỏi về tài liệu của bạn…<span className="ml-auto grid h-8 w-8 place-items-center rounded-full bg-gray-900 text-white"><Ti name="arrow-up" /></span></div>
        </div>
      </Go>
    </section>
  );
}

function FinalCall() {
  return (
    <section className="flex flex-col items-center px-5 pb-40 pt-45 text-center">
      <Logo size={64} bg="#F7F6F3" />
      <h2 className="mt-7 text-[44px] font-extrabold tracking-[-0.05em] md:text-[90px]">Sắp xếp tài liệu, ngay hôm nay.</h2>
      <div className="mt-9 flex flex-wrap justify-center gap-3">
        <Go className="flex h-11.5 items-center rounded-full bg-gray-900 px-5.5 text-base font-semibold text-white hover:bg-black">Dùng Stargate miễn phí</Go>
        <Go className="flex h-11.5 items-center rounded-full bg-[#ebe9e3] px-5.5 text-base font-semibold hover:bg-[#e2dfd8]">Đăng nhập</Go>
      </div>
    </section>
  );
}

function Footer() {
  const columns: [string, string[]][] = [
    ["Sản phẩm", ["Tệp & thư mục", "Đồng bộ máy tính", "Không gian nhóm", "Link chia sẻ", "Trợ lý AI"]],
    ["Tài nguyên", ["Hướng dẫn sử dụng", "Có gì mới", "Trung tâm trợ giúp", "Trạng thái hệ thống"]],
    ["Công ty", ["Về chúng tôi", "Bảo mật", "Điều khoản & quyền riêng tư", "Liên hệ"]],
  ];
  return (
    <footer className="mx-auto grid max-w-[1440px] gap-10 border-t border-[#e8e6e0] px-5 py-14 text-[15px] md:grid-cols-[1.6fr_1fr_1fr_1fr] md:px-30">
      <div className="flex flex-col justify-between">
        <Go className="flex items-center gap-3"><Logo size={40} bg="#F7F6F3" /><span className="text-[28px] font-bold tracking-[-0.03em]">Stargate</span></Go>
        <p className="mt-12 font-serif text-lg leading-normal text-gray-700">“Một nơi cho mọi tài liệu,<br />để đội ngũ chỉ việc làm việc.”</p>
      </div>
      {columns.map(([title, links]) => (
        <div key={title} className="flex flex-col gap-3 text-gray-700">
          <span className="text-[13px] text-gray-400">{title}</span>
          {links.map((link) => <Go key={link} className="hover:text-gray-950">{link}</Go>)}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-10 border-t border-[#e8e6e0] pt-6 text-sm text-gray-500 md:col-span-3 md:col-start-2">
        <span>© 2026 Stargate</span><Go className="hover:text-gray-900">Cài đặt cookie</Go>
        <span className="ml-auto flex h-10 items-center gap-2 rounded-[10px] border border-[#e0ded8] px-4 text-gray-900"><Ti name="world" />Tiếng Việt<Ti name="chevron-down" /></span>
      </div>
    </footer>
  );
}

export default LandingPage;
