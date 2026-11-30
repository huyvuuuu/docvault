import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve("src/config/.env") });

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const appUrlValue = required("APP_URL").replace(/\/+$/, "");
const appUrl = new URL(appUrlValue).origin;
const googleCallbackUrl = required("GOOGLE_CALLBACK_URL");
const googleCallback = new URL(googleCallbackUrl);
const jwtSecret = required("JWT_SECRET");

if (process.env.NODE_ENV === "production") {
  if (new URL(appUrl).protocol !== "https:" || googleCallback.protocol !== "https:") {
    throw new Error("APP_URL and GOOGLE_CALLBACK_URL must use HTTPS in production.");
  }
  if (jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must be at least 32 characters in production.");
  }
}

export const env = {
  googleClientId: required("GOOGLE_CLIENT_ID"),
  googleClientSecret: required("GOOGLE_CLIENT_SECRET"),
  googleCallbackUrl,
  resendApiKey: required("RESEND_API_KEY"),
  emailFrom: required("EMAIL_FROM"),
  appUrl,
  jwtSecret,
};
