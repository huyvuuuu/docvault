export type User = {
  id: string;
  userCode: string;
  workspaceId: string;
  name: string;
  email: string;
};

export type ShareStatus = "Active" | "Pending" | "Rejected";

export type SharedUser = {
  id: string;
  name: string;
  status: ShareStatus;
};
