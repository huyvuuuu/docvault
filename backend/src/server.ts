// Lấy app (Express) và dbReady (Promise, xong khi database đã tạo bảng)
import app from "./app";
import { dbReady } from "./db/database";

// Tạo hằng port = biến môi trường PORT, không có thì 3000
// Chờ dbReady xong → app.listen(port): bắt đầu nhận request
// dbReady lỗi → in lỗi, process.exit(1) tắt hẳn chương trình
const port = Number(process.env.PORT ?? 3000);

dbReady
  .then(() => {
    app.listen(port, () => {
      console.log(`Stargate backend listening on http://localhost:${port}`);
    });
  })
  .catch((error: unknown) => {
    console.error("Unable to prepare the database:", error);
    process.exit(1);
  });
