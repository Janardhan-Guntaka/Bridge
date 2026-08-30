module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      [
        "babel-preset-expo",
        {
          // In this monorepo babel-preset-expo is hoisted to the repo root while
          // expo-router stays in mobile/node_modules, so the preset cannot infer
          // the routes directory on its own. Without this it emits
          // `process.env.EXPO_ROUTER_APP_ROOT` unresolved and Metro fails with
          // "First argument of `require.context` should be a string".
          router: { root: "./app" },
        },
      ],
    ],
  };
};
