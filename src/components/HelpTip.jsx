/**
 * A pixel "?" chip that carries an explanation.
 *
 * The text stays in a hidden span with data-i18n so the existing translator
 * keeps working; the visible popup is a single element owned by app.js and
 * positioned over the page, which is why the settings panel cannot clip it.
 */
export function HelpTip({ textKey, label, children }) {
  return (
    <span className="help-tip">
      <button
        type="button"
        className="help-tip-button"
        data-help-tip=""
        aria-label={label || "Más información"}
        aria-expanded="false"
        aria-describedby="help-tip-pop"
      >
        <span aria-hidden="true">?</span>
      </button>
      <span className="help-tip-text" data-i18n={textKey} hidden>{children}</span>
    </span>
  );
}
