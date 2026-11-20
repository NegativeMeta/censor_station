import test from "node:test";
import assert from "node:assert/strict";
import { currentLanguage, setLanguage, t } from "../public/modules/i18n.js";

test("translations resolve from the selected language with a Spanish fallback", () => {
  setLanguage("es");
  assert.equal(currentLanguage, "es");
  assert.equal(t("tabs.censor"), "CENSURA");
  setLanguage("en");
  assert.equal(currentLanguage, "en");
  assert.equal(t("tabs.censor"), "CENSOR");
  assert.equal(t("status.edited"), "Edited");
  setLanguage("xx");
  assert.equal(currentLanguage, "es");
  assert.equal(t("tabs.censor"), "CENSURA");
});
