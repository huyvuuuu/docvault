import app from "./app";
import { dbReady } from "./db/database";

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
