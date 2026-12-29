import type { RemoteMachine } from "../../types/remote";

type MachineListProps = {
  machines: RemoteMachine[];
  onOpen: (machine: RemoteMachine) => void;
  /** Dùng cho cả nút Disconnect và nút Remove */
  onRemove: (machine: RemoteMachine) => void;
};

// Danh sách các máy đang xem được
function MachineList({ machines, onOpen, onRemove }: MachineListProps) {
  return (
    <section aria-label="Computers you can open" className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
      <h2 className="px-5 py-4 text-base font-semibold text-gray-950">Computers you can open ({machines.filter((machine) => machine.active).length})</h2>

      {machines.length === 0 ? <p className="border-t border-gray-100 px-5 py-4 text-[13px] text-gray-500">No computers yet. Enter a computer code above to add one.</p> : null}

      {machines.map((machine) => (
        <div key={machine.code} className="flex flex-wrap items-center gap-3 border-t border-gray-100 px-5 py-3.5">
          <div className="min-w-40 flex-1">
            <div className="truncate text-[15px] font-semibold text-gray-950">{machine.name}</div>
            <div className="mt-1 flex items-center gap-2 text-[13px] text-gray-500">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${machine.active ? "bg-green-700" : "bg-gray-400"}`} />
              {machine.status}
            </div>
          </div>
          {machine.active ? (
            <div className="flex gap-2">
              <button type="button" onClick={() => onRemove(machine)} aria-label={`Disconnect ${machine.name}`} className="h-9 rounded-xl border border-red-700 px-3.5 text-[13px] font-semibold text-red-700 hover:bg-red-50">Disconnect</button>
              <button type="button" onClick={() => onOpen(machine)} aria-label={`Open ${machine.name}`} className="h-9 rounded-xl bg-blue-600 px-4 text-[13px] font-semibold text-white hover:bg-blue-700">Open</button>
            </div>
          ) : (
            <button type="button" onClick={() => onRemove(machine)} aria-label={`Remove ${machine.name} from the list`} className="h-9 rounded-xl border border-gray-300 px-3.5 text-[13px] font-semibold text-gray-900 hover:bg-gray-50">Remove from list</button>
          )}
        </div>
      ))}
    </section>
  );
}

export default MachineList;
