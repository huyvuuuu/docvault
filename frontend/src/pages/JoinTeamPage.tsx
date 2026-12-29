import { Link } from "react-router-dom";
import Logo from "../components/common/Logo";

// Link mời cũ không còn dùng, trang này chỉ cách vào nhóm bằng mã
function JoinTeamPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-[#f6f5f2] p-6 text-center text-gray-900">
      <section className="flex w-full max-w-md flex-col items-center gap-3 rounded-[20px] border border-gray-200 bg-white p-9">
        <Logo size={36} bg="#FFFFFF" />
        <h1 className="mt-2 text-xl font-semibold">Invite links no longer work</h1>
        <p className="text-sm leading-relaxed text-gray-600">Teams now use a code. Ask someone in the team for it, then sign in and choose “Join a team with a code”.</p>
        <Link to="/workspace/people/join" className="mt-2 flex h-11 items-center rounded-xl bg-gray-900 px-5 text-sm font-semibold text-white hover:bg-gray-800">Enter a team code</Link>
      </section>
    </main>
  );
}

export default JoinTeamPage;
