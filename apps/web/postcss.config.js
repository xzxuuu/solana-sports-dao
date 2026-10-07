const path = require("path");

// Paths are anchored here so the app builds the same from the repo root or this folder.
module.exports = {
  plugins: {
    tailwindcss: { config: path.join(__dirname, "tailwind.config.js") },
    autoprefixer: {},
  },
};
