export function createQueueView({ state, t, list, count, itemCount, onSelect }) {
  const rows = new Map();

  function fileStatus(file) {
    if (file.status === "approved") return t("status.approved");
    if (file.status === "rejected") return t("status.rejected");
    if (file.kind === "gif-frame") {
      const total = state.gifs.get(file.gifId)?.frameCount;
      const prefix = file.mediaType === "video" ? "MP4" : "GIF";
      const label = `${prefix} ${file.frameIndex + 1}${Number.isFinite(total) ? `/${total}` : ""}`;
      if (file.trackingLost) return `${label} · ${t("status.pending")}`;
      if (file.status === "edited") return `${label} · ${t("status.edited")}`;
      if (!file.analyzed) return `${label} · ${t("status.pending")}`;
      if (!file.detections.length) return `${label} · ${t("status.noLayers")}`;
      const base = file.detections.length === 1 ? t("status.detectedOne") : t("status.detectedMany", { count: file.detections.length });
      return `${label} · ${base}`;
    }
    if (file.status === "edited") return t("status.edited");
    if (file.detections.length === 1) return t("status.detectedOne");
    if (file.detections.length) return t("status.detectedMany", { count: file.detections.length });
    return file.analyzed ? t("status.noLayers") : t("status.pending");
  }

  function createRow(file) {
    const node = document.createElement("div");
    node.className = "queue-item";
    node.setAttribute("role", "button");
    node.tabIndex = 0;
    node._file = file;
    const thumb = document.createElement("img");
    thumb.className = "queue-thumb";
    thumb.alt = "";
    thumb.loading = "lazy";
    thumb.decoding = "async";
    thumb.src = file.url;
    const copy = document.createElement("div");
    const name = document.createElement("div");
    name.className = "queue-name";
    const status = document.createElement("div");
    status.className = "queue-status";
    copy.append(name, status);
    node.append(thumb, copy);
    node._name = name;
    node._status = status;
    const select = (event) => onSelect(Number(node.dataset.index), event);
    node.addEventListener("click", select);
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      select(event);
    });
    return node;
  }

  function updateRow(node, file, index) {
    const active = index === state.current;
    const selected = state.queueSelection.has(index);
    const failed = Boolean(file.trackingLost);
    const statusClass = failed ? "failed" : (file.status || (file.analyzed ? "detected" : ""));
    const className = `queue-item${active ? " active" : ""}${selected ? " selected-for-analysis" : ""}${failed ? " tracking-failed" : ""}`;
    if (node.className !== className) node.className = className;
    if (node.dataset.index !== String(index)) node.dataset.index = String(index);
    const pressed = String(selected);
    if (node.getAttribute("aria-pressed") !== pressed) node.setAttribute("aria-pressed", pressed);
    if (node._name.textContent !== file.name) {
      node._name.textContent = file.name;
      node._name.title = file.name;
    }
    const statusText = fileStatus(file);
    if (node._status.textContent !== statusText) node._status.textContent = statusText;
    const statusClassName = `queue-status ${statusClass}`;
    if (node._status.className !== statusClassName) node._status.className = statusClassName;
  }

  function render() {
    count.textContent = String(state.files.length);
    itemCount.textContent = `ITEMS: ${state.files.length}`;
    if (!state.files.length) {
      rows.clear();
      list.className = "queue-list empty-state";
      list.textContent = t("queue.empty");
      return;
    }
    if (list.classList.contains("empty-state")) {
      list.textContent = "";
      list.className = "queue-list";
    }
    const present = new Set(state.files);
    [...list.children].forEach((child) => {
      if (!present.has(child._file)) {
        child.remove();
        if (child._file) rows.delete(child._file);
      }
    });
    let cursor = 0;
    for (const file of state.files) {
      let node = rows.get(file);
      if (!node) {
        node = createRow(file);
        rows.set(file, node);
      }
      updateRow(node, file, cursor);
      if (list.children[cursor] !== node) list.insertBefore(node, list.children[cursor] || null);
      cursor += 1;
    }
  }

  return { render, fileStatus };
}
