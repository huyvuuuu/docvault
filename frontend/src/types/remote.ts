import type { FileType } from "./file";

// Một máy trong danh sách "Computers you can open"
export type RemoteMachine = {
  code: string;
  name: string;
  /** Dòng chữ nhỏ dưới tên, ví dụ thời gian còn lại */
  status: string;
  /** false là máy đã hết hạn hoặc không còn kết nối */
  active: boolean;
  /** Chủ máy vừa đổi mật khẩu, phải nhập lại */
  needsPassword: boolean;
};

// Một thư mục hoặc file trên máy đó
export type RemoteItem = {
  path: string;
  name: string;
  kind: "folder" | "file";
  date: string;
  /** Được gửi file vào thư mục này */
  writable: boolean;
  /** Chỉ file mới có */
  type?: FileType;
  size?: string;
  bytes?: number;
  /** Chỉ thư mục gốc được chia sẻ mới có, để hiện nhãn quyền */
  permission?: "read" | "write";
  /** Chỉ thư mục mới có, chưa tải xong thì chưa có */
  children?: RemoteItem[];
};
