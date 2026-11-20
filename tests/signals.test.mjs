import test from "node:test";
import assert from "node:assert/strict";
import { activeStyle, globalChipText, globalChipVisible, globalEnabled, globalScopeText, itemCount, queueCount, selectedBadge } from "../src/signals.js";

test("UI signals carry the shared values used by the Preact shell", () => {
  queueCount.value = 3;
  itemCount.value = 3;
  selectedBadge.value = "Capa 2";
  globalEnabled.value = true;
  activeStyle.value = "blur";
  globalScopeText.value = "12 capas · 3 imágenes";
  globalChipText.value = "GLOBAL · 12";
  globalChipVisible.value = true;
  assert.equal(queueCount.value, 3);
  assert.equal(itemCount.value, 3);
  assert.equal(selectedBadge.value, "Capa 2");
  assert.equal(globalEnabled.peek(), true);
  assert.equal(activeStyle.value, "blur");
  assert.equal(globalScopeText.value, "12 capas · 3 imágenes");
  assert.equal(globalChipText.value, "GLOBAL · 12");
  assert.equal(globalChipVisible.value, true);
});
