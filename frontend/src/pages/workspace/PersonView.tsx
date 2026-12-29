import { Navigate, useParams } from "react-router-dom";
import { useWorkspace } from "../../context/WorkspaceContext";
import { mergePeople } from "../../lib/people";
import { AskBack } from "./PeopleForms";

// Mở một người theo mã DVT: xem được workspace của họ thì chuyển sang đó, chưa thì hiện nút xin xem
function PersonView() {
  const { userCode = "" } = useParams();
  const { workspaceAccess } = useWorkspace();
  const person = mergePeople(workspaceAccess.accessible, workspaceAccess.members).find((item) => item.userCode === userCode);
  if (person?.workspace) return <Navigate to={`/workspace/shared/${person.workspace.id}`} replace />;
  if (!person) return <div className="grid flex-1 place-items-center p-8 text-sm text-gray-600">Loading… If this stays, this person is no longer in your list.</div>;
  return <AskBack key={person.id} name={person.name} userCode={person.userCode} />;
}

export default PersonView;
