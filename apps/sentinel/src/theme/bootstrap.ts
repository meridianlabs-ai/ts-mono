import { createApplyTheme, readThemePreference } from "@tsmono/theme/bootstrap";

createApplyTheme({
  queryParamName: "inspectViewThemeCategory",
  readPreference: () =>
    readThemePreference(localStorage, "inspect-sentinel-user-settings"),
})();
