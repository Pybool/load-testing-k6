const path = require("path");
const { CleanWebpackPlugin } = require("clean-webpack-plugin");
const CopyPlugin = require("copy-webpack-plugin");
const glob = require("glob");

// ── Entry builder ─────────────────────────────────────────────────────────────
//
// webpack-glob-entries strips folder paths from entry names, so:
//   smoke/smoke-test.ts → entry name "smoke-test" → dist/smoke-test.js  ✗
//
// We build the entry object manually using Node's glob so the full relative
// path is preserved as the entry name:
//   smoke/smoke-test.ts → entry name "smoke/smoke-test" → dist/smoke/smoke-test.js  ✓
//
// Result:
//   {
//     "smoke/smoke-test":   "./smoke/smoke-test.ts",
//     "load/load-test":     "./load/load-test.ts",
//     "stress/stress-test": "./stress/stress-test.ts",
//     "spike/spike-test":   "./spike/spike-test.ts",
//     "soak/soak-test":     "./soak/soak-test.ts",
//   }

const entries = {};

glob
  .sync("./**/*test*.ts", {
    ignore: ["./node_modules/**", "./dist/**"],
  })
  .forEach((file) => {
    // "./smoke/smoke-test.ts" → "smoke/smoke-test"
    const name = file.replace(/^\.\//, "").replace(/\.ts$/, "");
    entries[name] = file;
  });

console.log("k6 test entries:", Object.keys(entries));

// ── Webpack config ────────────────────────────────────────────────────────────

module.exports = {
  mode: "production",

  entry: entries,

  output: {
    path: path.join(__dirname, "dist"),
    libraryTarget: "commonjs",
    // [name] carries the full relative path, so output mirrors source structure:
    //   smoke/smoke-test → dist/smoke/smoke-test.js
    //   load/load-test   → dist/load/load-test.js
    filename: "[name].js",
  },

  resolve: {
    extensions: [".ts", ".js"],
  },

  module: {
    rules: [
      {
        test: /\.ts$/,
        use: "babel-loader",
        exclude: /node_modules/,
      },
    ],
  },

  // k6 runs in its own JS runtime — not a browser, not Node.
  // "web" is the closest target that works with the k6 module system.
  target: "web",

  // Exclude k6 built-ins and remote jslib URLs from the bundle.
  // These are resolved at runtime by the k6 engine itself.
  // Examples that must NOT be bundled:
  //   import http from "k6/http"
  //   import { sleep } from "k6"
  //   import { randomIntBetween } from "https://jslib.k6.io/..."
  externals: /^(k6|https?:\/\/)(\/.*)*/,

  // Source maps let k6 error messages reference your original TypeScript
  // line numbers instead of the compiled output.
  devtool: "source-map",

  stats: {
    colors: true,
  },

  plugins: [
    // Wipe dist/ before every build so stale test files don't linger.
    new CleanWebpackPlugin(),

    // Copy the assets/ folder into dist/ so tests that reference binary
    // files (images, CSVs, etc.) can find them at runtime.
    new CopyPlugin({
      patterns: [
        {
          from: path.resolve(__dirname, "assets"),
          noErrorOnMissing: true, // don't fail if assets/ doesn't exist
        },
      ],
    }),
  ],

  optimization: {
    // Do NOT minify. k6 scripts don't run in a browser where size matters,
    // and minification makes error messages and source maps harder to read.
    minimize: false,
  },
};