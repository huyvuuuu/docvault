const fs = require("node:fs");
const path = require("node:path");

module.exports = async function afterPack(context) {
  const defaultAppPath = path.join(context.appOutDir, "resources", "default_app.asar");
  if (fs.existsSync(defaultAppPath)) {
    fs.rmSync(defaultAppPath, { force: true });
  }
};
