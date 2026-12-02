import { useWorkspace } from "../../context/WorkspaceContext";
import ChatPanel from "../../components/panels/ChatPanel";

// The AI assistant on its own screen. It works on the files that are ticked, or on the one being previewed.
function AssistantView() {
  const { activeWorkspaceId, fileTree, multiSelect, trash, workspaceAccess, refreshInboxCount, refreshIncomingRequestCount, notify } = useWorkspace();

  return (
    <ChatPanel
      width="fluid"
      onClose={() => undefined}
      activeWorkspaceId={activeWorkspaceId}
      attachedFileIds={multiSelect.checkedCount > 0 ? [...multiSelect.checkedIds] : fileTree.selectedFile ? [fileTree.selectedFile.id] : []}
      onToolCompleted={async () => {
        await fileTree.refreshTree(true);
        await trash.load();
        await refreshInboxCount();
        await refreshIncomingRequestCount();
        await workspaceAccess.refresh();
        multiSelect.clearChecked();
        notify("Agent action completed.");
      }}
      onDownloadFiles={async (fileIds) => {
        await fileTree.downloadFiles(fileIds);
        notify("File downloaded successfully.");
      }}
      onSourcesFound={(sources) => {
        const firstSource = sources[0];
        if (!firstSource) return;
        fileTree.focusFile(firstSource.fileId);
        notify(`Found ${sources.length} related file${sources.length === 1 ? "" : "s"}. Open My files to see it.`);
      }}
    />
  );
}

export default AssistantView;
