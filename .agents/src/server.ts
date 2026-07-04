import "./config/env.js";
import { createAgentApp } from "./app.js";

const port = Number(process.env.AGENT_PORT ?? 4000);

createAgentApp().listen(port, () => {
  console.log(`DocVault Agent is running on http://localhost:${port}`);
});
