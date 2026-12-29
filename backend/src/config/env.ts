// Đọc file src/config/.env, đưa từng dòng KEY=value vào process.env
import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve("src/config/.env") });

// Hàm required(name): lấy process.env[name]
// Không có → ném lỗi nêu đúng tên biến; có → trả giá trị
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

// Tạo object env gom mọi secret, mỗi khoá = required("TÊN_BIẾN"); file khác dùng env.jwtSecret, env.databaseUrl…
export const env = {
  googleClientId: required("GOOGLE_CLIENT_ID"),
  googleClientSecret: required("GOOGLE_CLIENT_SECRET"),
  googleCallbackUrl: required("GOOGLE_CALLBACK_URL"),
  resendApiKey: required("RESEND_API_KEY"),
  emailFrom: required("EMAIL_FROM"),
  appUrl: required("APP_URL"),
  jwtSecret: required("JWT_SECRET"),
  databaseUrl: required("DATABASE_URL"),
  openaiApiKey: required("OPENAI_KEY")
};
