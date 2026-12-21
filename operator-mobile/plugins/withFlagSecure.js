// Expo config plugin: native Android FLAG_SECURE on the main activity.
// This makes screenshots / screen recording / casting capture a black
// screen and hides the app content in the recent-apps preview.
const { withMainActivity } = require("@expo/config-plugins");

const FLAG_LINE =
  "    window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)";

function withFlagSecure(config) {
  return withMainActivity(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (!src.includes("FLAG_SECURE")) {
      if (!src.includes("import android.view.WindowManager")) {
        src = src.replace(
          /(package\s+[\w.]+)/,
          "$1\n\nimport android.view.WindowManager"
        );
      }
      // Insert right after super.onCreate(...) inside onCreate.
      if (/super\.onCreate\([^)]*\)/.test(src)) {
        src = src.replace(
          /(super\.onCreate\([^)]*\))/,
          `$1\n${FLAG_LINE}`
        );
      } else {
        throw new Error(
          "withFlagSecure: super.onCreate(...) not found in MainActivity"
        );
      }
      cfg.modResults.contents = src;
    }
    return cfg;
  });
}

module.exports = withFlagSecure;
