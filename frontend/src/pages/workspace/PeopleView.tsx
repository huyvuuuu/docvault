import { Outlet } from "react-router-dom";
import ConversationList from "../../components/people/ConversationList";

// Khung chung: danh sách người và nhóm bên trái, thứ đang mở bên phải
function PeopleView() {
  return (
    <div className="flex min-h-0 flex-1">
      <ConversationList />
      <div className="relative flex min-w-0 flex-1 flex-col"><Outlet /></div>
    </div>
  );
}

// Chưa chọn ai thì hiện dòng nhắc
export function PeopleEmpty() {
  return (
    <div className="grid flex-1 place-items-center p-8 text-center">
      <div>
        <i className="ti ti-users text-4xl text-gray-400" />
        <p className="mt-2 text-base font-semibold text-gray-900">Choose a person or a team</p>
        <p className="mt-1 text-sm text-gray-600">A person opens their workspace. A team opens its shared archive.</p>
      </div>
    </div>
  );
}

export default PeopleView;
